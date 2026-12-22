import type { OAuthCredential } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createPublicKey, type JsonWebKey } from 'node:crypto';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { SafeHttpClient } from '../../kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { HOUR } from '../../kernel/util/time';

export type OAuthProviderKey = 'google' | 'apple';

export interface ProviderIdentity {
  provider: OAuthProviderKey;
  subject: string;
  /** Only an address that the provider has verified. */
  email: string | null;
  isPrivateRelay: boolean;
  name: string | null;
}

interface ProviderSpec {
  issuers: readonly [string, ...string[]];
  jwksUrl: string;
  host: string;
  vaultKey: string;
  env: 'GOOGLE_OAUTH_CLIENT_IDS' | 'APPLE_SIGN_IN_CLIENT_IDS';
}

/** https://developers.google.com/identity/openid-connect and https://developer.apple.com/documentation/signinwithapplerestapi */
const PROVIDERS: Record<OAuthProviderKey, ProviderSpec> = {
  google: {
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    host: 'www.googleapis.com',
    vaultKey: 'google-sign-in',
    env: 'GOOGLE_OAUTH_CLIENT_IDS',
  },
  apple: {
    issuers: ['https://appleid.apple.com'],
    jwksUrl: 'https://appleid.apple.com/auth/keys',
    host: 'appleid.apple.com',
    vaultKey: 'apple-sign-in',
    env: 'APPLE_SIGN_IN_CLIENT_IDS',
  },
};

const APPLE_EVENTS = ['email-disabled', 'email-enabled', 'consent-revoked', 'account-delete'] as const;
export interface AppleSignInEvent {
  type: (typeof APPLE_EVENTS)[number];
  /** The Apple user id, `oauth_accounts.provider_subject`. */
  subject: string;
  eventTime: number | null;
  /** Hash of the notification, to process each once. */
  tokenId: string;
}

type Jwk = JsonWebKey & { kid?: string; kty?: string; use?: string };
interface Claims {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  is_private_email?: unknown;
  nonce?: unknown;
  name?: unknown;
  exp?: unknown;
}

/** Public keys of a provider. Tests replace it; nothing else in the verification is replaceable. */
@Injectable()
export class ProviderKeys {
  constructor(
    private readonly http: SafeHttpClient,
    private readonly cache: CacheService,
  ) {}

  /** `refresh` after a key rotation of the provider, when a token names a key that we do not know. */
  async find(provider: OAuthProviderKey, kid: string): Promise<Jwk | null> {
    const known = (await this.load(provider)).find((key) => key.kid === kid);
    if (known) return known;
    // At most one extra request per minute, so tokens with invented key ids cannot make us call the provider.
    const allowed = await this.cache.wrap(`jwks-retry:${provider}`, 60, async () => {
      await this.cache.delete(`jwks:${provider}`);
      return true;
    });
    return allowed ? ((await this.load(provider)).find((key) => key.kid === kid) ?? null) : null;
  }

  private load(provider: OAuthProviderKey): Promise<Jwk[]> {
    const { jwksUrl, host } = PROVIDERS[provider];
    return this.cache.wrap(`jwks:${provider}`, 6 * 3600, async () => {
      const { status, body } = await this.http.request(jwksUrl, { allowedHosts: [host], timeoutMs: 5_000 });
      if (status !== 200) throw new Error(`${provider} answered ${status} for its public keys`);
      const { keys } = JSON.parse(body.toString('utf8')) as { keys?: Jwk[] };
      if (!Array.isArray(keys) || keys.length === 0) throw new Error(`${provider} sent no public keys`);
      return keys;
    });
  }
}

/** Checks the identity tokens of Google and Apple: signature, issuer, audience, time and nonce (ASVS V10). */
@Injectable()
export class OidcVerifier {
  constructor(
    private readonly jwt: JwtService,
    private readonly keys: ProviderKeys,
    private readonly config: AppConfig,
    private readonly vault: IntegrationVault,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
  ) {}

  /** Client ids of our apps at the provider. Empty: the founder has not registered them yet. */
  async clientIds(provider: OAuthProviderKey): Promise<readonly string[]> {
    const { env, vaultKey } = PROVIDERS[provider];
    const configured = this.config.get(env);
    if (configured.length > 0) return configured;
    const fields = await this.vault.get(vaultKey);
    return Object.entries(fields ?? {})
      .filter(([name]) => /client.?ids?$/i.test(name))
      .flatMap(([, value]) => value.split(','))
      .map((id) => id.trim())
      .filter(Boolean);
  }

