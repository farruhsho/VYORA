import type {
  AdminAccessChangeResult,
  AdminUpdateEpisodeAccessRequest,
  AdminUpdateSeriesAccessRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, type OverrideReason } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { isoOrNull } from '../../kernel/util/time';
import { CatalogService } from '../catalog/catalog.service';
import type { AccessFieldChange } from '../catalog/catalog.types';
import { closedEpisodes, impactOf, type SeriesSetting } from './access-impact';
import { WATCHED_EPISODES, type GrandfatherCounts, type WatchedEpisodesPort } from './access.types';

type Change = Omit<AccessFieldChange, 'seriesId'>;
interface Outcome extends GrandfatherCounts {
  before: SeriesSetting;
  after: SeriesSetting;
}

const refuse = (field: string, message: string): never => {
  throw new AppError('VALIDATION_FAILED', [{ path: `body.${field}`, code: 'custom', message }]);
};

/** Carries the result of a preview out of the transaction that is thrown away. */
class Preview extends Error {
  constructor(readonly outcome: Outcome) {
    super('Preview of an access change');
  }
}

/**
 * What is free, what is locked and what it costs (BR-100 to BR-113). Whoever has watched an episode that stops being free
 * keeps it: the grants are written in the transaction of the change (BR-106).
 */
