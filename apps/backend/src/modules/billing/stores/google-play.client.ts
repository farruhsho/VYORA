import { Injectable, Logger } from '@nestjs/common';
import { createPrivateKey, createPublicKey, sign, verify, type JsonWebKey } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error';
import { CacheService } from '../../../kernel/cache/cache.service';
import { Clock } from '../../../kernel/clock/clock';
import { SafeHttpClient } from '../../../kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../../kernel/integrations/integration-vault';

export const GOOGLE_VAULT_KEY = 'google-play';

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const HOSTS = ['oauth2.googleapis.com', 'androidpublisher.googleapis.com', 'www.googleapis.com'];

export interface GoogleCredentials {
  packageName: string;
  clientEmail: string;
  privateKeyPem: string;
  /** Audience of the Pub/Sub push subscription (RTDN). */
  rtdnAudience: string;
  /**
   * Service account that signs the push requests. Null: any Google-signed token for the audience, so a push is only a
   * hint: purchases are read from the API and voids confirmed through purchases.voidedpurchases before they count.
   */
  rtdnServiceAccount: string | null;
}

/** https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.products */
export interface ProductPurchase {
  orderId?: string;
  /** 0 purchased, 1 cancelled, 2 pending. */
  purchaseState?: number;
  /** 0 not consumed yet, 1 consumed. */
  consumptionState?: number;
  /** 0 not acknowledged, 1 acknowledged. */
  acknowledgementState?: number;
  purchaseTimeMillis?: string;
  /** Present for test (0, license testers), promo (1) and rewarded (2) purchases. */
  purchaseType?: number;
  obfuscatedExternalAccountId?: string;
  regionCode?: string;
  productId?: string;
  quantity?: number;
}

/** https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.voidedpurchases */
export interface VoidedPurchase {
  purchaseToken?: string;
  orderId?: string;
  voidedTimeMillis?: string;
  voidedSource?: number;
  voidedReason?: number;
  refundType?: number;
}

/**
 * Google Play Developer API with the service account the owner entered (vault `google-play`, or
 * GOOGLE_PLAY_PACKAGE_NAME + GOOGLE_PLAY_SERVICE_ACCOUNT_JSON). Every call goes through SafeHttpClient; the access
 * token is signed here (RFC 7523) and cached for 50 minutes.
 */
@Injectable()
export class GooglePlayClient {
  private readonly logger = new Logger(GooglePlayClient.name);

  constructor(
    private readonly vault: IntegrationVault,
    private readonly http: SafeHttpClient,
    private readonly cache: CacheService,
    private readonly clock: Clock,
  ) {}

  /** Null = AWAITING_CONFIGURATION. */
  async credentials(): Promise<GoogleCredentials | null> {
    const fields = await this.vault.get(GOOGLE_VAULT_KEY);
    if (!fields?.package_name || !fields.service_account_json || !fields.rtdn_audience) return null;
    let account: { client_email?: unknown; private_key?: unknown };
    try {
      account = JSON.parse(fields.service_account_json) as typeof account;
    } catch {
      return null;
    }
    if (typeof account.client_email !== 'string' || typeof account.private_key !== 'string') return null;
    return {
      packageName: fields.package_name.trim(),
      clientEmail: account.client_email,
      privateKeyPem: account.private_key,
      rtdnAudience: fields.rtdn_audience.trim(),
      rtdnServiceAccount: fields.rtdn_service_account?.trim() || null,
    };
  }

