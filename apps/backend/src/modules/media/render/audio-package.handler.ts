import { Injectable, type OnModuleInit } from '@nestjs/common';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE } from '../../../kernel/util/time';
import { loudnessFilter, measureLoudness } from '../ffmpeg/loudness';
import { MediaTools, localInput } from '../ffmpeg/media-tools';
import {
  RenderHandlers,
  type QcCheck,
  type RenderHandler,
  type RenderJobView,
  type RenderResult,
  type RenderWork,
} from '../media.types';
import { LOUDNESS_TOLERANCE_LU, QcService, checkOf } from '../qc.service';
import { TracksService } from '../tracks.service';
import { readReport } from '../upload/validation';
import { SAMPLE_RATE, cutOf } from './cut';
import { PLAYLIST, TARGET_DURATION, hlsOutput, readPackage, uploadDirectory } from './hls-package';
import { targetOf } from './render-requests.service';
import { fetchSource } from './source-file';

const BITRATE_KBPS = 128;
/** The AAC encoder puts this much silence in front. The same amount is cut from the start, so the sound stays in sync. */
const ENCODER_DELAY_SAMPLES = 1024;
/** Sound that is longer than the picture loses its end, and nobody may lose a word that way. */
const MAX_OVERHANG_MS = 500;
const TIMEOUT_MS = 20 * MINUTE;

/** One language of a cut: levelled to the loudness of the platform, as long as the picture, in its own HLS rendition. */
@Injectable()
export class AudioPackageHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'HLS_AUDIO_PACKAGE' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly tools: MediaTools,
    private readonly handlers: RenderHandlers,
    private readonly tracks: TracksService,
    private readonly qc: QcService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run(work: RenderWork): Promise<RenderResult> {
    const { directory, signal } = work;
    const track = await this.prisma.audioTrack.findUnique({
      where: { id: targetOf(work.job.params) },
      include: { sourceAsset: true, videoAsset: { include: { source: true } } },
    });
    if (track?.state !== 'GENERATING' || !track.videoAsset) {
      throw new PermanentJobError('NOT_WAITING', 'This track is not waiting for a package');
    }
    const cut = cutOf(track.videoAsset.source);
    const file = await fetchSource(this.storage, track.sourceAsset, directory, signal);
    const [target, maxPeak] = await Promise.all([
      this.settings.get('qc.loudness_lufs'),
      this.settings.get('qc.true_peak_dbtp'),
    ]);
    const options = { signal, timeoutMs: TIMEOUT_MS };
    const measured = await measureLoudness(this.tools, file, target, options);
    if (!measured) {
      const silent = checkOf('audio_silent', 'FAIL', 'silence', 'sound', 'The track contains no sound');
      return { commit: (tx) => this.finish(tx, work.job, track, [silent], null) };
    }
    await work.progress(25);

    const output = path.join(directory, 'a');
    await mkdir(output);
    const filters = [
      // Sound that starts later than the picture keeps its place.
      `aresample=${SAMPLE_RATE}:async=1:first_pts=0`,
      loudnessFilter(measured, target),
      `aresample=${SAMPLE_RATE}`,
      'aformat=channel_layouts=stereo',
      `apad=whole_len=${cut.samples}`,
      `atrim=start_sample=${ENCODER_DELAY_SAMPLES}:end_sample=${cut.samples}`,
      'asetpts=PTS-STARTPTS',
    ];
    await this.tools.ffmpeg(
      [
        ...['-v', 'error', ...localInput(file), '-map', '0:a:0', '-vn', '-map_metadata', '-1'],
        ...['-af', filters.join(','), '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', `${BITRATE_KBPS}k`],
        ...['-ar', String(SAMPLE_RATE), '-ac', '2', ...hlsOutput('a')],
      ],
      { ...options, cwd: directory },
    );
    const hls = await readPackage(output);
    if (hls.targetDuration !== TARGET_DURATION)
      throw new Error('The audio has another target duration than the video');
    await work.progress(60);

    // Measured on what viewers will hear, not on what went in.
    const result = await measureLoudness(this.tools, path.join(output, PLAYLIST), target, options);
    const lufs = result?.integratedLufs ?? -70;
    const peak = result?.truePeakDbtp ?? 0;
    const sourceMs =
      readReport(track.sourceAsset!.validationReport).facts.audio?.durationMs ??
      track.sourceAsset!.durationMs;
    const overhangMs = (sourceMs ?? cut.durationMs) - cut.durationMs;
    const checks: QcCheck[] = [
      checkOf(
        'audio_loudness',
        Math.abs(lufs - target) <= LOUDNESS_TOLERANCE_LU ? 'PASS' : 'FAIL',
        lufs,
        target,
        `Integrated loudness in LUFS, within ${LOUDNESS_TOLERANCE_LU} LU`,
      ),
      checkOf('audio_true_peak', peak <= maxPeak ? 'PASS' : 'FAIL', peak, maxPeak, 'True peak in dBTP'),
      checkOf(
        'audio_duration',
        overhangMs > MAX_OVERHANG_MS ? 'FAIL' : overhangMs < -MAX_OVERHANG_MS ? 'WARN' : 'PASS',
        overhangMs,
        MAX_OVERHANG_MS,
        overhangMs > MAX_OVERHANG_MS
          ? 'The sound is longer than the video, so its end would be lost'
          : 'Difference to the length of the video in ms',
      ),
    ];
    const prefix = `e/${track.episodeId}/a/${track.id}`;
    await uploadDirectory(this.storage, output, prefix, signal);
    return {
      commit: (tx) =>
        this.finish(tx, work.job, track, checks, {
          playlistPath: `${prefix}/${PLAYLIST}`,
          codec: 'mp4a.40.2',
          bitrateKbps: Math.ceil(hls.bandwidth / 1000),
          channels: 2,
          sampleRateHz: SAMPLE_RATE,
          loudnessLufs: Math.max(-70, Math.min(0, lufs)).toFixed(2),
          truePeakDbtp: Math.min(3, peak).toFixed(2),
          durationMs: hls.durationMs,
        }),
    };
  }

  async failed(tx: Tx, job: RenderJobView): Promise<void> {
    await this.tracks.generationFailed(tx, { type: 'AUDIO', id: targetOf(job.params) });
  }

  private async finish(
    tx: Tx,
    job: RenderJobView,
    track: {
      id: string;
      episodeId: string;
      videoAssetId: string | null;
      languageCode: string;
      localizationJobId: string | null;
    },
    checks: QcCheck[],
    data: Parameters<Tx['audioTrack']['update']>[0]['data'] | null,
  ): Promise<void> {
    if (data) await tx.audioTrack.update({ where: { id: track.id }, data });
    const { result } = await this.qc.report(tx, {
      subjectType: 'AUDIO_TRACK',
      episodeId: track.episodeId,
      videoAssetId: track.videoAssetId,
      audioTrackId: track.id,
      localizationJobId: track.localizationJobId,
      renderJobId: job.id,
      languageCode: track.languageCode,
      checks,
    });
    const state = result === 'FAIL' ? 'QC_FAILED' : 'IN_REVIEW';
    await this.tracks.transition(tx, { type: 'AUDIO', id: track.id }, state, { userId: null });
  }
}
