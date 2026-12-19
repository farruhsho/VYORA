import {
  COOKIES,
  HEADERS,
  routes,
  type AuthSession,
  type CountryCode,
  type SignInResult,
} from '@platform/contracts';
import { TOTP, Secret } from 'otpauth';
import { TestApp, TestClient, type ClientOptions } from '../../../test/harness';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, SECOND } from '../../kernel/util/time';
import { MfaService } from './mfa.service';
import { RolesService } from './roles.service';

const { auth, users } = routes;
// Made up for this file; the accounts exist only in its database.
const PASSWORD = 'correct horse battery staple';
const OTHER_PASSWORD = 'tomato lantern seven rivers';

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
  // Off at the launch: the founder switches two-step sign-in for viewers on.
  await app.prisma.featureFlag.update({ where: { key: 'viewer_mfa' }, data: { enabled: true } });
});
afterAll(() => app.close());

let count = 0;
const newEmail = () => `auth-${++count}@example.test`;
const codeOf = (secret: string) =>
  new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: app.clock.now().getTime() });

async function register(client: TestClient, email: string, birthMonth = '1990-05') {
  const { requiredDocuments } = await client.call(auth.config);
  return client.call(auth.register, {
    body: {
      email,
      password: PASSWORD,
      birthMonth,
      acceptedDocuments: requiredDocuments,
      marketingEmailOptIn: false,
    },
  });
}
/** Keeps the tokens of an app client. */
function keep(client: TestClient, session: AuthSession): AuthSession {
  client.bearer = session.tokens?.accessToken ?? null;
  return session;
}
function sessionOf(result: SignInResult): AuthSession {
  if (result.status !== 'AUTHENTICATED') throw new Error(`Unexpected step ${result.status}`);
  return result.session;
}
async function newAccount(options?: ClientOptions) {
  const [client, email] = [app.client(options), newEmail()];
  const result = await register(client, email);
  if (result.status !== 'AUTHENTICATED') throw new Error(result.status);
  return { client, email, session: keep(client, result.session) };
}
const login = (client: TestClient, email: string, password = PASSWORD) =>
  client.call(auth.login, { body: { email, password } });
async function turnOnMfa(client: TestClient) {
  const { secret } = await client.call(auth.enrollTotp);
  const { recoveryCodes } = await client.call(auth.verifyTotp, { body: { code: codeOf(secret) } });
  app.clock.advance(30 * SECOND);
  return { secret, recoveryCodes };
}

