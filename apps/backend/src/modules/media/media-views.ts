import type {
  ImageFocus,
  MediaAudioTrack,
  MediaSubtitleTrack,
  MediaVideoAsset,
  RenderFilm,
  RenderJob as RenderJobContract,
} from '@platform/contracts';
import type {
  AudioTrack,
  Prisma,
  RenderJob,
  SubtitleTrack,
  VideoAsset,
  VideoRendition,
} from '@prisma/client';
import { iso, isoOrNull } from '../../kernel/util/time';
import type { RenderOutput } from './media.types';

// Rows as the contract shows them to staff. Keys and hashes of stored files never leave the server.

export const videoAssetView = (
  video: VideoAsset & { renditions: VideoRendition[] },
  isCurrent: boolean,
): MediaVideoAsset => ({
  id: video.id,
  episodeId: video.episodeId,
  encodeVersion: video.encodeVersion,
  status: video.status,
  streamDriver: video.streamDriver,
  sourceAssetId: video.sourceAssetId,
  isCurrent,
  durationMs: video.durationMs,
  width: video.width,
  height: video.height,
  fps: video.fps?.toNumber() ?? null,
  renditions: video.renditions.map(({ height, width, bitrateKbps, codecs, frameRate }) => ({
    height,
    width,
    bitrateKbps,
    codecs,
    frameRate: frameRate.toNumber(),
  })),
  readyAt: isoOrNull(video.readyAt),
  failedReason: video.failedReason,
  createdAt: iso(video.createdAt),
});

const trackView = (track: AudioTrack | SubtitleTrack) => ({
  id: track.id,
  episodeId: track.episodeId,
  videoAssetId: track.videoAssetId,
  languageCode: track.languageCode,
  version: track.version,
  state: track.state,
  label: track.label,
  autoApproved: track.autoApproved,
  approvedAt: isoOrNull(track.approvedAt),
  publishedAt: isoOrNull(track.publishedAt),
  unpublishedAt: isoOrNull(track.unpublishedAt),
  createdAt: iso(track.createdAt),
});

export const audioTrackView = (track: AudioTrack): MediaAudioTrack => ({
  ...trackView(track),
  kind: track.kind,
  isDefault: track.isDefault,
  isAiVoice: track.isAiVoice,
  loudnessLufs: track.loudnessLufs?.toNumber() ?? null,
  truePeakDbtp: track.truePeakDbtp?.toNumber() ?? null,
  durationMs: track.durationMs,
});

export const subtitleTrackView = (track: SubtitleTrack): MediaSubtitleTrack => ({
  ...trackView(track),
  kind: track.kind,
  isMachineTranslated: track.isMachineTranslated,
  cueCount: track.cueCount,
});

/** What `renderJobView` needs next to the row. */
export const WITH_RENDER_TITLES = {
  project: { select: { title: true } },
  episode: { select: { episodeNumber: true } },
} as const satisfies Prisma.RenderJobInclude;

/** `film` is what `studio` knows about a joined episode. Every other kind of work has none. */
export const renderJobView = (
  job: RenderJob & { project: { title: string } | null; episode: { episodeNumber: number } | null },
  requestedBy: { id: string; displayName: string } | null,
  film: RenderFilm | null = null,
): RenderJobContract => {
  const { quality } = job.params as { quality?: RenderJobContract['quality'] };
  return {
    id: job.id,
    kind: job.kind,
    quality: quality ?? null,
    status: job.status,
    priority: job.priority,
    projectId: job.projectId,
    projectTitle: job.project?.title ?? null,
    episodeId: job.episodeId,
    episodeNumber: job.episode?.episodeNumber ?? null,
    videoAssetId: job.videoAssetId,
    localizationJobId: job.localizationJobId,
    outputs: (job.outputs ?? []) as unknown as RenderOutput[],
    film: job.kind === 'EPISODE_ASSEMBLY' ? film : null,
    progressPct: job.progressPct,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    computeSeconds: job.computeSeconds,
    requestedBy: requestedBy && { id: requestedBy.id, displayName: requestedBy.displayName },
    queuedAt: iso(job.queuedAt),
    startedAt: isoOrNull(job.startedAt),
    finishedAt: isoOrNull(job.finishedAt),
    cancelRequestedAt: isoOrNull(job.cancelRequestedAt),
  };
};

/** Where the face stands in a picture. The database keeps only marks of this shape (ck_media_assets_focus). */
export const focusOf = (value: Prisma.JsonValue | null): ImageFocus | null => value as ImageFocus | null;
