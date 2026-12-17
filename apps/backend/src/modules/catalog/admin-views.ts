import type {
  AdminEpisodeAccess,
  AdminEpisodeListItem,
  AdminImageSchema,
  AdminSeriesListItem,
  AdminStaffRef,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { isAppError } from '../../common/errors/app-error';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaAssetsService } from '../media/media-assets.service';
import { languagesOfSeries } from './track-languages';

const PREVIEW_SECONDS = 600;

export const SERIES_ROW = {
  translations: true,
  productionProject: { select: { id: true } },
} satisfies Prisma.SeriesInclude;
export type SeriesRow = Prisma.SeriesGetPayload<{ include: typeof SERIES_ROW }>;

const TRACKS = {
  where: { state: 'PUBLISHED' },
  select: { languageCode: true, videoAsset: { select: { contentHash: true } } },
} as const;

/** The newest encode and the newest quality report come along, because the list of episodes shows their state. */
export const EPISODE_ROW = {
  translations: true,
  series: { include: SERIES_ROW },
  videoAssets: { select: { status: true }, orderBy: { encodeVersion: 'desc' }, take: 1 },
  qcReports: { where: { videoAssetId: { not: null } }, orderBy: { createdAt: 'desc' }, take: 1 },
  currentVideoAsset: { select: { contentHash: true } },
  audioTracks: TRACKS,
  subtitleTracks: TRACKS,
} satisfies Prisma.EpisodeInclude;
export type EpisodeRow = Prisma.EpisodeGetPayload<{ include: typeof EPISODE_ROW }>;

type AdminImage = z.infer<typeof AdminImageSchema>;

export const titleOf = (
  translations: readonly { languageCode: string; title: string }[],
  originalLanguageCode: string,
): string =>
  (translations.find(({ languageCode }) => languageCode === originalLanguageCode) ?? translations[0])
    ?.title ?? '';

/** Rows of the panel with everything that comes from other modules: pictures, names, languages, the default price. */
@Injectable()
export class AdminViews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ports: PortsService,
    private readonly settings: SettingsService,
    private readonly assets: MediaAssetsService,
  ) {}

  async staff(ids: readonly (string | null)[]): Promise<(id: string | null) => AdminStaffRef | null> {
    const known = ids.filter((id): id is string => id !== null);
    const refs = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(known);
    return (id) => {
      const ref = id === null ? undefined : refs.get(id);
      return ref ? { id: ref.id, displayName: ref.displayName } : null;
    };
  }

  /** Short-lived preview links. A file that is gone or quarantined has none. */
  async previews(ids: readonly (string | null)[]): Promise<(id: string | null) => AdminImage | null> {
    const known = [...new Set(ids.filter((id): id is string => id !== null))];
    const links = new Map<string, string>();
    await Promise.all(
      known.map(async (id) => {
        try {
          links.set(id, await this.assets.signedReadUrl(id, PREVIEW_SECONDS));
        } catch (error) {
          if (!isAppError(error)) throw error;
        }
      }),
    );
    return (id) => {
      const url = id === null ? undefined : links.get(id);
      return url === undefined ? null : { assetId: id!, url };
    };
  }

  async seriesList(rows: readonly SeriesRow[]): Promise<AdminSeriesListItem[]> {
    const ids = rows.map(({ id }) => id);
    const [languages, counts, scheduled, preview, staff] = await Promise.all([
      languagesOfSeries(this.prisma, ids),
      this.prisma.episode.groupBy({
        by: ['seriesId'],
        where: { seriesId: { in: ids }, kind: 'EPISODE', deletedAt: null },
        _count: true,
      }),
      this.prisma.episode.groupBy({
        by: ['seriesId'],
        where: { seriesId: { in: ids }, status: 'SCHEDULED', deletedAt: null },
        _min: { publishAt: true },
      }),
      this.previews(rows.map(({ posterAssetId }) => posterAssetId)),
      this.staff(rows.map(({ ownerUserId }) => ownerUserId)),
    ]);
    const countOf = new Map(counts.map(({ seriesId, _count }) => [seriesId, _count]));
    const nextOf = new Map(scheduled.map(({ seriesId, _min }) => [seriesId, _min.publishAt]));
    return rows.map((row) => {
      const { audio = [], subtitles = [] } = languages.get(row.id) ?? {};
      return {
        id: row.id,
        slug: row.slug,
        contentType: row.contentType,
        title: titleOf(row.translations, row.originalLanguageCode),
        poster: preview(row.posterAssetId),
        status: row.status,
        nextPublishAt: isoOrNull(nextOf.get(row.id)),
        episodeCount: countOf.get(row.id) ?? 0,
        publishedEpisodeCount: row.publishedEpisodeCount,
        languages: [...new Set([...audio, ...subtitles].map(({ code }) => code))].sort(),
        accessTier: row.accessTier,
        freeEpisodeCount: row.freeEpisodeCount,
        coinPriceDefault: row.coinPriceDefault,
        rating: row.rating,
        origin: row.origin,
        owner: staff(row.ownerUserId),
        updatedAt: iso(row.updatedAt),
      };
    });
  }

  async episodeList(rows: readonly EpisodeRow[]): Promise<AdminEpisodeListItem[]> {
    const defaultPrice = await this.settings.get('access.episode_price_default_coins');
    return rows.map((row) => ({
      id: row.id,
      seriesId: row.seriesId,
      seriesTitle: titleOf(row.series.translations, row.series.originalLanguageCode),
      seasonNumber: row.seasonNumber,
      episodeNumber: row.episodeNumber,
      title: titleOf(row.translations, row.originalLanguageCode),
      kind: row.kind,
      sequenceIndex: row.sequenceIndex,
      status: row.status,
      durationMs: row.durationMs,
      access: accessOf(row, defaultPrice),
      audioLanguages: languagesOf(row, row.audioTracks),
      subtitleLanguages: languagesOf(row, row.subtitleTracks),
      processing: row.videoAssets[0]?.status ?? null,
      qcResult: row.qcReports[0]?.result ?? null,
      publishAt: isoOrNull(row.publishAt),
      publishedAt: isoOrNull(row.publishedAt),
      updatedAt: iso(row.updatedAt),
    }));
  }
}

