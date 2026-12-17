import { routes } from '@platform/contracts';
import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { TestApp, type SignedIn } from '../../../test/harness';
import { AppError } from '../../common/errors/app-error';
import { AuditChainService } from '../../kernel/audit/audit-chain';
import { HOUR, MINUTE } from '../../kernel/util/time';
import { ApprovalsModule } from './approvals.module';
import { ApprovalsService } from './approvals.service';
import { ApprovalExecutors, type ApprovalRequest } from './approvals.types';

const api = routes.admin;
const executed: unknown[] = [];
let failure: Error | null = null;

/** Stands for `wallet`, which does not exist yet. */
@Injectable()
class FakeExecutor implements OnModuleInit {
  constructor(private readonly executors: ApprovalExecutors) {}

  onModuleInit(): void {
    this.executors.register('COIN_GRANT', {
      execute: (_tx, command) => {
        if (failure) return Promise.reject(failure);
        executed.push(command);
        return Promise.resolve({ resultRef: `operation-${executed.length}` });
      },
      summarize: ({ coins }: Prisma.JsonObject) => `Grant ${String(coins)} bonus coins`,
    });
  }
}
@Module({ imports: [ApprovalsModule], providers: [FakeExecutor] })
class FakeWalletModule {}

let app: TestApp;
let f1: SignedIn;
let f2: SignedIn;
let owner: SignedIn;
let viewer: SignedIn;
beforeAll(async () => {
  app = await TestApp.start({ imports: [FakeWalletModule] });
  f1 = await app.make.staff('finance');
  f2 = await app.make.staff('finance');
  owner = await app.make.staff('owner');
  viewer = await app.make.signedIn();
});
afterAll(() => app.close());
beforeEach(() => {
  failure = null;
  executed.length = 0;
});

const command = (over: Partial<ApprovalRequest> = {}): ApprovalRequest => ({
  action: 'COIN_GRANT',
  payload: { userId: viewer.user.id, coins: 6_000 },
  targetUserId: viewer.user.id,
  reason: { reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'Purchase was lost in the migration' },
  ...over,
});
/** What a service of another module does. */
const ask = (person: SignedIn, over: Partial<ApprovalRequest> = {}) =>
  app.asPerson(person, () =>
    app.prisma.inTransaction((tx) => app.get(ApprovalsService).requestOrDecide(tx, command(over))),
  );
const approve = (approvalId: string) => ({
  params: { approvalId },
  body: { decision: 'APPROVE' as const, note: 'Checked with support' },
});