describe('registration', () => {
  it('opens a session, sends a link and confirms the address once', async () => {
    const { client, email, session } = await newAccount();
    expect(session.tokens).toEqual(expect.objectContaining({ accessToken: expect.any(String) }));
    const before = await client.call(users.getMe);
    expect(before).toMatchObject({ email, emailVerified: false });

    const mail = await app.mail(email);
    expect(mail?.token).toBeTruthy();
    await app.client().call(auth.verifyEmail, { body: { token: mail!.token! } });
    expect(await client.call(users.getMe)).toMatchObject({ emailVerified: true });
    expect(await app.client().fail(auth.verifyEmail, { body: { token: mail!.token! } })).toMatchObject({
      code: 'LINK_INVALID',
    });
  });

  it('does not tell a stranger that an address has an account', async () => {
    const { email } = await newAccount();
    await app.mail(email);
    const stranger = app.client();
    expect(await register(stranger, email.toUpperCase())).toEqual({ status: 'CHECK_EMAIL' });
    expect((await app.mail(email))?.subject).toMatch(/account/i);
    expect(await app.prisma.user.count({ where: { email } })).toBe(1);
  });

  it('creates one account when the same form is sent twice at once', async () => {
    const email = newEmail();
    const results = await Promise.all([register(app.client(), email), register(app.client(), email)]);
    expect(results.map(({ status }) => status).sort()).toEqual(['AUTHENTICATED', 'CHECK_EMAIL']);
    expect(await app.prisma.user.count({ where: { email } })).toBe(1);
  });

  it('refuses a child, and an older birth date from the same device for a day', async () => {
    const client = app.client();
    const year = app.clock.now().getUTCFullYear();
    await expect(register(client, newEmail(), `${year - 9}-01`)).rejects.toThrow(/REGISTRATION_REFUSED/);
    await expect(register(client, newEmail(), '1990-01')).rejects.toThrow(/REGISTRATION_REFUSED/);
    app.clock.advance(DAY + MINUTE);
    expect((await register(client, newEmail(), '1990-01')).status).toBe('AUTHENTICATED');
  });

  it('asks for the current documents, a good password and nothing else', async () => {
    const client = app.client();
    const { requiredDocuments } = await client.call(auth.config);
    const form = { email: newEmail(), birthMonth: '1990-05', marketingEmailOptIn: false };
    const old = requiredDocuments.map((document) => ({ ...document, version: '0.9' }));
    expect(
      await client.fail(auth.register, { body: { ...form, password: PASSWORD, acceptedDocuments: old } }),
    ).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    for (const password of ['password123', 'qwertyuiop']) {
      const refused = await client.fail(auth.register, {
        body: { ...form, password, acceptedDocuments: requiredDocuments },
      });
      expect(refused.code).toBe('PASSWORD_REJECTED');
    }
    const extra = { ...form, password: PASSWORD, acceptedDocuments: requiredDocuments, roles: ['owner'] };
    expect((await client.fail(auth.register, { body: extra as never })).code).toBe('UNKNOWN_FIELD');
  });

  it('is closed while no legal document is published', async () => {
    const client = app.client();
    const body = { email: newEmail(), password: PASSWORD, birthMonth: '1990-05', marketingEmailOptIn: false };
    const { requiredDocuments } = await client.call(auth.config);
    await app.prisma.featureFlag.update({ where: { key: 'registrations' }, data: { enabled: false } });
    app.clock.advance(MINUTE);
    try {
      const error = await client.fail(auth.register, {
        body: { ...body, acceptedDocuments: requiredDocuments },
      });
      expect(error).toMatchObject({ code: 'FEATURE_DISABLED', details: { feature: 'registrations' } });
    } finally {
      await app.prisma.featureFlag.update({ where: { key: 'registrations' }, data: { enabled: true } });
      app.clock.advance(MINUTE);
    }
  });
});

describe('sign-in', () => {
  it('answers a wrong password and an unknown address alike', async () => {
    const { email } = await newAccount();
    const wrong = await app.client().fail(auth.login, { body: { email, password: 'not the password' } });
    const unknown = await app.client().fail(auth.login, { body: { email: newEmail(), password: PASSWORD } });
    expect(wrong).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect({ ...unknown, requestId: '' }).toEqual({ ...wrong, requestId: '' });
  });

  it('slows down after five wrong passwords, also for the right one, and only for this address', async () => {
    const { email } = await newAccount();
    const attacker = app.client();
    for (let i = 0; i < 5; i++)
      await attacker.fail(auth.login, { body: { email, password: `wrong guess ${i}` } });
    const throttled = await attacker.fail(auth.login, { body: { email, password: PASSWORD } });
    expect(throttled).toMatchObject({
      status: 429,
      code: 'LOGIN_THROTTLED',
      details: { retryAfterSeconds: 30 },
    });
    expect((await login(app.client(), email)).status).toBe('AUTHENTICATED');
    app.clock.advance(31 * SECOND);
    expect((await login(attacker, email)).status).toBe('AUTHENTICATED');
    expect(await app.securityEvents({ type: 'LOGIN_THROTTLED' })).not.toHaveLength(0);
  });

  it('keeps a suspended account out of everything but its own state', async () => {
    const { client, email } = await newAccount();
    await app.prisma.user.update({
      where: { email },
      data: { status: 'SUSPENDED', suspensionReason: 'Spam' },
    });
    app.clock.advance(MINUTE);
    const session = sessionOf(await login(app.client(), email));
    client.bearer = session.tokens!.accessToken;
    expect(await client.call(users.getMe)).toMatchObject({ status: 'SUSPENDED' });
    expect((await client.fail(users.updateMe, { body: { displayName: 'New name' } })).code).toBe(
      'ACCOUNT_SUSPENDED',
    );
  });

  it('asks which device to sign out when there are too many', async () => {
    const { email } = await newAccount();
    for (let i = 0; i < 4; i++) await login(app.client(), email);
    const sixth = app.client();
    const result = await login(sixth, email);
    if (result.status !== 'DEVICE_LIMIT') throw new Error(result.status);
    expect(result.sessions).toHaveLength(5);
    const { ticket, suggestedSessionId } = result;
    const body = { ticket, sessionId: suggestedSessionId };
    keep(sixth, sessionOf(await sixth.call(auth.resolveDeviceLimit, { body })));
    expect((await sixth.call(users.listSessions)).items).toHaveLength(5);
    expect((await sixth.fail(auth.resolveDeviceLimit, { body })).code).toBe('SIGN_IN_TICKET_INVALID');
  });
});

