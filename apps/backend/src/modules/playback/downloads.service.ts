import type { EpisodeDownload, EpisodeDownloadRequest } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import type { AudioTrack, VideoRendition } from '@prisma/client';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { StorageService, type ObjectRef } from '../../kernel/storage/storage.service';
import { DAY, MINUTE, addMs } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { MediaTools } from '../media/ffmpeg/media-tools';
import { filesOf } from '../media/render/hls-package';
import { inWorkDirectory } from '../media/work-directory';
import type { ViewerContext } from '../users/users.types';
import { DOWNLOAD_WATERMARK, burnWatermark, copyArgs } from './watermark';

/** Product limit per account and rolling day, on top of the `heavy` request limit of the route. */
export const DOWNLOADS_PER_DAY = 30;
/** The link is for starting the download now, not for sharing. */
export const DOWNLOAD_LINK_TTL_SECONDS = 10 * 60;
export const DOWNLOAD_ACTION = 'playback.download.create';
/** A remux copies the streams and encodes nothing: minutes even for a long film. */
const REMUX_TIMEOUT_MS = 10 * MINUTE;
/** Burns of the mark at the same time on this server: an encode takes cores the API needs, so the others wait. */
export const MAX_WATERMARK_ENCODES = 1;
/** After a failed burn the same file is not tried again for this long: the plain file is served at once. */
export const WATERMARK_RETRY_AFTER_MS = 30 * MINUTE;

type Made = { ref: ObjectRef; sizeBytes: number };

/** A fixed number of tasks at a time; the others wait in order. */
class Slots {
  private readonly waiting: (() => void)[] = [];
  constructor(private free: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free -= 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.free += 1;
    }
  }
}

interface Cut {
  id: string;
  episodeId: string;
  contentHash: string;
  renditions: VideoRendition[];
}

/**
 * VIP downloads: one episode as an MP4 for a person whose live plan includes downloads (`downloadsAllowed`) and who may
 * watch the episode right now. The resolver of playback decides the second part, so geo, rating, licence windows and
 * locks are the same as for streaming. The file is made once per cut, height and sound from the packaged HLS, with our
 * faint watermark burned in (one fast encode of the picture, the sound copied; `./watermark.ts`), and kept beside the
 * package, so a second download encodes nothing. Requests for a file that is being made wait for the same work, and only
 * `MAX_WATERMARK_ENCODES` burns run at a time on this server. Where FFmpeg cannot burn the mark (no x264, a timeout), the
 * plain stream copy is stored under its own name and served, with a warning in the log, and that file is not tried again
 * for `WATERMARK_RETRY_AFTER_MS`. Without FFmpeg at all no MP4 can be made: the request fails with SERVICE_UNAVAILABLE.
 * Every link is short, signed and recorded in the audit log, which also counts the daily limit.
 */