@Injectable()
export class AccessConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly ports: PortsService,
  ) {}

  async change(
    tx: Tx,
    { seriesId, ...change }: AccessFieldChange,
    reason: OverrideReason,
  ): Promise<GrandfatherCounts> {
    const { grandfatheredUsers, grandfatheredGuests } = await this.apply(tx, seriesId, [change], reason);
    return { grandfatheredUsers, grandfatheredGuests };
  }

  updateSeries(
    seriesId: string,
    { dryRun, note, episodes = [], coinPriceDefault, ...series }: AdminUpdateSeriesAccessRequest,
  ): Promise<AdminAccessChangeResult> {
    const set = { ...series, ...(coinPriceDefault === undefined ? {} : { coinPrice: coinPriceDefault }) };
    return this.run(
      seriesId,
      [
        ...(Object.keys(set).length > 0 ? [{ episodeId: null, set }] : []),
        ...episodes.map(({ episodeId, ...fields }) => ({ episodeId, set: episodeFields(fields) })),
      ],
      { dryRun, note },
    );
  }

  async updateEpisode(
    episodeId: string,
    { dryRun, note, ...fields }: AdminUpdateEpisodeAccessRequest,
  ): Promise<AdminAccessChangeResult> {
    const facts = (await this.catalog.episodeFacts([episodeId])).get(episodeId);
    if (!facts || facts.isDeleted) throw notFound('episode');
    return this.run(facts.seriesId, [{ episodeId, set: episodeFields(fields) }], { dryRun, note });
  }

  /** A preview does the real change and takes it back, so its numbers are those of the change. */
  private async run(
    seriesId: string,
    changes: readonly Change[],
    { dryRun, note }: { dryRun: boolean; note: string | undefined },
  ): Promise<AdminAccessChangeResult> {
    const reason = note ? { reasonCode: 'OTHER' as const, reasonText: note } : null;
    const outcome = await this.prisma
      .inTransaction(async (tx) => {
        const result = await this.apply(tx, seriesId, changes, reason);
        if (dryRun) throw new Preview(result);
        return result;
      })
      .catch((error: unknown) => {
        if (error instanceof Preview) return error.outcome;
        throw error;
      });
    const { before, after, grandfatheredUsers, grandfatheredGuests } = outcome;
    return {
      applied: !dryRun,
      access: after.access,
      impact: { ...impactOf(before, after), grandfatheredUsers, grandfatheredGuests },
    };
  }

  /** All changes of one request count together: an episode that is free again at the end was never closed. */
  private async apply(
    tx: Tx,
    seriesId: string,
    changes: readonly Change[],
    reason: OverrideReason | null,
  ): Promise<Outcome> {
    await tx.$queryRaw`SELECT 1 FROM series WHERE id = ${seriesId}::uuid FOR UPDATE`;
    const before = await this.read(tx, seriesId);
    this.validate(before, changes);
    for (const change of changes) {
      await this.catalog.setAccessFields(tx, { seriesId, ...pinned(change) });
      if (change.set.freeEpisodeCountAuto) await this.catalog.followFreeCount(tx, seriesId);
    }
    const after = await this.read(tx, seriesId);
    const counts = await this.grandfather(tx, closedEpisodes(before.setting, after.setting));
    this.audit.record(tx, {
      action: 'access.config.change',
      entityType: 'series',
      entityId: seriesId,
      before: auditOf(before.setting, changes),
      after: { ...auditOf(after.setting, changes), ...counts },
      ...reason,
    });
    return { before: before.setting, after: after.setting, ...counts };
  }

  private async read(tx: Tx, seriesId: string) {
    const row = await tx.series.findUnique({
      where: { id: seriesId },
      include: {
        episodes: {
          where: { deletedAt: null },
          select: {
            id: true,
            kind: true,
            sequenceIndex: true,
            accessOverride: true,
            coinPrice: true,
            earlyAccessUntil: true,
            firstPublishedAt: true,
            publishAt: true,
          },
        },
      },
    });
    if (!row || row.deletedAt) throw notFound('series');
    const now = this.clock.now();
    const setting: SeriesSetting = {
      access: {
        accessTier: row.accessTier,
        freeEpisodeCount: row.freeEpisodeCount,
        freeEpisodeCountAuto: row.freeEpisodeCountAuto,
        coinPriceDefault: row.coinPriceDefault,
        platformDefaultPrice: await this.settings.getInTx(tx, 'access.episode_price_default_coins'),
        coinUnlockEnabled: row.coinUnlockEnabled,
        adUnlockEnabled: row.adUnlockEnabled,
        adUnlockScope: row.adUnlockScope as SeriesSetting['access']['adUnlockScope'],
        premiumEligible: row.premiumEligible,
      },
      episodes: row.episodes.map(
        ({ id, kind, sequenceIndex, accessOverride, coinPrice, earlyAccessUntil, firstPublishedAt }) => ({
          episodeId: id,
          kind,
          sequenceIndex,
          accessOverride,
          coinPrice,
          earlyAccessUntil,
          wasPublic: firstPublishedAt !== null,
        }),
      ),
    };
    // Whoever could open these may hold them now: a coin or a grandfather unlock, a merge or a gift of the team.
    const open = new Set(
      row.episodes
        .filter(
          ({ firstPublishedAt, publishAt, earlyAccessUntil }) =>
            firstPublishedAt !== null && !isAfter(publishAt, now) && !isAfter(earlyAccessUntil, now),
        )
        .map(({ id }) => id),
    );
    const { status, contentType } = row;
    return { status, contentType, setting, open };
  }

  private validate(
    { status, contentType, setting, open }: Awaited<ReturnType<AccessConfigService['read']>>,
    changes: readonly Change[],
  ): void {
    if (status === 'REMOVED') throw new AppError('INVALID_STATE', { currentState: status });
    const episodes = new Map(setting.episodes.map((episode) => [episode.episodeId, episode]));
    const now = this.clock.now();
    for (const { episodeId, set } of changes) {
      if (episodeId !== null) {
        const episode = episodes.get(episodeId);
        if (!episode) refuse('episodes', 'This episode does not belong to the series');
        const isClosing = set.accessOverride === 'LOCKED' || set.accessOverride === 'PREMIUM_ONLY';
        if (episode?.kind === 'TRAILER' && isClosing)
          refuse('accessOverride', 'A trailer is always free (BR-108)');
        // An early release comes before every unlock (BR-110), and unlocks are permanent (BR-250).
        if (isAfter(set.earlyAccessUntil ?? null, now) && open.has(episodeId))
          refuse(
            'earlyAccessUntil',
            'Everybody could already open this episode, so it cannot be early again',
          );
        continue;
      }
      if (contentType === 'FILM' && set.adUnlockScope !== undefined)
        refuse('adUnlockScope', 'One ad always opens the whole film (BR-113)');
      if (contentType === 'FILM' && (set.freeEpisodeCount ?? 0) > 0)
        refuse('freeEpisodeCount', 'A film has no free episodes. Override its access instead (BR-113)');
      if (contentType === 'FILM' && set.freeEpisodeCountAuto)
        refuse('freeEpisodeCountAuto', 'A film has no free episodes (BR-113)');
      if (set.freeEpisodeCountAuto && set.freeEpisodeCount !== undefined)
        refuse('freeEpisodeCountAuto', 'Send a number or the automatic rule, not both (BR-101)');
      const tier = set.accessTier ?? setting.access.accessTier;
      if (tier === 'PREMIUM_ONLY' && !(set.premiumEligible ?? setting.access.premiumEligible))
        refuse('premiumEligible', 'A premium series must be part of the plans (BR-105)');
    }
  }

  private async grandfather(tx: Tx, episodeIds: readonly string[]): Promise<GrandfatherCounts> {
    if (episodeIds.length === 0) return { grandfatheredUsers: 0, grandfatheredGuests: 0 };
    // Without the progress nobody could keep anything, so a missing module stops the change.
    const watchers = this.ports.require<WatchedEpisodesPort>(WATCHED_EPISODES).watchers(episodeIds);
    const now = this.clock.now();
    const grandfatheredUsers = await tx.$executeRaw`
      INSERT INTO episode_unlocks (id, user_id, episode_id, series_id, source, is_test, created_at, updated_at)
      SELECT gen_random_uuid(), w.user_id, w.episode_id, w.series_id, 'POLICY_GRANDFATHER'::unlock_source, u.is_test_account, ${now}, ${now}
        FROM (${watchers}) w JOIN users u ON u.id = w.user_id
      ON CONFLICT (user_id, episode_id) DO NOTHING`;
    const grandfatheredGuests = await tx.$executeRaw`
      INSERT INTO guest_grants (id, guest_session_id, episode_id, source, created_at, updated_at)
      SELECT gen_random_uuid(), w.guest_session_id, w.episode_id, 'POLICY_GRANDFATHER'::unlock_source, ${now}, ${now}
        FROM (${watchers}) w WHERE w.guest_session_id IS NOT NULL
      ON CONFLICT (guest_session_id, episode_id) DO NOTHING`;
    return { grandfatheredUsers, grandfatheredGuests };
  }
}

