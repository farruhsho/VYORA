/**
 * Uploads, media assets, transcoding, storage and CDN.
 * Schemas for routes/media.routes.ts. Name prefixes: Media*, Upload*. Conventions: README.md.
 *
 * Upload flow: createUpload -> one PUT per part (signed URL or the API, see `transport`) -> completeUpload -> the worker
 * validates and scans the file -> READY or REJECTED. Nothing uses an asset before it is READY.
 *
 * Responses never carry bucket names, object keys, multipart ids or hashes of stored files. Files are reached through
 * short-lived URLs from `createAssetAccessUrl`.
 */
import { z } from 'zod';
import { ImageFocusSchema } from './catalog';
import {
  CountryCodeSchema,
  DATE_RANGE_SHAPE,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  OVERRIDE_REASON_SHAPE,
  Sha256HexSchema,
  UsdMicrosSchema,
  pageQuery,
  queryBoolean,
  queryInt,
  queryList,
  sortBy,
  text,
} from './common';
import {
  AudioTrackKindSchema,
  EpisodeAssetRoleSchema,
  MalwareScanStatusSchema,
  MediaKindSchema,
  MediaStatusSchema,
  NetworkModeSchema,
  RightsTypeSchema,
  StorageDriverSchema,
  StreamDriverSchema,
  SubtitleKindSchema,
  TrackStateSchema,
  VideoAssetStatusSchema,
} from './generated/enums';

// ---- rights of an uploaded or generated file (BR-1015 a) ---------------------------------------

/**
 * Proof that DASTOVIA may use a file. LICENSED needs a licensor and a licence reference. UNKNOWN is refused: a file whose
 * origin nobody knows cannot be uploaded.
 */
export const MediaRightsInputSchema = z
  .strictObject({
    rightsType: RightsTypeSchema.exclude(['UNKNOWN']),
    licensor: text(1, 200).optional(),
    licenseRef: text(1, 200).optional(),
    /** Empty = worldwide. */
    territories: z.array(CountryCodeSchema).max(250).default([]),
    startsAt: IsoDateTimeSchema.optional(),
    endsAt: IsoDateTimeSchema.optional(),
    documentAssetId: IdSchema.optional(),
    notes: text(1, 2000).optional(),
  })
  .refine((r) => r.rightsType !== 'LICENSED' || (r.licensor !== undefined && r.licenseRef !== undefined), {
    path: ['licenseRef'],
    error: 'A licensed file needs a licensor and a licence reference',
  })
  .refine((r) => !r.startsAt || !r.endsAt || Date.parse(r.startsAt) < Date.parse(r.endsAt), {
    path: ['endsAt'],
    error: 'The term must end after it starts',
  });
export type MediaRightsInput = z.infer<typeof MediaRightsInputSchema>;

