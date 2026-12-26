import { routes } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp } from '../../../../test/harness';
import { DAY, addMs } from '../../../kernel/util/time';

const { admin, auth, users } = routes;
let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

const REASON = { reasonCode: 'OTHER', reasonText: 'Repeated spam in comments' } as const;

const auditOf = (action: string, entityId?: string) =>
  app.prisma.auditLog.findMany({ where: { action, ...(entityId ? { entityId } : {}) }, orderBy: { seq: 'asc' } });

describe('directory of accounts (ADM-004)', () => {
  it('is closed to viewers and to staff without users.read', async () => {
    const viewer = await app.make.signedIn();
    expect((await viewer.client.fail(admin.listUsers, { query: {} })).status).toBe(403);
    const content = await app.make.staff('content_manager');
    expect((await content.client.fail(admin.listUsers, { query: {} })).status).toBe(403);
    expect(
      (await content.client.fail(admin.getUser, { params: { userId: viewer.user.id } })).status,
    ).toBe(403);
  });

  it('masks the address for a moderator and shows it, audited, to support', async () => {
    const person = await app.make.signedIn({ email: 'aigerim.mask@example.test', displayName: 'Aigerim Mask' });
    const moderator = await app.make.staff('moderator');
    const masked = await moderator.client.call(admin.listUsers, { query: { q: 'Aigerim Mask' } });
    expect(masked.items).toEqual([
      expect.objectContaining({
        id: person.user.id,
        displayName: 'Aigerim Mask',
        email: 'a***@example.test',
        isEmailMasked: true,
        coinBalance: null,
        status: 'ACTIVE',
      }),
    ]);
    // A masked reader cannot spell an address out letter by letter, but finds the whole one.
    expect((await moderator.client.call(admin.listUsers, { query: { q: 'aigerim.ma' } })).items).toEqual([]);
    expect(
      (await moderator.client.call(admin.listUsers, { query: { q: 'aigerim.mask@example.test' } })).items,
    ).toHaveLength(1);
    expect(await auditOf('users.pii.view')).toEqual([]);

    const support = await app.make.staff('support_agent');
    const open = await support.client.call(admin.listUsers, { query: { q: 'aigerim.ma' } });
    expect(open.items[0]).toMatchObject({ email: 'aigerim.mask@example.test', isEmailMasked: false, coinBalance: 0 });
    const detail = await support.client.call(admin.getUser, { params: { userId: person.user.id } });
    expect(detail.email).toBe('aigerim.mask@example.test');
    const views = await auditOf('users.pii.view');
    expect(views.map((row) => [row.actorUserId, row.entityId])).toEqual([
      [support.user.id, null],
      [support.user.id, person.user.id],
    ]);
  });

  it('filters by state, test flag and role and pages with a cursor', async () => {
    const owner = await app.make.staff('owner');
    const marker = `Filter${randomUUID().slice(0, 6)}`;
    const made = [];
    for (let i = 0; i < 3; i++) {
      app.clock.advance(1000);
      made.push(await app.make.user({ displayName: `${marker} ${i}` }));
    }
    await app.prisma.user.update({ where: { id: made[0]!.id }, data: { isTestAccount: true } });
    const first = await owner.client.call(admin.listUsers, { query: { q: marker, limit: 2 } });
    expect(first.items.map(({ id }) => id)).toEqual([made[2]!.id, made[1]!.id]);
    expect(first.nextCursor).not.toBeNull();
    const second = await owner.client.call(admin.listUsers, {
      query: { q: marker, limit: 2, cursor: first.nextCursor! },
    });
    expect(second).toMatchObject({ items: [{ id: made[0]!.id, isTestAccount: true }], nextCursor: null });
    expect(
      (await owner.client.call(admin.listUsers, { query: { q: marker, isTestAccount: true } })).items,
    ).toHaveLength(1);
    expect(
      (await owner.client.call(admin.listUsers, { query: { q: marker, status: ['SUSPENDED'] } })).items,
    ).toHaveLength(0);
    const staff = await owner.client.call(admin.listUsers, { query: { roleKey: 'owner' } });
    expect(staff.items.map(({ id }) => id)).toContain(owner.user.id);
    expect(staff.items.every(({ roles }) => roles.includes('owner'))).toBe(true);
  });
});