const isAfter = (moment: Date | null, now: Date): boolean => moment !== null && moment > now;

/** A number that a person sets stays (BR-101). Without one, `freeEpisodeCountAuto: true` hands it back to the rule. */
const pinned = ({ episodeId, set }: Change): Change =>
  set.freeEpisodeCount === undefined
    ? { episodeId, set }
    : { episodeId, set: { ...set, freeEpisodeCountAuto: false } };

const episodeFields = ({
  earlyAccessUntil,
  ...fields
}: Omit<AdminUpdateEpisodeAccessRequest, 'dryRun' | 'note'>): AccessFieldChange['set'] => ({
  ...fields,
  ...(earlyAccessUntil === undefined
    ? {}
    : { earlyAccessUntil: earlyAccessUntil === null ? null : new Date(earlyAccessUntil) }),
});

/** The series and only those episodes that the request names. */
function auditOf({ access, episodes }: SeriesSetting, changes: readonly Change[]): Prisma.InputJsonObject {
  const named = new Set(changes.flatMap(({ episodeId }) => (episodeId === null ? [] : [episodeId])));
  return {
    ...access,
    episodes: episodes
      .filter(({ episodeId }) => named.has(episodeId))
      .map(({ episodeId, accessOverride, coinPrice, earlyAccessUntil }) => ({
        episodeId,
        accessOverride,
        coinPrice,
        earlyAccessUntil: isoOrNull(earlyAccessUntil),
      })),
  };
}
