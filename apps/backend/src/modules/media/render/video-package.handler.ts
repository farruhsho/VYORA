import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma, VideoAsset } from '@prisma/client';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { PortsService } from '../../../kernel/ports/ports';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE } from '../../../kernel/util/time';
import { MediaTools, localInput } from '../ffmpeg/media-tools';
import {
  EPISODE_DIRECTORY,
  RenderHandlers,
  type EpisodeDirectoryPort,
  type RenderHandler,
  type RenderJobView,
  type RenderResult,
  type RenderWork,
} from '../media.types';
import { cutOf, ladderFor, type Cut, type LadderStep } from './cut';
import { EpisodePictures } from './episode-pictures.service';
import {
  PLAYLIST,
  checkVideoPackage,
  hlsOutput,
  readPackage,
  uploadDirectory,
  videoCodecOf,
  type HlsPackage,
} from './hls-package';
import { RenderRequests, targetOf } from './render-requests.service';
import { fetchSource } from './source-file';

const ENCODE_TIMEOUT_MS = 55 * MINUTE;
const WAITING = ['PENDING', 'PROCESSING'] as const;

const notWaiting = () => new PermanentJobError('NOT_WAITING', 'This cut is not waiting for a package');

interface EncodedStep extends LadderStep {
  hls: HlsPackage;
  codec: string;
}