describe('four-eyes approvals (TV-24)', () => {
  it('lets the owner decide what a finance manager asked for, and nobody else', async () => {
    const { approvalId, status } = await ask(f1);
    expect(status).toBe('PENDING');
    expect(executed).toEqual([]);
    expect((await f1.client.fail(api.decideApproval, approve(approvalId))).code).toBe(
      'SELF_APPROVAL_FORBIDDEN',
    );
    expect((await f2.client.fail(api.decideApproval, approve(approvalId))).code).toBe('FORBIDDEN');
    expect((await viewer.client.fail(api.decideApproval, approve(approvalId))).status).toBe(403);

    const list = await owner.client.call(api.listApprovals, { query: { view: 'TO_DECIDE' } });
    expect(list.items).toMatchObject([
      {
        id: approvalId,
        summary: 'Grant 6000 bonus coins',
        blockedBy: null,
        requestedBy: { id: f1.user.id },
        targetUser: { id: viewer.user.id },
      },
    ]);
    const done = await owner.client.call(api.decideApproval, approve(approvalId));
    expect(done).toMatchObject({
      status: 'EXECUTED',
      resultRef: 'operation-1',
      isOwnerDecision: false,
      blockedBy: 'CLOSED',
    });
    expect(executed).toMatchObject([
      { id: approvalId, payload: { coins: 6_000 }, requestedById: f1.user.id, decidedById: owner.user.id },
    ]);
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).code).toBe('APPROVAL_CLOSED');
    expect(await app.prisma.auditLog.count({ where: { approvalId } })).toBe(2);
  });

  it('runs what the owner starts at once, flagged, but never on the own account', async () => {
    const { status, approvalId } = await ask(owner);
    expect(status).toBe('EXECUTED');
    expect(await app.prisma.approval.findUnique({ where: { id: approvalId } })).toMatchObject({
      isOwnerDecision: true,
    });
    expect(await app.prisma.auditLog.count({ where: { approvalId, flagged: true } })).toBe(1);
    await expect(ask(owner, { targetUserId: owner.user.id })).rejects.toMatchObject({
      code: 'SELF_TARGET_FORBIDDEN',
    });
    await expect(ask(f1, { targetUserId: f1.user.id })).rejects.toMatchObject({
      code: 'SELF_TARGET_FORBIDDEN',
    });
  });

  it('does not let the owner approve a gift to the owner', async () => {
    const { approvalId } = await ask(f1, { targetUserId: owner.user.id });
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).code).toBe(
      'SELF_TARGET_FORBIDDEN',
    );
  });

  it('executes once when two decisions arrive together', async () => {
    const { approvalId } = await ask(f1);
    const answers = await Promise.all(
      [1, 2, 3].map(() => owner.client.send(api.decideApproval, approve(approvalId))),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    expect(executed).toHaveLength(1);
  });

  it('keeps the request open after a crash and closes it after a refusal of the rules', async () => {
    const { approvalId } = await ask(f1);
    failure = new Error('connection lost');
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).status).toBe(500);
    failure = null;
    expect((await owner.client.call(api.getApproval, { params: { approvalId } })).status).toBe('PENDING');
    failure = new AppError('LAST_OWNER');
    const answer = await owner.client.call(api.decideApproval, approve(approvalId));
    expect(answer).toMatchObject({ status: 'FAILED', resultRef: 'LAST_OWNER' });
  });

  it('expires after 72 hours', async () => {
    const { approvalId } = await ask(f1);
    app.clock.advance(72 * HOUR);
    owner = { ...owner, ...(await app.make.signIn(owner.user, {}, true)) };
    f1 = { ...f1, ...(await app.make.signIn(f1.user, {}, true)) };
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).code).toBe('APPROVAL_CLOSED');
    const { items } = await owner.client.call(api.listApprovals, {
      query: { view: 'ALL', status: ['EXPIRED'] },
    });
    expect(items.map(({ id }) => id)).toContain(approvalId);
  });

  it('is cancelled only by the person who asked', async () => {
    const { approvalId } = await ask(f1);
    const params = { approvalId };
    expect((await owner.client.fail(api.cancelApproval, { params })).code).toBe('FORBIDDEN');
    expect((await f1.client.call(api.cancelApproval, { params })).status).toBe('CANCELLED');
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).code).toBe('APPROVAL_CLOSED');
  });

  it('needs a recent sign-in to decide', async () => {
    const { approvalId } = await ask(f1);
    app.clock.advance(6 * MINUTE);
    expect((await owner.client.fail(api.decideApproval, approve(approvalId))).code).toBe('REAUTH_REQUIRED');
  });

  it('cannot be changed in the database, and the audit chain shows every step', async () => {
    const { approvalId } = await ask(f1);
    const where = { id: approvalId };
    await expect(app.prisma.approval.update({ where, data: { payload: { coins: 1 } } })).rejects.toThrow(
      /immutable/,
    );
    const self = { status: 'APPROVED' as const, decidedById: f1.user.id, decidedAt: new Date() };
    await expect(app.prisma.approval.update({ where, data: self })).rejects.toThrow();
    await expect(app.prisma.auditLog.deleteMany({ where: { approvalId } })).rejects.toThrow(/append-only/);
    const report = await app.get(AuditChainService).verify();
    expect(report.checked).toBeGreaterThan(5);
    expect(report.breaks).toEqual([]);
  });
});
