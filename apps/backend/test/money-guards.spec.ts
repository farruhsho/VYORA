import type { ApprovalAction, RefundKind } from '@platform/contracts';
import type { Payment, Prisma, User } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { contentHash } from '../src/kernel/util/canonical-json';
import { HOUR, addMs } from '../src/kernel/util/time';
import { RolesService } from '../src/modules/auth/roles.service';
import type { Tx } from '../src/prisma/prisma.service';
import { SQLSTATE, sqlStateOf } from '../src/prisma/sqlstate';
import { TestApp, type SignedIn } from './harness';

/**
 * The last line of defence for money: `prisma/sql/004_money_guards.sql`. The services refuse the same things first and
 * with a proper code. These tests go around them, as a defect would.
 */
let app: TestApp;
let owner: SignedIn;
let buyer: User;
const { FORBIDDEN_TRANSITION, LEDGER_BROKEN, IMMUTABLE_ROW, UNIQUE, CHECK } = SQLSTATE;

beforeAll(async () => {
  app = await TestApp.start();
  owner = await app.make.staff('owner');
  buyer = await app.make.user();
});
afterAll(() => app.close());

const refusal = (work: Promise<unknown>): Promise<string | null> =>
  work.then(
    () => null,
    (error: unknown) => sqlStateOf(error) ?? String(error),
  );
const inTx = <T>(fn: (tx: Tx) => Promise<T>) => app.prisma.inTransaction(fn);

function pay(over: Partial<Prisma.PaymentUncheckedCreateInput> = {}): Promise<Payment> {
  const now = app.clock.now();
  return app.prisma.payment.create({
    data: {
      userId: buyer.id,
      provider: 'GATEWAY',
      providerKey: 'bank',
      kind: 'COIN_PACK',
      providerTransactionId: randomUUID(),
      status: 'COMPLETED',
      environment: 'PRODUCTION',
      authorizedAt: now,
      capturedAt: now,
      verifiedAt: now,
      grossMinor: 10_000,
      netMinor: 9_700,
      currency: 'KGS',
      coinsCredited: 500,
      purchasedAt: now,
      createdAt: now,
      ...over,
    },
  });
}

/** Credits the coins of a payment like the wallet will: operation, lot, ledger row and balance in one transaction. */
const credit = (payment: Payment, user = buyer, isTest = payment.isTest) =>
  inTx(async (tx) => {
    const coins = payment.coinsCredited;
    const [bucket, column] = isTest
      ? (['TEST', 'testBalance'] as const)
      : (['PURCHASED', 'purchasedBalance'] as const);
    const found = await tx.coinWallet.findUnique({ where: { userId: user.id } });
    const wallet = found ?? (await tx.coinWallet.create({ data: { userId: user.id } }));
    const before = wallet.purchasedBalance + wallet.testBalance;
    const key = `payment:${randomUUID()}`;
    const common = { walletId: wallet.id, userId: user.id, isTest, createdAt: app.clock.now() };
    const operation = await tx.coinOperation.create({
      data: {
        ...common,
        operationType: 'PURCHASE_CREDIT',
        idempotencyKey: key,
        requestHash: createHash('sha256').update(key).digest('hex'),
        resultCode: 'OK',
        response: {},
        netAmount: coins,
        creditedAmount: coins,
        actorType: 'SYSTEM',
      },
    });
    const lot = await tx.coinLot.create({
      data: {
        ...common,
        bucket,
        source: 'PURCHASE',
        originalAmount: coins,
        remaining: coins,
        unitCurrency: payment.currency,
        paymentId: payment.id,
        createdByOperationId: operation.id,
      },
    });
    await tx.coinTransaction.create({
      data: {
        ...common,
        seq: wallet.lastSeq + 1n,
        operationId: operation.id,
        type: isTest ? 'TEST_CREDIT' : 'PURCHASE_CREDIT',
        bucket,
        lotId: lot.id,
        amount: coins,
        currency: isTest ? 'VYT' : 'VYC',
        balanceBefore: before,
        balanceAfter: before + coins,
        bucketBalanceAfter: wallet[column] + coins,
        source: 'PURCHASE',
        idempotencyKey: key,
        verificationState: 'VERIFIED',
        actorType: 'SYSTEM',
        paymentId: payment.id,
      },
    });
    await tx.coinWallet.update({
      where: { id: wallet.id },
      data: { [column]: { increment: coins }, lastSeq: { increment: 1 } },
    });
  });

