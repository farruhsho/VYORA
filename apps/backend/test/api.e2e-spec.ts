import { routes, type AuthSession, type RegisterResult, type SignInResult } from '@platform/contracts';
import { PrismaClient } from '@prisma/client';
import { Secret, TOTP } from 'otpauth';
import { setTimeout as sleep } from 'node:timers/promises';
import { TestClient } from './harness';
import { BuiltApi } from './harness/built-api';
import { createDatabase } from './harness/database';
import { cleanUp, databaseName } from './harness/test-app';

const { admin, auth, security, users } = routes;
const EMAIL = 'first.owner@example.test';
const PASSWORD = 'harbour violet seventeen kites';

// Two processes, as in production: one answers requests, the other works through the queues.
let api: BuiltApi;
let scheduler: BuiltApi;
let db: PrismaClient;
beforeAll(async () => {
  await createDatabase(databaseName());
  db = new PrismaClient();
  api = await BuiltApi.start({ PROCESS_ROLE: 'api' });
  scheduler = await BuiltApi.start({ PROCESS_ROLE: 'scheduler' });
});
afterAll(async () => {
  await api?.stop();
  await scheduler?.stop();
  await db.$disconnect();
  await cleanUp();
});

const codeOf = (secret: string) => new TOTP({ secret: Secret.fromBase32(secret) }).generate();
/** Each code works once, so wait for the next one. */
const nextCode = async (secret: string, last: string): Promise<string> => {
  for (;;) {
    const code = codeOf(secret);
    if (code !== last) return code;
    await sleep(500);
  }
};
function open(
  client: TestClient,
  result: SignInResult | RegisterResult,
): AuthSession & { tokens: NonNullable<AuthSession['tokens']> } {
  if (result.status !== 'AUTHENTICATED' || !result.session.tokens)
    throw new Error(`Unexpected answer ${result.status}`);
  client.bearer = result.session.tokens.accessToken;
  return { ...result.session, tokens: result.session.tokens };
}
/** The scheduler process sends the mail; nobody drains a queue here. */
async function mailToken(subject: RegExp): Promise<string> {
  for (let i = 0; i < 120; i++) {
    const mails = await db.devMailbox.findMany({ where: { toEmail: EMAIL }, orderBy: { createdAt: 'desc' } });
    const token = /token=([^&\s]+)/.exec(
      mails.find((mail) => subject.test(mail.subject))?.bodyText ?? '',
    )?.[1];
    if (token) return decodeURIComponent(token);
    await sleep(250);
  }
  throw new Error(`No mail ${String(subject)} arrived:\n${scheduler.log}`);
}

