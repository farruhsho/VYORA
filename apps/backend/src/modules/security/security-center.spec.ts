import { routes } from '@platform/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../test/harness';
import { DAY, HOUR, addMs } from '../../kernel/util/time';

const { security } = routes;
const NOTE = 'Checked with the provider, the cause is fixed now';

let app: TestApp;
let analyst: SignedIn;
let tech: SignedIn;

beforeAll(async () => {
  app = await TestApp.start();
  analyst = await app.make.staff('security_analyst');
  tech = await app.make.staff('tech_admin');
});
afterAll(() => app.close());

const hash = () => randomBytes(32).toString('hex');

async function event(type: string, severity: string, ageMs: number, over: Record<string, unknown> = {}) {
  return app.prisma.securityEvent.create({
    data: {
      type: type as never,
      severity: severity as never,
      occurredAt: addMs(app.clock.now(), -ageMs),
      ...over,
    },
  });
}

async function device(over: { riskScore?: number } = {}) {
  return app.prisma.device.create({
    data: { installIdHash: hash(), platform: 'ANDROID', riskScore: over.riskScore ?? 40 },
  });
}

describe('[A45] who may open the security center', () => {
  it('refuses a viewer, support and finance the overview; the analyst reads it', async () => {
    const viewer = await app.make.signedIn();
    const support = await app.make.staff('support_agent');
    const finance = await app.make.staff('finance');
    for (const person of [viewer, support, finance]) {
      expect((await person.client.fail(security.getOverview)).status).toBe(403);
      expect((await person.client.fail(security.listEvents, { query: {} })).status).toBe(403);
    }
    await analyst.client.call(security.getOverview);
  });

  it('lets only a person with platform.infra.manage replay or discard', async () => {
    const row = await app.prisma.deadLetterJob.create({
      data: { queue: 'mail.send', bossJobId: randomUUID(), payload: { emailId: randomUUID() }, attempts: 5 },
    });
    const refusal = await analyst.client.fail(security.discardDeadLetter, {
      params: { deadLetterId: row.id },
      body: { note: NOTE },
    });
    expect(refusal.status).toBe(403);
    expect(await app.prisma.deadLetterJob.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'OPEN',
    });
  });
});

describe('[A45] overview', () => {
  it('counts events by type over 24 hours and 7 days, and the numbers that need attention', async () => {
    const before = await analyst.client.call(security.getOverview);
    for (let i = 0; i < 3; i++) await event('BOT_SUSPECTED', 'WARNING', i * HOUR);
    await event('BOT_SUSPECTED', 'WARNING', 2 * DAY);
    await event('BOT_SUSPECTED', 'WARNING', 6 * DAY);
    await event('BOT_SUSPECTED', 'WARNING', 8 * DAY);
    const critical = await event('REFRESH_TOKEN_REUSED', 'CRITICAL', 5 * 60_000);

    const lockedUser = await app.make.user();
    await app.prisma.user.update({
      where: { id: lockedUser.id },
      data: { loginLockedUntil: addMs(app.clock.now(), 10 * 60_000) },
    });
    const oldLock = await app.make.user();
    await app.prisma.user.update({
      where: { id: oldLock.id },
      data: { loginLockedUntil: addMs(app.clock.now(), -60_000) },
    });
    const newcomer = await app.make.staff('moderator');
    const flagged = await device();
    await app.prisma.riskFlag.create({
      data: { kind: 'BOT_ACTIVITY', deviceId: flagged.id, signals: { rule: 'test.rule' } },
    });
    await app.prisma.riskFlag.create({
      data: { kind: 'BOT_ACTIVITY', deviceId: flagged.id, status: 'CLEARED', signals: { rule: 'test.rule' } },
    });
    await app.prisma.deadLetterJob.create({
      data: { queue: 'search.reindex', bossJobId: randomUUID(), payload: { seriesId: randomUUID() }, attempts: 5 },
    });

    const after = await analyst.client.call(security.getOverview);
    expect(after.eventCounts).toContainEqual({
      type: 'BOT_SUSPECTED',
      severity: 'WARNING',
      last24Hours: 3,
      last7Days: 5,
    });
    expect(after.lockedSignIns).toBe(before.lockedSignIns + 1);
    expect(after.staffWithoutMfa).toBe(before.staffWithoutMfa + 1);
    expect(after.openRiskFlags).toBe(before.openRiskFlags + 1);
    expect(after.openDeadLetters).toBe(before.openDeadLetters + 1);
    expect(after.latestCriticalEvents[0]).toMatchObject({ id: critical.id, severity: 'CRITICAL' });
    // Tests run without a scanner: it says so instead of OK.
    expect(after.uploadScanner.status).toBe('AWAITING_CONFIGURATION');

    await app.prisma.user.update({
      where: { id: newcomer.user.id },
      data: { mfaEnabled: true, mfaEnrolledAt: app.clock.now(), mfaSecretCiphertext: Buffer.from('sealed') },
    });
    expect((await analyst.client.call(security.getOverview)).staffWithoutMfa).toBe(before.staffWithoutMfa);
  });
});

