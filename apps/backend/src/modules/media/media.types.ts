import type { ImageFocus, MediaRightsInput, MediaRightsRecord } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type {
  AudioTrackKind,
  EpisodeStatus,
  MediaKind,
  MediaStatus,
  Prisma,
  ProductionGate,
  QcResult,
  QcSubjectType,
  RenderJobKind,
  RenderJobStatus,
  StreamDriver,
  SubtitleKind,
  TrackState,
  VideoAssetStatus,
} from '@prisma/client';
import { Registry } from '../../kernel/registry/registry';
import type { Tx } from '../../prisma/prisma.service';

export type { PlaybackClaims, PlaybackHeight } from './gate/playback-token';

// ---- views --------------------------------------------------------------------------------------

export interface MediaAssetView {
  id: string;
  kind: MediaKind;
  status: MediaStatus;
  mimeType: string;
  sha256: string | null;
  sizeBytes: number | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  projectId: string | null;
  isTest: boolean;
}

/** Picture for clients. The address is stable, so browsers, caches and link previews can keep it. */
export interface ImageView {
  url: string;
  width: number;
  height: number;
  /** `#rrggbb` */
  dominantColor: string | null;
  /** Where the main face stands. Null: nobody marked it, so a title stands under the picture. */
  focus: ImageFocus | null;
}

export interface VideoAssetView {
  id: string;
  episodeId: string;
  driver: StreamDriver;
  status: VideoAssetStatus;
  durationMs: number;
  /** Renditions that exist, from high to low. */
  heights: number[];
  /** Hash of the cut. Gates G5 and G8 bind to it. Packaging the same cut again does not change it. */
  contentHash: string;
}

// ---- streaming ----------------------------------------------------------------------------------

export interface AudioSource {
  id: string;
  languageCode: string;
  kind: AudioTrackKind;
  label: string;
  isDefault: boolean;
  isAiVoice: boolean;
}
export interface SubtitleSource {
  id: string;
  languageCode: string;
  kind: SubtitleKind;
  label: string;
  isMachineTranslated: boolean;
  autoApproved: boolean;
  /** WebVTT file. Ends with the token. */
  url: string;
}
export interface StreamSource {
  manifestUrl: string;
  /** The signed token alone, as it is in the path of every address here. */
  token: string;
  audioTracks: AudioSource[];
  subtitles: SubtitleSource[];
  /** WebVTT index of the scrubbing pictures. */
  thumbnailsUrl: string | null;
}

// ---- tracks -------------------------------------------------------------------------------------

export interface TrackRef {
  type: 'AUDIO' | 'SUBTITLE';
  id: string;
}
export interface CreateTrackVersion {
  type: 'AUDIO' | 'SUBTITLE';
  episodeId: string;
  /** The cut this track was made for. Null: the current one. */
  videoAssetId: string | null;
  languageCode: string;
  kind: AudioTrackKind | SubtitleKind;
  label: string;
  sourceAssetId: string;
  contentHash: string;
  isAiVoice: boolean;
  localizationJobId: string | null;
  isMachineTranslated?: boolean;
  isDefault?: boolean;
}
/** Languages a viewer can choose for an episode. */
export interface PublishedTracks {
  audio: { languageCode: string; kind: AudioTrackKind; isAiVoice: boolean }[];
  subtitles: {
    languageCode: string;
    kind: SubtitleKind;
    isMachineTranslated: boolean;
    autoApproved: boolean;
  }[];
}
export interface TrackTransitionActor {
  userId: string | null;
  autoApproved?: boolean;
}
export type { TrackState };

// ---- render jobs --------------------------------------------------------------------------------

export type RenderParams = Prisma.InputJsonObject;
export interface RenderCommand {
  kind: RenderJobKind;
  /** Hash of everything that decides the result. Equal work runs once. */
  inputHash: string;
  /** The row the result belongs to: a video asset, a track, a timeline. */
  targetId: string;
  params: RenderParams;
  /** 0 = first, 9 = last. */
  priority: number;
  episodeId?: string;
  projectId?: string;
  videoAssetId?: string;
  stageRunId?: string;
  localizationJobId?: string;
}
export interface RenderOutput {
  assetId: string;
  role: string;
}
export interface RenderJobView {
  id: string;
  kind: RenderJobKind;
  status: RenderJobStatus;
  episodeId: string | null;
  projectId: string | null;
  videoAssetId: string | null;
  stageRunId: string | null;
  localizationJobId: string | null;
  params: Prisma.JsonObject;
  outputs: RenderOutput[];
  errorCode: string | null;
  errorMessage: string | null;
}

