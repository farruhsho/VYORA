import { routes, type OAuthCredential } from '@platform/contracts';
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { TestApp, type TestClient } from '../../../test/harness';
import { MINUTE } from '../../kernel/util/time';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { ProviderKeys } from './oidc.verifier';

const { auth, users } = routes;
const CLIENT_ID = 'web-client.example.test';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
/** The provider in this process: a real key pair, so the verification of the application runs unchanged. */
const providerKeys = {
  find: (_provider: string, kid: string) =>
    Promise.resolve(
      kid === 'k1' ? { ...keys.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } : null,
    ),
};

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start({
    override: (builder) => builder.overrideProvider(ProviderKeys).useValue(providerKeys),
  });
  // As the owner enters it in the panel: sealed in the database.
  const reason = { reasonCode: 'TEST' as const, reasonText: 'Set up for the tests' };
  await app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(IntegrationVault).set(tx, 'google-sign-in', { client_ids: CLIENT_ID }, reason),
    ),
  );
});
afterAll(() => app.close());

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function idToken(
  claims: Record<string, unknown>,
  { key = keys.privateKey, kid = 'k1', alg = 'RS256' }: { key?: KeyObject; kid?: string; alg?: string } = {},
) {
  const now = Math.floor(app.clock.now().getTime() / 1000);
  const body = {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    iat: now,
    exp: now + 600,
    jti: randomUUID(),
    ...claims,
  };
  const head = `${part({ alg, kid, typ: 'JWT' })}.${part(body)}`;
  return `${head}.${alg === 'none' ? '' : sign('sha256', Buffer.from(head), key).toString('base64url')}`;
}
const person = () => ({
  sub: randomUUID(),
  email: `google-${randomUUID()}@example.test`,
  email_verified: true,
  name: 'Aida',
});
const credential = (
  claims: Record<string, unknown>,
  options?: Parameters<typeof idToken>[1],
): OAuthCredential => {
  const nonce = randomUUID();
  return { idToken: idToken({ nonce, ...claims }, options), nonce };
};
const signIn = (client: TestClient, body: OAuthCredential) =>
  client.call(auth.oauthSignIn, { params: { provider: 'google' }, body });
const refused = async (body: OAuthCredential) =>
  (await app.client().fail(auth.oauthSignIn, { params: { provider: 'google' }, body })).code;

async function register(client: TestClient, claims: Record<string, unknown>) {
  const step = await signIn(client, credential(claims));
  if (step.status !== 'PROFILE_REQUIRED') throw new Error(step.status);
  const { requiredDocuments } = await client.call(auth.config);
  const form = { birthMonth: '1992-03', acceptedDocuments: requiredDocuments, marketingEmailOptIn: false };
  const result = await client.call(auth.completeOAuth, { body: { ticket: step.ticket, ...form } });
  if (result.status !== 'AUTHENTICATED') throw new Error(result.status);
  client.bearer = result.session.tokens!.accessToken;
  return { ...result.session, ticket: step.ticket, form };
}

