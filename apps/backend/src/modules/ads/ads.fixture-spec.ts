import {
  routes,
  type AdEligibility,
  type AdSession,
  type AdSessionCreated,
  type AdSessionReportRequest,
} from '@platform/contracts';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { PrismaClient, type Prisma, type User } from '@prisma/client';
import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { SignedIn, TestApp, TestError } from '../../../test/harness';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { actorOf } from '../access/titles.fixture-spec';
import { AdProvidersService } from './ad-providers.service';
import { AdmobKeys, type AdmobKey } from './admob';
import { AdsService } from './ads.service';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

/** Rewarded ads as AdMob delivers them, signed with a key pair that the test makes (flagged is_test). */

const { wallet } = routes;

export const TEST_KEY_ID = '7001';
export const TEST_UNIT = 'ca-app-pub-3940256099942544/5224354917';
export const COUNTRY = 'KG';
const ownKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
/** A key that AdMob never published. */
const strangerKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

/** The only key the verifier finds in tests. Production refuses it because it is a test key. */
export class TestAdmobKeys {
  find(keyId: string): Promise<AdmobKey | null> {
    const pem = ownKey.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    return Promise.resolve(keyId === TEST_KEY_ID ? { keyId, pem, isTest: true } : null);
  }
}

export const withTestKeys = (builder: TestingModuleBuilder): TestingModuleBuilder =>
  builder.overrideProvider(AdmobKeys).useValue(new TestAdmobKeys());

export interface Callback {
  adUnit?: string;
  customData: string | null;
  userId: string | null;
  transactionId?: string;
  /** When the network granted the reward. */
  timestamp: Date;
}

export type Forgery = 'WRONG_KEY' | 'CHANGED_PARAMETER' | 'NO_SIGNATURE';

/** The query of a callback as AdMob sends it: the signed part, then `signature` and `key_id`. */
export function signedQuery(callback: Callback, forgery?: Forgery): string {
  const params = new URLSearchParams({
    ad_network: '5450213213286189855',
    ad_unit: callback.adUnit ?? TEST_UNIT,
    ...(callback.customData ? { custom_data: callback.customData } : {}),
    reward_amount: '1',
    reward_item: 'Episode',
    timestamp: String(callback.timestamp.getTime()),
    transaction_id: callback.transactionId ?? randomUUID().replaceAll('-', ''),
    ...(callback.userId ? { user_id: callback.userId } : {}),
  });
  const message = params.toString();
  const key: KeyObject = forgery === 'WRONG_KEY' ? strangerKey.privateKey : ownKey.privateKey;
  const signature = sign('sha256', Buffer.from(message), { key, dsaEncoding: 'der' }).toString('base64url');
  if (forgery === 'NO_SIGNATURE') return `${message}&key_id=${TEST_KEY_ID}`;
  const sent = forgery === 'CHANGED_PARAMETER' ? message.replace('reward_amount=1', 'reward_amount=9') : message;
  return `${sent}&signature=${signature}&key_id=${TEST_KEY_ID}`;
}

/** AdMob is live for Android with Google's sample unit, as the owner leaves it through A20. */
export async function enableAdmob(app: TestApp, platform: 'ANDROID' | 'IOS' = 'ANDROID'): Promise<void> {
  const now = app.clock.now();
  await app.prisma.adProvider.update({
    where: { platform_network: { platform, network: 'ADMOB' } },
    data: {
      status: 'ACTIVE',
      config: { appId: 'ca-app-pub-3940256099942544~3347511713' },
      contentUnlockApproved: true,
      policySourceUrl: 'https://support.google.com/admob/answer/6128543',
      policyCheckedAt: now,
    },
  });
  await app.prisma.adPlacement.upsert({
    where: { network_adUnitId: { network: 'ADMOB', adUnitId: platform === 'ANDROID' ? TEST_UNIT : `${TEST_UNIT}-ios` } },
    create: {
      key: 'episode_unlock',
      format: 'REWARDED',
      platform,
      network: 'ADMOB',
      adUnitId: platform === 'ANDROID' ? TEST_UNIT : `${TEST_UNIT}-ios`,
      isTestUnit: true,
      enabled: true,
    },
    update: { enabled: true },
  });
  await app.get(AdProvidersService).refresh();
}

/** A test account in Kyrgyzstan on Android, with a fresh session. */
export const viewer = (app: TestApp): Promise<SignedIn> =>
  app.make.signedIn({ countryCode: COUNTRY, platform: 'ANDROID', data: { isTestAccount: true } });