export const MediaRightsRecordSchema = z.object({
  id: IdSchema,
  rightsType: RightsTypeSchema,
  licensor: z.string().nullable(),
  licenseRef: z.string().nullable(),
  territories: z.array(CountryCodeSchema),
  startsAt: IsoDateTimeSchema.nullable(),
  endsAt: IsoDateTimeSchema.nullable(),
  documentAssetId: IdSchema.nullable(),
  notes: z.string().nullable(),
  verifiedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MediaRightsRecord = z.infer<typeof MediaRightsRecordSchema>;

// ---- uploads -----------------------------------------------------------------------------------

/**
 * Types accepted per kind. The worker checks the real content (ffprobe, image decoder), so a renamed file is rejected.
 * SVG is refused because it can carry scripts. Engineering defaults, not product rules.
 */
export const UPLOAD_MIME_TYPES = {
  VIDEO: ['video/mp4', 'video/quicktime'],
  AUDIO: ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/flac'],
  IMAGE: ['image/png', 'image/jpeg', 'image/webp', 'image/avif'],
  SUBTITLE: ['text/vtt', 'application/x-subrip'],
  DOCUMENT: ['application/pdf'],
} as const;
export type UploadKind = keyof typeof UPLOAD_MIME_TYPES;
export const UploadKindSchema = z.enum(Object.keys(UPLOAD_MIME_TYPES) as [UploadKind, ...UploadKind[]]);

/** Largest file per kind in bytes. Engineering defaults, not product rules. */
export const UPLOAD_MAX_BYTES: Readonly<Record<UploadKind, number>> = {
  VIDEO: 5 * 1024 ** 3,
  AUDIO: 512 * 1024 ** 2,
  IMAGE: 25 * 1024 ** 2,
  SUBTITLE: 2 * 1024 ** 2,
  DOCUMENT: 25 * 1024 ** 2,
};
/** The server picks the part size so that no upload needs more parts than this. */
export const UPLOAD_MAX_PARTS = 10_000;

export const CreateUploadRequestSchema = z
  .strictObject({
    kind: UploadKindSchema,
    /** Display name only. Storage names are generated. */
    filename: text(1, 255).regex(/^[^/\\\p{Cc}]+$/u),
    mimeType: z.enum(Object.values(UPLOAD_MIME_TYPES).flat()),
    sizeBytes: z.int().min(1),
    /** Hash of the whole file. Optional; when present the server compares it after the last part. */
    sha256: Sha256HexSchema.optional(),
    /** Omit for files outside production, such as a brand logo or a consent document. */
    projectId: IdSchema.optional(),
    rights: MediaRightsInputSchema,
  })
  .refine((u) => (UPLOAD_MIME_TYPES[u.kind] as readonly string[]).includes(u.mimeType), {
    path: ['mimeType'],
    error: 'This file type is not accepted for this kind',
  })
  .refine((u) => u.sizeBytes <= UPLOAD_MAX_BYTES[u.kind], {
    path: ['sizeBytes'],
    error: 'The file is too large',
  });
export type CreateUploadRequest = z.infer<typeof CreateUploadRequestSchema>;

export const UploadPartSchema = z.object({
  partNumber: z.int().min(1).max(UPLOAD_MAX_PARTS),
  etag: z.string().max(128),
  sizeBytes: z.int().min(1),
});
export type UploadPart = z.infer<typeof UploadPartSchema>;

export const UploadSessionSchema = z.object({
  /** Id of the future media asset. */
  uploadId: IdSchema,
  kind: UploadKindSchema,
  filename: z.string(),
  status: MediaStatusSchema,
  /** SIGNED_URL: ask for part URLs and PUT to storage. API: PUT the bytes to `uploadPart` (local storage driver). */
  transport: z.enum(['SIGNED_URL', 'API']),
  sizeBytes: z.int(),
  /** Every part has this size except the last one. */
  partSizeBytes: z.int(),
  partCount: z.int().min(1),
  /** Parts already stored. A resumed upload sends only the missing ones. */
  uploadedParts: z.array(UploadPartSchema),
  expiresAt: IsoDateTimeSchema,
});
export type UploadSession = z.infer<typeof UploadSessionSchema>;

export const UploadPartParamsSchema = z.object({
  uploadId: IdSchema,
  partNumber: queryInt(1, UPLOAD_MAX_PARTS),
});

export const UploadPartUrlsRequestSchema = z.strictObject({
  partNumbers: z.array(z.int().min(1).max(UPLOAD_MAX_PARTS)).min(1).max(100),
});
export const UploadPartUrlsSchema = z.object({
  parts: z.array(
    z.object({
      partNumber: z.int(),
      url: z.url(),
      /** Headers that are part of the signature and must be sent unchanged. */
      headers: z.record(z.string(), z.string()),
    }),
  ),
  expiresAt: IsoDateTimeSchema,
});
export type UploadPartUrls = z.infer<typeof UploadPartUrlsSchema>;

export const CompleteUploadRequestSchema = z.strictObject({
  parts: z
    .array(
      z.strictObject({ partNumber: z.int().min(1).max(UPLOAD_MAX_PARTS), etag: z.string().min(1).max(128) }),
    )
    .min(1)
    .max(UPLOAD_MAX_PARTS),
});
export type CompleteUploadRequest = z.infer<typeof CompleteUploadRequestSchema>;

// ---- assets ------------------------------------------------------------------------------------

/** One check of the upload validation (9:16, duration, codec, decodes end to end). */
export const MediaValidationCheckSchema = z.object({
  check: z.string(),
  passed: z.boolean(),
  value: z.string().nullable(),
  expected: z.string().nullable(),
  message: z.string().nullable(),
});

export const MediaAssetSummarySchema = z.object({
  id: IdSchema,
  kind: MediaKindSchema,
  status: MediaStatusSchema,
  mimeType: z.string(),
  originalFilename: z.string().nullable(),
  sizeBytes: z.int().nullable(),
  durationMs: z.int().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  projectId: IdSchema.nullable(),
  rightsType: RightsTypeSchema,
  scanStatus: MalwareScanStatusSchema,
  isTest: z.boolean(),
  /** Small signed image. Null for audio, documents and files that are not READY. */
  thumbnailUrl: z.url().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MediaAssetSummary = z.infer<typeof MediaAssetSummarySchema>;

/** Where an asset is used. An asset without any use can be deleted. */
export const MediaAssetUseSchema = z.object({
  entityType: z.enum([
    'SERIES',
    'EPISODE',
    'VIDEO_ASSET',
    'AUDIO_TRACK',
    'SUBTITLE_TRACK',
    'CHARACTER',
    'LOCATION',
    'SCENE',
    'SHOT',
    'STORYBOARD',
    'VOICE',
    'RIGHTS_RECORD',
    'BRAND',
    'MARKETING',
    'SEO',
  ]),
  entityId: IdSchema,
  label: z.string(),
  role: EpisodeAssetRoleSchema.nullable(),
});

export const MediaAssetSchema = MediaAssetSummarySchema.extend({
  storageDriver: StorageDriverSchema,
  uploadedById: IdSchema.nullable(),
  validation: z.array(MediaValidationCheckSchema),
  /** Why the file was rejected. Null unless status is REJECTED. */
  rejectionReason: z.string().nullable(),
  rights: MediaRightsRecordSchema.nullable(),
  /** Pictures only. Absent = the server does not deliver it yet, null = nobody marked it. */
  focus: ImageFocusSchema.nullable().optional(),
  uses: z.array(MediaAssetUseSchema),
  updatedAt: IsoDateTimeSchema,
});
export type MediaAsset = z.infer<typeof MediaAssetSchema>;

/** Null removes the mark. */
export const SetMediaAssetFocusRequestSchema = z.strictObject({ focus: ImageFocusSchema.nullable() });
export type SetMediaAssetFocusRequest = z.infer<typeof SetMediaAssetFocusRequestSchema>;

export const ListMediaAssetsQuerySchema = pageQuery({
  kind: queryList(MediaKindSchema).optional(),
  status: queryList(MediaStatusSchema).optional(),
  scanStatus: queryList(MalwareScanStatusSchema).optional(),
  rightsType: queryList(RightsTypeSchema).optional(),
  role: queryList(EpisodeAssetRoleSchema).optional(),
  projectId: IdSchema.optional(),
  seriesId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  /** True: only files that nothing uses. */
  orphaned: queryBoolean().optional(),
  q: text(1, 100).optional(),
  sort: sortBy(['createdAt', 'sizeBytes'], '-createdAt'),
});

/** What produced an asset and what was made from it (AIE-009). */
export const MediaLineageSchema = z.object({
  nodes: z.array(
    z.object({
      nodeType: z.enum(['ASSET', 'GENERATION_JOB', 'RENDER_JOB', 'VIDEO_ASSET']),
      id: IdSchema,
      label: z.string(),
      kind: MediaKindSchema.nullable(),
      createdAt: IsoDateTimeSchema,
    }),
  ),
  edges: z.array(z.object({ fromId: IdSchema, toId: IdSchema })),
  /** True when the graph was cut at the server's node limit. */
  truncated: z.boolean(),
});
export type MediaLineage = z.infer<typeof MediaLineageSchema>;

export const MediaAccessUrlRequestSchema = z.strictObject({
  disposition: z.enum(['INLINE', 'ATTACHMENT']).default('INLINE'),
});
export const MediaAccessUrlSchema = z.object({ url: z.url(), expiresAt: IsoDateTimeSchema });
export type MediaAccessUrl = z.infer<typeof MediaAccessUrlSchema>;

export const ReplaceMediaAssetRequestSchema = z.strictObject({
  /** A READY asset of the same kind. Every use moves to it; the old file stays in the history. */
  replacementAssetId: IdSchema,
  note: text(1, 1000).optional(),
});

// ---- episode video and tracks ------------------------------------------------------------------

/** One encoded cut of an episode (an encode version). */
export const MediaVideoAssetSchema = z.object({
  id: IdSchema,
  episodeId: IdSchema,
  encodeVersion: z.int().min(1),
  status: VideoAssetStatusSchema,
  streamDriver: StreamDriverSchema,
  sourceAssetId: IdSchema,
  isCurrent: z.boolean(),
  durationMs: z.int().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  fps: z.number().nullable(),
  renditions: z.array(
    z.object({
      height: z.int(),
      width: z.int(),
      bitrateKbps: z.int(),
      codecs: z.string(),
      frameRate: z.number(),
    }),
  ),
  readyAt: IsoDateTimeSchema.nullable(),
  failedReason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MediaVideoAsset = z.infer<typeof MediaVideoAssetSchema>;

const MEDIA_TRACK_SHAPE = {
  id: IdSchema,
  episodeId: IdSchema,
  videoAssetId: IdSchema.nullable(),
  languageCode: LanguageCodeSchema,
  version: z.int().min(1),
  state: TrackStateSchema,
  label: z.string(),
  autoApproved: z.boolean(),
  approvedAt: IsoDateTimeSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  unpublishedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
} as const;

export const MediaAudioTrackSchema = z.object({
  ...MEDIA_TRACK_SHAPE,
  kind: AudioTrackKindSchema,
  isDefault: z.boolean(),
  /** Shown to viewers as "AI voice" (BR-1107). */
  isAiVoice: z.boolean(),
  loudnessLufs: z.number().nullable(),
  truePeakDbtp: z.number().nullable(),
  durationMs: z.int().nullable(),
});
export type MediaAudioTrack = z.infer<typeof MediaAudioTrackSchema>;

export const MediaSubtitleTrackSchema = z.object({
  ...MEDIA_TRACK_SHAPE,
  kind: SubtitleKindSchema,
  /** Shown to viewers as "AI-assisted translation" (BR-1107). */
  isMachineTranslated: z.boolean(),
  cueCount: z.int().nullable(),
});
export type MediaSubtitleTrack = z.infer<typeof MediaSubtitleTrackSchema>;

/** Everything playable that exists for one episode, for staff. Viewers get the published part from the playback domain. */
export const MediaEpisodeSchema = z.object({
  episodeId: IdSchema,
  videoAssets: z.array(MediaVideoAssetSchema),
  audioTracks: z.array(MediaAudioTrackSchema),
  subtitleTracks: z.array(MediaSubtitleTrackSchema),
  files: z.array(
    z.object({
      role: EpisodeAssetRoleSchema,
      languageCode: LanguageCodeSchema.nullable(),
      isCurrent: z.boolean(),
      asset: MediaAssetSummarySchema,
    }),
  ),
});
export type MediaEpisode = z.infer<typeof MediaEpisodeSchema>;

/** Master video of an uploaded episode (J-40). The same file is never encoded twice. */
export const SetMediaEpisodeSourceRequestSchema = z.strictObject({ assetId: IdSchema });

/** Poster, intro, outro, stems and similar files of one episode. The master and the tracks have their own routes. */
export const SetMediaEpisodeFileRequestSchema = z.strictObject({
  role: EpisodeAssetRoleSchema.extract([
    'POSTER',
    'THUMBNAIL',
    'DIALOGUE_STEM',
    'MUSIC_EFFECTS_STEM',
    'MUSIC_STEM',
    'SFX_STEM',
    'AMBIENCE_STEM',
    'INTRO',
    'OUTRO',
  ]),
  assetId: IdSchema,
  languageCode: LanguageCodeSchema.optional(),
});

export const AddMediaAudioTrackRequestSchema = z.strictObject({
  assetId: IdSchema,
  languageCode: LanguageCodeSchema,
  kind: AudioTrackKindSchema,
  label: text(1, 64),
  isDefault: z.boolean().default(false),
  isAiVoice: z.boolean(),
});
export const AddMediaSubtitleTrackRequestSchema = z.strictObject({
  assetId: IdSchema,
  languageCode: LanguageCodeSchema,
  kind: SubtitleKindSchema,
  label: text(1, 64),
  isMachineTranslated: z.boolean(),
});

// ---- bulk upload manifest (J-40, A06 step 3) ---------------------------------------------------

export const ImportMediaManifestRequestSchema = z.strictObject({
  seriesId: IdSchema,
  /** CSV with a header row: episode_number,title,language,video,subtitle. Files are matched by their original name. */
  csv: z.string().min(1).max(1_000_000),
  /** Uploads the file names may refer to. */
  assetIds: z.array(IdSchema).min(1).max(500),
  /** True: validate and show the mapping. Nothing is created. */
  dryRun: z.boolean(),
});
export const MediaManifestResultSchema = z.object({
  /** False for a dry run and when any row has an error: a manifest is imported completely or not at all. */
  committed: z.boolean(),
  rows: z.array(
    z.object({
      line: z.int().min(1),
      episodeNumber: z.int().nullable(),
      title: z.string().nullable(),
      languageCode: z.string().nullable(),
      videoAssetId: IdSchema.nullable(),
      subtitleAssetId: IdSchema.nullable(),
      /** The episode that gets the files. Null in a dry run when it would be created. */
      episodeId: IdSchema.nullable(),
      errors: z.array(z.string()),
    }),
  ),
  unmatchedAssetIds: z.array(IdSchema),
});
export type MediaManifestResult = z.infer<typeof MediaManifestResultSchema>;

// ---- storage (A27) -----------------------------------------------------------------------------

export const MediaStorageClassSchema = z.enum([
  'ORIGINALS',
  'INTERMEDIATES',
  'RENDITIONS',
  'AUDIO',
  'SUBTITLES',
  'IMAGES',
  'DOCUMENTS',
]);
export type MediaStorageClass = z.infer<typeof MediaStorageClassSchema>;

/** A service that is not connected says so. Its numbers are null, never zero. */
export const MediaIntegrationStateSchema = z.enum(['ACTIVE', 'AWAITING_CONFIGURATION', 'ERROR']);

export const MediaStorageOverviewSchema = z.object({
  driver: StorageDriverSchema,
  state: MediaIntegrationStateSchema,
  measuredAt: IsoDateTimeSchema.nullable(),
  usage: z.array(
    z.object({ storageClass: MediaStorageClassSchema, objectCount: z.int(), sizeBytes: z.int() }),
  ),
  growth: z.array(z.object({ date: IsoDateSchema, sizeBytes: z.int() })),
  orphaned: z.object({ assetCount: z.int(), sizeBytes: z.int() }),
  /** Null until the storage price is verified. */
  estimatedMonthlyCostMicrosUsd: UsdMicrosSchema.nullable(),
  intermediateRetentionDays: z.int().nullable(),
  backups: z.object({
    state: MediaIntegrationStateSchema,
    lastBackupAt: IsoDateTimeSchema.nullable(),
    pointInTimeRecovery: z.boolean(),
    lastRestoreDrillAt: IsoDateTimeSchema.nullable(),
  }),
});
export type MediaStorageOverview = z.infer<typeof MediaStorageOverviewSchema>;

export const UpdateMediaLifecycleRequestSchema = z.strictObject({
  /** Days an unused intermediate file is kept after its episode is published. */
  intermediateRetentionDays: z.int().min(7).max(3650),
  ...OVERRIDE_REASON_SHAPE,
});

/** First a dry run, then the same call with its token. The token names exactly the listed files. */
export const MediaStorageCleanupRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('DRY_RUN'), olderThanDays: z.int().min(7).max(3650) }),
  z.strictObject({
    mode: z.literal('EXECUTE'),
    confirmationToken: z.string().min(16).max(512),
    ...OVERRIDE_REASON_SHAPE,
  }),
]);
export const MediaStorageCleanupResultSchema = z.object({
  mode: z.enum(['DRY_RUN', 'EXECUTE']),
  assetCount: z.int(),
  sizeBytes: z.int(),
  /** First 200 files of a dry run, largest first. */
  sample: z.array(MediaAssetSummarySchema),
  confirmationToken: z.string().nullable(),
  tokenExpiresAt: IsoDateTimeSchema.nullable(),
});
export type MediaStorageCleanupResult = z.infer<typeof MediaStorageCleanupResultSchema>;

// ---- CDN (A28) ---------------------------------------------------------------------------------

export const MediaCdnQuerySchema = z.object({ ...DATE_RANGE_SHAPE });

export const MediaCdnOverviewSchema = z.object({
  provider: StreamDriverSchema,
  state: MediaIntegrationStateSchema,
  /** Null while the CDN is not connected. */
  metrics: z
    .object({
      egressBytes: z.int(),
      requests: z.int(),
      cacheHitRatio: z.number().min(0).max(1).nullable(),
      errorRate: z.number().min(0).max(1).nullable(),
      ttfbP95ByRegion: z.array(z.object({ region: z.string(), ttfbP95Ms: z.int() })),
    })
    .nullable(),
  /** From `rebuffer` client events, so it exists without a CDN. */
  rebufferRatio: z.number().min(0).max(1).nullable(),
  estimatedCostMicrosUsd: UsdMicrosSchema.nullable(),
  playbackTokenTtlSeconds: z.int(),
  ladder: z.array(z.object({ height: z.int(), width: z.int(), bitrateKbps: z.int() })),
  /** Highest total bitrate per network mode (NFR-PERF-08). Null = no cap. */
  networkCaps: z.array(z.object({ mode: NetworkModeSchema, maxKbps: z.int().nullable() })),
});
export type MediaCdnOverview = z.infer<typeof MediaCdnOverviewSchema>;

export const PurgeMediaCdnRequestSchema = z.strictObject({
  target: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('SERIES'), seriesId: IdSchema }),
    z.strictObject({ type: z.literal('EPISODE'), episodeId: IdSchema }),
    z.strictObject({
      type: z.literal('PATHS'),
      /** Paths on the media domain, without host or query. */
      paths: z
        .array(
          z
            .string()
            .max(512)
            .regex(/^\/[A-Za-z0-9/_.*-]+$/),
        )
        .min(1)
        .max(30),
    }),
  ]),
  ...OVERRIDE_REASON_SHAPE,
});
export const MediaCdnPurgeResultSchema = z.object({ requestedAt: IsoDateTimeSchema, pathCount: z.int() });
