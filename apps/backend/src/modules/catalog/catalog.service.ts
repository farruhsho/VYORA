import {
  defaultFreeEpisodeCount,
  type AdminReasonCode,
  type EpisodeStatus,
  type ProductionGate,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import type { DomainEventName } from '../../kernel/events/domain-events';
import { OutboxService } from '../../kernel/events/outbox.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { QcService } from '../media/qc.service';
import { TracksService } from '../media/tracks.service';
import { lockEpisode, lockSeries } from './catalog.locks';
import type { OwnedSeries } from './content-scope';
import {
  APPROVAL_MISSING,
  EpisodeContentListeners,
  PublicationChecks,
  REQUIRED_PUBLICATION_CHECKS,
  type AccessFieldChange,
  type EpisodeAccessFacts,
  type EpisodeContentChange,
  type GeoRule,
  type PublicationBlocker,
  type PublicationFacts,
  type SeriesCounters,
} from './catalog.types';

const FACTS_TTL_SECONDS = 30;
/** Lists and counts over many series carry this tag, copies of one series the tag of the series. */
export const CATALOG_TAG = 'catalog';
export const seriesTag = (seriesId: string): string => `series:${seriesId}`;

const TRANSITIONS: Readonly<Record<EpisodeStatus, readonly EpisodeStatus[]>> = {
  DRAFT: ['READY_FOR_REVIEW', 'REMOVED'],
  READY_FOR_REVIEW: ['DRAFT', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'REMOVED'],
  APPROVED: ['DRAFT', 'READY_FOR_REVIEW', 'SCHEDULED', 'PUBLISHED', 'REMOVED'],
  SCHEDULED: [
    'DRAFT',
    'READY_FOR_REVIEW',
    'APPROVED',
    'SCHEDULED',
    'SCHEDULE_FAILED',
    'PUBLISHED',
    'REMOVED',
  ],
  SCHEDULE_FAILED: ['DRAFT', 'READY_FOR_REVIEW', 'SCHEDULED', 'PUBLISHED', 'REMOVED'],
  PUBLISHED: ['UNPUBLISHED', 'REMOVED'],
  UNPUBLISHED: ['READY_FOR_REVIEW', 'SCHEDULED', 'PUBLISHED', 'REMOVED'],
  REMOVED: [],
};
/** States that only an episode with every approval may enter. */
const NEEDS_APPROVAL: ReadonlySet<EpisodeStatus> = new Set(['APPROVED', 'SCHEDULED', 'PUBLISHED']);
const ACTIONS: Readonly<Record<EpisodeStatus, string>> = {
  DRAFT: 'return',
  READY_FOR_REVIEW: 'submit',
  APPROVED: 'approve',
  SCHEDULED: 'schedule',
  SCHEDULE_FAILED: 'schedule-failed',
  PUBLISHED: 'publish',
  UNPUBLISHED: 'unpublish',
  REMOVED: 'remove',
};
const EVENTS: Partial<Record<EpisodeStatus, Extract<DomainEventName, `episode.${string}`>>> = {
  PUBLISHED: 'episode.published',
  UNPUBLISHED: 'episode.unpublished',
  REMOVED: 'episode.removed',
};
const GATE_ORDER: readonly ProductionGate[] = [
  'G1_SCRIPT',
  'G2_CHARACTER',
  'G3_STORYBOARD',
  'G4_SCENE_OUTPUT',
  'G5_AUTOMATED_QC',
  'G6_RIGHTS',
  'G7_LANGUAGE_VERSION',
  'G8_PUBLICATION',
];

const FACTS = {
  series: {
    include: { bundleItems: { include: { bundle: true } }, countryRatings: true },
  },
} satisfies Prisma.EpisodeInclude;
type FactsRow = Prisma.EpisodeGetPayload<{ include: typeof FACTS }>;

export interface TransitionOptions {
  publishAt?: Date;
  reason?: string;
  reasonCode?: AdminReasonCode;
}

/** What other modules may ask and change in the catalogue. The panel uses the services of this folder. */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly checks: PublicationChecks,
    private readonly listeners: EpisodeContentListeners,
    private readonly qc: QcService,
    private readonly tracks: TracksService,
  ) {}

  /** Cached for 30 seconds. Unknown ids are missing in the answer. */
  async episodeFacts(episodeIds: readonly string[]): Promise<Map<string, EpisodeAccessFacts>> {
    const facts = new Map<string, EpisodeAccessFacts>();
    const missing: string[] = [];
    for (const id of new Set(episodeIds)) {
      const cached = await this.cache.get<EpisodeAccessFacts>(factsKey(id));
      if (cached) facts.set(id, cached);
      else missing.push(id);
    }
    if (missing.length === 0) return facts;
    const defaultPrice = await this.settings.get('access.episode_price_default_coins');
    const rows = await this.prisma.episode.findMany({ where: { id: { in: missing } }, include: FACTS });
    for (const row of rows) {
      const value = toFacts(row, defaultPrice, this.clock.now());
      facts.set(row.id, value);
      await this.cache.set(factsKey(row.id), value, FACTS_TTL_SECONDS, [seriesTag(row.seriesId)]);
    }
    return facts;
  }

  /** Never cached. For a decision that spends something. */
  async episodeFactsInTx(tx: Tx, episodeId: string): Promise<EpisodeAccessFacts | null> {
    const row = await tx.episode.findUnique({ where: { id: episodeId }, include: FACTS });
    if (!row) return null;
    return toFacts(
      row,
      await this.settings.getInTx(tx, 'access.episode_price_default_coins'),
      this.clock.now(),
    );
  }

  /** Writes only. Permission, grandfathering and the audit record belong to `AccessConfigService`. */
  async setAccessFields(tx: Tx, { seriesId, episodeId, set }: AccessFieldChange): Promise<void> {
    const series = await lockSeries(tx, seriesId);
    if (!series) throw notFound('series');
    if (episodeId === null) {
      const { accessOverride: _override, earlyAccessUntil: _early, coinPrice, ...fields } = set;
      await tx.series.update({
        where: { id: seriesId },
        data: { ...fields, ...(coinPrice === undefined ? {} : { coinPriceDefault: coinPrice }) },
      });
    } else {
      const { accessOverride, coinPrice, earlyAccessUntil } = set;
      const { count } = await tx.episode.updateMany({
        where: { id: episodeId, seriesId, deletedAt: null },
        data: {
          ...(accessOverride === undefined ? {} : { accessOverride }),
          ...(coinPrice === undefined ? {} : { coinPrice }),
          ...(earlyAccessUntil === undefined ? {} : { earlyAccessUntil }),
        },
      });
      if (count === 0) throw notFound('episode');
    }
    this.forget(tx, seriesId);
  }

  /**
   * BR-101: while nobody chose a number, it follows the length of the series. To call with the series locked, when an
   * episode was added, removed or published. Once the series was public the number only rises, so nobody loses an episode
   * that was free.
   */
  async followFreeCount(tx: Tx, seriesId: string): Promise<void> {
    const { freeEpisodeCountAuto, freeEpisodeCount, accessTier, firstPublishedAt } =
      await tx.series.findUniqueOrThrow({ where: { id: seriesId } });
    if (!freeEpisodeCountAuto) return;
    const cap = await this.settings.getInTx(
      tx,
      accessTier === 'PREMIUM_ONLY'
        ? 'access.premium_only_free_count_default'
        : 'access.free_episode_count_default',
    );
    const share = await this.settings.getInTx(tx, 'access.free_episode_share_max');
    const episodes = await tx.episode.count({ where: { seriesId, kind: 'EPISODE', deletedAt: null } });
    const count = defaultFreeEpisodeCount(episodes, cap, share);
    if (count === freeEpisodeCount || (firstPublishedAt && count < freeEpisodeCount)) return;
    await tx.series.update({ where: { id: seriesId }, data: { freeEpisodeCount: count } });
  }

  /**
   * Nobody reaches a public state around the checks: no other code writes one, and they run here, in the transaction that
   * publishes (BR-1001).
   */
  async transitionEpisode(
    tx: Tx,
    episodeId: string,
    to: EpisodeStatus,
    opts: TransitionOptions = {},
  ): Promise<void> {
    const episode = await lockEpisode(tx, episodeId);
    if (!episode) throw notFound('episode');
    const { status: from, seriesId } = episode;
    if (!TRANSITIONS[from].includes(to)) throw new AppError('INVALID_STATE', { currentState: from });
    const now = this.clock.now();
    if (to === 'SCHEDULED' && !(opts.publishAt && opts.publishAt > now)) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.publishAt', code: 'custom', message: 'The moment must be in the future' },
      ]);
    }
    if (NEEDS_APPROVAL.has(to)) await this.requirePublishable(tx, episodeId, opts.publishAt);
    // An episode may go to review before the decisions of the reviewer exist, but not without sound or a quality check.
    if (to === 'READY_FOR_REVIEW')
      await this.requirePublishable(tx, episodeId, undefined, ({ code }) => code !== APPROVAL_MISSING);

    if (to === 'PUBLISHED') {
      const { actor } = this.context.get();
      await this.tracks.publishOriginal(tx, episodeId, actor.kind === 'user' ? actor.userId : null);
      await tx.episodeTranslation.updateMany({
        where: {
          episodeId,
          OR: [{ languageCode: episode.originalLanguageCode }, { reviewState: 'APPROVED' }],
        },
        data: { reviewState: 'PUBLISHED' },
      });
    }
    await tx.episode.update({
      where: { id: episodeId },
      data: {
        status: to,
        // A failed release keeps the moment, so the queue can show when it should have happened.
        publishAt: to === 'SCHEDULED' ? opts.publishAt! : to === 'SCHEDULE_FAILED' ? episode.publishAt : null,
        ...(to === 'PUBLISHED'
          ? { publishedAt: now, firstPublishedAt: episode.firstPublishedAt ?? now, unpublishedAt: null }
          : {}),
        ...(to === 'UNPUBLISHED' ? { unpublishedAt: now } : {}),
        ...(to === 'REMOVED' ? { removedAt: now } : {}),
      },
    });
    if (from === 'PUBLISHED' || to === 'PUBLISHED') await this.countPublished(tx, seriesId);
    if (to === 'PUBLISHED') await this.followFreeCount(tx, seriesId);
    // Only a producer submits. Who cancels a schedule must not look like the producer (ROLE-005).
    const action = from === 'SCHEDULED' && to === 'READY_FOR_REVIEW' ? 'reopen' : ACTIONS[to];
    this.audit.record(tx, {
      action: `content.episode.${action}`,
      entityType: 'episode',
      entityId: episodeId,
      before: { status: from, publishAt: isoOrNull(episode.publishAt) },
      after: { status: to, ...(opts.publishAt ? { publishAt: opts.publishAt.toISOString() } : {}) },
      ...(opts.reason ? { reasonText: opts.reason.slice(0, 1000) } : {}),
      ...(opts.reasonCode ? { reasonCode: opts.reasonCode } : {}),
    });
    const event = EVENTS[to];
    if (event) await this.outbox.publish(tx, event, { episodeId, seriesId });
    this.forget(tx, seriesId);
  }

  /**
   * To call in the transaction of every change that a reviewer would want to see. The listeners void the approvals. An
   * approved episode goes back to the queue; a scheduled one keeps its moment and fails there if nobody approved it
   * again (BR-1009).
   */
  async contentChanged(tx: Tx, change: EpisodeContentChange): Promise<void> {
    const { episodeId, kind } = change;
    for (const listener of this.listeners.values()) await listener.changed(tx, change);
    const { status } = await tx.episode.findUniqueOrThrow({
      where: { id: episodeId },
      select: { status: true },
    });
    if (kind === 'CUT' && status === 'PUBLISHED') {
      // Viewers get the current cut, and nobody has approved this one.
      await this.transitionEpisode(tx, episodeId, 'UNPUBLISHED', { reason: 'The video was replaced' });
    } else if (status === 'APPROVED') {
      await tx.episode.update({ where: { id: episodeId }, data: { status: 'READY_FOR_REVIEW' } });
    }
  }

  /**
   * Why the episode cannot go live now, in the order of the gates. Empty: it can (BR-1001). Whoever decides something
   * with the answer holds the lock of the episode.
   */
  async publicationBlockers(tx: Tx, episodeId: string, at?: Date): Promise<PublicationBlocker[]> {
    for (const key of REQUIRED_PUBLICATION_CHECKS) {
      if (!this.checks.get(key)) throw new Error(`The publication check "${key}" is not registered`);
    }
    const blockers = await this.qc.publicationBlockers(tx, episodeId);
    for (const check of this.checks.values()) blockers.push(...(await check.check(tx, episodeId, at)));
    const order = ({ gate }: PublicationBlocker) => (gate === null ? -1 : GATE_ORDER.indexOf(gate));
    return blockers.sort((a, b) => order(a) - order(b));
  }

  /** Counted elsewhere and written here, because the catalogue owns the rows. */
  async setCounters(tx: Tx, seriesId: string, counters: SeriesCounters): Promise<void> {
    const { likes, favorites, follows, episodeLikes = {} } = counters;
    await tx.series.updateMany({
      where: { id: seriesId },
      data: { likeCount: likes, favoriteCount: favorites, followCount: follows },
    });
    for (const [id, likeCount] of Object.entries(episodeLikes)) {
      await tx.episode.updateMany({ where: { id, seriesId, NOT: { likeCount } }, data: { likeCount } });
    }
  }

  /** With `lock` the series and the episode stay locked until the transaction ends. */
  async publicationFacts(tx: Tx, episodeId: string, lock = true): Promise<PublicationFacts | null> {
    if (lock && !(await lockEpisode(tx, episodeId))) return null;
    const episode = await tx.episode.findFirst({
      where: { id: episodeId, deletedAt: null },
      include: {
        series: { include: { productionProject: { select: { id: true } } } },
        translations: true,
        currentVideoAsset: { select: { createdById: true } },
      },
    });
    if (!episode) return null;
    const { series, translations, currentVideoAsset } = episode;
    const original = translations.find(({ languageCode }) => languageCode === episode.originalLanguageCode);
    const geo = geoOf(episode, series);
    const submission = await this.lastSubmission(tx, episodeId);
    const makerIds = [series.ownerUserId, currentVideoAsset?.createdById, submission?.userId].filter(
      (id): id is string => typeof id === 'string',
    );
    return {
      episodeId,
      seriesId: series.id,
      projectId: series.productionProject?.id ?? null,
      kind: episode.kind,
      status: episode.status,
      publishAt: episode.publishAt,
      videoAssetId: episode.currentVideoAssetId,
      originalLanguageCode: episode.originalLanguageCode,
      isAiGenerated: episode.isAiGenerated,
      aiDisclosure: disclosureOf(series.aiDisclosure),
      geo,
      submittedById: submission?.userId ?? null,
      submittedAt: submission?.at ?? null,
      makerIds: [...new Set(makerIds)],
      detailsHash: contentHash({
        kind: episode.kind,
        seasonNumber: episode.seasonNumber,
        episodeNumber: episode.episodeNumber,
        rating: episode.ratingOverride ?? series.rating,
        geo,
        creditsStartMs: episode.creditsStartMs,
        isAiGenerated: episode.isAiGenerated,
        title: original?.title ?? null,
        synopsis: original?.synopsis ?? null,
      }),
    };
  }

  /** Whose title an episode belongs to, for `ContentScope`. */
  async ownership(db: Tx, episodeId: string): Promise<OwnedSeries | null> {
    const episode = await db.episode.findFirst({
      where: { id: episodeId, deletedAt: null },
      select: {
        series: { select: { ownerUserId: true, productionProject: { select: { id: true } } } },
      },
    });
    return episode?.series ?? null;
  }

  /** Drops cached copies after the commit. */
  forget(tx: Tx, seriesId: string | null): void {
    this.prisma.afterCommit(tx, async () => {
      if (seriesId) await this.cache.invalidateTag(seriesTag(seriesId));
      await this.cache.invalidateTag(CATALOG_TAG);
    });
  }

  private async requirePublishable(
    tx: Tx,
    episodeId: string,
    at?: Date,
    counts: (blocker: PublicationBlocker) => boolean = () => true,
  ): Promise<void> {
    const blocker = (await this.publicationBlockers(tx, episodeId, at)).find(counts);
    // Blockers without a gate are facts of the file, which the quality gate covers.
    if (blocker) throw new AppError('GATE_NOT_PASSED', { gate: blocker.gate ?? 'G5_AUTOMATED_QC' });
  }

  private async countPublished(tx: Tx, seriesId: string): Promise<void> {
    const { _count, _max } = await tx.episode.aggregate({
      where: { seriesId, kind: 'EPISODE', status: 'PUBLISHED', deletedAt: null },
      _count: true,
      // The first publication counts: taking an episode offline and back must not make a series look new.
      _max: { firstPublishedAt: true },
    });
    await tx.series.update({
      where: { id: seriesId },
      data: { publishedEpisodeCount: _count, latestEpisodePublishedAt: _max.firstPublishedAt },
    });
  }

  /** The episode has no column for it. The audit record is the evidence of who sent it and when. */
  private async lastSubmission(tx: Tx, episodeId: string): Promise<{ userId: string; at: Date } | null> {
    const entry = await tx.auditLog.findFirst({
      where: {
        entityType: 'episode',
        entityId: episodeId,
        action: 'content.episode.submit',
        result: 'SUCCESS',
        actorUserId: { not: null },
      },
      orderBy: { seq: 'desc' },
      select: { actorUserId: true, occurredAt: true },
    });
    return entry && { userId: entry.actorUserId!, at: entry.occurredAt };
  }
}