/** What a handler gets. It works in `directory`, which is deleted afterwards whatever happens. */
export interface RenderWork {
  readonly job: RenderJobView;
  readonly directory: string;
  /** Aborts when the job is cancelled, runs too long or the process stops. */
  readonly signal: AbortSignal;
  /** 0 to 100. */
  progress(percent: number): Promise<void>;
}
/**
 * One kind of render work. `run` measures, encodes and uploads to new keys; nothing it does is visible. It returns
 * `commit`, which makes the result visible in the transaction that also closes the job.
 */
export interface RenderHandler {
  readonly kind: RenderJobKind;
  run(work: RenderWork): Promise<RenderResult>;
  /** The job ended without a result and will not be tried again. Part of the same transaction. */
  failed?(tx: Tx, job: RenderJobView, error: { code: string; message: string }): Promise<void>;
}
export interface RenderResult {
  outputs?: RenderOutput[];
  commit(tx: Tx): Promise<void>;
  /** Takes away what `run` stored, when `commit` did not happen: the job was cancelled in its last moment. */
  discard?(): Promise<void>;
}

/** Kinds of render work. `studio` adds assembly and mixing. */
@Injectable()
export class RenderHandlers extends Registry<RenderHandler> {
  constructor() {
    super('RenderHandlers');
  }

  add(handler: RenderHandler): void {
    this.register(handler.kind, handler);
  }
}

// ---- quality check ------------------------------------------------------------------------------

export interface QcCheck {
  check: string;
  value: string | number | null;
  threshold: string | number | null;
  result: QcResult;
  detail: string | null;
}
export interface QcReportInput {
  subjectType: QcSubjectType;
  episodeId?: string | null;
  videoAssetId?: string | null;
  audioTrackId?: string | null;
  subtitleTrackId?: string | null;
  sceneId?: string | null;
  localizationJobId?: string | null;
  renderJobId?: string | null;
  languageCode?: string | null;
  checks: QcCheck[];
}
export interface QcReportView {
  id: string;
  result: QcResult;
  blockingFailures: number;
  warnings: number;
  checks: QcCheck[];
  thresholdsVersion: string;
  videoAssetId: string | null;
  renderJobId: string | null;
  createdAt: Date;
}

/** Why an episode cannot go live. `catalog` collects them from every source. */
export interface PublicationBlocker {
  gate: ProductionGate | null;
  code: string;
  message: string;
  subjectId: string | null;
}

// ---- ports: what media needs from higher modules --------------------------------------------------

/** Provided by `rights` (layer 3): every file has a rights record from its first minute (BR-1015 a). */
export const ASSET_RIGHTS = Symbol('ASSET_RIGHTS');
export interface AssetRightsPort {
  /** `byUserId` null: the system made the file. */
  record(
    tx: Tx,
    assetId: string,
    rights: MediaRightsInput,
    byUserId: string | null,
  ): Promise<MediaRightsRecord>;
  ofAsset(assetId: string): Promise<MediaRightsRecord | null>;
  /**
   * Files whose licence ends after `after` (when given) and at `until` or before, by the current record of each file
   * (BR-1325). With `changedAfter` also the records written since then, however early their end: an end corrected into
   * the past. `assetIds` limits the answer to these files.
   */
  licencesEnding(range: {
    after?: Date;
    until: Date;
    changedAfter?: Date;
    assetIds?: readonly string[];
  }): Promise<LicenceEnd[]>;
}
export interface LicenceEnd {
  assetId: string;
  recordId: string;
  endsAt: Date;
}

/** Provided by `catalog` (layer 3), which owns the table `episodes`. Register it with `{ provide: EPISODE_DIRECTORY, … }`. */
export const EPISODE_DIRECTORY = Symbol('EPISODE_DIRECTORY');
export interface EpisodeMediaFacts {
  episodeId: string;
  seriesId: string;
  /** Production project of the series. */
  projectId: string | null;
  /** Person who owns the series: the scope of an own `content.edit`. */
  ownerUserId: string | null;
  originalLanguageCode: string;
  status: EpisodeStatus;
  currentVideoAssetId: string | null;
}
export interface EpisodeDirectoryPort {
  /** Null when there is no such episode or it is deleted. With `tx` the row is locked until the transaction ends. */
  find(episodeId: string, tx?: Tx): Promise<EpisodeMediaFacts | null>;
  /**
   * A finished cut becomes the one viewers get: writes `current_video_asset_id` and `duration_ms`. When `isSameCut` is
   * false the content changed, so the approvals G5 and G8 of the episode must be voided here (BR-1003).
   */
  setCurrentVideo(
    tx: Tx,
    episodeId: string,
    cut: { videoAssetId: string; contentHash: string; durationMs: number; isSameCut: boolean },
  ): Promise<void>;
  /** The poster was set through the episode files of the media routes, or taken from the video. Null: there is none. */
  setPoster(tx: Tx, episodeId: string, assetId: string | null): Promise<void>;
}
