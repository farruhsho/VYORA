import type { ContentType, TranslationReviewState } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import type { TestApp } from '../../../test/harness';
import { CacheService } from '../../kernel/cache/cache.service';
import { CATALOG_TAG, seriesTag } from './catalog.service';

export interface TitleOptions {
  contentType?: ContentType;
  /** The first one is the original. */
  titles: [languageCode: string, title: string, reviewState?: TranslationReviewState][];
  genres?: string[];
  episodes?: number;
  audio?: string[];
  subtitles?: string[];
  publishedAt?: Date;
}

/** A public title as rows. The way through the gates is tested in `studio/publication`, which this module cannot import. */
export async function publishTitle(
  app: TestApp,
  options: TitleOptions,
): Promise<{ id: string; episodeIds: string[] }> {
  const { prisma } = app;
  const { contentType = 'SERIES', titles, genres = ['drama'], publishedAt = app.clock.now() } = options;
  const [original] = titles[0]!;
  const { episodes = contentType === 'FILM' ? 1 : 2, audio = [original], subtitles = [original] } = options;
  const known = await prisma.genre.findMany({ where: { slug: { in: genres } } });
  const public_ = { status: 'PUBLISHED', publishedAt, firstPublishedAt: publishedAt } as const;
  const { id } = await prisma.series.create({
    data: {
      slug: `title-${randomUUID()}`,
      contentType,
      originalLanguageCode: original,
      freeEpisodeCount: contentType === 'FILM' ? 0 : 10,
      adUnlockScope: contentType === 'FILM' ? 'FILM' : 'EPISODE',
      publishedEpisodeCount: episodes,
      latestEpisodePublishedAt: publishedAt,
      ...public_,
      translations: {
        create: titles.map(([languageCode, title, reviewState = 'PUBLISHED']) => ({
          languageCode,
          title,
          reviewState,
        })),
      },
      genres: {
        create: genres.map((slug, index) => ({
          genreId: known.find((genre) => genre.slug === slug)!.id,
          isPrimary: index === 0,
        })),
      },
    },
  });
  const season = await prisma.season.create({ data: { seriesId: id, seasonNumber: 1 } });
  const episodeIds: string[] = [];
  for (let number = 1; number <= episodes; number++) {
    const episode = await prisma.episode.create({
      data: {
        seriesId: id,
        seasonId: season.id,
        episodeNumber: number,
        sequenceIndex: number,
        originalLanguageCode: original,
        durationMs: 60_000,
        translations: {
          create: { languageCode: original, title: `Part ${number}`, reviewState: 'PUBLISHED' },
        },
      },
    });
    await addTracks(app, episode.id, { audio, subtitles, publishedAt });
    await prisma.episode.update({ where: { id: episode.id }, data: public_ });
    episodeIds.push(episode.id);
  }
  await app.get(CacheService).invalidateTag(CATALOG_TAG);
  await app.get(CacheService).invalidateTag(seriesTag(id));
  return { id, episodeIds };
}

async function addTracks(
  { prisma }: TestApp,
  episodeId: string,
  { audio, subtitles, publishedAt }: { audio: string[]; subtitles: string[]; publishedAt: Date },
): Promise<void> {
  const contentHash = createHash('sha256').update(episodeId).digest('hex');
  const file = await prisma.mediaAsset.create({
    data: {
      kind: 'VIDEO',
      status: 'READY',
      storageDriver: 'LOCAL',
      bucket: 'masters',
      objectKey: `test/${episodeId}.mp4`,
      contentSha256: contentHash,
      sizeBytes: 1000n,
      mimeType: 'video/mp4',
      scanStatus: 'SKIPPED',
      isTest: true,
    },
  });
  const video = await prisma.videoAsset.create({
    data: {
      episodeId,
      encodeVersion: 1,
      status: 'READY',
      streamDriver: 'LOCAL_HLS',
      sourceAssetId: file.id,
      storagePrefix: `e/${episodeId}/v/1`,
      durationMs: 60_000,
      contentHash,
      readyAt: publishedAt,
    },
  });
  await prisma.episode.update({ where: { id: episodeId }, data: { currentVideoAssetId: video.id } });
  const track = (languageCode: string) => ({
    episodeId,
    videoAssetId: video.id,
    languageCode,
    label: languageCode,
    state: 'PUBLISHED' as const,
    playlistPath: `e/${episodeId}/v/1/${languageCode}.m3u8`,
    approvedAt: publishedAt,
    publishedAt,
  });
  for (const [index, languageCode] of audio.entries())
    await prisma.audioTrack.create({
      data: { ...track(languageCode), kind: index === 0 ? 'ORIGINAL' : 'DUB' },
    });
  for (const languageCode of subtitles) await prisma.subtitleTrack.create({ data: track(languageCode) });
}