/** Encodes the video ladder of a cut. It has no sound: every language is a rendition of its own. */
@Injectable()
export class VideoPackageHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'HLS_VIDEO_PACKAGE' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly ports: PortsService,
    private readonly handlers: RenderHandlers,
    private readonly requests: RenderRequests,
    private readonly pictures: EpisodePictures,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run(work: RenderWork): Promise<RenderResult> {
    const id = targetOf(work.job.params);
    const video = await this.prisma.videoAsset.findUnique({ where: { id }, include: { source: true } });
    const { count } = await this.prisma.videoAsset.updateMany({
      where: { id, status: { in: [...WAITING] } },
      data: { status: 'PROCESSING' },
    });
    if (!video || count === 0) throw notWaiting();

    const file = await fetchSource(this.storage, video.source, work.directory, work.signal);
    const cut = cutOf(video.source);
    const steps = await this.encode(file, cut, ladderFor(video.source.width ?? 0), work);
    await work.progress(85);
    // Its master was removed during the encode: nothing goes to storage that no purge would find.
    if (await this.wasRemoved(id)) throw notWaiting();

    const prefix = `e/${video.episodeId}/v/${id}`;
    const total = steps.reduce((sum, { hls }) => sum + hls.segments.length + 2, 0);
    let uploaded = 0;
    for (const { step, hls } of steps) {
      await uploadDirectory(this.storage, hls.directory, `${prefix}/${step}`, work.signal, async () => {
        uploaded += 1;
        if (uploaded % 10 === 0) await work.progress(85 + (14 * uploaded) / total);
      });
    }
    return { commit: (tx) => this.publish(tx, video, prefix, cut, steps, work.job.projectId) };
  }

  async failed(tx: Tx, job: RenderJobView, error: { message: string }): Promise<void> {
    await tx.videoAsset.updateMany({
      where: { id: targetOf(job.params), status: { in: [...WAITING] } },
      data: { status: 'FAILED', failedReason: error.message.slice(0, 1000) },
    });
  }

  private async wasRemoved(id: string): Promise<boolean> {
    const video = await this.prisma.videoAsset.findUnique({
      where: { id },
      select: { status: true, source: { select: { deletedAt: true } } },
    });
    return !video || video.status === 'FAILED' || video.source.deletedAt !== null;
  }

  private async encode(
    file: string,
    cut: Cut,
    ladder: readonly LadderStep[],
    work: RenderWork,
  ): Promise<EncodedStep[]> {
    const { signal, directory } = work;
    const scaled = ladder.map(
      ({ width, height }, i) =>
        `[s${i}]scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,` +
        `setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709[v${i}]`,
    );
    const graph = [
      // One decode for all steps, so every step has the same pictures at the same times.
      `[0:v:0]fps=${cut.rate}:start_time=0,trim=end_frame=${cut.frames},split=${ladder.length}${ladder.map((_, i) => `[s${i}]`).join('')}`,
      ...scaled,
    ].join(';');
    const outputs: string[] = [];
    for (const [i, step] of ladder.entries()) {
      const target = path.join(directory, String(step.step));
      await mkdir(target);
      outputs.push(
        ...['-map', `[v${i}]`, '-an', '-map_metadata', '-1'],
        ...[
          '-c:v',
          'libx264',
          '-preset',
          'slow',
          '-profile:v',
          'high',
          '-level:v',
          step.level,
          '-pix_fmt',
          'yuv420p',
        ],
        ...['-g', String(cut.keyframeInterval), '-keyint_min', String(cut.keyframeInterval)],
        ...['-sc_threshold', '0', '-bf', '2', '-flags', '+cgop'],
        ...[
          '-b:v',
          `${step.bitrateKbps}k`,
          '-maxrate',
          `${step.maxBitrateKbps}k`,
          '-bufsize',
          `${step.bufferKbits}k`,
        ],
        ...hlsOutput(String(step.step), { negativeOffsets: true }),
      );
    }
    let reported = Date.now();
    await this.tools.ffmpeg(['-v', 'error', ...localInput(file), '-filter_complex', graph, ...outputs], {
      signal,
      timeoutMs: ENCODE_TIMEOUT_MS,
      cwd: directory,
      onPosition: (ms) => {
        if (Date.now() - reported < 5_000) return;
        reported = Date.now();
        // A lost claim shows itself through the signal, so a failure here needs no second way out.
        work.progress((80 * ms) / cut.durationMs).catch(() => {});
      },
    });
    const steps: EncodedStep[] = [];
    for (const step of ladder) {
      const hls = await readPackage(path.join(directory, String(step.step)));
      await checkVideoPackage(this.tools, hls, cut.frames, { signal, timeoutMs: 5 * MINUTE });
      steps.push({ ...step, hls, codec: await videoCodecOf(hls.directory) });
    }
    return steps;
  }

  /** The package becomes the one viewers get, in one step with the end of the job. */
  private async publish(
    tx: Tx,
    video: VideoAsset,
    prefix: string,
    cut: Cut,
    steps: readonly EncodedStep[],
    projectId: string | null,
  ): Promise<void> {
    const episodes = this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
    const episode = await episodes.find(video.episodeId, tx);
    // Read behind the lock on the episode, under which staff choose another master.
    const { status } = await tx.videoAsset.findUniqueOrThrow({
      where: { id: video.id },
      select: { status: true },
    });
    const isReplaced = status === 'SUPERSEDED';
    if (!isReplaced && !(WAITING as readonly string[]).includes(status)) throw notWaiting();
    // Staff chose another master while this one was encoded, or a newer cut was faster.
    const isOutdated =
      isReplaced ||
      (await tx.videoAsset.count({
        where: { episodeId: video.episodeId, encodeVersion: { gt: video.encodeVersion }, status: 'READY' },
      })) > 0;
    const top = steps[0]!;
    const ready = await tx.videoAsset.update({
      where: { id: video.id },
      data: {
        status: isOutdated ? 'SUPERSEDED' : 'READY',
        storagePrefix: prefix,
        durationMs: cut.durationMs,
        width: top.width,
        height: top.height,
        fps: cut.fps.toFixed(3),
        firstPtsMs: 0,
        readyAt: this.clock.now(),
        failedReason: null,
      },
    });
    await tx.videoRendition.createMany({
      data: steps.map((step) => renditionRow(video.id, prefix, step, cut)),
    });
    if (isOutdated || !episode) return;

    const current = episode.currentVideoAssetId
      ? await tx.videoAsset.findUnique({ where: { id: episode.currentVideoAssetId } })
      : null;
    if (current) {
      await tx.videoAsset.updateMany({
        where: { id: current.id, status: 'READY' },
        data: { status: 'SUPERSEDED' },
      });
    }
    await episodes.setCurrentVideo(tx, video.episodeId, {
      videoAssetId: video.id,
      contentHash: video.contentHash!,
      durationMs: cut.durationMs,
      isSameCut: current?.contentHash === video.contentHash,
    });
    await this.pictures.follow(tx, ready);
    await this.requests.followUps(tx, ready, projectId);
  }
}

const renditionRow = (
  videoAssetId: string,
  prefix: string,
  { step, width, maxBitrateKbps, hls, codec }: EncodedStep,
  cut: Cut,
): Prisma.VideoRenditionCreateManyInput => {
  const bitrateKbps = Math.max(1, Math.round(hls.averageBandwidth / 1000));
  return {
    videoAssetId,
    height: step,
    width,
    bitrateKbps,
    maxBitrateKbps: Math.max(bitrateKbps, maxBitrateKbps),
    bandwidth: hls.bandwidth,
    averageBandwidth: hls.averageBandwidth,
    codecs: codec,
    frameRate: cut.fps.toFixed(3),
    playlistPath: `${prefix}/${step}/${PLAYLIST}`,
  };
};