describe('profile of one account', () => {
  it('counts what the tables hold', async () => {
    const person = await app.make.signedIn({ displayName: 'Counted Person', countryCode: 'KG' });
    await app.make.signIn(person.user);
    const now = app.clock.now();
    await app.prisma.supportTicket.create({
      data: {
        reference: `T-${randomUUID().slice(0, 8)}`,
        userId: person.user.id,
        category: 'ACCOUNT',
        subject: 'Cannot sign in',
        body: 'Please help',
      },
    });
    await app.prisma.supportTicket.create({
      data: {
        reference: `T-${randomUUID().slice(0, 8)}`,
        userId: person.user.id,
        category: 'ACCOUNT',
        subject: 'Old one',
        body: 'Solved',
        status: 'CLOSED',
        closedAt: now,
      },
    });
    await app.prisma.riskFlag.create({
      data: { userId: person.user.id, kind: 'MULTI_ACCOUNT', signals: { test: true } },
    });
    const support = await app.make.staff('support_agent');
    const detail = await support.client.call(admin.getUser, { params: { userId: person.user.id } });
    expect(detail).toMatchObject({
      id: person.user.id,
      displayName: 'Counted Person',
      countryCode: 'KG',
      status: 'ACTIVE',
      roles: [],
      isPremium: false,
      premium: { isActive: false, state: null, accessUntil: null },
      // No coin yet, so no row in coin_wallets: no made-up wallet state, only the true balance of 0.
      wallet: null,
      coinBalance: 0,
      suspension: null,
      ageBand: 'ADULT',
      counts: {
        activeSessions: 2,
        unlocks: 0,
        reportsAgainst: 0,
        activeStrikes: 0,
        openTickets: 1,
        openRiskFlags: 1,
      },
    });
    expect(detail.legalAcceptances.length).toBeGreaterThan(0);
    const moderator = await app.make.staff('moderator');
    expect(
      await moderator.client.call(admin.getUser, { params: { userId: person.user.id } }),
    ).toMatchObject({ wallet: null, coinBalance: null, isEmailMasked: true });
    expect(
      (await moderator.client.fail(admin.getUser, { params: { userId: randomUUID() } })).status,
    ).toBe(404);
  });

  it('lists sessions, open first, and the devices with the other accounts on them', async () => {
    const person = await app.make.signedIn();
    const other = await app.make.user();
    const ended = await app.make.signIn(person.user);
    await app.prisma.session.update({
      where: { id: person.sessionId },
      data: { revokedAt: app.clock.now(), revokeReason: 'LOGOUT' },
    });
    const device = await app.prisma.device.create({
      data: {
        installIdHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
        platform: 'ANDROID',
        model: 'Pixel 7',
        riskScore: 40,
        rewardsBlockedUntil: addMs(app.clock.now(), DAY),
      },
    });
    for (const userId of [person.user.id, other.id]) {
      await app.prisma.deviceAccountLink.create({ data: { deviceId: device.id, userId } });
    }
    const moderator = await app.make.staff('moderator');
    const list = await moderator.client.call(admin.listUserSessions, { params: { userId: person.user.id } });
    expect(list.items).toHaveLength(2);
    expect(list.items[0]).toMatchObject({ id: ended.sessionId, revokedAt: null });
    expect(list.items[1]!.revokedAt).not.toBeNull();
    expect(list.devices).toEqual([
      expect.objectContaining({ id: device.id, model: 'Pixel 7', riskScore: 40, otherAccounts: 1 }),
    ]);
    expect(list.devices[0]!.rewardsBlockedUntil).not.toBeNull();
  });
});