const refund = (
  payment: Payment,
  kind: RefundKind,
  amountMinor: number,
  coinsClawedBack: number,
  over: Partial<Prisma.RefundUncheckedCreateInput> = {},
) =>
  app.prisma.refund.create({
    data: {
      paymentId: payment.id,
      provider: payment.provider,
      providerKey: payment.providerKey,
      kind,
      initiator: 'PSP',
      amountMinor,
      coinsClawedBack,
      currency: payment.currency,
      isTest: payment.isTest,
      occurredAt: app.clock.now(),
      createdAt: app.clock.now(),
      ...(kind === 'REFUND' ? { refundReference: randomUUID() } : { providerRefundId: randomUUID() }),
      ...over,
    },
  });

async function approval(tx: Tx, action: ApprovalAction, targetUserId: string): Promise<string> {
  const createdAt = app.clock.now();
  const { id } = await tx.approval.create({
    data: {
      action,
      payload: { targetUserId },
      payloadHash: contentHash({ targetUserId }),
      requiredPermission: 'finance.approval.decide',
      targetUserId,
      requestedById: owner.user.id,
      requestReason: 'Written by a test',
      createdAt,
      expiresAt: addMs(createdAt, 72 * HOUR),
    },
  });
  return id;
}
const approve = (tx: Tx, id: string) =>
  tx.approval.update({
    where: { id },
    data: {
      status: 'APPROVED',
      decidedById: owner.user.id,
      decidedAt: app.clock.now(),
      isOwnerDecision: true,
    },
  });

describe('payments and their credit', () => {
  it('credits one payment once, whatever key the caller uses, also when two callers are at it', async () => {
    const payment = await pay();
    const results = await Promise.all([refusal(credit(payment)), refusal(credit(payment))]);
    expect(results.filter((state) => state === null)).toHaveLength(1);
    expect(await refusal(credit(payment))).toBe(UNIQUE);
    expect(await app.prisma.coinLot.count({ where: { paymentId: payment.id } })).toBe(1);
  });

  it('credits only captured and verified money, and only to the person who paid', async () => {
    const pending = await pay({ status: 'PENDING', capturedAt: null, verifiedAt: null });
    expect(await refusal(credit(pending))).toBe(FORBIDDEN_TRANSITION);
    const authorized = await pay({ status: 'AUTHORIZED', capturedAt: null });
    expect(await refusal(credit(authorized))).toBe(FORBIDDEN_TRANSITION);
    const stranger = await app.make.user();
    expect(await refusal(credit(await pay(), stranger))).toBe(FORBIDDEN_TRANSITION);
  });

  it('confirms a pending payment later, and never changes a finished one', async () => {
    const payment = await pay({ status: 'PENDING', capturedAt: null, verifiedAt: null });
    const now = app.clock.now();
    const done = await app.prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'COMPLETED', authorizedAt: now, capturedAt: now, verifiedAt: now },
    });
    expect(await refusal(credit(done))).toBeNull();
    const change = (data: Prisma.PaymentUncheckedUpdateInput) =>
      refusal(app.prisma.payment.update({ where: { id: payment.id }, data }));
    expect(await change({ status: 'PENDING' })).toBe(FORBIDDEN_TRANSITION);
    expect(await change({ grossMinor: 1 })).toBe(IMMUTABLE_ROW);
    expect(await change({ coinsCredited: 501 })).toBe(IMMUTABLE_ROW);
  });

  it('gives sandbox money no value outside test accounts (BR-802)', async () => {
    const test = { environment: 'SANDBOX', isTest: true, settlementStatus: 'NOT_EXPECTED' } as const;
    expect(await refusal(credit(await pay(test)))).toBe(FORBIDDEN_TRANSITION);
    const tester = await app.make.user({ data: { isTestAccount: true } });
    expect(await refusal(credit(await pay({ ...test, userId: tester.id }), tester))).toBeNull();
    // A test payment cannot be booked as a real credit either.
    const other = await pay({ ...test, userId: tester.id });
    expect(await refusal(credit(other, tester, false))).not.toBeNull();
  });
});

describe('refunds and disputes', () => {
  it('gives back no more than was paid, also when two people press the button', async () => {
    const payment = await pay();
    const results = await Promise.all([
      refusal(refund(payment, 'REFUND', 6_000, 300)),
      refusal(refund(payment, 'REFUND', 6_000, 300)),
    ]);
    expect(results.sort()).toEqual([FORBIDDEN_TRANSITION, null]);
    expect(await refusal(refund(payment, 'REFUND', 4_000, 200))).toBeNull();
  });

  it('records a dispute after a refund, without taking the coins twice', async () => {
    const payment = await pay();
    await refund(payment, 'REFUND', 10_000, 500, { status: 'SUCCEEDED' });
    expect(await refusal(refund(payment, 'CHARGEBACK', 10_000, 500))).toBe(LEDGER_BROKEN);
    expect(await refusal(refund(payment, 'CHARGEBACK', 10_000, 0))).toBeNull();
  });

  it('gives coins back after a won dispute, at most what was taken', async () => {
    const payment = await pay();
    await refund(payment, 'CHARGEBACK', 10_000, 500, { status: 'SUCCEEDED' });
    expect(await refusal(refund(payment, 'DISPUTE_WON', 10_000, -501))).toBe(LEDGER_BROKEN);
    expect(await refusal(refund(payment, 'DISPUTE_WON', 10_000, -500))).toBeNull();
    expect(await refusal(refund(payment, 'DISPUTE_WON', 10_000, -1))).toBe(LEDGER_BROKEN);
  });
});