  /** Throws INTEGRATION_AWAITING_CONFIGURATION or OAUTH_TOKEN_INVALID. */
  async verify(provider: OAuthProviderKey, credential: OAuthCredential): Promise<ProviderIdentity> {
    const audience = await this.clientIds(provider);
    if (audience.length === 0) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: PROVIDERS[provider].vaultKey });
    }
    const claims = await this.claimsOf(provider, credential.idToken, audience);
    const { nonce } = credential;
    // Native Apple sign-in sends the hash of the nonce, the web flows send it as it is.
    const nonceMatches =
      typeof claims.nonce === 'string' &&
      (this.crypto.safeEqual(claims.nonce, nonce) ||
        this.crypto.safeEqual(claims.nonce, this.crypto.sha256Hex(nonce)));
    if (
      !nonceMatches ||
      typeof claims.sub !== 'string' ||
      claims.sub.length === 0 ||
      claims.sub.length > 255
    ) {
      throw new AppError('OAUTH_TOKEN_INVALID');
    }
    await this.refuseSecondUse(credential.idToken);
    const verified = claims.email_verified === true || claims.email_verified === 'true';
    return {
      provider,
      subject: claims.sub,
      email: verified && typeof claims.email === 'string' && claims.email.length <= 254 ? claims.email : null,
      isPrivateRelay: claims.is_private_email === true || claims.is_private_email === 'true',
      name: typeof claims.name === 'string' ? claims.name.trim().slice(0, 50) || null : null,
    };
  }

  /**
   * A Sign in with Apple server-to-server notification: a JWT that Apple signs with the same keys as the identity
   * tokens, for one of our client ids. Returns its `events` claim. Throws INTEGRATION_AWAITING_CONFIGURATION or
   * WEBHOOK_SIGNATURE_INVALID.
   */
  async appleNotification(token: string): Promise<AppleSignInEvent> {
    const audience = await this.clientIds('apple');
    if (audience.length === 0) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: PROVIDERS.apple.vaultKey });
    }
    let claims: Claims & { events?: unknown };
    try {
      claims = await this.claimsOf('apple', token, audience);
    } catch {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    }
    let events: Record<string, unknown>;
    try {
      events = (typeof claims.events === 'string' ? JSON.parse(claims.events) : claims.events) as Record<string, unknown>;
    } catch {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    }
    const type = events?.type;
    if (typeof events?.sub !== 'string' || !APPLE_EVENTS.includes(type as AppleSignInEvent['type'])) {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    }
    return {
      type: type as AppleSignInEvent['type'],
      subject: events.sub,
      eventTime: typeof events.event_time === 'number' ? events.event_time : null,
      tokenId: this.crypto.hashToken(token),
    };
  }

  private async claimsOf(
    provider: OAuthProviderKey,
    idToken: string,
    audience: readonly string[],
  ): Promise<Claims> {
    const decoded = this.jwt.decode<{ header?: { kid?: unknown; alg?: unknown } } | null>(idToken, {
      complete: true,
    });
    const { kid, alg } = decoded?.header ?? {};
    if (typeof kid !== 'string' || alg !== 'RS256') throw new AppError('OAUTH_TOKEN_INVALID');
    const jwk = await this.keys.find(provider, kid);
    if (!jwk || jwk.kty !== 'RSA') throw new AppError('OAUTH_TOKEN_INVALID');
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'pem' });
    try {
      return await this.jwt.verifyAsync<Claims & object>(idToken, {
        publicKey,
        algorithms: ['RS256'],
        audience: audience as [string, ...string[]],
        issuer: [...PROVIDERS[provider].issuers],
        clockTimestamp: Math.floor(this.clock.now().getTime() / 1000),
        clockTolerance: 60,
        maxAge: '1h',
      });
    } catch {
      throw new AppError('OAUTH_TOKEN_INVALID');
    }
  }

  /** The nonce of the client protects its own flow. This stops a token that was read in a log from working again here. */
  private async refuseSecondUse(idToken: string): Promise<void> {
    const key = `id-token:${this.crypto.hashToken(idToken)}`;
    if (await this.cache.get<boolean>(key)) throw new AppError('OAUTH_TOKEN_INVALID');
    await this.cache.set(key, true, (HOUR + 60_000) / 1000);
  }
}
