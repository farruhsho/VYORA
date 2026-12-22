import { routes, type AdminStaffMember } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../../test/harness';
import { DAY, addMs } from '../../../kernel/util/time';
import { SessionsService } from '../../auth/sessions.service';

const { admin } = routes;
const REASON = 'Moves from support to moderation this week';

let app: TestApp;
let boss: SignedIn;

beforeAll(async () => {
  app = await TestApp.start();
  boss = await app.make.staff('owner');
});
afterAll(() => app.close());

const rolesOf = async (userId: string) =>
  (
    await app.prisma.userRoleAssignment.findMany({
      where: { userId, revokedAt: null },
      select: { role: { select: { key: true } } },
    })
  )
    .map(({ role }) => role.key)
    .sort();

const allStaff = async (client = boss.client, query: Record<string, unknown> = {}) => {
  const items: AdminStaffMember[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.call(admin.listStaff, { query: { limit: 2, ...query, ...(cursor ? { cursor } : {}) } });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
};

describe('[A04] the list of staff', () => {
  it('shows people with a staff role, their roles, second factor, last sign-in and open sessions', async () => {
    const finance = await app.make.staff('finance');
    const lastLoginAt = addMs(app.clock.now(), -2 * DAY);
    await app.prisma.user.update({ where: { id: finance.user.id }, data: { mfaEnabled: true, lastLoginAt } });
    // Two more sessions, one of them ended: two of three stay open.
    await app.make.signIn(finance.user);
    const ended = await app.make.signIn(finance.user);
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(SessionsService).revoke(tx, ended.sessionId, 'LOGOUT')),
    );
    const viewer = await app.make.signedIn();

    const staff = await allStaff();
    expect(staff.map(({ id }) => id)).toEqual(expect.arrayContaining([boss.user.id, finance.user.id]));
    expect(staff.map(({ id }) => id)).not.toContain(viewer.user.id);
    const row = staff.find(({ id }) => id === finance.user.id)!;
    expect(row).toMatchObject({
      email: finance.user.email,
      status: 'ACTIVE',
      mfaEnabled: true,
      lastLoginAt: lastLoginAt.toISOString(),
      activeSessions: 2,
      roles: [{ key: 'finance', name: 'Finance manager', grantedBy: null, expiresAt: null }],
    });
    // The same numbers as the tables.
    const open = await app.prisma.session.count({
      where: { userId: finance.user.id, revokedAt: null, absoluteExpiresAt: { gt: app.clock.now() } },
    });
    expect(row.activeSessions).toBe(open);
  });

  it('filters by role and by second factor, and pages without repeating anybody', async () => {
    const moderator = await app.make.staff('moderator');
    const byRole = await allStaff(boss.client, { roleKey: 'moderator' });
    expect(byRole.map(({ id }) => id)).toEqual([moderator.user.id]);
    const withoutMfa = await allStaff(boss.client, { mfaEnabled: false });
    expect(withoutMfa.every((row) => !row.mfaEnabled)).toBe(true);
    expect(withoutMfa.map(({ id }) => id)).toContain(moderator.user.id);
    const all = await allStaff();
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    const expected = await app.prisma.user.count({
      where: { roleAssignments: { some: { revokedAt: null } } },
    });
    expect(all).toHaveLength(expected);
  });

  it('is closed to staff without roles.manage', async () => {
    const tech = await app.make.staff('tech_admin');
    expect(await tech.client.fail(admin.listStaff, { query: {} })).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(await tech.client.fail(admin.listRoles)).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});

describe('[A04] the matrix of roles', () => {
  it('lists every role with its permissions and the members counted in the tables', async () => {
    const matrix = await boss.client.call(admin.listRoles);
    const owner = matrix.roles.find((role) => role.key === 'owner')!;
    expect(owner.isSystem).toBe(true);
    expect(owner.permissions).toContain('roles.manage');
    const support = matrix.roles.find((role) => role.key === 'support_agent')!;
    expect(support.permissions).toEqual(
      ['access.unlock.grant', 'finance.user_billing.read', 'users.read', 'users.support.manage'].sort(),
    );
    for (const role of matrix.roles) {
      const members = await app.prisma.userRoleAssignment.count({ where: { roleId: role.id, revokedAt: null } });
      expect([role.key, role.memberCount]).toEqual([role.key, members]);
    }
    expect(matrix.permissions.find((item) => item.key === 'roles.manage')).toMatchObject({
      ownerOnly: true,
      needsSecondApprover: true,
      isSensitive: true,
    });
  });
});

describe('[A04] the change of roles', () => {
  it('replaces the roles of a person in one step, with the reason in the audit log and the owners told', async () => {
    const person = await app.make.signedIn();
    const expiresAt = addMs(app.clock.now(), 30 * DAY).toISOString();
    const alertsBefore = await app.prisma.emailOutbox.count({ where: { templateKey: 'owner.security-alert' } });
    const first = await boss.client.call(admin.setUserRoles, {
      params: { userId: person.user.id },
      body: { roles: [{ key: 'support_agent', expiresAt }, { key: 'moderator' }], reasonText: REASON },
    });
    expect(first.outcome).toBe('EXECUTED');
    if (first.outcome !== 'EXECUTED') return;
    expect(first.result.roles.map(({ key, expiresAt: end, grantedBy }) => [key, end, grantedBy?.id])).toEqual(
      expect.arrayContaining([
        ['support_agent', expiresAt, boss.user.id],
        ['moderator', null, boss.user.id],
      ]),
    );
    expect(await rolesOf(person.user.id)).toEqual(['moderator', 'support_agent']);
    const assignment = await app.prisma.userRoleAssignment.findFirstOrThrow({
      where: { userId: person.user.id, revokedAt: null, role: { key: 'support_agent' } },
    });
    expect(assignment.reason).toBe(REASON);

    const second = await boss.client.call(admin.setUserRoles, {
      params: { userId: person.user.id },
      body: { roles: [{ key: 'moderator' }], reasonText: REASON },
    });
    expect(second.outcome).toBe('EXECUTED');
    expect(await rolesOf(person.user.id)).toEqual(['moderator']);

    const records = await app.prisma.auditLog.findMany({
      where: { entityId: person.user.id, action: { in: ['admin.staff.roles.set', 'roles.assign', 'roles.revoke'] } },
      orderBy: { seq: 'asc' },
    });
    expect(records.map(({ action }) => action)).toEqual([
      'roles.assign',
      'roles.assign',
      'admin.staff.roles.set',
      'roles.revoke',
      'admin.staff.roles.set',
    ]);
    expect(records.at(-1)).toMatchObject({
      actorUserId: boss.user.id,
      reasonText: REASON,
      before: { roles: expect.arrayContaining([{ key: 'support_agent', expiresAt }]) },
      after: { roles: [{ key: 'moderator', expiresAt: null }] },
    });
    // BR-858: one mail per owner and change of a role.
    expect(await app.prisma.emailOutbox.count({ where: { templateKey: 'owner.security-alert' } })).toBeGreaterThan(
      alertsBefore,
    );
  });

  it('refuses the own account, an owner role with an end date and an unknown role', async () => {
    const person = await app.make.signedIn();
    expect(
      await boss.client.fail(admin.setUserRoles, {
        params: { userId: boss.user.id },
        body: { roles: [], reasonText: REASON },
      }),
    ).toMatchObject({ code: 'SELF_TARGET_FORBIDDEN' });
    expect(
      await boss.client.fail(admin.setUserRoles, {
        params: { userId: person.user.id },
        body: {
          roles: [{ key: 'owner', expiresAt: addMs(app.clock.now(), DAY).toISOString() }],
          reasonText: REASON,
        },
      }),
    ).toMatchObject({ code: 'INVALID_STATE' });
    expect(
      await boss.client.fail(admin.setUserRoles, {
        params: { userId: person.user.id },
        body: { roles: [{ key: 'no_such_role' }], reasonText: REASON },
      }),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(await rolesOf(person.user.id)).toEqual([]);
  });

  it('makes an owner only through ROLE_GRANT_OWNER, which an owner decides at once and the record flags', async () => {
    const person = await app.make.signedIn();
    const outcome = await boss.client.call(admin.setUserRoles, {
      params: { userId: person.user.id },
      body: { roles: [{ key: 'owner' }], reasonText: 'A second owner for the holidays' },
    });
    expect(outcome.outcome).toBe('EXECUTED');
    const approval = await app.prisma.approval.findFirstOrThrow({
      where: { action: 'ROLE_GRANT_OWNER', targetUserId: person.user.id },
    });
    expect(approval).toMatchObject({ status: 'EXECUTED', requestedById: boss.user.id, isOwnerDecision: true });
    const assignment = await app.prisma.userRoleAssignment.findFirstOrThrow({
      where: { userId: person.user.id, revokedAt: null, role: { key: 'owner' } },
    });
    expect(assignment.approvalId).toBe(approval.id);
    expect(
      await app.prisma.auditLog.count({ where: { action: 'admin.staff.roles.set', approvalId: approval.id } }),
    ).toBe(1);

    // The other owner takes it back: the platform still has an owner.
    await boss.client.call(admin.setUserRoles, {
      params: { userId: person.user.id },
      body: { roles: [], reasonText: 'The holidays are over now' },
    });
    expect(await rolesOf(person.user.id)).toEqual([]);
  });
});