/** One way into the module: the services directly, or the contract routes over HTTP. */
export interface Channel {
  readonly name: 'service' | 'http';
  start(person: SignedIn, episodeId: string, idempotencyKey?: string): Promise<AdSessionCreated>;
  refusal(person: SignedIn, episodeId: string): Promise<Pick<TestError, 'status' | 'code' | 'details'>>;
  report(person: SignedIn, adSessionId: string, event: AdSessionReportRequest['event']): Promise<AdSession>;
  /** Delivers a signed proof of the network and processes it. */
  prove(session: AdSessionCreated, over?: Partial<Callback>): Promise<void>;
  session(person: SignedIn, adSessionId: string): Promise<AdSession>;
  eligibility(person: SignedIn, episodeId: string): Promise<AdEligibility>;
}

const STATUS: Record<string, number> = {
  REWARD_LIMIT_REACHED: 429,
  AD_COOLDOWN: 429,
  ALREADY_ENTITLED: 409,
  SESSION_IN_PROGRESS: 409,
  UNLOCK_METHOD_UNAVAILABLE: 409,
  IDEMPOTENCY_CONFLICT: 409,
  INVALID_STATE: 409,
  AD_NOT_ELIGIBLE: 403,
  REWARDS_UNAVAILABLE: 403,
  EMAIL_NOT_VERIFIED: 403,
  FEATURE_DISABLED: 403,
  INTEGRATION_AWAITING_CONFIGURATION: 503,
  NOT_FOUND: 404,
};

export function serviceChannel(app: TestApp): Channel {
  const actor = (person: SignedIn): UserActor => actorOf(person.user, { sessionId: person.sessionId });
  const asPerson = <T>(person: SignedIn, fn: () => Promise<T>, key: string | null = null) =>
    app.as(actor(person), fn, {
      platform: person.client.platform,
      countryCode: person.client.countryCode ?? null,
      // The install id that the client sends with every request, as the context middleware hashes it (BR-540).
      installIdHash: app.get(CryptoService).sha256Hex(person.client.installId),
      idempotency: key ? { key, requestHash: key.replaceAll('-', '').repeat(2) } : null,
    });
  const start = (person: SignedIn, episodeId: string, key = randomUUID()) =>
    asPerson(
      person,
      () => app.get(AdsService).createSession(actor(person), { purpose: 'CONTENT_UNLOCK', episodeId }),
      key,
    );
  return {
    name: 'service',
    start,
    async refusal(person, episodeId) {
      try {
        await start(person, episodeId);
      } catch (error) {
        const { code, details } = error as { code: string; details: unknown };
        return { status: STATUS[code] ?? 0, code: code as TestError['code'], details };
      }
      throw new Error('The attempt started');
    },
    report: (person, adSessionId, event) =>
      asPerson(person, () => app.get(RewardedUnlocksService).report(actor(person), adSessionId, { event })),
    async prove(session, over = {}) {
      const callback = { ...callbackOf(app, session), ...over };
      await app.asSystem(() =>
        app.get(RewardedUnlocksService).complete({
          network: 'ADMOB',
          providerEventId: callback.transactionId!,
          adSessionId: callback.customData!,
          userId: callback.userId!,
          adUnit: callback.adUnit!,
          occurredAt: callback.timestamp,
          isTest: true,
        }),
      );
    },
    session: (person, adSessionId) =>
      asPerson(person, () => app.get(RewardedUnlocksService).ownView(actor(person), adSessionId)),
    eligibility: (person, episodeId) =>
      asPerson(person, () =>
        app.get(AdsService).eligibility(actor(person), { purpose: 'CONTENT_UNLOCK', episodeId }),
      ),
  };
}

export function httpChannel(app: TestApp): Channel {
  const body = (episodeId: string) => ({ purpose: 'CONTENT_UNLOCK' as const, episodeId });
  return {
    name: 'http',
    start: (person, episodeId, idempotencyKey) =>
      person.client.call(wallet.createAdSession, {
        body: body(episodeId),
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }),
    refusal: (person, episodeId) => person.client.fail(wallet.createAdSession, { body: body(episodeId) }),
    report: (person, adSessionId, event) =>
      person.client.call(wallet.reportAdSession, { params: { adSessionId }, body: { event } }),
    async prove(session, over = {}) {
      const { status, body: answer } = await deliver(app, signedQuery({ ...callbackOf(app, session), ...over }));
      if (status !== 200) throw new Error(`The callback answered ${status}: ${JSON.stringify(answer)}`);
      await app.jobs.drain(['webhooks.process']);
    },
    session: (person, adSessionId) => person.client.call(wallet.getAdSession, { params: { adSessionId } }),
    eligibility: (person, episodeId) =>
      person.client.call(wallet.getAdEligibility, { query: { purpose: 'CONTENT_UNLOCK', episodeId } }),
  };
}