describe('refresh tokens', () => {
  const refresh = (client: TestClient, refreshToken: string) =>
    client.send(auth.refresh, { body: { refreshToken } });
  const tokenOf = (body: unknown) => (body as AuthSession).tokens!;

  it('rotates, and ends the session when an old token comes back', async () => {
    const { client, email, session } = await newAccount();
    const other = sessionOf(await login(app.client(), email));
    const first = session.tokens!.refreshToken;
    app.clock.advance(MINUTE);
    const second = tokenOf((await refresh(client, first)).body);
    app.clock.advance(MINUTE);
    const third = tokenOf((await refresh(client, second.refreshToken)).body);
    expect(new Set([first, second.refreshToken, third.refreshToken]).size).toBe(3);

    app.clock.advance(MINUTE);
    const thief = app.client();
    expect((await refresh(thief, first)).body).toMatchObject({ error: { code: 'REFRESH_TOKEN_REUSED' } });
    // The honest person is signed out too, because nobody can tell the two apart. Other devices stay.
    expect((await refresh(client, third.refreshToken)).body).toMatchObject({
      error: { code: 'REFRESH_TOKEN_INVALID' },
    });
    client.bearer = third.accessToken;
    expect((await client.fail(users.getMe)).status).toBe(401);
    expect((await refresh(app.client(), other.tokens!.refreshToken)).status).toBe(200);
    expect(await app.securityEvents({ userId: session.userId, type: 'REFRESH_TOKEN_REUSED' })).toHaveLength(
      1,
    );
    expect((await app.mail(email))?.subject).toBeTruthy();
  });

  it('forgives the repeat of a request whose answer got lost, on the same device only', async () => {
    const { client, session } = await newAccount();
    const first = session.tokens!.refreshToken;
    expect((await refresh(client, first)).status).toBe(200);
    const again = await refresh(client, first);
    expect(again.status).toBe(200);
    app.clock.advance(MINUTE);
    expect((await refresh(client, tokenOf(again.body).refreshToken)).status).toBe(200);

    const victim = await newAccount();
    await refresh(victim.client, victim.session.tokens!.refreshToken);
    const stolen = await refresh(app.client(), victim.session.tokens!.refreshToken);
    expect(stolen.body).toMatchObject({ error: { code: 'REFRESH_TOKEN_REUSED' } });
  });

  it('keeps a browser signed in whose tabs refresh at once', async () => {
    const { client, session } = await newAccount();
    const token = session.tokens!.refreshToken;
    const answers = await Promise.all(Array.from({ length: 5 }, () => refresh(client, token)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    // Every tab has the same new token, whichever answer came last.
    expect(new Set(answers.map(({ body }) => tokenOf(body).refreshToken)).size).toBe(1);
    expect(await app.prisma.refreshToken.count({ where: { sessionId: session.sessionId } })).toBe(2);
    app.clock.advance(MINUTE);
    expect((await refresh(client, tokenOf(answers[0]!.body).refreshToken)).status).toBe(200);
  });

  it('expires', async () => {
    const { client, session } = await newAccount();
    app.clock.advance(31 * DAY);
    expect((await refresh(client, session.tokens!.refreshToken)).body).toMatchObject({
      error: { code: 'REFRESH_TOKEN_INVALID' },
    });
    expect((await client.fail(users.getMe)).code).toBe('TOKEN_EXPIRED');
  });
});

describe('web client', () => {
  it('gets httpOnly cookies, never a token in the body, and needs the CSRF header', async () => {
    const [client, email] = [app.client({ platform: 'WEB' }), newEmail()];
    const result = await register(client, email);
    expect(result).toMatchObject({ status: 'AUTHENTICATED', session: { tokens: null } });
    expect([...client.cookies.keys()].sort()).toEqual(
      [COOKIES.accessToken, COOKIES.csrfToken, COOKIES.refreshToken].sort(),
    );
    expect(await client.call(users.updateMe, { body: { displayName: 'Web' } })).toMatchObject({
      displayName: 'Web',
    });

    const forged = await client.send(users.updateMe, {
      body: { displayName: 'Evil' },
      headers: { [HEADERS.csrfToken]: undefined },
    });
    expect(forged).toMatchObject({ status: 403, body: { error: { code: 'CSRF_INVALID' } } });
    const foreign = await client.send(users.updateMe, {
      body: { displayName: 'Evil' },
      headers: { Origin: 'http://evil.test' },
    });
    expect(foreign.status).toBe(403);

    expect((await client.call(auth.refresh, { body: {} })).tokens).toBeNull();
    await client.call(auth.logout);
    expect(client.cookies.has(COOKIES.accessToken)).toBe(false);
    expect((await client.fail(users.getMe)).status).toBe(401);
  });

  it('cannot get tokens by claiming to be an app', async () => {
    const { client, email } = await newAccount({ platform: 'WEB' });
    void email;
    const answer = await client.send(auth.refresh, {
      body: {},
      headers: { [HEADERS.clientPlatform]: 'ANDROID' },
    });
    expect(answer.body).toMatchObject({ tokens: null });
  });
});

describe('ending sessions', () => {
  it('signs out one, the others and all', async () => {
    const { client, email, session } = await newAccount();
    const second = app.client();
    keep(second, sessionOf(await login(second, email)));
    const third = app.client();
    const thirdSession = keep(third, sessionOf(await login(third, email)));

    await client.call(users.revokeSession, { params: { sessionId: thirdSession.sessionId } });
    expect((await third.fail(users.getMe)).status).toBe(401);
    await client.call(auth.logoutAll, { body: { keepCurrent: true } });
    expect((await second.fail(users.getMe)).status).toBe(401);
    const { items } = await client.call(users.listSessions);
    expect(items.map(({ id, isCurrent }) => ({ id, isCurrent }))).toEqual([
      { id: session.sessionId, isCurrent: true },
    ]);
    await client.call(auth.logout);
    expect((await client.fail(users.getMe)).status).toBe(401);
  });

  it('does not end the session of somebody else', async () => {
    const [mine, other] = [await newAccount(), await newAccount()];
    const error = await mine.client.fail(users.revokeSession, {
      params: { sessionId: other.session.sessionId },
    });
    expect(error.code).toBe('NOT_FOUND');
    await other.client.call(users.getMe);
  });
});

describe('passwords', () => {
  it('resets with a link from the mail, once, and ends every session', async () => {
    const { client, email, session } = await newAccount();
    await app.mail(email);
    await app.client().call(auth.forgotPassword, { body: { email } });
    const { token } = (await app.mail(email))!;
    expect(
      (await app.client().fail(auth.resetPassword, { body: { token: token!, newPassword: 'password123' } }))
        .code,
    ).toBe('PASSWORD_REJECTED');
    const result = await app
      .client()
      .call(auth.resetPassword, { body: { token: token!, newPassword: OTHER_PASSWORD } });
    expect(result.status).toBe('AUTHENTICATED');
    expect(
      (await app.client().fail(auth.resetPassword, { body: { token: token!, newPassword: OTHER_PASSWORD } }))
        .code,
    ).toBe('LINK_INVALID');
    expect((await client.fail(users.getMe)).status).toBe(401);
    expect(
      (await client.fail(auth.refresh, { body: { refreshToken: session.tokens!.refreshToken } })).status,
    ).toBe(401);
    expect((await app.client().fail(auth.login, { body: { email, password: PASSWORD } })).code).toBe(
      'INVALID_CREDENTIALS',
    );
    expect((await login(app.client(), email, OTHER_PASSWORD)).status).toBe('AUTHENTICATED');
  });

  it('says nothing about an unknown address', async () => {
    await app.client().call(auth.forgotPassword, { body: { email: newEmail() } });
    expect(await app.prisma.emailOutbox.count({ where: { toEmail: `auth-${count}@example.test` } })).toBe(0);
  });

  it('changes only after a recent sign-in', async () => {
    const { client, email } = await newAccount();
    app.clock.advance(6 * MINUTE);
    const body = { newPassword: OTHER_PASSWORD };
    expect((await client.fail(users.changePassword, { body })).code).toBe('REAUTH_REQUIRED');
    expect(
      (await client.fail(auth.reauth, { body: { method: 'PASSWORD', password: 'a wrong password' } })).code,
    ).toBe('INVALID_CREDENTIALS');
    await client.call(auth.reauth, { body: { method: 'PASSWORD', password: PASSWORD } });
    expect((await client.fail(users.changePassword, { body: { newPassword: PASSWORD } })).code).toBe(
      'PASSWORD_REJECTED',
    );
    await client.call(users.changePassword, { body });
    expect((await login(app.client(), email, OTHER_PASSWORD)).status).toBe('AUTHENTICATED');
  });
});

describe('two-step sign-in', () => {
  it('asks for a code, accepts each code once and a recovery code once', async () => {
    const { client, email } = await newAccount();
    const { secret, recoveryCodes } = await turnOnMfa(client);
    expect(recoveryCodes.length).toBeGreaterThanOrEqual(8);

    const phone = app.client();
    const step = await login(phone, email);
    if (step.status !== 'MFA_REQUIRED') throw new Error(step.status);
    const factor = { type: 'TOTP' as const, code: codeOf(secret) };
    const wrong = { type: 'TOTP' as const, code: factor.code === '000000' ? '000001' : '000000' };
    expect((await phone.fail(auth.mfaChallenge, { body: { ticket: step.ticket, factor: wrong } })).code).toBe(
      'MFA_CODE_INVALID',
    );
    expect((await phone.call(auth.mfaChallenge, { body: { ticket: step.ticket, factor } })).status).toBe(
      'AUTHENTICATED',
    );

    const again = await login(app.client(), email);
    if (again.status !== 'MFA_REQUIRED') throw new Error(again.status);
    expect(
      (await app.client().fail(auth.mfaChallenge, { body: { ticket: again.ticket, factor } })).code,
    ).toBe('MFA_CODE_INVALID');
    const recovery = { type: 'RECOVERY_CODE' as const, code: recoveryCodes[0]! };
    expect(
      (await app.client().call(auth.mfaChallenge, { body: { ticket: again.ticket, factor: recovery } }))
        .status,
    ).toBe('AUTHENTICATED');

    const last = await login(app.client(), email);
    if (last.status !== 'MFA_REQUIRED') throw new Error(last.status);
    expect(
      (await app.client().fail(auth.mfaChallenge, { body: { ticket: last.ticket, factor: recovery } })).code,
    ).toBe('MFA_CODE_INVALID');
  });

  it('stores the secret sealed and shows it once', async () => {
    const { client, email } = await newAccount();
    const { secret } = await turnOnMfa(client);
    const user = await app.prisma.user.findUniqueOrThrow({ where: { email } });
    expect(Buffer.from(user.mfaSecretCiphertext!).toString('latin1')).not.toContain(secret);
    expect((await client.fail(auth.enrollTotp)).code).toBe('MFA_ALREADY_ENABLED');
  });

  it('gives staff no permission before the second factor', async () => {
    const { client, session } = await newAccount();
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(RolesService).assign(tx, session.userId, 'owner')),
    );
    expect((await client.fail(routes.admin.listApprovals)).status).toBe(403);
    await turnOnMfa(client);
    expect((await client.call(routes.admin.listApprovals)).items).toEqual([]);
    expect((await client.fail(auth.disableTotp)).code).toBe('MFA_REQUIRED_FOR_STAFF');
    // A staff session ends after 30 minutes without use.
    app.clock.advance(13 * MINUTE);
    expect((await client.call(routes.admin.listApprovals)).items).toEqual([]);
    app.clock.advance(31 * MINUTE);
    expect((await client.fail(routes.admin.listApprovals)).status).toBe(401);
  });
});