/** Only tracks of the current cut: the others are not in its playlist. */
const languagesOf = ({ currentVideoAsset }: EpisodeRow, tracks: EpisodeRow['audioTracks']): string[] => {
  const fitting = tracks.filter(
    ({ videoAsset }) => !videoAsset || videoAsset.contentHash === currentVideoAsset?.contentHash,
  );
  return [...new Set(fitting.map(({ languageCode }) => languageCode))].sort();
};

/** BR-101 to BR-105, BR-108, BR-109. What one viewer gets is the decision of the access module. */
function accessOf(
  { kind, sequenceIndex, accessOverride, coinPrice, earlyAccessUntil, series }: EpisodeRow,
  defaultPrice: number,
): AdminEpisodeAccess {
  const inherited =
    kind === 'TRAILER' || (sequenceIndex !== null && sequenceIndex <= series.freeEpisodeCount)
      ? 'FREE'
      : series.accessTier === 'PREMIUM_ONLY'
        ? 'PREMIUM_ONLY'
        : 'LOCKED';
  const effectiveAccess = accessOverride === 'INHERIT' ? inherited : accessOverride;
  return {
    accessOverride,
    coinPrice,
    earlyAccessUntil: isoOrNull(earlyAccessUntil),
    effectiveAccess,
    effectivePrice:
      effectiveAccess === 'LOCKED' && series.coinUnlockEnabled
        ? (coinPrice ?? series.coinPriceDefault ?? defaultPrice)
        : null,
  };
}

/** Same rule as `accessOf`, as a filter. */
export function accessFilter(access: AdminEpisodeAccess['effectiveAccess']): Prisma.Sql {
  return Prisma.sql`(CASE
    WHEN e.access_override <> 'INHERIT' THEN e.access_override::text
    WHEN e.kind = 'TRAILER' OR e.sequence_index <= s.free_episode_count THEN 'FREE'
    WHEN s.access_tier = 'PREMIUM_ONLY' THEN 'PREMIUM_ONLY'
    ELSE 'LOCKED' END) = ${access}`;
}
