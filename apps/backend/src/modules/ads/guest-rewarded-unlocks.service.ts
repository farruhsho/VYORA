import type {
  AccessRewardQuota,
  AdEligibility,
  AdEligibilityQuery,
  AdSession,
  AdSessionCreated,
  AdSessionReportRequest,
  AdUnlock,
  AdSessionRequest,
  RewardFailureCode,
  SeriesRef,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { GuestAdUnlock } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import type { GuestActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, HOUR, MINUTE, SECOND, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { GuestMergeContributors } from '../auth/auth.types';
import { DevicesService } from '../auth/devices.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { RiskService } from '../security/risk.service';
import type { RiskFlagInput } from '../security/security.types';
import { ConsentsService } from '../users/consents.service';
import { UsersService } from '../users/users.service';
import type { CompleteOutcome, RewardPolicyView, VerifiedAdEvent } from './ads.types';
import { RewardPoliciesService } from './reward-policies.service';
import { RewardedUnlocksService, type OfferGate } from './rewarded-unlocks.service';
import { limitRefusal, quotaView, type LimitRefusal, type QuotaRow } from './reward-quota';
import { TEST_AD_MIN_SECONDS, TEST_AD_UNIT, TEST_NETWORK } from './test-ad-network';

/** The owner switch of D-035. Off (the default of BR-757): a guest gets no ad offer and no ad session. */
export const GUEST_ADS_SETTING = 'guest.rewarded_unlocks_enabled' as const;
/** Networks whose view this server can prove for a guest: its own TEST ad, and AdMob by its signed callback. */
const PROVEN_NETWORKS: readonly string[] = [TEST_NETWORK, 'ADMOB'];
const STARTING = ['PENDING', 'AD_REQUESTED'] as const;
const RUNNING = [...STARTING, 'AD_SHOWN', 'VERIFICATION_PENDING'] as const;
/** BR-542 for guests: at most 3 identities (accounts and guest sessions together) earn on one device in 30 days. */
const MAX_EARNERS = 3;
const EARNER_DAYS = 30;
const LOCKED_TX = { timeoutMs: 60_000 };
const CLOCK_SKEW_MS = MINUTE;
const FAILURES = {
  DISMISSED: 'AD_DISMISSED',
  CANCELLED: 'AD_DISMISSED',
  NO_FILL: 'AD_NOT_AVAILABLE',
  ERROR: 'AD_ERROR',
} as const satisfies Record<string, RewardFailureCode>;
/** The failure codes a viewer may see (BR-545). */
const SHOWN_FAILURE: Partial<Record<RewardFailureCode, NonNullable<AdUnlock['failureCode']>>> = {
  AD_NOT_AVAILABLE: 'AD_NOT_AVAILABLE',
  AD_ERROR: 'AD_ERROR',
  AD_DISMISSED: 'AD_DISMISSED',
  VERIFICATION_TIMEOUT: 'VERIFICATION_TIMEOUT',
  LATE_CALLBACK: 'VERIFICATION_TIMEOUT',
  LIMIT_REACHED: 'LIMIT_REACHED',
  WEEKLY_LIMIT_REACHED: 'LIMIT_REACHED',
  TITLE_LIMIT_REACHED: 'LIMIT_REACHED',
  COOLDOWN: 'LIMIT_REACHED',
  ALREADY_ENTITLED: 'ALREADY_ENTITLED',
  CONTENT_UNAVAILABLE: 'CONTENT_UNAVAILABLE',
};

/** The two keys that hold the limits of a guest: its session and the device it runs on. */
export interface GuestKey {
  guestSessionId: string;
  deviceId: string;
}

/** What the guest and its device used, in the shape of `app_reward_quota`: the higher of the two counts. */
interface GuestQuota extends QuotaRow {
  windowStart: Date;
}

/**
 * Rewarded ads of guests (D-035, BR-757 as amended): one verified ad opens one episode or film without an account,
 * only while the owner switch `guest.rewarded_unlocks_enabled` is on. Nothing financial happens: a guest has no wallet,
 * and no account counter is touched. The limits of the rules (daily, weekly, per title, cooldown) count per guest
 * session AND per device, so a new guest session on the same device starts from what the device already used; at most
 * three identities earn on one device in 30 days, and the device cap of BR-511 counts accounts and guests together.
 * Content opens only after the proof of the network: TEST_WEB (this server, development stands) or an AdMob callback.
 * Networks without a proof never open anything for a guest.
 */
@Injectable()
export class GuestRewardedUnlocks implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly config: AppConfig,
    private readonly settings: SettingsService,
    private readonly access: AccessService,
    private readonly users: UsersService,
    private readonly unlocks: RewardedUnlocksService,
    private readonly policies: RewardPoliciesService,
    private readonly risk: RiskService,
    private readonly consents: ConsentsService,
    private readonly devices: DevicesService,
    private readonly catalog: CatalogReadService,
    private readonly merges: GuestMergeContributors,
  ) {}

  onModuleInit(): void {
    // Nothing moves at the merge: the account reads the live unlocks of its merged guest session (grants.repository.ts).
    // They count, so that a guest who only watched ads is still asked whether to keep them.
    this.merges.register('ads', {
      key: 'ads',
      preview: (guestSessionId) =>
        this.prisma.guestAdUnlock.count({
          where: {
            guestSessionId,
            status: 'UNLOCKED',
            OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: this.clock.now() } }],
          },
        }),
      merge: () => Promise.resolve(),
    });
  }

  async isEnabled(tx?: Tx): Promise<boolean> {
    return tx ? this.settings.getInTx(tx, GUEST_ADS_SETTING) : this.settings.get(GUEST_ADS_SETTING);
  }

  /** A guest without an account may not use these rules: they ask for a verified e-mail or an account age. */
  refusesGuests(policy: RewardPolicyView): boolean {
    return !policy.isEnabled || policy.requireVerifiedEmail || policy.minAccountAgeHours > 0;
  }

  // ---- offer -----------------------------------------------------------------------------------

  /** The limits of a guest for the offer of the locked sheet. Null: this guest gets no offer at all. */
  async offerLimits(
    db: Tx,
    actor: GuestActor,
    gate: Extract<OfferGate, { isOpen: true }>,
    countryCode: string | null,
    at: Date,
    seriesIds: readonly string[],
  ): Promise<{
    policy: RewardPolicyView;
    quotas: Map<string, GuestQuota>;
    day: GuestQuota;
    running: GuestAdUnlock[];
  } | null> {
    if (actor.deviceId === null || !PROVEN_NETWORKS.includes(gate.network.provider.network)) return null;
    if (!(await this.isEnabled(db))) return null;
    const platform = this.context.get().platform;
    const policy = await this.policies.resolve(countryCode, platform, at, db);
    if (this.refusesGuests(policy)) return null;
    const key = { guestSessionId: actor.guestSessionId, deviceId: actor.deviceId };
    const day = await this.quotaRow(db, key, at, null);
    const quotas = new Map<string, GuestQuota>();
    for (const seriesId of seriesIds) quotas.set(seriesId, await this.quotaRow(db, key, at, seriesId));
    const running = await db.guestAdUnlock.findMany({
      where: {
        guestSessionId: actor.guestSessionId,
        status: { in: ['AD_SHOWN', 'VERIFICATION_PENDING'] },
        expiresAt: { gt: at },
      },
    });
    return { policy, quotas, day, running };
  }

  /**
   * The counts of the guest session and of its device for the reward day of `at`; the higher of each pair holds. With a
   * series also the unlocks and the ads in flight for that title.
   */
  async quotaRow(
    db: Tx,
    { guestSessionId, deviceId }: GuestKey,
    at: Date,
    seriesId: string | null,
  ): Promise<GuestQuota> {
    const timeZone = await this.policies.resetTimeZone(db);
    const [row] = await db.$queryRaw<
      {
        sessionUsed: number;
        deviceUsed: number;
        sessionInFlight: number;
        deviceInFlight: number;
        usedThisWeek: number;
        usedForTitle: number;
        inFlightForTitle: number;
        lastUnlockedAt: Date | null;
        rewardDay: Date;
        windowStart: Date;
        resetsAt: Date;
        weekResetsAt: Date;
      }[]
    >`
      WITH w AS (SELECT * FROM app_reward_window(${at}::timestamptz, ${timeZone})),
      mine AS (
        SELECT g.* FROM guest_ad_unlocks g
         WHERE g.guest_session_id = ${guestSessionId}::uuid OR g.device_id = ${deviceId}::uuid)
      SELECT
        (SELECT count(*) FROM mine m, w WHERE m.guest_session_id = ${guestSessionId}::uuid AND m.status = 'UNLOCKED' AND m.reward_day = w.reward_day)::int AS "sessionUsed",
        (SELECT count(*) FROM mine m, w WHERE m.device_id = ${deviceId}::uuid AND m.status = 'UNLOCKED' AND m.reward_day = w.reward_day)::int AS "deviceUsed",
        (SELECT count(*) FROM mine m WHERE m.guest_session_id = ${guestSessionId}::uuid AND m.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED') AND m.expires_at > ${at})::int AS "sessionInFlight",
        (SELECT count(*) FROM mine m WHERE m.device_id = ${deviceId}::uuid AND m.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED') AND m.expires_at > ${at})::int AS "deviceInFlight",
        (SELECT count(*) FROM mine m, w WHERE m.status = 'UNLOCKED'
            AND m.reward_day >= date_trunc('week', w.reward_day::timestamp)::date
            AND m.reward_day < date_trunc('week', w.reward_day::timestamp)::date + 7)::int AS "usedThisWeek",
        (SELECT count(*) FROM mine m, w WHERE m.status = 'UNLOCKED' AND m.reward_day = w.reward_day AND m.series_id = ${seriesId}::uuid)::int AS "usedForTitle",
        (SELECT count(*) FROM mine m WHERE m.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED') AND m.expires_at > ${at} AND m.series_id = ${seriesId}::uuid)::int AS "inFlightForTitle",
        (SELECT max(m.unlocked_at) FROM mine m) AS "lastUnlockedAt",
        w.reward_day AS "rewardDay", w.window_start AS "windowStart", w.window_end AS "resetsAt",
        (date_trunc('week', w.reward_day::timestamp) + interval '7 days') AT TIME ZONE ${timeZone} AS "weekResetsAt"
      FROM w`;
    const r = row!;
    return {
      used: Math.max(r.sessionUsed, r.deviceUsed),
      inFlight: Math.max(r.sessionInFlight, r.deviceInFlight),
      usedThisWeek: r.usedThisWeek,
      usedForTitle: r.usedForTitle,
      inFlightForTitle: r.inFlightForTitle,
      rewardDay: r.rewardDay,
      resetsAt: r.resetsAt,
      weekResetsAt: r.weekResetsAt,
      lastUnlockedAt: r.lastUnlockedAt,
      windowStart: r.windowStart,
    };
  }

  // ---- routes ----------------------------------------------------------------------------------

  async eligibility(actor: GuestActor, query: AdEligibilityQuery): Promise<AdEligibility> {
    const at = this.clock.now();
    const { platform, countryCode } = this.context.get();
    const policy = await this.policies.resolve(countryCode, platform, at);
    const deviceId = actor.deviceId;
    const quota: AccessRewardQuota =
      deviceId === null
        ? quotaView(emptyQuota(at), policy)
        : quotaView(
            await this.quotaRow(this.prisma, { guestSessionId: actor.guestSessionId, deviceId }, at, null),
            policy,
          );
    const answer = (reason: AdEligibility['reason'], retryAt: string | null = null): AdEligibility => ({
      isEligible: reason === null,
      reason,
      retryAt,
      rewardCoins: 0,
      quota,
    });
    if (query.purpose === 'COINS' || query.bundleId !== undefined || !(await this.isEnabled()))
      return answer('NOT_OFFERED');
    const viewer = await this.users.viewerContext(actor, countryCode);
    const { decision } = await this.access.resolve(viewer, query.episodeId);
    if (decision.status === 'ALLOW') return answer('ALREADY_ENTITLED');
    if (decision.status === 'DENY') return answer('NOT_OFFERED');
    const offer = decision.offers.find((item) => item.type === 'REWARDED_AD');
    if (!offer) return answer('NOT_OFFERED');
    return answer(offer.blockedBy, offer.retryAt);
  }

  /** POST /ads/rewarded/sessions for a guest. The attempt is the ad session too: its id goes to the network. */
  async start(actor: GuestActor, request: AdSessionRequest): Promise<AdSessionCreated> {
    if (request.purpose !== 'CONTENT_UNLOCK')
      throw new AppError('FEATURE_DISABLED', { feature: 'ads.coin_rewards' });
    if (!(await this.isEnabled())) throw new AppError('FEATURE_DISABLED', { feature: GUEST_ADS_SETTING });
    const { platform, countryCode, idempotency } = this.context.get();
    if (!idempotency) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
    const replay = await this.replayOf(this.prisma, actor.guestSessionId, idempotency.key, request);
    if (replay) return this.created(replay);
    // The device holds the limits of a guest: without one there is nothing to count against.
    const deviceId = actor.deviceId ?? (await this.devices.current())?.id ?? null;
    if (deviceId === null) throw new AppError('AD_NOT_ELIGIBLE');
    const key = { guestSessionId: actor.guestSessionId, deviceId };
    const at = this.clock.now();
    const gate = await this.unlocks.gate(platform, countryCode, { isTest: false, at });
    if (!gate.isOpen) {
      if (gate.reason === 'AWAITING_CONFIGURATION') {
        throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'ads' });
      }
      throw new AppError('AD_NOT_ELIGIBLE');
    }
    if (!PROVEN_NETWORKS.includes(gate.network.provider.network)) throw new AppError('AD_NOT_ELIGIBLE');
    const adConsent = request.adConsent ?? null;
    if (gate.isConsentRequired && adConsent === null) throw new AppError('AD_NOT_ELIGIBLE');
    const viewer = await this.users.viewerContext(actor, countryCode);

    type Started = { limit: LimitRefusal } | { refused: RiskFlagInput } | { id: string };
    const started = await this.prisma.inTransaction(async (tx): Promise<Started> => {
      await this.lock(tx, key);
      const again = await this.replayOf(tx, actor.guestSessionId, idempotency.key, request);
      if (again) return { id: again };
      const now = this.clock.now();
      const { decision, facts } = await this.access.resolve(viewer, request.episodeId, {
        tx,
        offerGate: gate,
      });
      if (decision.status === 'ALLOW') throw new AppError('ALREADY_ENTITLED', { until: decision.until });
      if (decision.status === 'DENY') throw this.access.toError(decision);
      if (!decision.offers.some((offer) => offer.type === 'REWARDED_AD'))
        throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      const scope = facts.adUnlockScope;
      if (request.bundleId !== undefined || (scope !== 'EPISODE' && scope !== 'FILM')) {
        throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      }
      const policy = await this.policies.resolve(countryCode, platform, now, tx);
      if (this.refusesGuests(policy)) throw new AppError('AD_NOT_ELIGIBLE');
      if (!policy.allowedScopes.includes(scope)) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');

      const running = await tx.guestAdUnlock.findFirst({
        where: {
          guestSessionId: actor.guestSessionId,
          status: { in: ['AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED'] },
          expiresAt: { gt: now },
          scope,
          ...(scope === 'EPISODE' ? { episodeId: facts.episodeId } : { seriesId: facts.seriesId }),
        },
        select: { id: true },
      });
      if (running) throw new AppError('SESSION_IN_PROGRESS', { adSessionId: running.id });
      const quota = await this.quotaRow(tx, key, now, facts.seriesId);
      const limit = limitRefusal(quota, policy, now);
      if (limit) return { limit };
      const device = await this.deviceRefusal(tx, key, quota, countryCode, now, 'START');
      if (device) return { refused: device };

      await tx.guestAdUnlock.updateMany({
        where: { guestSessionId: actor.guestSessionId, status: { in: [...STARTING] } },
        data: { status: 'FAILED', failureCode: 'SUPERSEDED' },
      });
      const { provider, placement } = gate.network;
      const expiresAt = addMs(
        now,
        (await this.unlocks.adRule(tx, 'SESSION_TTL_MINUTES', countryCode)) * MINUTE,
      );
      const row = await tx.guestAdUnlock.create({
        data: {
          // A version 4 id: the network passes it on, so it must not be guessable (BR-502).
          id: randomUUID(),
          guestSessionId: actor.guestSessionId,
          deviceId,
          platform,
          network: provider.network,
          placementId: placement.id,
          adUnitId: placement.adUnitId,
          scope,
          seriesId: facts.seriesId,
          seasonId: facts.seasonId === '' ? null : facts.seasonId,
          episodeId: scope === 'EPISODE' ? facts.episodeId : null,
          requestedEpisodeId: request.episodeId,
          status: 'AD_REQUESTED',
          policyId: policy.id,
          dailyLimit: policy.dailyLimit,
          idempotencyKey: idempotency.key,
          expiresAt,
          countryCode,
          // A test unit, the TEST network and a test stand are test rows (BR-801).
          isTest: placement.isTestUnit || provider.network === TEST_NETWORK,
          createdAt: now,
        },
      });
      if (gate.isConsentRequired && adConsent !== null) {
        await this.consents.append(
          tx,
          { guestSessionId: actor.guestSessionId },
          {
            source: 'CMP',
            consents: [{ purpose: 'PERSONALIZED_ADS', granted: adConsent === 'PERSONALIZED' }],
          },
        );
      }
      return { id: row.id };
    }, LOCKED_TX);

    if ('limit' in started) throw limitError(started.limit);
    if ('refused' in started) {
      // Stored outside the refused transaction, so the flag stays (BR-546); the viewer sees only the general answer.
      await this.prisma.inTransaction((tx) => this.risk.raise(tx, started.refused));
      throw new AppError('REWARDS_UNAVAILABLE');
    }
    return this.created(started.id);
  }

  /** What the client reported (BR-506). It never unlocks by itself; the TEST ad is then proven by this server. */
  async report(actor: GuestActor, id: string, event: AdSessionReportRequest): Promise<AdSession> {
    const owned = await this.prisma.guestAdUnlock.findFirst({
      where: { id, guestSessionId: actor.guestSessionId },
    });
    if (!owned) throw notFound('ad session');
    await this.prisma.inTransaction(async (tx) => {
      await this.lock(tx, owned);
      const row = await this.lockRow(tx, id);
      const now = this.clock.now();
      if (!(RUNNING as readonly string[]).includes(row.status)) {
        if (row.status === 'VERIFIED' || row.status === 'UNLOCKED') return;
        throw new AppError('INVALID_STATE', { currentState: row.status });
      }
      if (event.event === 'SHOWN') {
        if (row.adShownAt !== null) return;
        const isStarting = row.status === 'PENDING' || row.status === 'AD_REQUESTED';
        await tx.guestAdUnlock.update({
          where: { id },
          data: { adShownAt: now, ...(isStarting ? { status: 'AD_SHOWN' as const } : {}) },
        });
        return;
      }
      if (event.event !== 'EARNED') {
        await tx.guestAdUnlock.update({
          where: { id },
          data: { status: 'FAILED', failureCode: FAILURES[event.event] },
        });
        return;
      }
      if (row.status === 'PENDING' || row.adShownAt === null)
        throw new AppError('INVALID_STATE', { currentState: row.status });
      await tx.guestAdUnlock.update({
        where: { id },
        data: { status: 'VERIFICATION_PENDING', clientCompletedAt: row.clientCompletedAt ?? now },
      });
    }, LOCKED_TX);
    if (event.event === 'EARNED') {
      const proof = await this.testProof(id);
      if (proof) await this.complete(proof);
    }
    return this.view(id);
  }

  async ownView(actor: GuestActor, id: string): Promise<AdSession> {
    const owned = await this.prisma.guestAdUnlock.count({
      where: { id, guestSessionId: actor.guestSessionId },
    });
    if (owned === 0) throw notFound('ad session');
    return this.view(id);
  }

  /** Is this id an attempt of a guest? For the AdMob callback, which names only the session. */
  async owns(id: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    return (await this.prisma.guestAdUnlock.count({ where: { id } })) > 0;
  }

  // ---- proof -----------------------------------------------------------------------------------

  /**
   * The proof of the TEST network for a guest attempt, as `TestAdNetwork.proofOf` gives it for an account: only on a
   * stand with ADS_TEST_NETWORK on, only after the ad was on screen for TEST_AD_MIN_SECONDS by the clock of this server.
   */
  private async testProof(id: string): Promise<VerifiedAdEvent | null> {
    const row = await this.prisma.guestAdUnlock.findUniqueOrThrow({ where: { id } });
    if (row.network !== TEST_NETWORK) return null;
    if (this.config.isProduction || !this.config.adsTestNetworkEnabled) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'ads.test_network' });
    }
    if (row.adUnitId !== TEST_AD_UNIT || !row.isTest || row.status !== 'VERIFICATION_PENDING') return null;
    if (row.providerTransactionId !== null || row.adShownAt === null) return null;
    const ended = row.clientCompletedAt ?? this.clock.now();
    if (ended.getTime() - row.adShownAt.getTime() < TEST_AD_MIN_SECONDS * SECOND) return null;
    return {
      network: TEST_NETWORK,
      providerEventId: `test_${row.id}`,
      adSessionId: row.id,
      userId: ssvUserOf(row.guestSessionId),
      adUnit: row.adUnitId,
      occurredAt: ended,
      isTest: true,
    };
  }

  /** After the proof of the network. Safe to repeat and to run in parallel; only this opens content for a guest. */
  async complete(proof: VerifiedAdEvent): Promise<{ outcome: CompleteOutcome }> {
    const known = await this.prisma.guestAdUnlock.findUnique({ where: { id: proof.adSessionId } });
    if (!known) return { outcome: 'REJECTED' };
    return this.prisma.inTransaction(async (tx) => {
      await this.lock(tx, known);
      const row = await this.lockRow(tx, known.id);
      const now = this.clock.now();
      if (row.status === 'UNLOCKED') return { outcome: 'ALREADY_DONE' as const };
      const fail = async (failureCode: RewardFailureCode, outcome: CompleteOutcome) => {
        await tx.guestAdUnlock.update({ where: { id: row.id }, data: { status: 'FAILED', failureCode } });
        return { outcome };
      };
      if (
        proof.userId !== ssvUserOf(row.guestSessionId) ||
        proof.network !== row.network ||
        proof.adUnit !== row.adUnitId ||
        row.providerTransactionId !== null ||
        (!row.isTest && proof.isTest)
      ) {
        return { outcome: 'REJECTED' as const };
      }
      if (!(['AD_SHOWN', 'VERIFICATION_PENDING'] as string[]).includes(row.status))
        return { outcome: 'REJECTED' as const };
      if (proof.occurredAt.getTime() > row.expiresAt.getTime() + CLOCK_SKEW_MS)
        return fail('LATE_CALLBACK', 'REJECTED');
      await tx.guestAdUnlock.update({
        where: { id: row.id },
        data: { providerTransactionId: proof.providerEventId },
      });

      const live = await tx.guestAdUnlock.count({
        where: {
          guestSessionId: row.guestSessionId,
          id: { not: row.id },
          status: 'UNLOCKED',
          scope: row.scope,
          ...(row.scope === 'EPISODE' ? { episodeId: row.episodeId } : { seriesId: row.seriesId }),
          OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: now } }],
        },
      });
      if (live > 0) return fail('ALREADY_ENTITLED', 'ALREADY_UNLOCKED');
      const policy = await tx.rewardedUnlockPolicy.findUniqueOrThrow({ where: { id: row.policyId } });
      const until =
        policy.durationMode === 'PERIOD'
          ? addMs(now, (policy.durationHours ?? 0) * HOUR)
          : policy.durationMode === 'FIXED_END'
            ? policy.fixedEndAt
            : null;
      if (until !== null && until <= now) return fail('CONTENT_UNAVAILABLE', 'OFFER_ENDED');
      // At the completion only what was opened counts, not the ads in flight (this one is one of them).
      const quota = await this.quotaRow(tx, row, now, row.seriesId);
      const settled = { ...quota, inFlight: 0, inFlightForTitle: 0 };
      const limit = limitRefusal(settled, { ...policy, dailyLimit: row.dailyLimit }, now);
      if (limit) {
        const code: Record<LimitRefusal['block'], RewardFailureCode> = {
          LIMIT_DAILY: 'LIMIT_REACHED',
          LIMIT_WEEKLY: 'WEEKLY_LIMIT_REACHED',
          LIMIT_TITLE: 'TITLE_LIMIT_REACHED',
          COOLDOWN: 'COOLDOWN',
        };
        return fail(
          code[limit.block],
          limit.block === 'LIMIT_DAILY' ? 'LIMIT_REACHED' : (code[limit.block] as CompleteOutcome),
        );
      }
      const device = await this.deviceRefusal(tx, row, settled, row.countryCode, now, 'COMPLETION');
      if (device) {
        await this.risk.raise(tx, device);
        return fail('RISK_REJECTED', 'REJECTED');
      }
      await tx.guestAdUnlock.update({
        where: { id: row.id },
        data: {
          status: 'UNLOCKED',
          unlockedAt: now,
          rewardDay: quota.rewardDay,
          accessExpiresAt: until,
          failureCode: null,
        },
      });
      return { outcome: 'UNLOCKED' as const };
    }, LOCKED_TX);
  }

  // ---- views -----------------------------------------------------------------------------------

  async view(id: string): Promise<AdSession> {
    const row = await this.prisma.guestAdUnlock.findUniqueOrThrow({ where: { id } });
    const now = this.clock.now();
    // An attempt whose time ran out is shown as ended; the rows of the guest are not rewritten for it.
    const isOver =
      (RUNNING as readonly string[]).includes(row.status) &&
      row.expiresAt.getTime() + CLOCK_SKEW_MS < now.getTime();
    const status = isOver ? 'EXPIRED' : row.status;
    const failureCode = isOver ? 'VERIFICATION_TIMEOUT' : row.failureCode;
    const context = this.context.peek();
    const policy = await this.policies.resolve(context?.countryCode ?? row.countryCode, row.platform, now);
    const quota = quotaView(await this.quotaRow(this.prisma, row, now, null), policy);
    return {
      id: row.id,
      purpose: 'CONTENT_UNLOCK',
      status:
        status === 'UNLOCKED'
          ? 'CREDITED'
          : status === 'EXPIRED'
            ? 'EXPIRED'
            : status === 'FAILED'
              ? 'CANCELLED'
              : 'OPEN',
      rewardCoins: 0,
      unlock: {
        id: row.id,
        status,
        scope: row.scope,
        series: await this.seriesRef(row.seriesId, context?.locale ?? 'en-US'),
        episodeId: row.requestedEpisodeId,
        failureCode: failureCode ? (SHOWN_FAILURE[failureCode] ?? null) : null,
        quota,
        unlockedAt: isoOrNull(row.unlockedAt),
        accessUntil: isoOrNull(row.accessExpiresAt),
      },
      expiresAt: iso(row.expiresAt),
      creditedAt: isoOrNull(row.unlockedAt),
      wallet: null,
    };
  }

  private async created(id: string): Promise<AdSessionCreated> {
    const row = await this.prisma.guestAdUnlock.findUniqueOrThrow({ where: { id } });
    const placement = await this.prisma.adPlacement.findUniqueOrThrow({ where: { id: row.placementId } });
    return {
      ...(await this.view(id)),
      placement: {
        key: placement.key,
        format: placement.format,
        network: row.network,
        adUnitId: row.adUnitId,
        isTestUnit: placement.isTestUnit,
      },
      ssv: { userId: ssvUserOf(row.guestSessionId), customData: row.id },
    };
  }

  private async seriesRef(seriesId: string, locale: string): Promise<SeriesRef | null> {
    const view = (await this.catalog.seriesByIds([seriesId], locale)).get(seriesId);
    if (!view) return null;
    const { id, contentType, slug, title, poster, isAiGenerated } = view;
    return { id, contentType, slug, title, poster, isAiGenerated };
  }

  // ---- helpers ---------------------------------------------------------------------------------

  private async replayOf(
    db: Tx,
    guestSessionId: string,
    idempotencyKey: string,
    request: AdSessionRequest,
  ): Promise<string | null> {
    const row = await db.guestAdUnlock.findUnique({
      where: { guestSessionId_idempotencyKey: { guestSessionId, idempotencyKey } },
    });
    if (!row) return null;
    if (request.purpose !== 'CONTENT_UNLOCK' || row.requestedEpisodeId !== request.episodeId) {
      throw new AppError('IDEMPOTENCY_CONFLICT');
    }
    return row.id;
  }

  /**
   * The lock of the guest session, then the lock of its device: the same device lock as the accounts take (BR-511), so
   * the attempts of accounts and guests on one device queue behind each other. Nothing takes them in the other order.
   */
  private async lock(tx: Tx, { guestSessionId, deviceId }: GuestKey): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reward-guest:${guestSessionId}`}, 0))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reward-device:${deviceId}`}, 0))`;
  }

  private async lockRow(tx: Tx, id: string): Promise<GuestAdUnlock> {
    await tx.$queryRaw`SELECT id FROM guest_ad_unlocks WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.guestAdUnlock.findUniqueOrThrow({ where: { id } });
  }

  /**
   * BR-511 and BR-542 for a guest: the rewarded ads of accounts and guests on the device stay below the device cap, and
   * at most three identities earn on it in 30 days. The flag goes to review (BR-546).
   */
  private async deviceRefusal(
    tx: Tx,
    { guestSessionId, deviceId }: GuestKey,
    quota: GuestQuota,
    countryCode: string | null,
    at: Date,
    stage: 'START' | 'COMPLETION',
  ): Promise<RiskFlagInput | null> {
    // A device that the risk engine blocked for rewards (BR-541) earns nothing as a guest either.
    const device = await tx.device.findUnique({ where: { id: deviceId }, select: { rewardsBlockedUntil: true } });
    if (device?.rewardsBlockedUntil && device.rewardsBlockedUntil > at) {
      return {
        deviceId,
        kind: 'AD_FRAUD',
        signals: { rule: 'risk.reward_block', stage, guest: true, blockedUntil: iso(device.rewardsBlockedUntil) },
      };
    }
    const { _max: highest } = await tx.rewardedUnlockPolicy.aggregate({
      where: { retiredAt: null, isEnabled: true, effectiveFrom: { lte: at } },
      _max: { dailyLimit: true },
    });
    const cap = Math.max(
      await this.unlocks.adRule(tx, 'DEVICE_DAILY', countryCode),
      2 * (highest.dailyLimit ?? 0),
    );
    const accounts = await tx.adSession.count({
      where: { deviceId, status: 'CREDITED', creditedAt: { gte: quota.windowStart } },
    });
    const guests = await tx.guestAdUnlock.count({
      where: { deviceId, status: 'UNLOCKED', unlockedAt: { gte: quota.windowStart } },
    });
    const inFlight = stage === 'START' ? quota.inFlight : 0;
    if (accounts + guests + inFlight >= cap) {
      return {
        deviceId,
        kind: 'AD_FRAUD',
        signals: { rule: 'ads.device_daily_cap', stage, accounts, guests, inFlight, cap },
      };
    }
    const since = addMs(at, -EARNER_DAYS * DAY);
    const earningAccounts = await tx.adSession.findMany({
      where: { deviceId, status: 'CREDITED', creditedAt: { gte: since } },
      distinct: ['userId'],
      select: { userId: true },
    });
    const earningGuests = await tx.guestAdUnlock.findMany({
      where: {
        deviceId,
        status: 'UNLOCKED',
        unlockedAt: { gte: since },
        guestSessionId: { not: guestSessionId },
      },
      distinct: ['guestSessionId'],
      select: { guestSessionId: true },
    });
    // A guest session that already earned here is one of the three; a new one is refused once three others earned.
    const others = earningAccounts.length + earningGuests.length;
    if (others >= MAX_EARNERS) {
      return {
        deviceId,
        kind: 'AD_FRAUD',
        signals: { rule: 'ads.device_accounts', stage, others, max: MAX_EARNERS },
      };
    }
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The `user_id` that the network repeats in its callback for a guest. Never a user id, so it cannot match one. */
export const ssvUserOf = (guestSessionId: string): string => `guest:${guestSessionId}`;

function emptyQuota(at: Date): QuotaRow {
  return {
    used: 0,
    inFlight: 0,
    usedThisWeek: 0,
    usedForTitle: 0,
    inFlightForTitle: 0,
    rewardDay: at,
    resetsAt: addMs(at, DAY),
    weekResetsAt: addMs(at, 7 * DAY),
    lastUnlockedAt: null,
  };
}

/** 429 with the numbers of the period, as for an account (BR-216). */
function limitError(refusal: LimitRefusal): AppError {
  if (refusal.block === 'COOLDOWN') {
    const seconds = Math.ceil((refusal.retryAt.getTime() - Date.now()) / 1000);
    return new AppError('AD_COOLDOWN', { retryAfterSeconds: Math.max(1, seconds) });
  }
  return new AppError('REWARD_LIMIT_REACHED', {
    period: refusal.period,
    limit: refusal.limit,
    used: refusal.used,
    resetsAt: iso(refusal.retryAt),
  });
}