describe('[A45] security events', () => {
  it('pages newest first, filters by type, and never shows an address hash or a private signal', async () => {
    const ipHash = hash();
    const person = await app.make.user();
    const rows = [];
    for (let i = 0; i < 3; i++) {
      rows.push(
        await event('CSRF_REJECTED', 'WARNING', (i + 1) * 60_000, {
          ipHash,
          userId: person.id,
          accountKeyHash: hash(),
          signals: { rule: 'csrf.origin', email: 'someone@example.test', count: i },
        }),
      );
    }
    const first = await analyst.client.call(security.listEvents, {
      query: { type: ['CSRF_REJECTED'], userId: person.id, limit: 2 },
    });
    expect(first.items.map((item) => item.id)).toEqual([rows[0]!.id, rows[1]!.id]);
    const second = await analyst.client.call(security.listEvents, {
      query: { type: ['CSRF_REJECTED'], userId: person.id, limit: 2, cursor: first.nextCursor! },
    });
    expect(second.items.map((item) => item.id)).toEqual([rows[2]!.id]);
    expect(second.nextCursor).toBeNull();

    const item = first.items[0]!;
    expect(item.networkRef).toMatch(/^N-[0-9a-f]{8}$/);
    expect(first.items[1]!.networkRef).toBe(item.networkRef);
    expect(item.signals).toEqual({ rule: 'csrf.origin', count: 0 });
    expect(item.user?.id).toBe(person.id);
    const raw = JSON.stringify(first);
    expect(raw).not.toContain(ipHash);
    expect(raw).not.toContain('someone@example.test');
    expect(raw).not.toContain(rows[0]!.accountKeyHash!);
  });
});