describe('reset of the second factor of a staff member', () => {
  it('leaves two steps on: the mailbox and a new password are not enough to sign in (BR-860)', async () => {
    const { client, email, session } = await newAccount();
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(RolesService).assign(tx, session.userId, 'finance')),
    );
    await turnOnMfa(client);
    const code = await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(MfaService).resetForStaff(tx, session.userId)),
    );

    await app.client().call(auth.forgotPassword, { body: { email } });
    const { token } = (await app.mail(email))!;
    const attacker = app.client();
    const step = await attacker.call(auth.resetPassword, {
      body: { token: token!, newPassword: OTHER_PASSWORD },
    });
    if (step.status !== 'MFA_REQUIRED') throw new Error(step.status);
    const guess = { type: 'RECOVERY_CODE' as const, code: 'AAAAA-AAAAA' };
    expect(
      (await attacker.fail(auth.mfaChallenge, { body: { ticket: step.ticket, factor: guess } })).code,
    ).toBe('MFA_CODE_INVALID');

    const phone = app.client();
    const again = await login(phone, email, OTHER_PASSWORD);
    if (again.status !== 'MFA_REQUIRED') throw new Error(again.status);
    const factor = { type: 'RECOVERY_CODE' as const, code };
    keep(phone, sessionOf(await phone.call(auth.mfaChallenge, { body: { ticket: again.ticket, factor } })));
    const { recoveryCodes } = await turnOnMfa(phone);
    expect(recoveryCodes.length).toBeGreaterThan(1);
    expect((await phone.fail(auth.enrollTotp)).code).toBe('MFA_ALREADY_ENABLED');
  });

  it('tells every owner at once, in the transaction of the reset (BR-858)', async () => {
    const owner = await app.make.staff('owner');
    const staff = await app.make.user();
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(RolesService).assign(tx, staff.id, 'finance')),
    );
    const owners = await app.prisma.userRoleAssignment.findMany({
      where: { revokedAt: null, role: { key: 'owner' } },
      distinct: ['userId'],
      select: { userId: true },
    });
    const alerts = () =>
      app.prisma.emailOutbox.findMany({
        where: { templateKey: 'owner.security-alert', params: { path: ['subject'], equals: staff.id } },
      });

    // A reset that is rolled back sends nothing.
    await expect(
      app.asSystem(() =>
        app.prisma.inTransaction(async (tx) => {
          await app.get(MfaService).resetForStaff(tx, staff.id);
          throw new Error('The reset fails after the alert');
        }),
      ),
    ).rejects.toThrow('The reset fails after the alert');
    expect(await alerts()).toEqual([]);

    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(MfaService).resetForStaff(tx, staff.id)),
    );
    const sent = await alerts();
    expect(sent.map(({ userId }) => userId).sort()).toEqual(owners.map(({ userId }) => userId).sort());
    expect(sent.map(({ userId }) => userId)).toContain(owner.user.id);
    expect(sent.every(({ params }) => (params as { kind: string }).kind === 'SECOND_FACTOR_RESET')).toBe(
      true,
    );
  });
});

