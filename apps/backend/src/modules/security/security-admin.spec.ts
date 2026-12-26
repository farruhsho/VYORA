import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';

const { security } = routes;
const REASON = 'Lost the phone, identity checked by video call';

let app: TestApp;
let boss: SignedIn;

beforeAll(async () => {
  app = await TestApp.start();
  boss = await app.make.staff('owner');
});
afterAll(() => app.close());

const openSessions = (userId: string) => app.prisma.session.count({ where: { userId, revokedAt: null } });
const withMfa = (userId: string) =>
  app.prisma.user.update({
    where: { id: userId },
    data: { mfaEnabled: true, mfaEnrolledAt: app.clock.now(), mfaSecretCiphertext: Buffer.from('sealed') },
  });

describe('[A45] reset of the second factor', () => {
  it('gives an owner a one-time code for a staff member, ends every session and tells the owners', async () => {
    const finance = await app.make.staff('finance');
    await app.make.signIn(finance.user);
    await withMfa(finance.user.id);
    const alerts = () =>
      app.prisma.emailOutbox.count({ where: { templateKey: 'owner.security-alert' } });
    const before = await alerts();

    const reset = await boss.client.call(security.resetMfa, {
      params: { userId: finance.user.id },
      body: { reasonCode: 'OTHER', reasonText: REASON },
    });
    expect(reset.revokedCount).toBe(2);
    expect(reset.oneTimeCode).toEqual(expect.any(String));
    expect(await openSessions(finance.user.id)).toBe(0);
    // Two steps stay on, with only the new recovery code.
    const user = await app.prisma.user.findUniqueOrThrow({ where: { id: finance.user.id } });
    expect(user).toMatchObject({ mfaEnabled: true, mfaEnrolledAt: null, mfaSecretCiphertext: null });
    expect(await app.prisma.mfaRecoveryCode.count({ where: { userId: finance.user.id } })).toBe(1);
    expect(await alerts()).toBeGreaterThan(before);
    expect(
      await app.prisma.auditLog.findFirstOrThrow({ where: { action: 'security.mfa.reset', entityId: finance.user.id } }),
    ).toMatchObject({ actorUserId: boss.user.id, reasonCode: 'OTHER', reasonText: REASON });
    expect(
      await app.prisma.emailOutbox.count({ where: { userId: finance.user.id, templateKey: 'auth.mfa-changed' } }),
    ).toBe(1);
  });

  it('turns it off for a viewer, without a code', async () => {
    const viewer = await app.make.signedIn();
    await withMfa(viewer.user.id);
    const tech = await app.make.staff('tech_admin');
    const reset = await tech.client.call(security.resetMfa, {
      params: { userId: viewer.user.id },
      body: { reasonCode: 'OTHER', reasonText: REASON },
    });
    expect(reset).toEqual({ revokedCount: 1, oneTimeCode: null });
    expect(await app.prisma.user.findUniqueOrThrow({ where: { id: viewer.user.id } })).toMatchObject({
      mfaEnabled: false,
    });
  });

  it('refuses the own account, an account without it, a staff member for a non-owner, and an owner', async () => {
    const tech = await app.make.staff('tech_admin');
    const moderator = await app.make.staff('moderator');
    await withMfa(moderator.user.id);
    const viewer = await app.make.signedIn();
    const body = { reasonCode: 'OTHER' as const, reasonText: REASON };
    expect(await boss.client.fail(security.resetMfa, { params: { userId: boss.user.id }, body })).toMatchObject({
      code: 'SELF_TARGET_FORBIDDEN',
    });
    expect(await boss.client.fail(security.resetMfa, { params: { userId: viewer.user.id }, body })).toMatchObject({
      code: 'MFA_NOT_ENABLED',
    });
    expect(
      await tech.client.fail(security.resetMfa, { params: { userId: moderator.user.id }, body }),
    ).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await withMfa(boss.user.id);
    expect(await tech.client.fail(security.resetMfa, { params: { userId: boss.user.id }, body })).toMatchObject({
      code: 'OWNER_PROTECTED',
    });
    // Nothing changed.
    expect(await openSessions(moderator.user.id)).toBe(1);
    const support = await app.make.staff('support_agent');
    expect(
      await support.client.fail(security.resetMfa, { params: { userId: viewer.user.id }, body }),
    ).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});

describe('[A45] the end of staff sessions', () => {
  it('ends every session of a staff member, audited with the reason', async () => {
    const moderator = await app.make.staff('moderator');
    await app.make.signIn(moderator.user);
    const tech = await app.make.staff('tech_admin');
    const result = await tech.client.call(security.revokeStaffSessions, {
      body: { scope: 'USER', userId: moderator.user.id, reason: REASON },
    });
    expect(result).toEqual({ revokedCount: 2 });
    expect(await openSessions(moderator.user.id)).toBe(0);
    expect(
      await app.prisma.session.count({ where: { userId: moderator.user.id, revokeReason: 'ADMIN' } }),
    ).toBe(2);
    expect(
      await app.prisma.auditLog.findFirstOrThrow({
        where: { action: 'security.staff_sessions.revoke', entityId: moderator.user.id },
      }),
    ).toMatchObject({ actorUserId: tech.user.id, reasonText: REASON });
  });

  it('ends chosen sessions and counts only those still open', async () => {
    const finance = await app.make.staff('finance');
    const second = await app.make.signIn(finance.user);
    const result = await boss.client.call(security.revokeStaffSessions, {
      body: { scope: 'SESSIONS', sessionIds: [second.sessionId], reason: REASON },
    });
    expect(result).toEqual({ revokedCount: 1 });
    expect(await openSessions(finance.user.id)).toBe(1);
    const again = await boss.client.call(security.revokeStaffSessions, {
      body: { scope: 'SESSIONS', sessionIds: [second.sessionId], reason: REASON },
    });
    expect(again).toEqual({ revokedCount: 0 });
  });

  it('refuses the own sessions, a viewer and, for a non-owner, an owner', async () => {
    const tech = await app.make.staff('tech_admin');
    const viewer = await app.make.signedIn();
    expect(
      await tech.client.fail(security.revokeStaffSessions, {
        body: { scope: 'SESSIONS', sessionIds: [tech.sessionId], reason: REASON },
      }),
    ).toMatchObject({ code: 'SELF_TARGET_FORBIDDEN' });
    expect(
      await tech.client.fail(security.revokeStaffSessions, {
        body: { scope: 'USER', userId: viewer.user.id, reason: REASON },
      }),
    ).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(
      await tech.client.fail(security.revokeStaffSessions, {
        body: { scope: 'USER', userId: boss.user.id, reason: REASON },
      }),
    ).toMatchObject({ code: 'OWNER_PROTECTED' });
    expect(await openSessions(boss.user.id)).toBeGreaterThan(0);
    const support = await app.make.staff('support_agent');
    expect(
      await support.client.fail(security.revokeStaffSessions, {
        body: { scope: 'USER', userId: tech.user.id, reason: REASON },
      }),
    ).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});