describe('[A45] risk flags', () => {
  it('shows finance only the flags about payments', async () => {
    const someone = await app.make.user();
    const payment = await app.prisma.riskFlag.create({
      data: { kind: 'CHARGEBACK', userId: someone.id, signals: { rule: 'pay' } },
    });
    const fraud = await app.prisma.riskFlag.create({
      data: { kind: 'AD_FRAUD', userId: someone.id, signals: { rule: 'ads' } },
    });
    const finance = await app.make.staff('finance');
    const seen = await finance.client.call(security.listRiskFlags, { query: { limit: 100 } });
    expect(seen.items.map((item) => item.id)).toContain(payment.id);
    expect(seen.items.map((item) => item.id)).not.toContain(fraud.id);
    expect((await finance.client.fail(security.getRiskFlag, { params: { flagId: fraud.id } })).status).toBe(404);
  });

  it('holds the rewards of the device for at most 30 days, leaving its score, and audits it', async () => {
    const owner = await app.make.user();
    const phone = await device({ riskScore: 40 });
    const flag = await app.prisma.riskFlag.create({
      data: {
        kind: 'AD_FRAUD',
        userId: owner.id,
        deviceId: phone.id,
        score: 95,
        signals: { rule: 'risk.reward_block', deviceScore: 40, manyAccounts: 30, datacenterIp: 20, capStreak: 0 },
      },
    });
    const detail = await analyst.client.call(security.getRiskFlag, { params: { flagId: flag.id } });
    expect(detail.signals.slice(0, 5)).toEqual([
      { code: 'rule', points: null, detail: 'risk.reward_block' },
      { code: 'deviceScore', points: 40, detail: null },
      { code: 'manyAccounts', points: 30, detail: null },
      { code: 'datacenterIp', points: 20, detail: null },
      { code: 'capStreak', points: 0, detail: null },
    ]);
    expect(detail.device).toMatchObject({ id: phone.id, riskScore: 40, rewardsBlockedUntil: null });
    expect(detail.reversibleRewardCoins).toBe(0);

    const tooFar = await analyst.client.fail(security.setRewardHold, {
      params: { flagId: flag.id },
      body: { until: addMs(app.clock.now(), 31 * DAY).toISOString(), reason: 'Many accounts on one phone' },
    });
    expect(tooFar.code).toBe('VALIDATION_FAILED');

    // A clock a little ahead of the server asks for slightly more than 30 days: the hold is cut to 30, not refused.
    const full = await analyst.client.call(security.setRewardHold, {
      params: { flagId: flag.id },
      body: { until: addMs(app.clock.now(), 30 * DAY + 20_000).toISOString(), reason: 'Many accounts on one phone' },
    });
    expect(Date.parse(full.device?.rewardsBlockedUntil ?? '')).toBeLessThanOrEqual(
      addMs(app.clock.now(), 30 * DAY).getTime(),
    );

    const until = addMs(app.clock.now(), 7 * DAY).toISOString();
    const held = await analyst.client.call(security.setRewardHold, {
      params: { flagId: flag.id },
      body: { until, reason: 'Many accounts on one phone' },
    });
    expect(held.device?.rewardsBlockedUntil).toBe(until);
    expect(held.timeline.map((step) => step.text)).toContain(`HOLD_SET:${until}`);
    expect(await app.prisma.device.findUniqueOrThrow({ where: { id: phone.id } })).toMatchObject({
      riskScore: 40,
      rewardsBlockedUntil: new Date(until),
    });
    const record = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'security.risk_flag.reward_hold', entityId: flag.id },
    });
    expect(record).toMatchObject({ actorUserId: analyst.user.id, reasonText: 'Many accounts on one phone' });

    await analyst.client.call(security.setRewardHold, {
      params: { flagId: flag.id },
      body: { until: null, reason: 'The person proved the phones are family phones' },
    });
    expect((await app.prisma.device.findUniqueOrThrow({ where: { id: phone.id } })).rewardsBlockedUntil).toBeNull();
  });

  it('decides an open flag once with a reason, refuses a reversal of rewards and the own account', async () => {
    const flag = await app.prisma.riskFlag.create({
      data: { kind: 'MULTI_ACCOUNT', userId: (await app.make.user()).id, signals: { rule: 'test' } },
    });
    const reversal = await analyst.client.fail(security.decideRiskFlag, {
      params: { flagId: flag.id },
      body: { status: 'CONFIRMED', resolution: 'Same person behind five accounts', reverseRewards: true },
    });
    expect(reversal).toMatchObject({ status: 409, details: { currentState: 'REWARD_REVERSAL_NOT_AVAILABLE' } });

    const key = randomUUID();
    const body = { status: 'CONFIRMED' as const, resolution: 'Same person behind five accounts' };
    const decided = await analyst.client.call(security.decideRiskFlag, {
      params: { flagId: flag.id },
      body,
      idempotencyKey: key,
    });
    expect(decided).toMatchObject({
      flag: { status: 'CONFIRMED', resolution: body.resolution, resolvedBy: { id: analyst.user.id } },
      reversalApprovalId: null,
    });
    // The same request again (a lost answer) finds the flag closed and writes nothing new.
    const repeat = await analyst.client.fail(security.decideRiskFlag, {
      params: { flagId: flag.id },
      body,
      idempotencyKey: key,
    });
    expect(repeat).toMatchObject({ status: 409, details: { currentState: 'CONFIRMED' } });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'security.risk_flag.decide', entityId: flag.id } }),
    ).toBe(1);
    const other = await tech.client.fail(security.decideRiskFlag, {
      params: { flagId: flag.id },
      body: { status: 'CLEARED', resolution: 'Another opinion on this flag' },
    });
    expect(other).toMatchObject({ status: 409, details: { currentState: 'CONFIRMED' } });

    const own = await app.prisma.riskFlag.create({
      data: { kind: 'BOT_ACTIVITY', userId: analyst.user.id, signals: { rule: 'test' } },
    });
    const self = await analyst.client.fail(security.decideRiskFlag, {
      params: { flagId: own.id },
      body: { status: 'CLEARED', resolution: 'This is my own flag to clear' },
    });
    expect(self.code).toBe('SELF_TARGET_FORBIDDEN');
  });

  it('refuses a device-only flag on a device the staff member has used', async () => {
    const phone = await device();
    await app.prisma.deviceAccountLink.create({ data: { deviceId: phone.id, userId: analyst.user.id } });
    const flag = await app.prisma.riskFlag.create({
      data: { kind: 'AD_FRAUD', deviceId: phone.id, signals: { rule: 'ads.device_daily_cap' } },
    });
    const hold = await analyst.client.fail(security.setRewardHold, {
      params: { flagId: flag.id },
      body: { until: null, reason: 'Ending the hold on this phone' },
    });
    expect(hold.code).toBe('SELF_TARGET_FORBIDDEN');
    const decide = await analyst.client.fail(security.decideRiskFlag, {
      params: { flagId: flag.id },
      body: { status: 'CLEARED', resolution: 'Clearing the flag on this phone' },
    });
    expect(decide.code).toBe('SELF_TARGET_FORBIDDEN');
    expect((await app.prisma.riskFlag.findUniqueOrThrow({ where: { id: flag.id } })).status).toBe('OPEN');
  });
});