  async require(): Promise<GoogleCredentials> {
    const credentials = await this.credentials();
    if (!credentials) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: GOOGLE_VAULT_KEY });
    return credentials;
  }

  /** Null when Google does not know the token (404 or 410). */
  async productPurchase(productId: string, purchaseToken: string): Promise<ProductPurchase | null> {
    const credentials = await this.require();
    const url = `${API}/${enc(credentials.packageName)}/purchases/products/${enc(productId)}/tokens/${enc(purchaseToken)}`;
    const { status, body } = await this.call(credentials, 'GET', url);
    if (status === 404 || status === 410 || status === 400) return null;
    if (status !== 200) throw new Error(`Google Play answered ${status} for a product purchase`);
    return JSON.parse(body.toString('utf8')) as ProductPurchase;
  }

  /**
   * The voided purchase from Google's own list (purchases.voidedpurchases), found by purchase token or order id. A push
   * notification only says that something was voided; anyone can get a Google-signed push token for an audience, so a
   * void is applied only once Google's API lists it. Null when the list does not have it (yet).
   */
  async voidedPurchase(match: { purchaseToken?: string; orderId?: string }, since: Date): Promise<VoidedPurchase | null> {
    if (!match.purchaseToken && !match.orderId) return null;
    const credentials = await this.require();
    // Google keeps 30 days of voids; the notification comes when the void happens, so a day before it is enough.
    const floor = this.clock.now().getTime() - 29 * 86_400_000;
    const startTime = Math.max(floor, since.getTime() - 86_400_000);
    let pageToken: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const query = new URLSearchParams({ startTime: String(startTime), type: '0', maxResults: '1000' });
      if (pageToken) query.set('token', pageToken);
      const url = `${API}/${enc(credentials.packageName)}/purchases/voidedpurchases?${query.toString()}`;
      const { status, body } = await this.call(credentials, 'GET', url);
      if (status !== 200) throw new Error(`Google Play answered ${status} for voided purchases`);
      const answer = JSON.parse(body.toString('utf8')) as {
        voidedPurchases?: VoidedPurchase[];
        tokenPagination?: { nextPageToken?: string };
      };
      const found = (answer.voidedPurchases ?? []).find(
        (row) =>
          (match.purchaseToken !== undefined && row.purchaseToken === match.purchaseToken) ||
          (match.orderId !== undefined && row.orderId === match.orderId),
      );
      if (found) return found;
      pageToken = answer.tokenPagination?.nextPageToken;
      if (!pageToken) return null;
    }
    return null;
  }

  /** Coins are consumable: consumed once they are credited, so the same product can be bought again (BR-406). */
  async consume(productId: string, purchaseToken: string): Promise<void> {
    const credentials = await this.require();
    const url = `${API}/${enc(credentials.packageName)}/purchases/products/${enc(productId)}/tokens/${enc(purchaseToken)}:consume`;
    const { status } = await this.call(credentials, 'POST', url, '');
    if (status !== 200 && status !== 204) throw new Error(`Google Play answered ${status} to consume`);
  }

  /** Read-only call that proves the package name and the access of the service account. */
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const credentials = await this.credentials();
    if (!credentials) return { ok: false, message: 'Package name, service account or RTDN audience is missing' };
    try {
      const url = `${API}/${enc(credentials.packageName)}/purchases/voidedpurchases?maxResults=1`;
      const { status } = await this.call(credentials, 'GET', url);
      return status === 200
        ? { ok: true, message: 'Google Play answered for the package' }
        : { ok: false, message: `Google Play answered ${status}: check the package name and the access of the service account` };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * The OIDC token Pub/Sub sends with a push (RTDN): Google's signature, issuer, the audience the owner set on the push
   * subscription, and the e-mail of its service account. Throws WEBHOOK_SIGNATURE_INVALID.
   */
  async verifyPushToken(authorization: string | undefined): Promise<void> {
    const credentials = await this.require();
    const token = /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    const [head = '', body = '', signature = ''] = token.split('.');
    try {
      const header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8')) as { alg?: unknown; kid?: unknown };
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('header');
      const jwk = (await this.googleKeys()).find((key) => key.kid === header.kid);
      if (!jwk) throw new Error('key');
      const key = createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' });
      if (!verify('sha256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) throw new Error('signature');
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>;
      const now = Math.floor(this.clock.now().getTime() / 1000);
      const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw new Error('issuer');
      if (!audiences.includes(credentials.rtdnAudience)) throw new Error('audience');
      if (typeof claims.exp !== 'number' || claims.exp + 60 < now) throw new Error('expired');
      if (typeof claims.iat === 'number' && claims.iat - 60 > now) throw new Error('future');
      if (claims.email_verified !== true) throw new Error('unverified');
      if (credentials.rtdnServiceAccount && claims.email !== credentials.rtdnServiceAccount) throw new Error('account');
    } catch {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    }
  }

  /** Google's public keys (the same set signs Pub/Sub push tokens). Tests replace this method. */
  protected async googleKeys(): Promise<(JsonWebKey & { kid?: string })[]> {
    return this.cache.wrap('jwks:google-pubsub', 6 * 3600, async () => {
      const { status, body } = await this.http.request(CERTS_URL, { allowedHosts: HOSTS, timeoutMs: 5_000 });
      if (status !== 200) throw new Error(`Google answered ${status} for its public keys`);
      const { keys } = JSON.parse(body.toString('utf8')) as { keys?: (JsonWebKey & { kid?: string })[] };
      if (!Array.isArray(keys) || keys.length === 0) throw new Error('Google sent no public keys');
      return keys;
    });
  }

  private async call(credentials: GoogleCredentials, method: 'GET' | 'POST', url: string, body?: string) {
    const token = await this.accessToken(credentials);
    return this.http.request(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body } : {}),
      allowedHosts: HOSTS,
      timeoutMs: 10_000,
    });
  }

  private async accessToken(credentials: GoogleCredentials): Promise<string> {
    const key = `google-play-token:${credentials.clientEmail}`;
    const cached = await this.cache.get<string>(key);
    if (cached) return cached;
    const now = Math.floor(this.clock.now().getTime() / 1000);
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const head = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
      iss: credentials.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    let assertion: string;
    try {
      assertion = `${head}.${sign('sha256', Buffer.from(head), createPrivateKey(credentials.privateKeyPem)).toString('base64url')}`;
    } catch {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: GOOGLE_VAULT_KEY });
    }
    const { status, body } = await this.http.request(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      allowedHosts: HOSTS,
      timeoutMs: 10_000,
    });
    if (status !== 200) {
      this.logger.warn(`Google refused the service account token (${status})`);
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: GOOGLE_VAULT_KEY });
    }
    const { access_token: accessToken } = JSON.parse(body.toString('utf8')) as { access_token?: string };
    if (!accessToken) throw new Error('Google sent no access token');
    await this.cache.set(key, accessToken, 50 * 60);
    return accessToken;
  }
}

const enc = encodeURIComponent;
