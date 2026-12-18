import { Injectable } from '@nestjs/common';
import { verify } from 'node:crypto';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { SafeHttpClient } from '../../kernel/http-client/safe-http.client';

/** AdMob server-side verification (BR-503): https://developers.google.com/admob/android/ssv */
const KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';
const KEYS_HOST = 'www.gstatic.com';
/** Google allows a cache of at most 24 hours. */
const KEYS_TTL_SECONDS = 24 * 3600;

/**
 * Google's publisher of sample units (https://developers.google.com/admob/android/test-ads): every unit under it, the
 * rewarded ones included, serves only test ads. They never open real content and never count as revenue.
 */
export const ADMOB_SAMPLE_PUBLISHER = 'ca-app-pub-3940256099942544/';

export const isAdmobSampleUnit = (adUnitId: string): boolean => adUnitId.startsWith(ADMOB_SAMPLE_PUBLISHER);

export interface AdmobKey {
  keyId: string;
  /** SPKI public key, P-256. */
  pem: string;
  /** A key that a test made. Production refuses it. */
  isTest: boolean;
}

/** The signed parameters of one callback. */
export interface AdmobCallback {
  adUnit: string;
  /** Our ad session id (`custom_data`). Empty in the test callback of the AdMob console. */
  customData: string | null;
  userId: string | null;
  transactionId: string;
  /** When the network granted the reward. */
  timestamp: Date;
  rewardAmount: number | null;
}

/** Public keys of AdMob. Tests replace this class; nothing else in the verification is replaceable. */
@Injectable()
export class AdmobKeys {
  constructor(
    private readonly http: SafeHttpClient,
    private readonly cache: CacheService,
  ) {}

  async find(keyId: string): Promise<AdmobKey | null> {
    const known = (await this.load()).find((key) => key.keyId === keyId);
    if (known) return known;
    // At most one extra download per minute, so invented key ids cannot make us call Google.
    const mayRetry = await this.cache.wrap('admob-keys-retry', 60, async () => {
      await this.cache.delete('admob-keys');
      return true;
    });
    return mayRetry ? ((await this.load()).find((key) => key.keyId === keyId) ?? null) : null;
  }

  private load(): Promise<AdmobKey[]> {
    return this.cache.wrap('admob-keys', KEYS_TTL_SECONDS, async () => {
      const { status, body } = await this.http.request(KEYS_URL, { allowedHosts: [KEYS_HOST], timeoutMs: 5_000 });
      if (status !== 200) throw new Error(`AdMob answered ${status} for its verifier keys`);
      const { keys } = JSON.parse(body.toString('utf8')) as { keys?: { keyId?: unknown; pem?: unknown }[] };
      const usable = (keys ?? []).filter(
        (key): key is { keyId: number | string; pem: string } =>
          (typeof key.keyId === 'number' || typeof key.keyId === 'string') && typeof key.pem === 'string',
      );
      if (usable.length === 0) throw new Error('AdMob sent no verifier keys');
      return usable.map((key) => ({ keyId: String(key.keyId), pem: key.pem, isTest: false }));
    });
  }
}

const invalid = () => new AppError('WEBHOOK_SIGNATURE_INVALID');

/**
 * Checks the ECDSA signature of a callback over the exact received query: everything before `&signature=` is signed,
 * `signature` and `key_id` are the last two parameters. There is no switch that skips it.
 */
@Injectable()
export class AdmobVerifier {
  constructor(
    private readonly keys: AdmobKeys,
    private readonly config: AppConfig,
  ) {}

  /** Throws WEBHOOK_SIGNATURE_INVALID. */
  async verify(rawQuery: string): Promise<{ callback: AdmobCallback; isTest: boolean }> {
    const at = rawQuery.indexOf('&signature=');
    if (at <= 0) throw invalid();
    const tail = new URLSearchParams(rawQuery.slice(at + 1));
    const signature = tail.get('signature');
    const keyId = tail.get('key_id');
    if (!signature || !keyId || [...tail.keys()].length !== 2) throw invalid();
    const key = await this.keys.find(keyId);
    if (!key || (key.isTest && this.config.isProduction)) throw invalid();
    const message = rawQuery.slice(0, at);
    let isValid = false;
    try {
      isValid = verify(
        'sha256',
        Buffer.from(message, 'utf8'),
        { key: key.pem, dsaEncoding: 'der' },
        Buffer.from(signature, 'base64url'),
      );
    } catch {
      throw invalid();
    }
    if (!isValid) throw invalid();
    const callback = parseAdmobCallback(message);
    if (!callback) throw invalid();
    return { callback, isTest: key.isTest || isAdmobSampleUnit(callback.adUnit) };
  }
}

/** The parameters of a query whose signature was checked, at intake or when it was stored. Null when unusable. */
export function parseAdmobCallback(query: string): AdmobCallback | null {
  const params = new URLSearchParams(query.split('&signature=')[0]);
  const adUnit = params.get('ad_unit');
  const transactionId = params.get('transaction_id');
  const millis = Number(params.get('timestamp'));
  if (!adUnit || !transactionId || transactionId.length > 128 || !Number.isSafeInteger(millis)) return null;
  const amount = Number(params.get('reward_amount'));
  return {
    adUnit,
    customData: params.get('custom_data') || null,
    userId: params.get('user_id') || null,
    transactionId,
    timestamp: new Date(millis),
    rewardAmount: Number.isSafeInteger(amount) ? amount : null,
  };
}