describe('[A45] webhooks', () => {
  async function stored(status: 'PROCESSED' | 'DEAD', ageMs: number) {
    const id = randomUUID();
    await app.prisma.webhookEvent.create({
      data: {
        id,
        source: 'ADMOB_SSV',
        providerEventId: `tx-${id}`,
        signatureValid: true,
        rawBody: 'secret-body=user@example.test',
        receivedAt: addMs(app.clock.now(), -ageMs),
        state: { create: { status, attempts: status === 'DEAD' ? 8 : 1, lastError: status === 'DEAD' ? 'boom' : null } },
      },
    });
    return id;
  }

  it('counts callbacks per source and never answers with the body', async () => {
    const processed = await stored('PROCESSED', HOUR);
    const dead = await stored('DEAD', 2 * HOUR);
    await stored('PROCESSED', 3 * DAY);
    await event('WEBHOOK_REJECTED', 'WARNING', HOUR, { signals: { source: 'ADMOB_SSV', providerKey: null } });
    // A refused ad proof names the network, not the source (rewarded-unlocks): it counts against the AdMob callback.
    await event('WEBHOOK_REJECTED', 'WARNING', HOUR, {
      signals: { rule: 'ads.proof', reason: 'OTHER_USER', network: 'ADMOB', providerEventId: 'tx-1' },
    });
    // An event naming no known source stays out of the provider lines instead of breaking the answer.
    await event('WEBHOOK_REJECTED', 'WARNING', HOUR, { signals: { rule: 'something.else' } });

    const { items } = await analyst.client.call(security.listWebhookSources);
    expect(items.some((item) => (item.source as string) === 'null')).toBe(false);
    expect(items.find((item) => item.source === 'ADMOB_SSV' && item.providerKey === null)).toMatchObject({
      last24Hours: { received: 2, signatureFailures: 2, duplicatesIgnored: null, failed: 0 },
      dead: 1,
    });
    expect(items.some((item) => item.source === 'STRIPE')).toBe(true);

    const page = await analyst.client.call(security.listWebhookEvents, { query: { source: ['ADMOB_SSV'] } });
    expect(page.items.map((item) => item.id)).toEqual(expect.arrayContaining([processed, dead]));
    expect(JSON.stringify(page)).not.toContain('secret-body');
  });

  it('replays a dead callback once, audited, and refuses a processed one', async () => {
    const processed = await stored('PROCESSED', HOUR);
    const dead = await stored('DEAD', HOUR);
    const refused = await tech.client.fail(security.replayWebhookEvent, { params: { eventId: processed } });
    expect(refused).toMatchObject({ status: 409, details: { currentState: 'PROCESSED' } });
    expect((await analyst.client.fail(security.replayWebhookEvent, { params: { eventId: dead } })).status).toBe(403);

    const replayed = await tech.client.call(security.replayWebhookEvent, { params: { eventId: dead } });
    expect(replayed).toMatchObject({ id: dead, status: 'RECEIVED' });
    expect(
      await app.prisma.auditLog.findFirst({ where: { action: 'security.webhook.replay', entityId: dead } }),
    ).toMatchObject({ actorUserId: tech.user.id, before: { status: 'DEAD', attempts: 8 } });
    const again = await tech.client.fail(security.replayWebhookEvent, { params: { eventId: dead } });
    expect(again.details).toEqual({ currentState: 'RECEIVED' });
  });
});

