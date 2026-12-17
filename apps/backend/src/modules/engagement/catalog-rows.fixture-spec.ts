import type {
  ContentRating,
  ContentType,
  GeoAvailabilityMode,
  SeriesAccessTier,
  SeriesCompletion,
} from '@platform/contracts';
import { createHash, randomUUID } from 'node:crypto';
import type { TestApp } from '../../../test/harness';
import { CacheService } from '../../kernel/cache/cache.service';
import { CATALOG_TAG } from '../catalog/catalog.service';

export interface SeriesOptions {
  slug?: string;
  titles?: Record<string, string>;
  tagline?: string;
  contentType?: ContentType;
  original?: string;
  /** Primary genre first. Slugs of the seed. */
  genres?: string[];
  episodes?: number;
  free?: number;
  rating?: ContentRating;
  countryRatings?: Record<string, ContentRating>;
  geo?: { mode: GeoAvailabilityMode; countries: string[] };
  accessTier?: SeriesAccessTier;
  completion?: SeriesCompletion;
  publishedAt?: Date;
  subtitles?: string[];
}
export interface SeriesRows {
  id: string;
  slug: string;
  episodeIds: string[];
}

const hash = () => createHash('sha256').update(randomUUID()).digest('hex');

/** Published titles as rows, the way a publication leaves them. The real way through the studio is tested in `catalog`. */
export async function publishSeries(app: TestApp, options: SeriesOptions = {}): Promise<SeriesRows> {
  const {
    slug = `title-${randomUUID().slice(0, 8)}`,
    titles = { 'en-US': `Title ${slug}` },
    contentType = 'SERIES',
    original = Object.keys(titles)[0]!,
    genres = ['drama'],
    episodes = contentType === 'FILM' ? 1 : 3,
    free = 10,
    countryRatings = {},
    geo = { mode: 'WORLDWIDE', countries: [] },
    publishedAt = app.clock.now(),
    subtitles = [],
    tagline = null,
  } = options;
  const { prisma } = app;
  const known = await prisma.genre.findMany({ where: { slug: { in: genres } } });
  const { id } = await prisma.series.create({
    data: {
      slug,
      contentType,
      adUnlockScope: contentType === 'FILM' ? 'FILM' : 'EPISODE',
      originalLanguageCode: original,
      status: 'PUBLISHED',
      publishedAt,
      firstPublishedAt: publishedAt,
      latestEpisodePublishedAt: publishedAt,
      publishedEpisodeCount: episodes,
      freeEpisodeCount: contentType === 'FILM' ? 0 : free,
      rating: options.rating ?? 'ALL',
      accessTier: options.accessTier ?? 'STANDARD',
      completion: options.completion ?? 'ONGOING',
      geoMode: geo.mode,
      geoCountryCodes: geo.countries,
      isAiGenerated: true,
      aiDisclosure: { aiVideo: true, aiAudio: true, aiTranslation: false },
      translations: {
        create: Object.entries(titles).map(([languageCode, title]) => ({
          languageCode,
          title,
          tagline,
          reviewState: 'APPROVED' as const,
        })),
      },
      countryRatings: {
        create: Object.entries(countryRatings).map(([countryCode, rating]) => ({ countryCode, rating })),
      },
      genres: {
        create: genres.map((genre, index) => ({
          genreId: known.find((row) => row.slug === genre)!.id,
          isPrimary: index === 0,
        })),
      },
    },
  });
  const season = await prisma.season.create({ data: { seriesId: id, seasonNumber: 1 } });
  const episodeIds: string[] = [];
  for (let number = 1; number <= episodes; number++) {
    episodeIds.push(
      await publishEpisode(app, { id, seasonId: season.id, number, original, publishedAt, subtitles }),
    );
  }
  await app.get(CacheService).invalidateTag(CATALOG_TAG);
  return { id, slug, episodeIds };
}

async function publishEpisode(
  { prisma }: TestApp,
  series: {
    id: string;
    seasonId: string;
    number: number;
    original: string;
    publishedAt: Date;
    subtitles: string[];
  },
): Promise<string> {
  const { publishedAt, number } = series;
  const durationMs = 60_000;
  const { id } = await prisma.episode.create({
    data: {
      seriesId: series.id,
      seasonId: series.seasonId,
      episodeNumber: number,
      sequenceIndex: number,
      originalLanguageCode: series.original,
      isAiGenerated: true,
      durationMs,
      translations: {
        create: { languageCode: series.original, title: `Episode ${number}`, reviewState: 'APPROVED' },
      },
    },
  });
  const file = await prisma.mediaAsset.create({
    data: {
      kind: 'VIDEO',
      status: 'READY',
      storageDriver: 'LOCAL',
      bucket: 'masters',
      objectKey: `test/${id}.mp4`,
      contentSha256: hash(),
      sizeBytes: 1000n,
      mimeType: 'video/mp4',
      scanStatus: 'SKIPPED',
      isTest: true,
    },
  });
  const video = await prisma.videoAsset.create({
    data: {
      episodeId: id,
      encodeVersion: 1,
      status: 'READY',
      streamDriver: 'LOCAL_HLS',
      sourceAssetId: file.id,
      storagePrefix: `test/${id}`,
      durationMs,
      readyAt: publishedAt,
    },
  });
  const approved = { state: 'PUBLISHED', publishedAt, approvedAt: publishedAt } as const;
  await prisma.audioTrack.create({
    data: {
      episodeId: id,
      languageCode: series.original,
      label: series.original,
      playlistPath: 'a.m3u8',
      ...approved,
    },
  });
  for (const languageCode of series.subtitles) {
    await prisma.subtitleTrack.create({
      data: { episodeId: id, languageCode, label: languageCode, playlistPath: 's.m3u8', ...approved },
    });
  }
  await prisma.episode.update({
    where: { id },
    data: {
      status: 'PUBLISHED',
      currentVideoAssetId: video.id,
      publishedAt,
      firstPublishedAt: publishedAt,
    },
  });
  return id;
}

export interface WatchOptions {
  seriesId: string;
  episodeId: string;
  positionMs?: number;
  completed?: boolean;
  at?: Date;
}
/** Progress as `playback` stores it. */
export async function watch(
  app: TestApp,
  owner: { userId: string } | { guestSessionId: string },
  { seriesId, episodeId, completed = false, positionMs = completed ? 60_000 : 30_000, at }: WatchOptions,
): Promise<void> {
  const time = at ?? app.clock.now();
  await app.prisma.watchProgress.create({
    data: {
      ...owner,
      seriesId,
      episodeId,
      positionMs,
      maxPositionMs: positionMs,
      durationMs: 60_000,
      completed,
      completedAt: completed ? time : null,
      clientTs: time,
      serverTs: time,
      updatedAt: time,
    },
  });
}
