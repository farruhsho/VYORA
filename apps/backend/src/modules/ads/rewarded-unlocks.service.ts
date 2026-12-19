import type {
  AccessDuration,
  AccessRewardQuota,
  AdSession,
  AdSessionCreated,
  AdSessionReportRequest,
  AdUnlock,
  ClientPlatform,
  RewardFailureCode,
  SeriesRef,
  UnlockScope,
} from '@platform/contracts';
import { settingSpec } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AdSession as AdSessionRow, RewardedUnlock } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService, type OverrideReason } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { OutboxService } from '../../kernel/events/outbox.service';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { isConsentRequired } from '../../kernel/util/regions';
import { DAY, HOUR, MINUTE, addMs, dateInZone, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { AccountsService } from '../auth/accounts.service';
import type { AccountView } from '../auth/auth.types';
import { DevicesService } from '../auth/devices.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { RiskService } from '../security/risk.service';
import type { RiskFlagInput, RiskScore } from '../security/security.types';
import { ConsentsService } from '../users/consents.service';
import { UsersService } from '../users/users.service';
import type { ViewerContext } from '../users/users.types';
import { WalletStore } from '../wallet/wallet.store';
import { AdFreePlans } from './ad-free-plans';
import { AdProvidersService } from './ad-providers.service';
import { isDayWithoutAds } from './days-without-ads';
import type {
  CompleteOutcome,
  NoNetworkReason,
  RewardPolicyView,
  StartRewardedUnlock,
  UnlockNetwork,
  VerifiedAdEvent,
} from './ads.types';
import { RewardCountries } from './reward-countries';
import { ANY_COUNTRY, RewardPoliciesService } from './reward-policies.service';
import { limitRefusal, quotaView, readQuota, type LimitRefusal, type QuotaRow } from './reward-quota';

/** An attempt whose ad was only requested. One per account; a new tap replaces it (BR-214). */
const STARTING = ['PENDING', 'AD_REQUESTED'] as const;
/** Shown ads that wait for their proof or their slot (BR-217). */
const IN_FLIGHT = ['AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED'] as const;
/** Attempts that may still become an unlock without a new tap. */
const RUNNING = [...STARTING, 'AD_SHOWN', 'VERIFICATION_PENDING'] as const;
/**
 * Transactions under the counter lock also wait there for the other transactions of the same person: 40 proofs that
 * arrive at once queue one behind the other, so the default 15 seconds would end the last of them.
 */
const LOCKED_TX = { timeoutMs: 60_000 };
/** What the client reports instead of an ad that ended (BR-506). */
const FAILURES = {
  DISMISSED: 'AD_DISMISSED',
  CANCELLED: 'AD_DISMISSED',
  NO_FILL: 'AD_NOT_AVAILABLE',
  ERROR: 'AD_ERROR',
} as const satisfies Record<string, RewardFailureCode>;
/** The failure codes a viewer may see; the others stay undisclosed (BR-545). */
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
/** Outcomes of `app_complete_rewarded_unlock` that end the attempt without an unlock. */
const REFUSED: Partial<Record<CompleteOutcome, RewardFailureCode>> = {
  ALREADY_UNLOCKED: 'ALREADY_ENTITLED',
  LIMIT_REACHED: 'LIMIT_REACHED',
  WEEKLY_LIMIT_REACHED: 'WEEKLY_LIMIT_REACHED',
  TITLE_LIMIT_REACHED: 'TITLE_LIMIT_REACHED',
  COOLDOWN: 'COOLDOWN',
  OFFER_ENDED: 'CONTENT_UNAVAILABLE',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Platforms whose client always sends its install id (BR-540). */
const APP_PLATFORMS: readonly ClientPlatform[] = ['ANDROID', 'IOS'];
/** Proofs that only the owner of the session could have made: the owner is flagged (BR-546). */
const FLAGGED_PROOFS = ['OTHER_USER', 'REPLAYED_EVENT', 'SECOND_PROOF'];
/** A network clock a little behind ours is not a replay. */
const CLOCK_SKEW_MS = MINUTE;
/** How far back the cap streak of BR-541 looks. */
const STREAK_DAYS = 7;
/** BR-542: accounts that may earn rewards on one device in `EARNER_DAYS` days. */
const MAX_EARNERS = 3;
const EARNER_DAYS = 30;
/** Settings that hold the default of a rule of `ad_policy_rules` (BR-502, BR-511). */
const RULE_DEFAULTS = {
  SESSION_TTL_MINUTES: 'ads.rewarded.session_ttl_min',
  DEVICE_DAILY: 'ads.rewarded.device_daily_cap',
} as const;

/** Is there an offer for this request at all (BR-217, BR-513, BR-520)? The reasons in the order the panel names them. */
export type OfferGate =
  | { isOpen: true; network: UnlockNetwork; policy: RewardPolicyView; isConsentRequired: boolean }
  | { isOpen: false; reason: 'RULE_OFF' | 'DAY_WITHOUT_ADS' | NoNetworkReason | 'EMERGENCY_STOP' };

interface Attempt {
  row: RewardedUnlock;
  session: AdSessionRow;
}

/** When a device rule is checked: before the ad, with what is in flight, or when the slot is taken, with what was paid. */
type DeviceStage = 'START' | 'COMPLETION';

/**
 * One verified rewarded ad opens one episode, film or season, at most `daily_limit` times a day per account (BR-214 to
 * BR-219, ARCHITECTURE 9.4). The limit is held by the database; this class can refuse an unlock, never add one.
 */
@Injectable()
export class RewardedUnlocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly securityEvents: SecurityEventsService,
    private readonly analytics: AnalyticsService,
    private readonly access: AccessService,
    private readonly users: UsersService,
    private readonly accounts: AccountsService,
    private readonly catalog: CatalogReadService,
    private readonly risk: RiskService,
    private readonly policies: RewardPoliciesService,
    private readonly providers: AdProvidersService,
    private readonly countries: RewardCountries,
    private readonly plans: AdFreePlans,
    private readonly devices: DevicesService,
    private readonly consents: ConsentsService,
    private readonly wallets: WalletStore,
  ) {}

  // ---- offer -----------------------------------------------------------------------------------

  async gate(
    platform: ClientPlatform,
    countryCode: string | null,
    { isTest, at, tx }: { isTest: boolean; at: Date; tx?: Tx },
  ): Promise<OfferGate> {
    const policy = await this.policies.resolve(countryCode, platform, at, tx);
    if (!policy.isEnabled) return { isOpen: false, reason: 'RULE_OFF' };
    if (await this.isDayWithoutAds(countryCode, at, tx)) return { isOpen: false, reason: 'DAY_WITHOUT_ADS' };
    const network = await this.providers.forUnlock(platform, { isTest, ...(tx ? { tx } : {}) });
    if ('reason' in network) return { isOpen: false, reason: network.reason };
    // The emergency switches: through `tx` when there is one, so a holder of a lock sees the switch of this moment.
    const subject = { countryCode, platform };
    const flag = (key: 'ads' | 'rewarded_unlocks') =>
      tx ? this.settings.flagInTx(tx, key, subject) : this.settings.flag(key, subject);
    if (!(await flag('ads')) || !(await flag('rewarded_unlocks'))) {
      return { isOpen: false, reason: 'EMERGENCY_STOP' };
    }
    return { isOpen: true, network, policy, isConsentRequired: isConsentRequired(countryCode) };
  }

  /** BR-513, for every ad and whatever the rules of rewarded unlocks say: the local calendar day of the country counts. */
  async isDayWithoutAds(countryCode: string | null, at: Date, tx?: Tx): Promise<boolean> {
    const days = tx
      ? await this.settings.getInTx(tx, 'ads.days_without_ads')
      : await this.settings.get('ads.days_without_ads');
    if (days.length === 0) return false;
    return isDayWithoutAds(days, countryCode, at, await this.policies.resetTimeZone(tx));
  }

  /** The rules that hold the limits of this person: those of the reward country of the account (BR-217). */
  async limitsOf(
    db: Tx,
    userId: string,
    platform: ClientPlatform,
    requestCountry: string | null,
    at: Date,
  ): Promise<RewardPolicyView> {
    const { code } = await this.countries.of(db, userId);
    return this.policies.resolve(code ?? requestCountry, platform, at, db);
  }

  async quotaRow(db: Tx, userId: string, at: Date, seriesIds: readonly string[]): Promise<QuotaRow> {
    return readQuota(db, userId, at, await this.policies.resetTimeZone(db), seriesIds);
  }

  /** For the locked sheet and the eligibility check, in the request of the person. */
  async quota(userId: string, at: Date, tx?: Tx): Promise<AccessRewardQuota> {
    const { platform, countryCode } = this.context.get();
    const db = tx ?? this.prisma;
    const policy = await this.limitsOf(db, userId, platform, countryCode, at);
    return quotaView(await this.quotaRow(db, userId, at, []), policy);
  }

  /** The account may not use rewarded unlocks under these rules (BR-217); null when it may. */
  accountRefusal(
    account: Pick<AccountView, 'createdAt' | 'emailVerified'>,
    policy: RewardPolicyView,
    at: Date,
  ): 'EMAIL_NOT_VERIFIED' | 'ACCOUNT_TOO_NEW' | null {
    if (policy.requireVerifiedEmail && !account.emailVerified) return 'EMAIL_NOT_VERIFIED';
    if (at.getTime() - account.createdAt.getTime() < policy.minAccountAgeHours * HOUR)
      return 'ACCOUNT_TOO_NEW';
    return null;
  }

  // ---- start -----------------------------------------------------------------------------------

  /** POST /ads/rewarded/sessions with CONTENT_UNLOCK. Creates attempt and ad session, or refuses before the ad. */
  async start(user: UserActor, cmd: StartRewardedUnlock): Promise<AdSessionCreated> {
    const replay = await this.replayOf(this.prisma, user.userId, cmd);
    if (replay) return this.created(replay);
    const account = await this.accounts.findActive(user.userId);
    if (!account) throw new AppError('REWARDS_UNAVAILABLE');
    const at = this.clock.now();
    const isTestAccount = account.isTestAccount;
    // Read before the lock to refuse early; read again under it, where it decides.
    openGate(await this.gate(cmd.platform, cmd.countryCode, { isTest: isTestAccount, at }), cmd);
    if (await this.plans.refusesRewarded(user.userId, at)) throw new AppError('AD_NOT_ELIGIBLE');
    const risk = await this.risk.score({
      userId: user.userId,
      deviceId: cmd.deviceId,
      signal: {
        action: 'REWARDED_UNLOCK',
        capHitStreakDays: await this.capStreak(user.userId, at),
        accountsOnDevice:
          cmd.deviceId === null ? 1 : await this.accountsOnDevice(user.userId, cmd.deviceId, at),
        isDatacenterIp: null,
      },
    });

    const viewer = await this.users.viewerContext(user, cmd.countryCode);

    // Inside: only statements on `tx`. Gate, account and risk were read before the lock, so the holder never waits for a
    // second connection of the pool while other attempts of the same person hold theirs waiting for the lock.
    // `refused`: a decision of risk, stored with its signals before the refusal (BR-546), which the viewer sees only as
    // the general answer (BR-545).
    type Started = { limit: LimitRefusal } | { refused: true } | { sessionId: string };
    const started = await this.prisma.inTransaction(async (tx): Promise<Started> => {
      await this.lockCounter(tx, user.userId);
      // A retry of the same request that waited for the lock answers with the attempt of the first.
      const again = await this.replayOf(tx, user.userId, cmd);
      if (again) return { sessionId: again };
      const now = this.clock.now();
      // The switches, the network and the rules as they are under the lock, read through `tx` only.
      const gate = openGate(
        await this.gate(cmd.platform, cmd.countryCode, { isTest: isTestAccount, at: now, tx }),
        cmd,
      );
      const { decision, facts } = await this.resolveLocked(tx, viewer, cmd.episodeId, gate);
      if (decision.status === 'ALLOW') throw new AppError('ALREADY_ENTITLED', { until: decision.until });
      if (decision.status === 'DENY') throw this.access.toError(decision);
      if (!decision.offers.some((offer) => offer.type === 'REWARDED_AD')) {
        throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      }
      // A bundle needs the titles it covers from the catalogue, which offers no such read yet.
      if (cmd.bundleId !== null) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      const scope = facts.adUnlockScope;

      await this.countries.follow(tx, user.userId, cmd.countryCode, now);
      const policy = await this.limitsOf(tx, user.userId, cmd.platform, cmd.countryCode, now);
      if (!policy.isEnabled) throw new AppError('AD_NOT_ELIGIBLE');
      if (!policy.allowedScopes.includes(scope)) throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
      const refusal = this.accountRefusal(account, policy, now);
      if (refusal === 'EMAIL_NOT_VERIFIED') throw new AppError('EMAIL_NOT_VERIFIED');
      if (refusal) throw new AppError('AD_NOT_ELIGIBLE');
      // The answer of the consent form that the app showed before this ad (BR-1404, NFR-PRIV-02). It is kept before the
      // risk, limit and device refusals below, which commit: the person answered the form whatever happens next.
      // NON_PERSONALIZED still allows the ad.
      if (cmd.adConsent) {
        await this.consents.append(
          tx,
          { userId: user.userId },
          {
            source: 'CMP',
            consents: [{ purpose: 'PERSONALIZED_ADS', granted: cmd.adConsent === 'PERSONALIZED' }],
          },
        );
      }
      const riskFlag = this.riskRefusal(user.userId, cmd, risk, policy);
      if (riskFlag) await this.risk.raise(tx, riskFlag);
      if (riskFlag || risk.blocked) return { refused: true };

      const running = await this.runningFor(tx, user.userId, scope, facts, now);
      if (running) throw new AppError('SESSION_IN_PROGRESS', { adSessionId: running });
      const quota = await this.quotaRow(tx, user.userId, now, [facts.seriesId]);
      const limit = limitRefusal(quota, policy, now);
      if (limit) return { limit };
      const device =
        cmd.deviceId === null
          ? null
          : await this.deviceRefusal(tx, user.userId, cmd.deviceId, cmd.countryCode, now, 'START');
      if (device) {
        await this.risk.raise(tx, device);
        return { refused: true };
      }


      // The attempt that only started is replaced. A proof of its ad signed in time still completes it (BR-507, BR-217).
      await tx.rewardedUnlock.updateMany({
        where: { userId: user.userId, status: { in: [...STARTING] } },
        data: { status: 'FAILED', failureCode: 'SUPERSEDED' },
      });
      const { provider, placement } = gate.network;
      const isTest = isTestAccount || placement.isTestUnit;
      const expiresAt = addMs(now, (await this.adRule(tx, 'SESSION_TTL_MINUTES', cmd.countryCode)) * MINUTE);
      const session = await tx.adSession.create({
        data: {
          // A version 4 id: the ad SDK passes it on, so it must not be guessable (BR-502).
          id: randomUUID(),
          userId: user.userId,
          deviceId: cmd.deviceId,
          platform: cmd.platform,
          placementId: placement.id,
          network: provider.network,
          adUnitId: placement.adUnitId,
          purpose: 'CONTENT_UNLOCK',
          episodeId: cmd.episodeId,
          seriesId: facts.seriesId,
          rewardAmount: 0,
          countryCode: cmd.countryCode,
          riskScore: risk.score,
          expiresAt,
          isTest,
          createdAt: now,
        },
      });
      const attempt = await tx.rewardedUnlock.create({
        data: {
          userId: user.userId,
          scope,
          ...targetOf(scope, facts),
          requestedEpisodeId: cmd.episodeId,
          platform: cmd.platform,
          network: provider.network,
          adSessionId: session.id,
          policyId: policy.id,
          dailyLimit: policy.dailyLimit,
          weeklyLimit: policy.weeklyLimit,
          titleDailyLimit: policy.titleDailyLimit,
          cooldownSeconds: policy.cooldownSeconds,
          durationMode: policy.durationMode,
          durationHours: policy.durationHours,
          fixedEndAt: policy.fixedEndAt,
          deviceId: cmd.deviceId,
          countryCode: cmd.countryCode,
          riskScore: risk.score,
          idempotencyKey: cmd.idempotency.key,
          expiresAt,
          isTest,
          createdAt: now,
        },
      });
      await tx.rewardedUnlock.update({
        where: { id: attempt.id },
        data: { status: 'AD_REQUESTED', adRequestedAt: now },
      });
      await this.adEvent(tx, session, 'AD_REQUESTED', 'SERVER', now);
      return { sessionId: session.id };
    }, LOCKED_TX);

    if ('limit' in started) throw await this.limitError(user, started.limit);
    if ('refused' in started) throw new AppError('REWARDS_UNAVAILABLE');
    return this.created(started.sessionId);
  }

  /**
   * The flag of a refusal for the identity or the score of risk; null when neither refuses. The block of a device needs
   * none here: its flag was stored when the block began (BR-541).
   */
  private riskRefusal(
    userId: string,
    cmd: StartRewardedUnlock,
    risk: RiskScore,
    policy: RewardPolicyView,
  ): RiskFlagInput | null {
    // BR-540: the apps always send their install id, so an attempt of an app without a device comes from a changed
    // client, and the rules of the device (BR-511, BR-542) could not hold for it.
    if (cmd.deviceId === null && APP_PLATFORMS.includes(cmd.platform)) {
      return { userId, kind: 'AD_FRAUD', signals: { rule: 'ads.no_device', platform: cmd.platform } };
    }
    if (risk.blocked || risk.score <= policy.maxRiskScore) return null;
    return {
      userId,
      ...(cmd.deviceId === null ? {} : { deviceId: cmd.deviceId }),
      kind: 'AD_FRAUD',
      score: risk.score,
      signals: {
        rule: 'risk.max_score',
        score: risk.score,
        maxRiskScore: policy.maxRiskScore,
        ...risk.points,
      },
    };
  }

  /**
   * The ad session of the attempt made under the same key: the same key answers with the same attempt. Another target
   * under the same key is a conflict (ARCHITECTURE 4.3).
   */
  private async replayOf(db: Tx, userId: string, cmd: StartRewardedUnlock): Promise<string | null> {
    const row = await db.rewardedUnlock.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey: cmd.idempotency.key } },
    });
    if (!row) return null;
    if (
      row.requestedEpisodeId !== cmd.episodeId ||
      row.bundleId !== cmd.bundleId ||
      row.adSessionId === null
    ) {
      throw new AppError('IDEMPOTENCY_CONFLICT');
    }
    return row.adSessionId;
  }

  /** 429 with the numbers of the period, and the analytics event of BR-216. */
  private async limitError(user: UserActor, refusal: LimitRefusal): Promise<AppError> {
    if (refusal.block === 'COOLDOWN') {
      const seconds = Math.ceil((refusal.retryAt.getTime() - this.clock.now().getTime()) / 1000);
      return new AppError('AD_COOLDOWN', { retryAfterSeconds: Math.max(1, seconds) });
    }
    await this.analytics.track(
      null,
      'reward_limit_reached',
      { period: refusal.period, limit: refusal.limit },
      { userId: user.userId, isTest: user.isTestAccount },
    );
    return new AppError('REWARD_LIMIT_REACHED', {
      period: refusal.period,
      limit: refusal.limit,
      used: refusal.used,
      resetsAt: iso(refusal.retryAt),
    });
  }

  /** Ad session of a shown ad that still waits for its proof for the same target: one ad per target at a time. */
  private async runningFor(
    tx: Tx,
    userId: string,
    scope: UnlockScope,
    facts: { episodeId: string; seriesId: string; seasonId: string },
    at: Date,
  ): Promise<string | null> {
    const row = await tx.rewardedUnlock.findFirst({
      where: {
        userId,
        scope,
        ...targetOf(scope, facts),
        status: { in: ['AD_SHOWN', 'VERIFICATION_PENDING'] },
        expiresAt: { gt: at },
      },
      select: { adSessionId: true },
    });
    return row?.adSessionId ?? null;
  }

  // ---- report ----------------------------------------------------------------------------------

  /**
   * What the ad SDK said. It moves the attempt and never unlocks anything, except for a network that the owner allowed
   * without a proof (BR-521): once the ad was reported both shown and earned, in either order and in time, it completes
   * like a proof, under the same locks and limits.
   */
  async report(user: UserActor, adSessionId: string, event: AdSessionReportRequest): Promise<AdSession> {
    const owner = await this.prisma.adSession.findFirst({
      where: { id: adSessionId, userId: user.userId, purpose: 'CONTENT_UNLOCK' },
      select: { id: true },
    });
    if (!owner) throw notFound('ad session');
    const viewer = await this.users.viewerContext(user, this.context.get().countryCode);
    await this.prisma.inTransaction(async (tx) => {
      await this.lockCounter(tx, user.userId);
      const { row, session } = await this.lockAttempt(tx, adSessionId);
      const now = this.clock.now();
      if (!(RUNNING as readonly string[]).includes(row.status)) {
        if (row.status === 'VERIFIED' || row.status === 'UNLOCKED') return;
        throw new AppError('INVALID_STATE', { currentState: row.status });
      }
      if (event.event === 'SHOWN') {
        if (row.adShownAt !== null) return;
        // After EARNED the attempt already waits for its proof and stays there.
        const isStarting = row.status === 'PENDING' || row.status === 'AD_REQUESTED';
        const shown = await tx.rewardedUnlock.update({
          where: { id: row.id },
          data: { adShownAt: now, ...(isStarting ? { status: 'AD_SHOWN' as const } : {}) },
        });
        await this.adEvent(tx, session, 'AD_IMPRESSION', 'CLIENT', now);
        await this.attest(tx, user, { row: shown, session }, viewer, now);
        return;
      }
      if (event.event !== 'EARNED') {
        await tx.rewardedUnlock.update({
          where: { id: row.id },
          data: { status: 'FAILED', failureCode: FAILURES[event.event] },
        });
        await this.adEvent(
          tx,
          session,
          event.event === 'NO_FILL' ? 'AD_FAILED' : 'AD_DISMISSED',
          'CLIENT',
          now,
        );
        return;
      }
      if (row.status === 'PENDING') throw new AppError('INVALID_STATE', { currentState: row.status });
      const earned = await tx.rewardedUnlock.update({
        where: { id: row.id },
        data: {
          status: 'VERIFICATION_PENDING',
          clientCompletedAt: row.clientCompletedAt ?? now,
        },
      });
      await tx.adSession.update({ where: { id: session.id }, data: { clientReportedAt: now } });
      await this.adEvent(tx, session, 'REWARD_CLIENT_REPORTED', 'CLIENT', now);
      await this.attest(tx, user, { row: earned, session }, viewer, now);
    }, LOCKED_TX);
    return this.view(adSessionId);
  }

  /**
   * BR-521: a view without a proof completes only when both reports of the client are there and the last one came in
   * time, and only while the owner allows the network. The reports themselves are the evidence, not their order.
   */
  private async attest(
    tx: Tx,
    user: UserActor,
    { row, session }: Attempt,
    viewer: ViewerContext,
    now: Date,
  ): Promise<void> {
    if (row.adShownAt === null || row.clientCompletedAt === null || now > row.expiresAt) return;
    if (!(await this.mayAttest(tx, row))) return;
    await this.lockWallet(tx, user.userId);
    const verified = await tx.rewardedUnlock.update({
      where: { id: row.id },
      data: { status: 'VERIFIED', verificationState: 'CLIENT_ATTESTED', verifiedAt: now },
    });
    await tx.adSession.update({ where: { id: session.id }, data: { verificationState: 'CLIENT_ATTESTED' } });
    const attested = {
      row: verified,
      session: { ...session, verificationState: 'CLIENT_ATTESTED' as const },
    };
    await this.finish(tx, attested, viewer, now);
  }

  /** The owner accepted views without a proof for this network and platform. The database checks it again (BR-521). */
  private async mayAttest(tx: Tx, row: RewardedUnlock): Promise<boolean> {
    const provider = await tx.adProvider.findUnique({
      where: { platform_network: { platform: row.platform, network: row.network } },
    });
    return (
      provider !== null &&
      provider.verificationMethod === 'NONE' &&
      provider.clientAttestedAllowed &&
      provider.contentUnlockApproved &&
      provider.status === 'ACTIVE'
    );
  }

  // ---- complete --------------------------------------------------------------------------------

  /** After the signature check, outside the request: by the callback handler. Safe to repeat and to run in parallel. */
  async complete(proof: VerifiedAdEvent): Promise<{ outcome: CompleteOutcome }> {
    const known = !UUID.test(proof.adSessionId)
      ? null
      : await this.prisma.adSession.findUnique({
          where: { id: proof.adSessionId },
          select: { userId: true, countryCode: true },
        });
    if (!known) {
      this.reject(null, proof, 'UNKNOWN_SESSION');
      return { outcome: 'REJECTED' };
    }
    const viewer = await this.viewerOf(known.userId, known.countryCode);
    return this.prisma.inTransaction(async (tx) => {
      await this.lockCounter(tx, known.userId);
      const attempt = await this.lockAttempt(tx, proof.adSessionId);
      await this.lockWallet(tx, known.userId);
      const now = this.clock.now();
      const { row, session } = attempt;
      if (session.providerTransactionId !== null) {
        if (session.providerTransactionId === proof.providerEventId)
          return { outcome: 'ALREADY_DONE' as const };
        await this.rejectInTx(tx, attempt, proof, 'SECOND_PROOF');
        return { outcome: 'REJECTED' as const };
      }
      const mismatch = this.mismatchOf(attempt, proof);
      if (mismatch) {
        await this.rejectInTx(tx, attempt, proof, mismatch);
        return { outcome: 'REJECTED' as const };
      }
      const used = await tx.adSession.findFirst({
        where: { network: proof.network, providerTransactionId: proof.providerEventId },
        select: { id: true },
      });
      if (used) {
        await this.rejectInTx(tx, attempt, proof, 'REPLAYED_EVENT');
        return { outcome: 'REJECTED' as const };
      }
      if (proof.occurredAt > session.expiresAt || proof.occurredAt > row.expiresAt) {
        await this.endLate(tx, attempt, proof, now);
        return { outcome: 'REJECTED' as const };
      }
      if (!canBeVerified(row)) {
        await this.rejectInTx(tx, attempt, proof, `ATTEMPT_${row.status}`);
        return { outcome: 'REJECTED' as const };
      }
      const verified = await tx.rewardedUnlock.update({
        where: { id: row.id },
        data: {
          status: 'VERIFIED',
          verificationState: 'VERIFIED',
          providerEventId: proof.providerEventId,
          providerEventAt: proof.occurredAt,
          verifiedAt: now,
        },
      });
      const proven = await tx.adSession.update({
        where: { id: session.id },
        data: { verificationState: 'VERIFIED', providerTransactionId: proof.providerEventId },
      });
      await this.adEvent(tx, proven, 'REWARD_VERIFIED', 'SSV', now);
      await this.analytics.track(
        tx,
        'reward_verified',
        { adSessionId: session.id, adUnit: session.adUnitId, provider: session.network },
        { userId: row.userId, isTest: row.isTest },
      );
      return { outcome: await this.finish(tx, { row: verified, session: proven }, viewer, now) };
    }, LOCKED_TX);
  }

  /** Session of another user, another unit or another network, or a test proof for a real attempt. */
  private mismatchOf({ row, session }: Attempt, proof: VerifiedAdEvent): string | null {
    if (session.purpose !== 'CONTENT_UNLOCK') return 'NOT_AN_UNLOCK';
    if (session.userId !== proof.userId) return 'OTHER_USER';
    if (session.network !== proof.network) return 'OTHER_NETWORK';
    if (session.adUnitId !== proof.adUnit) return 'OTHER_AD_UNIT';
    if (proof.isTest && !row.isTest) return 'TEST_PROOF';
    if (proof.occurredAt.getTime() < session.createdAt.getTime() - CLOCK_SKEW_MS)
      return 'SIGNED_BEFORE_SESSION';
    return null;
  }

  /**
   * Steps 4 to 7 of ARCHITECTURE 9.4, for a VERIFIED attempt: access again, the rules of the device, then the slot in the
   * database.
   */
  private async finish(
    tx: Tx,
    { row, session }: Attempt,
    viewer: ViewerContext | null,
    now: Date,
  ): Promise<CompleteOutcome> {
    const entitled = await this.isEntitled(tx, row, viewer);
    if (entitled !== null) {
      return this.refuse(tx, { row, session }, entitled ? 'ALREADY_UNLOCKED' : 'OFFER_ENDED', now);
    }
    // The start saw only the attempts in flight then; a proof may complete one it did not see (BR-507, BR-511, BR-542).
    const device =
      row.deviceId === null
        ? null
        : await this.deviceRefusal(tx, row.userId, row.deviceId, row.countryCode, now, 'COMPLETION');
    if (device) {
      await this.risk.raise(tx, device);
      return this.refuse(tx, { row, session }, 'REJECTED', now, 'RISK_REJECTED');
    }
    const zone = await this.policies.resetTimeZone(tx);
    const [result] = await tx.$queryRaw<{ outcome: CompleteOutcome }[]>`
      SELECT outcome FROM app_complete_rewarded_unlock(${row.id}::uuid, ${now}::timestamptz, ${zone})`;
    const outcome = result!.outcome;
    if (outcome === 'ALREADY_DONE') return outcome;
    if (outcome !== 'UNLOCKED') return this.refuse(tx, { row, session }, outcome, now);
    await tx.adSession.update({
      where: { id: session.id },
      data: { status: 'CREDITED', creditedAt: now },
    });
    await this.adEvent(
      tx,
      session,
      'REWARD_CREDITED',
      row.verificationState === 'VERIFIED' ? 'SSV' : 'CLIENT',
      now,
    );
    const subject = { userId: row.userId, isTest: row.isTest };
    await this.analytics.track(
      tx,
      'reward_credited',
      {
        adSessionId: session.id,
        adUnit: session.adUnitId,
        provider: session.network,
        purpose: 'CONTENT_UNLOCK',
        coins: 0,
      },
      subject,
    );
    if (row.requestedEpisodeId) {
      await this.outbox.publish(tx, 'episode.unlocked', {
        userId: row.userId,
        episodeId: row.requestedEpisodeId,
        source: 'REWARDED_AD',
        scope: row.scope,
      });
      if (row.seriesId) {
        await this.analytics.track(
          tx,
          'episode_unlocked',
          {
            seriesId: row.seriesId,
            episodeId: row.requestedEpisodeId,
            source: 'REWARDED_AD',
            scope: row.scope,
            coinsSpent: 0,
            auto: false,
          },
          subject,
        );
      }
    }
    return outcome;
  }

  /**
   * True: the person can already watch, so the ad uses no slot (BR-219). False: the content is no longer available to
   * the person. Null: go on. Under the locks, so a coin unlock of the same episode is either seen here or sees this one.
   */
  private async isEntitled(
    tx: Tx,
    row: RewardedUnlock,
    viewer: ViewerContext | null,
  ): Promise<boolean | null> {
    if (!viewer || !row.requestedEpisodeId) return false;
    try {
      const { decision } = await this.resolveLocked(tx, viewer, row.requestedEpisodeId, null);
      if (decision.status === 'ALLOW') return true;
      return decision.status === 'DENY' ? false : null;
    } catch (error) {
      if (error instanceof AppError && error.code === 'NOT_FOUND') return false;
      throw error;
    }
  }

  /** The person of a proof as the resolver sees them, read before the transaction. Null for an account that is gone. */
  private async viewerOf(userId: string, countryCode: string | null): Promise<ViewerContext | null> {
    const account = await this.accounts.findActive(userId);
    if (!account) return null;
    const actor: UserActor = {
      kind: 'user',
      userId,
      sessionId: '',
      deviceId: null,
      status: account.status,
      isTestAccount: account.isTestAccount,
      emailVerified: account.emailVerified,
      authenticatedAt: this.clock.now(),
      isStaffSession: false,
      mfaVerifiedAt: null,
      roles: [],
      permissions: [],
    };
    return this.users.viewerContext(actor, countryCode);
  }

  private async refuse(
    tx: Tx,
    { row, session }: Attempt,
    outcome: CompleteOutcome,
    now: Date,
    failureCode: RewardFailureCode = REFUSED[outcome] ?? 'PROVIDER_INVALIDATED',
  ) {
    await tx.rewardedUnlock.update({ where: { id: row.id }, data: { status: 'REJECTED', failureCode } });
    await tx.adSession.update({
      where: { id: session.id },
      data: { status: 'REJECTED', rejectReason: failureCode },
    });
    await this.adEvent(tx, session, 'REWARD_REJECTED', 'SERVER', now);
    await this.analytics.track(
      tx,
      'reward_rejected',
      {
        adSessionId: session.id,
        adUnit: session.adUnitId,
        provider: session.network,
        purpose: 'CONTENT_UNLOCK',
        code: failureCode,
      },
      { userId: row.userId, isTest: row.isTest },
    );
    return outcome;
  }

  /** BR-507: a proof signed after the end of the attempt gives nothing and is logged. */
  private async endLate(tx: Tx, attempt: Attempt, proof: VerifiedAdEvent, now: Date): Promise<void> {
    const { row, session } = attempt;
    if ((RUNNING as readonly string[]).includes(row.status)) {
      await tx.rewardedUnlock.update({
        where: { id: row.id },
        data: { status: 'EXPIRED', failureCode: 'LATE_CALLBACK' },
      });
    }
    if (session.status === 'OPEN' || session.status === 'EXPIRED') {
      await tx.adSession.update({
        where: { id: session.id },
        data: { status: 'REJECTED', rejectReason: 'LATE_CALLBACK' },
      });
    }
    await this.adEvent(tx, session, 'REWARD_REJECTED', 'SSV', now);
    await this.securityEvents.recordInTx(tx, this.rejection(session.userId, proof, 'LATE_CALLBACK'));
  }

  /**
   * The proof is logged under the owner of the session. A proof for the session of another user, a replayed event and a
   * second proof flag the owner: only the client of the owner received the session id that the proof carries as
   * `custom_data`, while the `user_id` beside it is free text of that client (BR-546).
   */
  private async rejectInTx(
    tx: Tx,
    { session }: Attempt,
    proof: VerifiedAdEvent,
    reason: string,
  ): Promise<void> {
    await this.securityEvents.recordInTx(tx, this.rejection(session.userId, proof, reason));
    if (!FLAGGED_PROOFS.includes(reason)) return;
    await this.risk.raise(tx, {
      userId: session.userId,
      kind: 'AD_FRAUD',
      signals: {
        rule: `ads.${reason.toLowerCase()}`,
        network: proof.network,
        adSessionId: session.id,
        // Kept only when it has the form of an account id; any other text of the client is not stored.
        ...(reason === 'OTHER_USER' && UUID.test(proof.userId) ? { namedUserId: proof.userId } : {}),
      },
    });
  }

  private reject(userId: string | null, proof: VerifiedAdEvent, reason: string): void {
    this.securityEvents.record(this.rejection(userId, proof, reason));
  }

  private rejection(userId: string | null, proof: VerifiedAdEvent, reason: string) {
    return {
      type: 'WEBHOOK_REJECTED' as const,
      severity: 'WARNING' as const,
      ...(userId ? { userId } : {}),
      signals: { rule: 'ads.proof', reason, network: proof.network, providerEventId: proof.providerEventId },
    };
  }

  // ---- reverse ---------------------------------------------------------------------------------

  /** Executor of UNLOCK_REVOKE for a rewarded unlock. The used slot of the day is not given back (BR-216). */
  async reverse(
    tx: Tx,
    unlockId: string,
    cmd: { approvalId: string; reason: OverrideReason; actor: UserActor; isOwnerDecision: boolean },
  ): Promise<void> {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM rewarded_unlocks WHERE id = ${unlockId}::uuid FOR UPDATE`;
    if (!locked) throw notFound('rewarded unlock');
    const row = await tx.rewardedUnlock.findUniqueOrThrow({ where: { id: unlockId } });
    if (row.status !== 'UNLOCKED') throw new AppError('INVALID_STATE', { currentState: row.status });
    const now = this.clock.now();
    await tx.rewardedUnlock.update({
      where: { id: unlockId },
      data: {
        status: 'REVERSED',
        reversedAt: now,
        reversedById: cmd.actor.userId,
        reverseReason: cmd.reason.reasonCode,
        approvalId: cmd.approvalId,
      },
    });
    this.audit.record(tx, {
      action: 'ads.rewarded_unlock.reverse',
      entityType: 'rewarded_unlock',
      entityId: unlockId,
      before: { status: row.status, accessExpiresAt: isoOrNull(row.accessExpiresAt) },
      after: { status: 'REVERSED', reversedAt: iso(now), counterAfter: row.counterAfter },
      approvalId: cmd.approvalId,
      flagged: cmd.isOwnerDecision,
      ...cmd.reason,
    });
  }

  // ---- views -----------------------------------------------------------------------------------

  async view(adSessionId: string, tx?: Tx): Promise<AdSession> {
    const db = tx ?? this.prisma;
    const session = await db.adSession.findUniqueOrThrow({ where: { id: adSessionId } });
    const row = await db.rewardedUnlock.findUnique({ where: { adSessionId } });
    return {
      id: session.id,
      purpose: session.purpose,
      status: session.status,
      rewardCoins: 0,
      unlock: row ? await this.unlockView(row) : null,
      expiresAt: iso(session.expiresAt),
      creditedAt: isoOrNull(session.creditedAt),
      wallet: null,
    };
  }

  /** The person's own ad session. Another person's answers NOT_FOUND. */
  async ownView(user: UserActor, adSessionId: string): Promise<AdSession> {
    const owned = await this.prisma.adSession.count({ where: { id: adSessionId, userId: user.userId } });
    if (owned === 0) throw notFound('ad session');
    return this.view(adSessionId);
  }

  private async created(adSessionId: string): Promise<AdSessionCreated> {
    const session = await this.prisma.adSession.findUniqueOrThrow({
      where: { id: adSessionId },
      include: { placement: true },
    });
    return {
      ...(await this.view(adSessionId)),
      placement: {
        key: session.placement.key,
        format: session.placement.format,
        network: session.network,
        adUnitId: session.adUnitId,
        isTestUnit: session.placement.isTestUnit,
      },
      ssv: { userId: session.userId, customData: session.id },
    };
  }

  private async unlockView(row: RewardedUnlock): Promise<AdUnlock> {
    const context = this.context.peek();
    const platform = context?.platform ?? row.platform;
    const at = this.clock.now();
    const policy = await this.limitsOf(
      this.prisma,
      row.userId,
      platform,
      context?.countryCode ?? row.countryCode,
      at,
    );
    const quota = quotaView(await this.quotaRow(this.prisma, row.userId, at, []), policy);
    return {
      id: row.id,
      status: row.status,
      scope: row.scope,
      series: row.seriesId ? await this.seriesRef(row.seriesId, context?.locale ?? 'en-US') : null,
      episodeId: row.requestedEpisodeId,
      failureCode: row.failureCode ? (SHOWN_FAILURE[row.failureCode] ?? null) : null,
      quota,
      unlockedAt: isoOrNull(row.unlockedAt),
      accessUntil: isoOrNull(row.accessExpiresAt),
    };
  }

  private async seriesRef(seriesId: string, locale: string): Promise<SeriesRef | null> {
    const view = (await this.catalog.seriesByIds([seriesId], locale)).get(seriesId);
    if (!view) return null;
    const { id, contentType, slug, title, poster, isAiGenerated } = view;
    return { id, contentType, slug, title, poster, isAiGenerated };
  }

  // ---- helpers ---------------------------------------------------------------------------------

  /** Always the first lock of anything that reads or changes the reward counter of one person. */
  private async lockCounter(tx: Tx, userId: string): Promise<void> {
    await tx.$executeRaw`SELECT app_lock_reward_counter(${userId}::uuid)`;
  }

  /**
   * The resolver under the counter lock. Its REWARDED_AD offer answers from `gate`, read before the lock, and reads
   * nothing itself: the caller checks the limits of the person, and a holder of the lock must not wait for the pool.
   */
  private resolveLocked(tx: Tx, viewer: ViewerContext, episodeId: string, gate: OfferGate | null) {
    return this.access.resolve(viewer, episodeId, { tx, offerGate: gate });
  }

  /**
   * After the attempt: a coin unlock of the same episode waits here and then finds this unlock, or this one finds it
   * (BR-219). The lock of `wallet`, which every coin movement of the person takes.
   */
  private async lockWallet(tx: Tx, userId: string): Promise<void> {
    await this.wallets.lock(tx, userId);
  }

  private async lockAttempt(tx: Tx, adSessionId: string): Promise<Attempt> {
    await tx.$queryRaw`SELECT id FROM ad_sessions WHERE id = ${adSessionId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM rewarded_unlocks WHERE ad_session_id = ${adSessionId}::uuid FOR UPDATE`;
    const session = await tx.adSession.findUniqueOrThrow({ where: { id: adSessionId } });
    const row = await tx.rewardedUnlock.findUnique({ where: { adSessionId } });
    if (!row) throw notFound('rewarded unlock');
    return { row, session };
  }

  /** A rule of rewarded ads: the row of the country in `ad_policy_rules`, else its default row, else the setting. */
  private async adRule(
    tx: Tx,
    ruleType: keyof typeof RULE_DEFAULTS,
    countryCode: string | null,
  ): Promise<number> {
    const rules = await tx.adPolicyRule.findMany({
      where: {
        format: 'REWARDED',
        ruleType,
        countryCode: { in: countryCode ? [countryCode, ANY_COUNTRY] : [ANY_COUNTRY] },
      },
    });
    const rule =
      rules.find((item) => item.countryCode === countryCode) ??
      rules.find((item) => item.countryCode === ANY_COUNTRY);
    return rule?.value ?? (settingSpec(RULE_DEFAULTS[ruleType]).default as number);
  }

  /**
   * One device, all its accounts (BR-511, BR-542): rewarded ads credited today stay below `DEVICE_DAILY`, which is never
   * less than twice the highest daily limit, and at most 3 accounts earn on it in 30 days. At the START the attempts in
   * flight count too, also those of other accounts whose ad was only requested, so nobody watches an ad for nothing; the
   * attempt that this tap replaces does not. At the COMPLETION only what was credited counts, exactly: every slot is taken
   * under the same lock of the device, after the counter lock of the person. The flag goes to review (BR-546).
   */
  private async deviceRefusal(
    tx: Tx,
    userId: string,
    deviceId: string,
    countryCode: string | null,
    at: Date,
    stage: DeviceStage,
  ): Promise<RiskFlagInput | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reward-device:${deviceId}`}, 0))`;
    const [day] = await tx.$queryRaw<{ start: Date }[]>`
      SELECT window_start AS start FROM app_reward_window(${at}::timestamptz, ${await this.policies.resetTimeZone(tx)})`;
    const { _max: highest } = await tx.rewardedUnlockPolicy.aggregate({
      where: { retiredAt: null, isEnabled: true, effectiveFrom: { lte: at } },
      _max: { dailyLimit: true },
    });
    const cap = Math.max(await this.adRule(tx, 'DEVICE_DAILY', countryCode), 2 * (highest.dailyLimit ?? 0));
    const credited = await tx.adSession.count({
      where: { deviceId, status: 'CREDITED', creditedAt: { gte: day!.start } },
    });
    const inFlight =
      stage === 'START'
        ? await tx.rewardedUnlock.count({
            where: {
              deviceId,
              expiresAt: { gt: at },
              OR: [
                { status: { in: [...IN_FLIGHT] } },
                { status: { in: [...STARTING] }, userId: { not: userId } },
              ],
            },
          })
        : 0;
    if (credited + inFlight >= cap) {
      return {
        deviceId,
        kind: 'AD_FRAUD',
        signals: { rule: 'ads.device_daily_cap', stage, credited, inFlight, cap },
      };
    }
    const earned = await tx.adSession.findMany({
      where: {
        deviceId,
        status: 'CREDITED',
        creditedAt: { gte: addMs(at, -EARNER_DAYS * DAY) },
        userId: { not: userId },
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    const earning =
      stage === 'START'
        ? await tx.rewardedUnlock.findMany({
            where: {
              deviceId,
              status: { in: [...STARTING, ...IN_FLIGHT] },
              expiresAt: { gt: at },
              userId: { not: userId },
            },
            distinct: ['userId'],
            select: { userId: true },
          })
        : [];
    const others = new Set([...earned, ...earning].map((row) => row.userId)).size;
    if (others >= MAX_EARNERS) {
      return { deviceId, kind: 'MULTI_ACCOUNT', signals: { rule: 'ads.accounts_per_device', stage, others } };
    }
    return null;
  }

  /**
   * Accounts used on the device in the last 30 days, this one included (a signal of BR-541): those signed in there, by
   * the links of `auth`, not only those that watched rewarded ads.
   */
  private async accountsOnDevice(userId: string, deviceId: string, at: Date): Promise<number> {
    return this.devices.accountsOnDevice(this.prisma, deviceId, addMs(at, -EARNER_DAYS * DAY), userId);
  }

  /** Reward days in a row, ending yesterday, on which the whole limit was used (BR-541). */
  private async capStreak(userId: string, at: Date): Promise<number> {
    const zone = await this.policies.resetTimeZone();
    const rows = await this.prisma.dailyRewardCounter.findMany({
      where: { userId, rewardDay: { gte: addMs(at, -(STREAK_DAYS + 1) * DAY) } },
      orderBy: { rewardDay: 'desc' },
      select: { rewardDay: true, used: true, dailyLimit: true },
    });
    let streak = 0;
    let expected = new Date(`${dateInZone(at, zone)}T00:00:00Z`);
    for (const row of rows) {
      if (row.rewardDay.getTime() === expected.getTime()) continue;
      expected = addMs(expected, -DAY);
      if (row.rewardDay.getTime() !== expected.getTime() || row.used < row.dailyLimit) break;
      streak++;
    }
    return streak;
  }

  private async adEvent(
    tx: Tx,
    session: AdSessionRow,
    eventType:
      | 'AD_REQUESTED'
      | 'AD_IMPRESSION'
      | 'AD_FAILED'
      | 'AD_DISMISSED'
      | 'REWARD_CLIENT_REPORTED'
      | 'REWARD_VERIFIED'
      | 'REWARD_CREDITED'
      | 'REWARD_REJECTED',
    source: 'CLIENT' | 'SERVER' | 'SSV',
    at: Date,
  ): Promise<void> {
    await tx.advertisingEvent.create({
      data: {
        adSessionId: session.id,
        userId: session.userId,
        deviceId: session.deviceId,
        eventType,
        source,
        network: session.network,
        adUnitId: session.adUnitId,
        format: 'REWARDED',
        platform: session.platform,
        countryCode: session.countryCode,
        seriesId: session.seriesId,
        episodeId: session.episodeId,
        isTest: session.isTest,
        occurredAt: at,
        receivedAt: at,
      },
    });
  }
}

/**
 * The open gate of an attempt, or the refusal before any ad (BR-217, BR-513, BR-520). Where the network needs a consent
 * form (BR-1404), the app shows it first and sends its answer: only an attempt without an answer is refused.
 */
function openGate(gate: OfferGate, cmd: StartRewardedUnlock): Extract<OfferGate, { isOpen: true }> {
  if (!gate.isOpen) {
    if (gate.reason === 'AWAITING_CONFIGURATION') {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'ads' });
    }
    throw new AppError('AD_NOT_ELIGIBLE');
  }
  if (gate.isConsentRequired && !cmd.adConsent) throw new AppError('AD_NOT_ELIGIBLE');
  return gate;
}

/** The columns that name what one ad opens; the database checks the combination (ck_rewarded_unlocks_target). */
function targetOf(scope: UnlockScope, facts: { episodeId: string; seriesId: string; seasonId: string }) {
  switch (scope) {
    case 'EPISODE':
      return { seriesId: facts.seriesId, episodeId: facts.episodeId };
    case 'SEASON':
      return { seriesId: facts.seriesId, seasonId: facts.seasonId };
    case 'FILM':
      return { seriesId: facts.seriesId };
    case 'BUNDLE':
      throw new AppError('UNLOCK_METHOD_UNAVAILABLE');
  }
}

/** A proof signed in time moves these to VERIFIED, also after a reported failure or a timeout here (BR-507). */
function canBeVerified(row: RewardedUnlock): boolean {
  return ['AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING', 'FAILED', 'EXPIRED'].includes(row.status);
}

/** What the offer says about the length of the access (BR-218). */
export function durationOf(policy: RewardPolicyView): AccessDuration {
  switch (policy.durationMode) {
    case 'PERIOD':
      return { mode: 'PERIOD', hours: policy.durationHours ?? 0 };
    case 'FIXED_END':
      return { mode: 'FIXED_END', endsAt: isoOrNull(policy.fixedEndAt) ?? '' };
    case 'PERMANENT':
      return { mode: 'PERMANENT' };
  }
}
