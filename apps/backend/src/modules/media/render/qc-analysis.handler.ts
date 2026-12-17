import { Injectable, type OnModuleInit } from '@nestjs/common';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE } from '../../../kernel/util/time';
import { MediaToolError, MediaToolTimeout, MediaTools, localInput } from '../ffmpeg/media-tools';
import {
  RenderHandlers,
  type QcCheck,
  type RenderHandler,
  type RenderResult,
  type RenderWork,
} from '../media.types';
import { QcService, checkOf } from '../qc.service';
import { readReport } from '../upload/validation';
import { PLAYLIST, filesOf } from './hls-package';
import { targetOf } from './render-requests.service';

const MAX_BLACK_MS = 500;
const MAX_FROZEN_MS = 2_000;
/** A fade at the very start and end is normal. */
const FADE_MS = 500;
const MAX_OFFSET_MS = 80;
const MIN_STEP = 720;

interface Span {
  startMs: number;
  endMs: number;
}

/**
 * The automated check of gate G5 (BR-1010). It reads the stored package back and not the source, so it judges exactly
 * what viewers will get. A model never takes part: every value is measured.
 */
@Injectable()
export class QcAnalysisHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'QC_ANALYSIS' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly tools: MediaTools,
    private readonly handlers: RenderHandlers,
    private readonly qc: QcService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run({ job, directory, signal }: RenderWork): Promise<RenderResult> {
    const video = await this.prisma.videoAsset.findUnique({
      where: { id: targetOf(job.params) },
      include: { source: true, renditions: { orderBy: { height: 'desc' } } },
    });
    const top = video?.renditions[0];
    if (!video?.durationMs || !top)
      throw new PermanentJobError('NOT_PACKAGED', 'This cut has no finished package');
    const { durationMs, width, height } = video;

    const playlist = await this.fetchPackage(top.playlistPath, directory, signal);
    const { decodedMs, black, frozen, problem } = await this.watch(playlist, durationMs, signal);
    const facts = readReport(video.source.validationReport).facts;
    const offsetMs = facts.audio && facts.video ? facts.audio.startMs - facts.video.startMs : null;
    const checks: QcCheck[] = [
      checkOf(
        'video_decodes',
        problem ? 'FAIL' : 'PASS',
        decodedMs,
        durationMs,
        problem ?? 'Decoded length in ms',
      ),
      checkOf(
        'video_aspect_ratio',
        width! * 16 === height! * 9 ? 'PASS' : 'FAIL',
        `${width}x${height}`,
        '9:16',
        null,
      ),
      checkOf(
        'video_resolution',
        top.height >= MIN_STEP ? 'PASS' : 'FAIL',
        top.height,
        MIN_STEP,
        'Best quality step',
      ),
      spanCheck('video_black', black, MAX_BLACK_MS, 'Longest black part in ms'),
      spanCheck('video_frozen', frozen, MAX_FROZEN_MS, 'Longest frozen part in ms'),
      // BR-1010 blocks it. The packages keep this offset, so viewers would get it as well.
      checkOf(
        'audio_video_offset',
        offsetMs !== null && Math.abs(offsetMs) > MAX_OFFSET_MS ? 'FAIL' : 'PASS',
        offsetMs,
        MAX_OFFSET_MS,
        offsetMs === null
          ? 'The video file has no sound of its own'
          : 'Start of the sound after the start of the picture in the source, in ms',
      ),
    ];
    return {
      commit: async (tx) => {
        await this.qc.report(tx, {
          subjectType: 'VIDEO_ASSET',
          episodeId: video.episodeId,
          videoAssetId: video.id,
          renderJobId: job.id,
          checks,
        });
      },
    };
  }

  private async fetchPackage(playlistPath: string, directory: string, signal: AbortSignal): Promise<string> {
    const target = path.join(directory, 'package');
    await mkdir(target);
    const folder = playlistPath.slice(0, -PLAYLIST.length);
    const fetch = async (name: string) => {
      const { body } = await this.storage.get({ bucket: 'media', key: `${folder}${name}` });
      await pipeline(body, createWriteStream(path.join(target, name)), { signal });
    };
    await fetch(PLAYLIST);
    const file = path.join(target, PLAYLIST);
    for (const name of filesOf(await readFile(file, 'utf8'))) await fetch(name);
    return file;
  }

  private async watch(
    file: string,
    durationMs: number,
    signal: AbortSignal,
  ): Promise<{ decodedMs: number; black: Span[]; frozen: Span[]; problem: string | null }> {
    let decodedMs = 0;
    try {
      const { log } = await this.tools.ffmpeg(
        [
          ...['-v', 'info', '-xerror', ...localInput(file), '-map', '0:v:0', '-an'],
          ...[
            '-vf',
            `blackdetect=d=${MAX_BLACK_MS / 1000}:pic_th=0.98:pix_th=0.10,freezedetect=n=-60dB:d=${MAX_FROZEN_MS / 1000}`,
          ],
          ...['-f', 'null', '-'],
        ],
        { signal, timeoutMs: 40 * MINUTE, onPosition: (ms) => (decodedMs = Math.max(decodedMs, ms)) },
      );
      const isComplete = decodedMs >= durationMs - 100;
      return {
        decodedMs,
        black: inside(blackSpans(log), durationMs),
        frozen: frozenSpans(log, durationMs),
        problem: isComplete ? null : 'The package ends too early',
      };
    } catch (error) {
      if (error instanceof MediaToolTimeout || !(error instanceof MediaToolError)) throw error;
      return { decodedMs, black: [], frozen: [], problem: 'The package cannot be decoded to its end' };
    }
  }
}

const ms = (seconds: string | undefined) => Math.round(Number(seconds) * 1000);

const blackSpans = (log: string): Span[] =>
  [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((match) => ({
    startMs: ms(match[1]),
    endMs: ms(match[2]),
  }));

/** A picture that stands still until the end has a start and no end in the log. */
function frozenSpans(log: string, durationMs: number): Span[] {
  const starts = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((match) => ms(match[1]));
  const ends = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((match) => ms(match[1]));
  return starts.map((startMs, i) => ({ startMs, endMs: ends[i] ?? durationMs }));
}

/** Leaves out what lies in the fades at both ends. */
const inside = (spans: readonly Span[], durationMs: number): Span[] =>
  spans
    .map(({ startMs, endMs }) => ({
      startMs: Math.max(startMs, FADE_MS),
      endMs: Math.min(endMs, durationMs - FADE_MS),
    }))
    .filter(({ startMs, endMs }) => endMs > startMs);

function spanCheck(check: string, spans: readonly Span[], maxMs: number, detail: string): QcCheck {
  const longest = spans.reduce<Span | null>(
    (best, span) => (best && best.endMs - best.startMs >= span.endMs - span.startMs ? best : span),
    null,
  );
  const lengthMs = longest ? longest.endMs - longest.startMs : 0;
  return checkOf(
    check,
    lengthMs > maxMs ? 'FAIL' : 'PASS',
    lengthMs,
    maxMs,
    lengthMs > maxMs ? `${detail}, starting at ${longest!.startMs} ms` : detail,
  );
}