describe('suspend and restore', () => {
  it('suspends with a reason, ends every session in the same step and restores', async () => {
    const person = await app.make.signedIn();
    await app.make.signIn(person.user);
    const moderator = await app.make.staff('moderator');
    const state = await moderator.client.call(admin.suspendUser, {
      params: { userId: person.user.id },
      body: { duration: 'DAYS_7', userMessage: 'Your comments broke the rules.', ...REASON },
    });
    expect(state).toMatchObject({ id: person.user.id, status: 'SUSPENDED', isTestAccount: false });
    expect(new Date(state.suspendedUntil!).getTime()).toBe(addMs(app.clock.now(), 7 * DAY).getTime());
    expect(await app.prisma.session.count({ where: { userId: person.user.id, revokedAt: null } })).toBe(0);
    expect((await person.client.fail(users.getMe)).status).toBe(401);
    const [entry] = await auditOf('users.suspend', person.user.id);
    expect(entry).toMatchObject({
      actorUserId: moderator.user.id,
      reasonCode: 'OTHER',
      reasonText: REASON.reasonText,
      before: { status: 'ACTIVE' },
      after: expect.objectContaining({ status: 'SUSPENDED', duration: 'DAYS_7', endedSessions: 2 }),
    });
    const detail = await moderator.client.call(admin.getUser, { params: { userId: person.user.id } });
    expect(detail.suspension).toEqual({ until: state.suspendedUntil, reason: 'Your comments broke the rules.' });

    const again = await moderator.client.fail(admin.suspendUser, {
      params: { userId: person.user.id },
      body: { duration: 'INDEFINITE', userMessage: 'Once more for the test.', ...REASON },
    });
    expect(again.code).toBe('INVALID_STATE');

    const restored = await moderator.client.call(admin.restoreUser, {
      params: { userId: person.user.id },
      body: { reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'Appeal accepted after review' },
    });
    expect(restored).toMatchObject({ status: 'ACTIVE', suspendedUntil: null });
    expect(await auditOf('users.restore', person.user.id)).toHaveLength(1);
    expect(
      (
        await moderator.client.fail(admin.restoreUser, {
          params: { userId: person.user.id },
          body: { reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'Appeal accepted after review' },
        })
      ).code,
    ).toBe('INVALID_STATE');
  });

  it('ends a suspension for 7 days by itself when the period is over, audited by the system', async () => {
    const person = await app.make.signedIn();
    const forever = await app.make.signedIn();
    const moderator = await app.make.staff('moderator');
    await moderator.client.call(admin.suspendUser, {
      params: { userId: person.user.id },
      body: { duration: 'DAYS_7', userMessage: 'A week off.', ...REASON },
    });
    await moderator.client.call(admin.suspendUser, {
      params: { userId: forever.user.id },
      body: { duration: 'INDEFINITE', userMessage: 'Until an appeal.', ...REASON },
    });
    const statusOf = async (id: string) =>
      app.prisma.user.findUniqueOrThrow({ where: { id }, select: { status: true, suspendedUntil: true } });

    // Not yet: one minute before the end nothing changes.
    app.clock.advance(7 * DAY - 60_000);
    expect((await app.jobs.runCron('users.lift-suspensions')).failed).toEqual([]);
    expect((await statusOf(person.user.id)).status).toBe('SUSPENDED');

    app.clock.advance(60_000);
    expect((await app.jobs.runCron('users.lift-suspensions')).failed).toEqual([]);
    expect(await statusOf(person.user.id)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    expect((await statusOf(forever.user.id)).status).toBe('SUSPENDED');
    const [entry, ...more] = await auditOf('users.suspension.expire', person.user.id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      actorUserId: null,
      actorType: 'SYSTEM',
      before: expect.objectContaining({ status: 'SUSPENDED', userMessage: 'A week off.' }),
      after: { status: 'ACTIVE' },
    });
    expect(await auditOf('users.suspension.expire', forever.user.id)).toEqual([]);
    // The person signs in again; a second run finds nothing to do.
    const back = await app.make.signIn(await app.prisma.user.findUniqueOrThrow({ where: { id: person.user.id } }));
    expect(await back.client.call(users.getMe)).toMatchObject({ id: person.user.id, status: 'ACTIVE' });
    await app.jobs.runCron('users.lift-suspensions');
    expect(await auditOf('users.suspension.expire', person.user.id)).toHaveLength(1);
  });

  it('refuses the own account, staff without roles.manage, an owner for non-owners and support', async () => {
    const moderator = await app.make.staff('moderator');
    const body = { duration: 'INDEFINITE', userMessage: 'Suspended for the test.', ...REASON } as const;
    expect(
      (await moderator.client.fail(admin.suspendUser, { params: { userId: moderator.user.id }, body })).code,
    ).toBe('SELF_TARGET_FORBIDDEN');
    const agent = await app.make.staff('support_agent');
    expect(
      (await moderator.client.fail(admin.suspendUser, { params: { userId: agent.user.id }, body })).code,
    ).toBe('FORBIDDEN');
    const owner = await app.make.staff('owner');
    expect(
      (await moderator.client.fail(admin.suspendUser, { params: { userId: owner.user.id }, body })).code,
    ).toBe('OWNER_PROTECTED');
    const viewer = await app.make.user();
    expect(
      (await agent.client.fail(admin.suspendUser, { params: { userId: viewer.id }, body })).status,
    ).toBe(403);
    // The owner may suspend staff; the refused attempts left no change and were recorded as refused or not at all.
    expect(
      (await owner.client.call(admin.suspendUser, { params: { userId: agent.user.id }, body })).status,
    ).toBe('SUSPENDED');
    expect(await app.prisma.user.findUniqueOrThrow({ where: { id: owner.user.id } })).toMatchObject({
      status: 'ACTIVE',
    });
  });
});

