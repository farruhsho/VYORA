import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma, QcReport, QcResult, VideoAsset } from '@prisma/client';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import {
  EPISODE_DIRECTORY,
  type EpisodeDirectoryPort,
  type PublicationBlocker,
  type QcCheck,
  type QcReportInput,
  type QcReportView,
} from './media.types';
import { PUBLISHABLE_STATES } from './tracks.service';

/** Name of the set of limits a report was judged by. A change of BR-1010 or of a limit in the code raises it. */
const THRESHOLDS_VERSION = 'br-1010/2';
/** BR-1014 */
export const LOUDNESS_TOLERANCE_LU = 1;

export const checkOf = (
  check: string,
  result: QcResult,
  value: QcCheck['value'],
  threshold: QcCheck['threshold'],
  detail: string | null,
): QcCheck => ({ check, value, threshold, result, detail });

/** Measured quality reports. A report is never changed; a new check writes a new one. */
@Injectable()
export class QcService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly ports: PortsService,
  ) {}

  async report(tx: Tx, input: QcReportInput): Promise<{ qcReportId: string; result: QcResult }> {
    const { checks, ...subject } = input;
    if (checks.length === 0) throw new Error('A quality report needs at least one check');
    const blockingFailures = checks.filter(({ result }) => result === 'FAIL').length;
    const warnings = checks.filter(({ result }) => result === 'WARN').length;
    const result: QcResult = blockingFailures > 0 ? 'FAIL' : warnings > 0 ? 'WARN' : 'PASS';
    const { id } = await tx.qcReport.create({
      data: {
        ...subject,
        result,
        blockingFailures,
        warnings,
        checks: checks as unknown as Prisma.InputJsonArray,
        thresholdsVersion: THRESHOLDS_VERSION,
        createdAt: this.clock.now(),
      },
    });
    return { qcReportId: id, result };
  }

  /** The newest report about a cut, for gate G5. Null while the check runs. */
  async latestOfVideo(videoAssetId: string, tx?: Tx): Promise<QcReportView | null> {
    const report = await (tx ?? this.prisma).qcReport.findFirst({
      where: { videoAssetId, subjectType: 'VIDEO_ASSET' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return report && viewOf(report);
  }

  /** Video READY, captions and sound in the original language, quality check passed, no test material in production. */
  async publicationBlockers(tx: Tx, episodeId: string): Promise<PublicationBlocker[]> {
    const episode = await this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY).find(episodeId, tx);
    const blocker = (
      gate: PublicationBlocker['gate'],
      code: string,
      message: string,
      subjectId: string | null = null,
    ): PublicationBlocker => ({ gate, code, message, subjectId });
    const video = episode?.currentVideoAssetId
      ? await tx.videoAsset.findUnique({
          where: { id: episode.currentVideoAssetId },
          include: { source: true },
        })
      : null;
    // The packages of a removed master are deleted.
    if (!episode || !video || video.source.deletedAt !== null)
      return [blocker('G5_AUTOMATED_QC', 'VIDEO_MISSING', 'The episode has no finished video')];

    const blockers: PublicationBlocker[] = [];
    if (video.status !== 'READY') {
      blockers.push(blocker('G5_AUTOMATED_QC', 'VIDEO_NOT_READY', 'The video is not ready', video.id));
    }
    const report = await this.latestOfVideo(video.id, tx);
    if (!report) {
      blockers.push(blocker('G5_AUTOMATED_QC', 'QC_PENDING', 'The quality check is not finished', video.id));
    } else if (report.result === 'FAIL') {
      const failed = report.checks.filter(({ result }) => result === 'FAIL').map(({ check }) => check);
      blockers.push(
        blocker('G5_AUTOMATED_QC', 'QC_FAILED', `The quality check failed: ${failed.join(', ')}`, report.id),
      );
    }

    const fits = {
      episodeId,
      languageCode: episode.originalLanguageCode,
      state: { in: [...PUBLISHABLE_STATES] },
      playlistPath: { not: null },
      videoAsset: { contentHash: video.contentHash },
    };
    const [audio, captions] = await Promise.all([
      tx.audioTrack.findFirst({
        where: { ...fits, kind: 'ORIGINAL' },
        orderBy: { version: 'desc' },
      }),
      tx.subtitleTrack.findFirst({
        where: { ...fits, kind: { not: 'FORCED' } },
        orderBy: { version: 'desc' },
      }),
    ]);
    if (!audio) {
      blockers.push(
        blocker(
          'G5_AUTOMATED_QC',
          'ORIGINAL_AUDIO_MISSING',
          'The sound in the original language is missing or failed its check',
        ),
      );
    }
    if (!captions) {
      blockers.push(
        blocker(
          'G5_AUTOMATED_QC',
          'ORIGINAL_CAPTIONS_MISSING',
          'Captions in the original language are missing or failed their check',
        ),
      );
    }
    if (this.config.isProduction && (await this.usesTestMaterial(tx, episodeId, video))) {
      blockers.push(blocker(null, 'TEST_MEDIA', 'The episode uses test material', video.id));
    }
    return blockers;
  }

  /**
   * The master, the poster viewers get, the current files (posters, stems, pictures) and every track that an approval
   * could publish.
   */
  private async usesTestMaterial(
    tx: Tx,
    episodeId: string,
    video: VideoAsset & { source: MediaAsset },
  ): Promise<boolean> {
    if (video.source.isTest) return true;
    const isTest = { isTest: true };
    const tracks = {
      episodeId,
      state: { in: [...PUBLISHABLE_STATES] },
      videoAsset: { contentHash: video.contentHash },
    };
    const [poster, files, audio, subtitles] = await Promise.all([
      tx.episode.count({ where: { id: episodeId, poster: isTest } }),
      tx.episodeAsset.count({ where: { episodeId, isCurrent: true, asset: isTest } }),
      tx.audioTrack.count({ where: { ...tracks, sourceAsset: isTest } }),
      tx.subtitleTrack.count({ where: { ...tracks, file: isTest } }),
    ]);
    return poster + files + audio + subtitles > 0;
  }
}

const viewOf = (report: QcReport): QcReportView => ({
  id: report.id,
  result: report.result,
  blockingFailures: report.blockingFailures,
  warnings: report.warnings,
  checks: report.checks as unknown as QcCheck[],
  thresholdsVersion: report.thresholdsVersion,
  videoAssetId: report.videoAssetId,
  renderJobId: report.renderJobId,
  createdAt: report.createdAt,
});