describe('role changes', () => {
  it('tell every owner once per change, in the transaction of the change (BR-858)', async () => {
    await app.make.staff('owner');
    const staff = await app.make.user();
    const owners = (
      await app.prisma.userRoleAssignment.findMany({
        where: { revokedAt: null, role: { key: 'owner' } },
        distinct: ['userId'],
        select: { userId: true },
      })
    )
      .map(({ userId }) => userId)
      .sort();
    const subject = `finance:${staff.id}`;
    const alerts = async () =>
      (
        await app.prisma.emailOutbox.findMany({
          where: { templateKey: 'owner.security-alert', params: { path: ['subject'], equals: subject } },
        })
      ).map(({ userId, params }) => ({ userId, kind: (params as { kind: string }).kind }));
    const roles = app.get(RolesService);

    // A change that is rolled back sends nothing.
    await expect(
      app.asSystem(() =>
        app.prisma.inTransaction(async (tx) => {
          await roles.assign(tx, staff.id, 'finance');
          throw new Error('The change fails after the alert');
        }),
      ),
    ).rejects.toThrow('The change fails after the alert');
    expect(await alerts()).toEqual([]);

    await app.asSystem(() => app.prisma.inTransaction((tx) => roles.assign(tx, staff.id, 'finance')));
    const assigned = await alerts();
    expect(assigned.map(({ userId }) => userId).sort()).toEqual(owners);
    expect(assigned.every(({ kind }) => kind === 'ROLES_CHANGED')).toBe(true);

    await app.asSystem(() => app.prisma.inTransaction((tx) => roles.revoke(tx, staff.id, 'finance')));
    expect((await alerts()).length).toBe(2 * owners.length);
  });
});

