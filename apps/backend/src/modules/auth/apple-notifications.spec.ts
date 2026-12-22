/** Sign in with Apple server-to-server notifications, with a test key pair standing in for Apple's keys (is_test). */
import { routes } from '@platform/contracts';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { ProviderKeys } from './oidc.verifier';

const { webhooks } = routes;
const SERVICES_ID = 'com.dastovia.web.test';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start({
    override: (builder) =>
      builder.overrideProvider(ProviderKeys).useValue({
        find: (_provider: string, kid: string) =>
          Promise.resolve(kid === 'a1' ? { ...keys.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } : null),
      }),
  });
});
afterAll(() => app.close());

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function notification(events: Record<string, unknown>, { key = keys.privateKey, aud = SERVICES_ID } = {}) {
  const now = Math.floor(app.clock.now().getTime() / 1000);
  const head = `${part({ alg: 'RS256', kid: 'a1' })}.${part({
    iss: 'https://appleid.apple.com',
    aud,
    iat: now,
    exp: now + 600,
    jti: randomUUID(),
    events: JSON.stringify({ event_time: now * 1000, ...events }),
  })}`;
  return JSON.stringify({ payload: `${head}.${sign('sha256', Buffer.from(head), key).toString('base64url')}` });
}
const post = (rawBody: string) => app.client().send(webhooks.receiveAppleSignIn, { rawBody });

describe('Sign in with Apple notifications', () => {
  it('answer "awaiting configuration" until an Apple client id exists', async () => {
    const answer = await post(notification({ type: 'consent-revoked', sub: 'x' }));
    expect(answer.status).toBe(503);
  });

  it('unlink Apple and end the sessions when the consent is revoked, and refuse what Apple did not sign', async () => {
    const reason = { reasonCode: 'TEST' as const, reasonText: 'Apple notifications spec' };
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(IntegrationVault).set(tx, 'apple-sign-in', { client_ids: SERVICES_ID }, reason)),
    );
    const { user, client } = await app.make.signedIn();
    // The account can still be reached with a password, so the Apple link can go.
    await app.prisma.user.update({ where: { id: user.id }, data: { passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$dGVzdA$dGVzdA' } });
    const sub = `apple-${randomUUID()}`;
    await app.prisma.oAuthAccount.create({ data: { userId: user.id, provider: 'APPLE', providerSubject: sub } });

    expect((await post(notification({ type: 'consent-revoked', sub }, { key: stranger.privateKey }))).status).toBe(400);
    expect((await post(notification({ type: 'consent-revoked', sub }, { aud: 'com.other.app' }))).status).toBe(400);
    expect((await post(notification({ type: 'made-up', sub }))).status).toBe(400);
    expect(await app.prisma.oAuthAccount.count({ where: { providerSubject: sub } })).toBe(1);

    expect((await post(notification({ type: 'email-disabled', sub }))).status).toBe(200);
    expect(await app.prisma.oAuthAccount.count({ where: { providerSubject: sub } })).toBe(1);

    expect((await post(notification({ type: 'consent-revoked', sub }))).status).toBe(200);
    expect(await app.prisma.oAuthAccount.count({ where: { providerSubject: sub } })).toBe(0);
    expect((await client.send(routes.users.getMe)).status).toBe(401);
    // An unknown subject is fine: Apple may tell us about a person who never finished registration.
    expect((await post(notification({ type: 'account-delete', sub: 'nobody' }))).status).toBe(200);
  });

  it('keep the Apple link when it is the only way into the account, so the next Apple sign-in still finds it', async () => {
    const { user, client } = await app.make.signedIn();
    expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash).toBeNull();
    const sub = `apple-${randomUUID()}`;
    await app.prisma.oAuthAccount.create({ data: { userId: user.id, provider: 'APPLE', providerSubject: sub } });

    expect((await post(notification({ type: 'consent-revoked', sub }))).status).toBe(200);
    expect(await app.prisma.oAuthAccount.count({ where: { providerSubject: sub, userId: user.id } })).toBe(1);
    expect((await client.send(routes.users.getMe)).status).toBe(401);
  });
});
