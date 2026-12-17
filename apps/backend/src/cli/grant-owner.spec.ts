import { TestApp } from '../../test/harness';
import { RolesService } from '../modules/auth/roles.service';
import { grantFirstOwner } from './grant-owner';

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

const grant = (email: string) =>
  app.asSystem(() =>
    app.prisma.inTransaction((tx) => grantFirstOwner(tx, app.get(RolesService), email, app.clock.now())),
  );

describe('the first owner', () => {
  it('must have a confirmed, active account', async () => {
    const unverified = await app.make.user({ emailVerified: false });
    const suspended = await app.make.user({ data: { status: 'SUSPENDED' } });
    await expect(grant('nobody@example.test')).rejects.toThrow(/no account/);
    await expect(grant(unverified.email!)).rejects.toThrow(/Confirm/);
    await expect(grant(suspended.email!)).rejects.toThrow(/not active/);
  });

  it('is one person, also when two people ask at once', async () => {
    const people = [await app.make.user(), await app.make.user(), await app.make.user()];
    const results = await Promise.allSettled(people.map(({ email }) => grant(email!)));
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(
      await app.prisma.userRoleAssignment.count({ where: { role: { key: 'owner' }, revokedAt: null } }),
    ).toBe(1);
    expect(await app.prisma.auditLog.count({ where: { action: { contains: 'role' } } })).toBeGreaterThan(0);
  });
});