describe('[A46] system health and dead letters', () => {
  it('reports the database and leaves what nothing measures as unknown', async () => {
    const report = await analyst.client.call(security.getSystemHealth, { query: {} });
    const of = (name: string) => report.components.find((item) => item.component === name);
    expect(of('DATABASE')?.status).toBe('OK');
    expect(of('EMAIL')).toMatchObject({ status: 'UNKNOWN', detail: 'NOT_MEASURED' });
    expect(report.api.p95Ms).toBeNull();
    expect(report.database.connectionsLimit).toEqual(expect.any(Number));

    const { queues } = await analyst.client.call(security.getQueues);
    expect(queues.find((queue) => queue.name === 'ai.dispatch')?.group).toBe('AI');
    expect(queues.find((queue) => queue.name === 'webhooks.process')?.group).toBe('VIEWER');
  });

  it('replays a mail job, refuses a paid AI job, and discards with a note', async () => {
    const mail = await app.prisma.deadLetterJob.create({
      data: { queue: 'mail.send', bossJobId: randomUUID(), payload: { emailId: randomUUID() }, attempts: 5 },
    });
    const paid = await app.prisma.deadLetterJob.create({
      data: { queue: 'ai.dispatch', bossJobId: randomUUID(), payload: { generationJobId: randomUUID() }, attempts: 3 },
    });
    const open = await analyst.client.call(security.listDeadLetters, { query: { limit: 100 } });
    expect(open.items.map((item) => item.id)).toEqual(expect.arrayContaining([mail.id, paid.id]));

    const replayed = await tech.client.call(security.replayDeadLetter, {
      params: { deadLetterId: mail.id },
      body: { note: NOTE },
    });
    expect(replayed).toMatchObject({ status: 'REPLAYED', resolvedBy: { id: tech.user.id }, resolutionNote: NOTE });
    const job = await app.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pgboss.job WHERE id::text = ${replayed.replayedJobId}`;
    expect(job[0]?.n).toBe(1);

    const refused = await tech.client.fail(security.replayDeadLetter, {
      params: { deadLetterId: paid.id },
      body: { note: NOTE },
    });
    expect(refused).toMatchObject({ status: 409, details: { currentState: 'PAID_AI_JOB' } });

    const discarded = await tech.client.call(security.discardDeadLetter, {
      params: { deadLetterId: paid.id },
      body: { note: NOTE },
    });
    expect(discarded.status).toBe('DISCARDED');
    const actions = await app.prisma.auditLog.findMany({
      where: { entityType: 'dead_letter_job', entityId: { in: [mail.id, paid.id] } },
      select: { action: true },
    });
    expect(actions.map((row) => row.action).sort()).toEqual([
      'system.dead_letter.discard',
      'system.dead_letter.replay',
    ]);
  });
});