describe('sign-in with a provider', () => {
  it('asks for age and terms before it creates an account, and later signs in directly', async () => {
    const [client, claims] = [app.client(), person()];
    expect(await app.prisma.user.count({ where: { email: claims.email } })).toBe(0);
    const session = await register(client, claims);
    expect(await client.call(users.getMe)).toMatchObject({ email: claims.email, emailVerified: true });
    const again = await signIn(app.client(), credential(claims));
    expect(again).toMatchObject({ status: 'AUTHENTICATED', session: { userId: session.userId } });
    const used = await app
      .client()
      .fail(auth.completeOAuth, { body: { ticket: session.ticket, ...session.form } });
    expect(['SIGN_IN_TICKET_INVALID', 'OAUTH_LINK_REQUIRED']).toContain(used.code);
  });

  it('does not take over an account with the same address', async () => {
    const claims = person();
    const user = await app.make.user({ email: claims.email });
    expect(await refused(credential(claims))).toBe('OAUTH_LINK_REQUIRED');
    // Its owner links the provider while signed in.
    const { client } = await app.make.signIn(user);
    await client.call(users.linkAccount, { body: { provider: 'google', credential: credential(claims) } });
    expect((await signIn(app.client(), credential(claims))).status).toBe('AUTHENTICATED');
    // There is no password, so this is the only way in.
    expect((await client.fail(users.unlinkAccount, { params: { provider: 'google' } })).code).toBe(
      'LAST_SIGN_IN_METHOD',
    );
  });

  it('refuses tokens that are not for us, not from the provider, old, used or without our nonce', async () => {
    const now = Math.floor(app.clock.now().getTime() / 1000);
    expect(await refused(credential({ ...person(), aud: 'another-app' }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused(credential({ ...person(), iss: 'https://evil.test' }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused(credential({ ...person(), exp: now - 600 }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused(credential(person(), { key: stranger.privateKey }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused(credential(person(), { kid: 'k2' }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused(credential(person(), { alg: 'none' }))).toBe('OAUTH_TOKEN_INVALID');
    expect(await refused({ ...credential(person()), nonce: randomUUID() })).toBe('OAUTH_TOKEN_INVALID');
    const once = credential(person());
    await signIn(app.client(), once);
    expect(await refused(once)).toBe('OAUTH_TOKEN_INVALID');
  });

  it('accepts the hashed nonce of a native Apple client and an unverified address only as no address', async () => {
    const nonce = randomUUID();
    const hashed = createHash('sha256').update(nonce).digest('hex');
    const claims = { ...person(), email_verified: false, nonce: hashed };
    const client = app.client();
    const step = await signIn(client, { idToken: idToken(claims), nonce });
    expect(step.status).toBe('PROFILE_REQUIRED');
  });

  it('says that Apple is not configured', async () => {
    const error = await app
      .client()
      .fail(auth.oauthSignIn, { params: { provider: 'apple' }, body: credential(person()) });
    expect(error).toMatchObject({ status: 503, code: 'INTEGRATION_AWAITING_CONFIGURATION' });
    const { providers } = await app.client().call(auth.config);
    expect(providers).toEqual([
      { provider: 'google', status: 'AVAILABLE', clientId: CLIENT_ID },
      { provider: 'apple', status: 'AWAITING_CONFIGURATION', clientId: null },
    ]);
  });
});

describe('changing the address', () => {
  it('needs a link from the new address and tells the old one', async () => {
    const user = await app.make.user();
    const { client } = await app.make.signIn(user);
    const next = `new-${randomUUID()}@example.test`;
    await client.call(users.requestEmailChange, { body: { newEmail: next } });
    expect(await client.call(users.getMe)).toMatchObject({ email: user.email });
    const { token } = (await app.mail(next))!;
    await app.client().call(users.confirmEmailChange, { body: { token: token! } });
    expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe(next);
    expect(await app.mail(user.email!)).not.toBeNull();
    expect((await app.client().fail(users.confirmEmailChange, { body: { token: token! } })).code).toBe(
      'LINK_INVALID',
    );
  });

  it('does not reveal that the new address is taken', async () => {
    const taken = await app.make.user();
    const { client } = await app.make.signedIn();
    await client.call(users.requestEmailChange, { body: { newEmail: taken.email! } });
    expect((await app.mail(taken.email!))?.token ?? null).toBeNull();
  });

  it('expires', async () => {
    const { client } = await app.make.signedIn();
    const next = `late-${randomUUID()}@example.test`;
    await client.call(users.requestEmailChange, { body: { newEmail: next } });
    const { token } = (await app.mail(next))!;
    app.clock.advance(25 * 60 * MINUTE);
    expect((await app.client().fail(users.confirmEmailChange, { body: { token: token! } })).code).toBe(
      'LINK_INVALID',
    );
  });
});