/** The callback that AdMob sends for this session now. */
export function callbackOf(app: TestApp, session: AdSessionCreated): Callback {
  return {
    adUnit: session.placement.adUnitId,
    customData: session.ssv.customData,
    userId: session.ssv.userId,
    transactionId: randomUUID().replaceAll('-', ''),
    timestamp: app.clock.now(),
  };
}

/** GET /ads/ssv/admob from a network address of its own, as Google calls. */
export const deliver = (app: TestApp, query: string) =>
  app.client().request('GET', `/api/v1/ads/ssv/admob?${query}`);

export const counterOf = (app: TestApp, user: Pick<User, 'id'>) =>
  app.prisma.dailyRewardCounter.findMany({ where: { userId: user.id }, orderBy: { rewardDay: 'asc' } });

export const unlocksOf = (app: TestApp, user: Pick<User, 'id'>) =>
  app.prisma.rewardedUnlock.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });

/**
 * Runs `work` while a connection outside the pool of the API holds the reward counter of the person, and lets go only
 * once `count` transactions of the API wait for that lock at the same moment. Then they all run against each other.
 */
export const atOnce = <T>(userId: string, count: number, work: () => Promise<T>): Promise<T> =>
  whileHeld(
    (tx) => tx.$executeRaw`SELECT app_lock_reward_counter(${userId}::uuid)`,
    (db) => waitersOf(db, userId),
    count,
    work,
  );

/**
 * The same with the wallet row of the person: a coin unlock locks it first, a rewarded unlock after its own locks. Both
 * must wait for it, or the two could pay for the same episode.
 */
export const atOnceOnWallet = <T>(userId: string, count: number, work: () => Promise<T>): Promise<T> =>
  whileHeld(
    (tx) => tx.$queryRaw`SELECT 1 FROM coin_wallets WHERE user_id = ${userId}::uuid FOR UPDATE`,
    lockWaiters,
    count,
    work,
  );

/** Holder and watcher have a connection each outside the pool of the API, which the waiters may fill completely. */
async function whileHeld<T>(
  take: (tx: Prisma.TransactionClient) => Promise<unknown>,
  waiting: (watcher: PrismaClient) => Promise<number>,
  count: number,
  work: () => Promise<T>,
): Promise<T> {
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('connection_limit', '1');
  const holder = new PrismaClient({ datasourceUrl: url.toString() });
  const watcher = new PrismaClient({ datasourceUrl: url.toString() });
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let held = (): void => undefined;
  const isHeld = new Promise<void>((resolve) => (held = resolve));
  const holding = holder.$transaction(
    async (tx) => {
      await take(tx);
      held();
      await released;
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
  try {
    await Promise.race([isHeld, holding]);
    const running = work();
    // Awaited below; a failure before the release must not stay unhandled while the waiters are counted.
    running.catch(() => undefined);
    const deadline = Date.now() + 60_000;
    for (let waiters = 0; waiters < count; waiters = await waiting(watcher)) {
      if (Date.now() > deadline) throw new Error(`Only ${waiters} of ${count} transactions waited at the same moment`);
      await sleep(25);
    }
    release();
    await holding;
    return await running;
  } finally {
    release();
    await holding.catch(() => undefined);
    await holder.$disconnect();
    await watcher.$disconnect();
  }
}

/** Connections of this test database that wait for any lock. The holder itself does not wait. */
async function lockWaiters(db: PrismaClient): Promise<number> {
  const [row] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  return row!.n;
}

/** Transactions that wait for the counter lock of this person (`app_lock_reward_counter`). */
async function waitersOf(db: PrismaClient, userId: string): Promise<number> {
  const [row] = await db.$queryRaw<{ n: number }[]>`
    WITH k AS (SELECT hashtextextended('reward-counter:' || ${userId}, 0) AS key)
    SELECT count(*)::int AS n FROM pg_locks l, k
     WHERE l.locktype = 'advisory' AND NOT l.granted AND l.objsubid = 1
       AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
       AND l.classid::bigint = (k.key >> 32) & 4294967295 AND l.objid::bigint = k.key & 4294967295`;
  return row!.n;
}