describe('guests', () => {
  it('are known by a token and can ask to be forgotten', async () => {
    const client = app.client({ countryCode: 'DE', locale: 'ru' });
    const guest = await client.call(auth.createGuestSession, { body: {} });
    expect(guest).toMatchObject({
      uiLocale: 'ru',
      countryCode: 'DE',
      cmpRequired: true,
      token: expect.any(String),
    });
    expect((await client.fail(users.getPreferences)).status).toBe(401);
    client.guestToken = guest.token;
    expect(await client.call(users.getPreferences)).toMatchObject({ uiLocale: 'ru' });
    expect((await client.fail(users.getMe)).status).toBe(401);
    await client.call(auth.deleteGuestSession);
    expect((await client.fail(users.getPreferences)).status).toBe(401);
  });

  it('start only in served countries, while an account works everywhere (BR-1406)', async () => {
    const { client, email } = await newAccount({ countryCode: 'DE' });
    const key = 'platform.served_countries';
    const serve = (countries: CountryCode[]) =>
      app.asSystem(() =>
        app.prisma.inTransaction((tx) =>
          app
            .get(SettingsService)
            .set(
              tx,
              key,
              { mode: 'ONLY', countries },
              { reasonCode: 'OTHER', reasonText: 'Test of BR-1406' },
            ),
        ),
      );
    await serve(['KG']);
    const abroad = app.client({ countryCode: 'DE' });
    expect((await abroad.fail(auth.createGuestSession, { body: {} })).code).toBe('REGION_NOT_SERVED');
    await expect(register(abroad, newEmail())).rejects.toThrow('REGION_NOT_SERVED');
    expect((await login(client, email)).status).toBe('AUTHENTICATED');
    await app.client({ countryCode: 'KG' }).call(auth.createGuestSession, { body: {} });
    await serve(['KG', 'DE']);
    await abroad.call(auth.createGuestSession, { body: {} });
  });
});
