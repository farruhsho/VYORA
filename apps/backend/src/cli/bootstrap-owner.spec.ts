import { routes } from '@platform/contracts';
import { Secret, TOTP } from 'otpauth';
import { TestApp } from '../../test/harness';
import { runBootstrapOwner } from './bootstrap-owner';

const { auth, admin } = routes;
// Made up for this file; the accounts exist only in its database.
const PASSWORD = 'quiet orchard under nine moons';

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

/** Runs the command and keeps everything that it printed. */
async function run(env: Record<string, string | undefined>) {
  const lines: string[] = [];
  const log = jest.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args.join(' ')));
  const error = jest.spyOn(console, 'error').mockImplementation((...args) => void lines.push(args.join(' ')));
  const warn = jest.spyOn(console, 'warn').mockImplementation((...args) => void lines.push(args.join(' ')));
  try {
    const code = await runBootstrapOwner(app.nest, env as NodeJS.ProcessEnv, {
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    return { code, output: lines.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
    warn.mockRestore();
  }
}

const owners = () =>
  app.prisma.userRoleAssignment.count({ where: { role: { key: 'owner' }, revokedAt: null } });

describe('bootstrap-owner', () => {
  it('refuses a weak password the way the registration does, and never prints a password', async () => {
    const email = 'weak.owner@example.test';
    for (const [password, message] of [
      ['short', /10 to 128 characters/],
      ['password123', /common password/],
      ['weak.owner-2026!', /contains the e-mail address/],
    ] as const) {
      const { code, output } = await run({
        OWNER_EMAIL: email,
        OWNER_PASSWORD: password,
        OWNER_BIRTH_MONTH: '1990-05',
      });
      expect(code).toBe(1);
      expect(output).toMatch(message);
      expect(output).not.toContain(password);
    }
    expect(await app.prisma.user.count({ where: { email } })).toBe(0);
    expect((await run({ OWNER_EMAIL: email, OWNER_BIRTH_MONTH: '1990-05' })).output).toMatch(
      /Set OWNER_PASSWORD/,
    );
  });

  it('creates a verified owner who signs in with that password and must set up two-step sign-in', async () => {
    const email = 'first.owner@example.test';
    const { code, output } = await run({
      OWNER_EMAIL: email.toUpperCase(),
      OWNER_PASSWORD: PASSWORD,
      OWNER_BIRTH_MONTH: '1988-03',
      OWNER_DISPLAY_NAME: 'First Owner',
    });
    expect(output).not.toContain(PASSWORD);
    expect(code).toBe(0);

    const user = await app.prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await owners()).toBe(1);
    // The registration's own steps ran: the legal documents are accepted.
    expect(await app.prisma.legalAcceptance.count({ where: { userId: user.id } })).toBeGreaterThan(0);
    // The session that the registration opened for nobody is closed again.
    expect(await app.prisma.session.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
    expect(await app.prisma.auditLog.count({ where: { entityId: user.id, action: 'roles.assign' } })).toBe(1);
    // The verification link is used up, so no mail asks to confirm the address.
    await app.jobs.drain(['mail.send']);
    expect(
      await app.prisma.devMailbox.count({ where: { toEmail: email, subject: { contains: 'onfirm' } } }),
    ).toBe(0);

    const client = app.client();
    const signedIn = await client.call(auth.login, { body: { email, password: PASSWORD } });
    expect(signedIn.status).toBe('AUTHENTICATED');
    if (signedIn.status !== 'AUTHENTICATED') return;
    client.bearer = signedIn.session.tokens?.accessToken ?? null;
    expect((await client.fail(admin.listFlags)).code).toBe('MFA_ENROLLMENT_REQUIRED');

    // Turning two-step sign-in on makes this session a staff session, and the admin panel opens.
    const { secret } = await client.call(auth.enrollTotp);
    const totp = new TOTP({ secret: Secret.fromBase32(secret) }).generate({
      timestamp: app.clock.now().getTime(),
    });
    await client.call(auth.verifyTotp, { body: { code: totp } });
    expect((await client.call(admin.listFlags)).items.length).toBeGreaterThan(0);
  });

  it('refuses when the platform has an owner', async () => {
    const email = 'second.owner@example.test';
    const { code, output } = await run({
      OWNER_EMAIL: email,
      OWNER_PASSWORD: PASSWORD,
      OWNER_BIRTH_MONTH: '1990-05',
    });
    expect(code).toBe(1);
    expect(output).toMatch(/already has an owner/);
    expect(output).not.toContain(PASSWORD);
    expect(await app.prisma.user.count({ where: { email } })).toBe(0);
    expect(await owners()).toBe(1);
  });
});
