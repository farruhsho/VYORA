import { Injectable, type OnModuleInit } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { StorageService } from '../../../kernel/storage/storage.service';
import { contentTypeOf } from '../gate/media-gate';
import {
  RenderHandlers,
  type QcCheck,
  type RenderHandler,
  type RenderJobView,
  type RenderResult,
  type RenderWork,
} from '../media.types';
import { QcService, checkOf } from '../qc.service';
import { TracksService } from '../tracks.service';
import { decodeSubtitles, firstOverlap, parseSubtitles, toWebVtt, type Cue } from '../upload/subtitles';
import { cutOf } from './cut';
import { IMMUTABLE, PLAYLIST } from './hls-package';
import { targetOf } from './render-requests.service';
import { fetchSource } from './source-file';

const FILE = 'subtitles.vtt';
/** Subtitles may end a little after the last picture (BR-1010). */
const END_TOLERANCE_MS = 200;

/** One subtitle file as clean WebVTT: alone for players of apps, and wrapped in a playlist for HLS. */
@Injectable()
export class SubtitlePackageHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'SUBTITLE_PACKAGE' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly handlers: RenderHandlers,
    private readonly tracks: TracksService,
    private readonly qc: QcService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run({ job, directory, signal }: RenderWork): Promise<RenderResult> {
    const track = await this.prisma.subtitleTrack.findUnique({
      where: { id: targetOf(job.params) },
      include: { file: true, language: true, videoAsset: { include: { source: true } } },
    });
    if (track?.state !== 'GENERATING' || !track.videoAsset) {
      throw new PermanentJobError('NOT_WAITING', 'This track is not waiting for a package');
    }
    const { durationMs } = cutOf(track.videoAsset.source);
    const cues = parseSubtitles(
      decodeSubtitles(await readFile(await fetchSource(this.storage, track.file, directory, signal))),
    );
    const checks = checksOf(cues, durationMs, track.language.maxReadingCps);

    const prefix = `e/${track.episodeId}/s/${track.id}`;
    const put = (name: string, content: string) =>
      this.storage.put({ bucket: 'media', key: `${prefix}/${name}` }, Buffer.from(content, 'utf8'), {
        contentType: contentTypeOf(name),
        cacheControl: IMMUTABLE,
      });
    await put(FILE, toWebVtt(cues));
    await put(PLAYLIST, playlistOf(durationMs));
    return {
      commit: async (tx) => {
        await tx.subtitleTrack.update({
          where: { id: track.id },
          data: { playlistPath: `${prefix}/${PLAYLIST}`, cueCount: cues.length },
        });
        const { result } = await this.qc.report(tx, {
          subjectType: 'SUBTITLE_TRACK',
          episodeId: track.episodeId,
          videoAssetId: track.videoAssetId,
          subtitleTrackId: track.id,
          localizationJobId: track.localizationJobId,
          renderJobId: job.id,
          languageCode: track.languageCode,
          checks,
        });
        const state = result === 'FAIL' ? 'QC_FAILED' : 'IN_REVIEW';
        await this.tracks.transition(tx, { type: 'SUBTITLE', id: track.id }, state, { userId: null });
      },
    };
  }

  async failed(tx: Tx, job: RenderJobView): Promise<void> {
    await this.tracks.generationFailed(tx, { type: 'SUBTITLE', id: targetOf(job.params) });
  }
}

function checksOf(cues: readonly Cue[], durationMs: number, maxReadingCps: number): QcCheck[] {
  const overlap = firstOverlap(cues);
  const lastMs = cues.at(-1)!.endMs;
  const speeds = cues.map(({ startMs, endMs, text }) => {
    const letters = [...text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')].length;
    return { startMs, cps: (letters * 1000) / (endMs - startMs) };
  });
  const tooFast = speeds.filter(({ cps }) => cps > maxReadingCps);
  return [
    checkOf(
      'subtitle_overlap',
      overlap ? 'FAIL' : 'PASS',
      overlap?.byMs ?? 0,
      0,
      overlap ? `Two subtitles overlap at ${overlap.atMs} ms` : null,
    ),
    checkOf(
      'subtitle_end',
      lastMs > durationMs + END_TOLERANCE_MS ? 'FAIL' : 'PASS',
      lastMs,
      durationMs + END_TOLERANCE_MS,
      'End of the last subtitle in ms',
    ),
    checkOf(
      'subtitle_reading_speed',
      tooFast.length > 0 ? 'WARN' : 'PASS',
      Math.round(Math.max(...speeds.map(({ cps }) => cps))),
      maxReadingCps,
      tooFast[0] ? `${tooFast.length} are too fast to read, the first at ${tooFast[0].startMs} ms` : null,
    ),
  ];
}

/** One segment for the whole episode: the file is small, and a player wants all of it at once. */
const playlistOf = (durationMs: number) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.ceil(durationMs / 1000)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXTINF:${(durationMs / 1000).toFixed(6)},`,
    FILE,
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');