describe('approvals (BR-853)', () => {
  const payBack = (tx: Tx, approvalId: string) =>
    tx.refund.create({
      data: {
        paymentId,
        provider: 'GATEWAY',
        providerKey: 'bank',
        refundReference: randomUUID(),
        kind: 'REFUND',
        initiator: 'FINANCE',
        initiatedById: owner.user.id,
        amountMinor: 100,
        currency: 'KGS',
        approvalId,
        occurredAt: app.clock.now(),
        createdAt: app.clock.now(),
      },
    });
  let paymentId: string;
  beforeEach(async () => {
    paymentId = (await pay()).id;
  });

  it('lets an action run only while its own approval is being executed, once', async () => {
    const id = await inTx(async (tx) => {
      const approvalId = await approval(tx, 'WEB_REFUND', buyer.id);
      await approve(tx, approvalId);
      await payBack(tx, approvalId);
      await tx.approval.update({
        where: { id: approvalId },
        data: { status: 'EXECUTED', executedAt: app.clock.now() },
      });
      return approvalId;
    });
    expect(await refusal(inTx((tx) => payBack(tx, id)))).toBe(FORBIDDEN_TRANSITION);
  });

  it('refuses a request nobody approved, another action and another person', async () => {
    const attempt = (action: ApprovalAction, target: string, isApproved: boolean) =>
      refusal(
        inTx(async (tx) => {
          const id = await approval(tx, action, target);
          if (isApproved) await approve(tx, id);
          await payBack(tx, id);
        }),
      );
    const stranger = await app.make.user();
    expect(await attempt('WEB_REFUND', buyer.id, false)).toBe(FORBIDDEN_TRANSITION);
    expect(await attempt('COIN_GRANT', buyer.id, true)).toBe(FORBIDDEN_TRANSITION);
    expect(await attempt('WEB_REFUND', stranger.id, true)).toBe(FORBIDDEN_TRANSITION);
    expect(await attempt('WEB_REFUND', buyer.id, true)).toBeNull();
  });

  it('never approves after the end of the 72 hours, and never opens a closed request', async () => {
    const id = await inTx((tx) => approval(tx, 'WEB_REFUND', buyer.id));
    const other = await inTx((tx) => approval(tx, 'WEB_REFUND', buyer.id));
    await app.prisma.approval.update({ where: { id: other }, data: { status: 'CANCELLED' } });
    expect(await refusal(inTx((tx) => approve(tx, other)))).toBe(FORBIDDEN_TRANSITION);
    const late = refusal(
      app.prisma.approval.update({
        where: { id },
        data: {
          status: 'APPROVED',
          decidedById: owner.user.id,
          decidedAt: addMs(app.clock.now(), 73 * HOUR),
          isOwnerDecision: true,
        },
      }),
    );
    expect([FORBIDDEN_TRANSITION, CHECK]).toContain(await late);
  });
});

describe('owners (BR-860)', () => {
  it('needs an approval for a second one, and keeps one when both leave at the same moment', async () => {
    const candidate = await app.make.user();
    const assign = (approvalId?: string) => (tx: Tx) =>
      app.get(RolesService).assign(tx, candidate.id, 'owner', approvalId ? { approvalId } : {});
    expect(await refusal(app.asSystem(() => inTx(assign())))).toBe(FORBIDDEN_TRANSITION);
    const second = await app.make.staff('owner');

    // Around the service, whose lock would already stop it.
    const leave = (userId: string) =>
      refusal(
        inTx((tx) =>
          tx.userRoleAssignment.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: app.clock.now() },
          }),
        ),
      );
    const results = await Promise.all([leave(owner.user.id), leave(second.user.id)]);
    expect(results.filter((state) => state === null)).toHaveLength(1);
    expect(results.find((state) => state !== null)).toMatch(/must keep an active owner/);
  });
});

it('derives the Google account id from the billing id, as the apps do (BR-404)', async () => {
  const user = await app.prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
  expect(user.playObfuscatedAccountId).toBe(createHash('sha256').update(user.billingUuid).digest('hex'));
  const changed = await app.prisma.user.update({
    where: { id: buyer.id },
    data: { playObfuscatedAccountId: 'f'.repeat(64) },
  });
  expect(changed.playObfuscatedAccountId).toBe(user.playObfuscatedAccountId);
});