/** The life of one account over real HTTP, against `node dist/main`. The steps build on each other. */
describe('the built API', () => {
  const phone = () => new TestClient(api.url);
  let home: TestClient;
  let secret: string;
  let lastCode: string;

  it('registers and verifies the address through the mail', async () => {
    home = phone();
    const { requiredDocuments } = await home.call(auth.config);
    const form = { email: EMAIL, password: PASSWORD, birthMonth: '1990-05', marketingEmailOptIn: false };
    open(home, await home.call(auth.register, { body: { ...form, acceptedDocuments: requiredDocuments } }));
    expect(await home.call(users.getMe)).toMatchObject({ email: EMAIL, emailVerified: false });
    const token = await mailToken(/./);
    await home.call(auth.verifyEmail, { body: { token } });
    expect((await home.fail(auth.verifyEmail, { body: { token } })).code).toBe('LINK_INVALID');
    expect(await home.call(users.getMe)).toMatchObject({ emailVerified: true });
  });

  it('signs in, refreshes, and ends a session whose token was stolen', async () => {
    const device = phone();
    expect((await device.fail(auth.login, { body: { email: EMAIL, password: 'something else' } })).code).toBe(
      'INVALID_CREDENTIALS',
    );
    const { tokens: first } = open(
      device,
      await device.call(auth.login, { body: { email: EMAIL, password: PASSWORD } }),
    );
    const { tokens: second } = await device.call(auth.refresh, {
      body: { refreshToken: first.refreshToken },
    });
    device.bearer = second!.accessToken;
    expect((await device.call(users.getMe)).email).toBe(EMAIL);

    const thief = phone();
    expect((await thief.fail(auth.refresh, { body: { refreshToken: first.refreshToken } })).code).toBe(
      'REFRESH_TOKEN_REUSED',
    );
    expect((await device.fail(users.getMe)).status).toBe(401);
    expect((await device.fail(auth.refresh, { body: { refreshToken: second!.refreshToken } })).code).toBe(
      'REFRESH_TOKEN_INVALID',
    );
    // The session at home was not touched.
    expect((await home.call(users.getMe)).email).toBe(EMAIL);
  });

  it('makes this account the first owner on the command line, once', async () => {
    expect(await api.cli('cli/grant-owner', EMAIL)).toMatch(/is the owner now/);
    await expect(api.cli('cli/grant-owner', EMAIL)).rejects.toThrow(/already has an owner/);
  });

  it('gives the owner no rights before the second factor', async () => {
    home = phone();
    open(home, await home.call(auth.login, { body: { email: EMAIL, password: PASSWORD } }));
    expect((await home.fail(admin.listApprovals)).status).toBe(403);
    ({ secret } = await home.call(auth.enrollTotp));
    lastCode = codeOf(secret);
    const { recoveryCodes } = await home.call(auth.verifyTotp, { body: { code: lastCode } });
    expect(recoveryCodes.length).toBeGreaterThanOrEqual(8);
    expect((await home.call(admin.listApprovals)).items).toEqual([]);
  });

  it('asks for the code at the next sign-in, and signs out', async () => {
    const laptop = new TestClient(api.url, { platform: 'WEB' });
    const step = await laptop.call(auth.login, { body: { email: EMAIL, password: PASSWORD } });
    if (step.status !== 'MFA_REQUIRED') throw new Error(step.status);
    expect((await laptop.fail(users.getMe)).status).toBe(401);
    lastCode = await nextCode(secret, lastCode);
    const body = { ticket: step.ticket, factor: { type: 'TOTP' as const, code: lastCode } };
    const result = await laptop.call(auth.mfaChallenge, { body });
    // A browser gets cookies that scripts cannot read, never tokens in the body.
    expect(result).toMatchObject({ status: 'AUTHENTICATED', session: { tokens: null } });
    expect((await laptop.call(admin.listApprovals)).items).toEqual([]);
    const stolen = new Map(laptop.cookies);
    await laptop.call(auth.logout);
    expect(laptop.cookies.size).toBe(0);
    for (const [name, value] of stolen) laptop.cookies.set(name, value);
    expect((await laptop.fail(admin.listApprovals)).status).toBe(401);
  });

  it('describes itself, and only what it can do', async () => {
    const client = phone();
    const { status, body } = await client.request('GET', '/api/docs/openapi.json');
    expect(status).toBe(200);
    const { paths } = body as { paths: Record<string, Record<string, { 'x-bound'?: boolean }>> };
    expect(paths['/api/v1/auth/login']?.post?.['x-bound']).toBe(true);
    expect((await client.request('GET', '/api/v1/nothing/here')).status).toBe(404);
  });

  it('answers nothing but health checks in a worker', async () => {
    expect(await new TestClient(scheduler.url).call(security.getReadiness)).toEqual({
      status: 'ok',
      database: 'ok',
    });
    expect((await new TestClient(scheduler.url).send(auth.config)).status).toBe(404);
  });

  it('stops in order when it is asked to, after the running requests', async () => {
    const body = { email: EMAIL, password: 'checking this takes the server a moment' };
    const running = [1, 2, 3].map(() => phone().send(auth.login, { body }));
    await sleep(50);
    for (const process of [api, scheduler]) {
      expect(await process.stop()).toBeLessThan(35_000);
      expect(process.log).toContain('Nest application successfully started');
      expect(process.log).not.toMatch(/\b(ERROR|FATAL)\b/);
      await expect(fetch(`${process.url}/api/v1/health/live`)).rejects.toThrow();
    }
    expect((await Promise.all(running)).map(({ status }) => status)).toEqual([401, 401, 401]);
    // It left no job half done.
    const [row] = await db.$queryRaw<
      { active: bigint }[]
    >`SELECT count(*) AS active FROM pgboss.job WHERE state = 'active'`;
    expect(Number(row?.active)).toBe(0);
  });
});