const factsKey = (episodeId: string) => `episode-facts:${episodeId}`;

export function disclosureOf(value: Prisma.JsonValue | null): PublicationFacts['aiDisclosure'] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const { aiVideo, aiAudio, aiTranslation, labelText } = value;
  return {
    video: aiVideo === true,
    audio: aiAudio === true,
    translation: aiTranslation === true,
    label: typeof labelText === 'string' ? labelText : null,
  };
}

export const geoOf = (
  episode: { geoMode: GeoRule['mode'] | null; geoCountryCodes: string[] },
  series: { geoMode: GeoRule['mode']; geoCountryCodes: string[] },
): GeoRule =>
  episode.geoMode === null
    ? { mode: series.geoMode, countries: series.geoCountryCodes }
    : { mode: episode.geoMode, countries: episode.geoCountryCodes };

function toFacts(row: FactsRow, defaultPrice: number, now: Date): EpisodeAccessFacts {
  const { series } = row;
  return {
    episodeId: row.id,
    seriesId: row.seriesId,
    kind: row.kind,
    sequenceIndex: row.sequenceIndex,
    status: row.status,
    publishAt: row.publishAt,
    publishedAt: row.publishedAt,
    isDeleted: row.deletedAt !== null || series.deletedAt !== null,
    videoAssetId: row.currentVideoAssetId,
    durationMs: row.durationMs,
    seriesStatus: series.status,
    accessTier: series.accessTier,
    freeEpisodeCount: series.freeEpisodeCount,
    accessOverride: row.accessOverride,
    contentType: series.contentType,
    // Null only for a trailer, which is always free, so no season is ever unlocked for it.
    seasonId: row.seasonId ?? '',
    adUnlockScope: series.adUnlockScope,
    bundleIds: series.bundleItems
      .filter(
        ({ bundle }) =>
          bundle.isActive &&
          bundle.adUnlockEnabled &&
          bundle.deletedAt === null &&
          (bundle.startsAt === null || bundle.startsAt <= now) &&
          (bundle.endsAt === null || bundle.endsAt > now),
      )
      .map(({ bundleId }) => bundleId),
    price: row.coinPrice ?? series.coinPriceDefault ?? defaultPrice,
    coinUnlockEnabled: series.coinUnlockEnabled,
    adUnlockEnabled: series.adUnlockEnabled,
    premiumEligible: series.premiumEligible,
    earlyAccessUntil: row.earlyAccessUntil,
    rating: row.ratingOverride ?? series.rating,
    countryRatings: Object.fromEntries(
      series.countryRatings.map(({ countryCode, rating }) => [countryCode, rating]),
    ),
    geo: geoOf(row, series),
  };
}