@Injectable()
export class DownloadsService {
  private readonly logger = new Logger(DownloadsService.name);
  /** Files being made now, by the key of the marked file: a second request waits for the same work. */
  private readonly making = new Map<string, Promise<Made>>();
  /** When the burn of a marked file failed last, by its key. */
  private readonly burnFailedAt = new Map<string, number>();
  private readonly encodes = new Slots(MAX_WATERMARK_ENCODES);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly audit: AuditService,
  ) {}

  async create(
    viewer: ViewerContext,
    episodeId: string,
    { audioTrackId }: EpisodeDownloadRequest,
  ): Promise<EpisodeDownload> {
    const { actor } = viewer;
    if (actor.kind !== 'user') throw new AppError('UNAUTHORIZED');
    const now = this.clock.now();
    if (!(await this.planAllows(actor.userId, viewer.isTest, now)))
      throw new AppError('DOWNLOADS_NOT_IN_PLAN');
    const { decision, facts, maxHeight: planHeight } = await this.access.resolve(viewer, episodeId);
    if (decision.status !== 'ALLOW') throw this.access.toError(decision);
    const used = await this.usedToday(actor.userId, now);
    if (used.count >= DOWNLOADS_PER_DAY) {
      const retryAfterSeconds = Math.max(0, Math.ceil((used.oldest!.getTime() + DAY - now.getTime()) / 1000));
      throw new AppError('DOWNLOAD_LIMIT_REACHED', { limit: DOWNLOADS_PER_DAY, retryAfterSeconds });
    }

    const cut = facts.videoAssetId === null ? null : await this.cutOf(facts.videoAssetId);
    if (!cut || cut.episodeId !== episodeId || cut.renditions.length === 0)
      throw new AppError('NOT_PUBLISHED');
    const rendition = pictureFor(cut.renditions, planHeight);
    const audio = await this.soundOf(cut, audioTrackId);
    const name = `e/${episodeId}/d/${cut.id}/${rendition.height}-${audio?.id ?? 'picture'}`;
    const marked: ObjectRef = { bucket: 'media', key: `${name}-${DOWNLOAD_WATERMARK.version}.mp4` };
    const plain: ObjectRef = { bucket: 'media', key: `${name}.mp4` };
    const stored = await this.storage.head(marked);
    const { ref, ...made } = stored
      ? { ref: marked, sizeBytes: stored.sizeBytes }
      : await this.once(marked.key, () => this.make({ marked, plain }, rendition, audio));

    const episode = await this.prisma.episode.findUniqueOrThrow({
      where: { id: episodeId },
      select: { episodeNumber: true, series: { select: { slug: true } } },
    });
    const fileName = fileNameOf(episode.series.slug, episode.episodeNumber, rendition.height, audio);
    const url = await this.storage.presignDownload(ref, {
      ttlSeconds: DOWNLOAD_LINK_TTL_SECONDS,
      filename: fileName,
    });
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: DOWNLOAD_ACTION,
        entityType: 'episode',
        entityId: episodeId,
        after: {
          videoAssetId: cut.id,
          height: rendition.height,
          audioTrackId: audio?.id ?? null,
          accessSource: decision.source,
          isTest: viewer.isTest,
        },
      });
    });
    return {
      episodeId,
      url,
      expiresAt: addMs(now, DOWNLOAD_LINK_TTL_SECONDS * 1000).toISOString(),
      fileName,
      height: rendition.height,
      audioLanguageCode: audio?.languageCode ?? null,
      sizeBytes: made.sizeBytes,
      remainingToday: DOWNLOADS_PER_DAY - used.count - 1,
    };
  }

  /** A live plan with downloads. Test plans count only for test viewers, like every other benefit (BR-804). */
  private async planAllows(userId: string, isTest: boolean, at: Date): Promise<boolean> {
    const found = await this.prisma.entitlement.findFirst({
      where: {
        userId,
        state: { in: ['ACTIVE', 'GRACE'] },
        startsAt: { lte: at },
        accessUntil: { gt: at },
        downloadsAllowed: true,
        ...(isTest ? {} : { isTest: false }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  private async usedToday(userId: string, now: Date): Promise<{ count: number; oldest: Date | null }> {
    const where = { action: DOWNLOAD_ACTION, actorUserId: userId, occurredAt: { gt: addMs(now, -DAY) } };
    const [count, oldest] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findFirst({ where, orderBy: { occurredAt: 'asc' }, select: { occurredAt: true } }),
    ]);
    return { count, oldest: oldest?.occurredAt ?? null };
  }

  private async cutOf(videoAssetId: string): Promise<Cut | null> {
    const row = await this.prisma.videoAsset.findUnique({
      // Nothing is left of a cut whose source was deleted.
      where: { id: videoAssetId, source: { deletedAt: null } },
      include: { renditions: { orderBy: { height: 'desc' } } },
    });
    if (row?.status !== 'READY' || row.streamDriver !== 'LOCAL_HLS' || row.contentHash === null) return null;
    return { id: row.id, episodeId: row.episodeId, contentHash: row.contentHash, renditions: row.renditions };
  }

  /** Viewers download only PUBLISHED sound of this cut (BR-1101). The default sound when none is named. */
  private async soundOf(cut: Cut, audioTrackId: string | undefined): Promise<AudioTrack | null> {
    const published = await this.prisma.audioTrack.findMany({
      where: {
        episodeId: cut.episodeId,
        state: 'PUBLISHED',
        playlistPath: { not: null },
        videoAsset: { contentHash: cut.contentHash },
      },
      orderBy: [{ languageCode: 'asc' }, { version: 'desc' }],
    });
    if (audioTrackId !== undefined) {
      const named = published.find(({ id }) => id === audioTrackId);
      if (!named) throw notFound('audio track');
      return named;
    }
    return (
      published.find(({ isDefault }) => isDefault) ??
      published.find(({ kind }) => kind === 'ORIGINAL') ??
      published[0] ??
      null
    );
  }

  /** One piece of work per key at a time: who asks while it runs gets the same result. */
  private once(key: string, work: () => Promise<Made>): Promise<Made> {
    const running = this.making.get(key);
    if (running) return running;
    const started = work().finally(() => this.making.delete(key));
    this.making.set(key, started);
    return started;
  }

  /**
   * Joins the fragments of one rendition and one sound into a progressive MP4 with the watermark and stores it under
   * `marked`; without the mark, under `plain` (or the plain file made before is served). A burn that failed a short
   * while ago is not tried again: the plain file is served without joining anything when it is there.
   */
  private async make(
    refs: { marked: ObjectRef; plain: ObjectRef },
    rendition: VideoRendition,
    audio: AudioTrack | null,
  ): Promise<Made> {
    const failedAt = this.burnFailedAt.get(refs.marked.key);
    const mayBurn =
      failedAt === undefined || this.clock.now().getTime() - failedAt >= WATERMARK_RETRY_AFTER_MS;
    if (!mayBurn) {
      const before = await this.storage.head(refs.plain);
      if (before) return { ref: refs.plain, sizeBytes: before.sizeBytes };
    }
    return inWorkDirectory(async (directory) => {
      const signal = AbortSignal.timeout(REMUX_TIMEOUT_MS);
      const picture = await this.join(rendition.playlistPath, path.join(directory, 'picture.mp4'), signal);
      const sound = audio
        ? await this.join(audio.playlistPath!, path.join(directory, 'sound.mp4'), signal)
        : null;
      const output = path.join(directory, 'episode.mp4');
      const job = { picture, sound, output, width: rendition.width, directory };
      let ref = refs.marked;
      const burned =
        mayBurn &&
        (await this.encodes.run(() =>
          burnWatermark(this.tools, job, (message) => this.logger.warn(message)),
        ));
      if (burned) {
        this.burnFailedAt.delete(refs.marked.key);
      } else {
        if (mayBurn) this.burnFailedAt.set(refs.marked.key, this.clock.now().getTime());
        ref = refs.plain;
        const before = await this.storage.head(ref);
        if (before) return { ref, sizeBytes: before.sizeBytes };
        try {
          await this.tools.ffmpeg(copyArgs(job), {
            signal: AbortSignal.timeout(REMUX_TIMEOUT_MS),
            timeoutMs: REMUX_TIMEOUT_MS,
          });
        } catch (error) {
          // No FFmpeg on this server, or it broke on the copy too: no file can be made here.
          this.logger.error(
            `The download cannot be made: ${error instanceof Error ? error.message : String(error)}`,
          );
          throw new AppError('SERVICE_UNAVAILABLE');
        }
      }
      const { sizeBytes } = await this.storage.put(ref, createReadStream(output), {
        contentType: 'video/mp4',
      });
      return { ref, sizeBytes };
    });
  }

  /** The init segment and the fragments of an fMP4 playlist, one after another, are one fragmented MP4. */
  private async join(playlistPath: string, file: string, signal: AbortSignal): Promise<string> {
    const folder = playlistPath.split('/').slice(0, -1).join('/');
    const { body } = await this.storage.get({ bucket: 'media', key: playlistPath });
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    const names = filesOf(Buffer.concat(chunks).toString('utf8'));
    if (names.length < 2) throw new Error(`The playlist ${playlistPath} has no fragments`);
    const out = createWriteStream(file);
    for (const name of names) {
      signal.throwIfAborted();
      if (name.includes('/') || name.includes('\\')) throw new Error('A playlist points outside its folder');
      const part = await this.storage.get({ bucket: 'media', key: `${folder}/${name}` });
      await pipeline(part.body, out, { end: false, signal });
    }
    await new Promise<void>((resolve, reject) =>
      out.end((error?: Error | null) => (error ? reject(error) : resolve())),
    );
    return file;
  }
}

/** The best picture that the plan allows; the smallest one when even that is above it. */
export function pictureFor<T extends { height: number }>(renditions: readonly T[], planHeight: number): T {
  const sorted = [...renditions].sort((a, b) => b.height - a.height);
  return sorted.find(({ height }) => height <= planHeight) ?? sorted.at(-1)!;
}

export function fileNameOf(
  slug: string,
  episodeNumber: number | null,
  height: number,
  audio: { languageCode: string } | null,
): string {
  const number = episodeNumber === null ? 'trailer' : `e${String(episodeNumber).padStart(2, '0')}`;
  return [slug, number, `${height}p`, ...(audio ? [audio.languageCode] : [])].join('-') + '.mp4';
}