describe('reset link and test flag', () => {
  it('mails a reset link to the address of the account; staff never see it', async () => {
    const person = await app.make.user({ email: 'reset.me@example.test' });
    const support = await app.make.staff('support_agent');
    const sent = await support.client.call(admin.sendPasswordReset, { params: { userId: person.id } });
    expect(sent).toBeUndefined();
    expect((await app.mail('reset.me@example.test'))?.token).toBeTruthy();
    expect(await auditOf('users.password-reset.send', person.id)).toHaveLength(1);
    const moderator = await app.make.staff('moderator');
    expect(
      (await moderator.client.fail(admin.sendPasswordReset, { params: { userId: person.id } })).status,
    ).toBe(403);
  });

  it('marks a test account for good, with the reason in the audit log', async () => {
    const person = await app.make.user();
    const owner = await app.make.staff('owner');
    const body = { confirmIrreversible: true, reasonCode: 'TEST', reasonText: 'Account of the QA team' } as const;
    const state = await owner.client.call(admin.markTestAccount, { params: { userId: person.id }, body });
    expect(state).toMatchObject({ id: person.id, isTestAccount: true, status: 'ACTIVE' });
    const [entry] = await auditOf('users.test-account', person.id);
    expect(entry).toMatchObject({ reasonCode: 'TEST', reasonText: 'Account of the QA team', after: { isTest: true } });
    expect(
      (await owner.client.fail(admin.markTestAccount, { params: { userId: person.id }, body })).code,
    ).toBe('INVALID_STATE');
    const support = await app.make.staff('support_agent');
    expect(
      (await support.client.fail(admin.markTestAccount, { params: { userId: (await app.make.user()).id }, body }))
        .status,
    ).toBe(403);
  });
});

describe('guests (ADM-005)', () => {
  it('shows a guest session without personal data and erases it on request', async () => {
    const guest = app.client();
    guest.guestToken = (await guest.call(auth.createGuestSession, { body: {} })).token;
    const row = await app.prisma.guestSession.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    const moderator = await app.make.staff('moderator');
    expect(await moderator.client.call(admin.getGuestSession, { params: { guestSessionId: row.id } })).toMatchObject({
      id: row.id,
      status: 'ACTIVE',
      episodesInProgress: 0,
      mergedIntoUserId: null,
    });
    expect(
      (
        await moderator.client.fail(admin.eraseGuestSession, {
          params: { guestSessionId: row.id },
          body: { reasonCode: 'LEGAL', reasonText: 'The person asked by mail' },
        })
      ).status,
    ).toBe(403);
    const support = await app.make.staff('support_agent');
    await support.client.call(admin.eraseGuestSession, {
      params: { guestSessionId: row.id },
      body: { reasonCode: 'LEGAL', reasonText: 'The person asked by mail' },
    });
    expect(await app.prisma.guestSession.findUnique({ where: { id: row.id } })).toBeNull();
    expect(await auditOf('users.guest.erase', row.id)).toHaveLength(1);
    expect(
      (await support.client.fail(admin.getGuestSession, { params: { guestSessionId: row.id } })).status,
    ).toBe(404);
  });
});
