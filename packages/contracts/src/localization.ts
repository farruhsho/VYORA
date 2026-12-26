/**
 * Languages, translations, subtitles, dubbing, language approval.
 * Schemas for routes/localization.routes.ts. Name prefixes: Localization*, Subtitle*, Dub*, Language*. Conventions: README.md.
 *
 * A language version is one episode in one language: an audio track and a subtitle track with a state each (BR-1100). Its
 * key is (episode, language), so uploaded tracks, a first AI run and a later correction are the same object. The original
 * language is listed too, because its captions are mandatory (BR-1110). Publishing happens in admin (gate G8).
 */
import { z } from 'zod';
import { AI_MAX_JOBS_PER_ACTION, AI_SPEND_SHAPE, AiJobSummarySchema, AiStaffRefSchema } from './ai';
import {
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  UsdMicrosSchema,
  pageQuery,
  queryBoolean,
  queryList,
  sortBy,
  text,
} from './common';
import {
  AdminReasonCodeSchema,
  GlossaryTermKindSchema,
  LineTranslationStatusSchema,
  LocalizationJobStatusSchema,
  LocalizationModeSchema,
  QcResultSchema,
  SceneStatusSchema,
  SubtitleKindSchema,
  TextDirectionSchema,
  TrackStateSchema,
  TrackTypeSchema,
  TranslationReviewStateSchema,
} from './generated/enums';
import { MediaAssetSummarySchema, MediaAudioTrackSchema, MediaSubtitleTrackSchema } from './media';
import { GateStatusSchema, SceneDialogueLineSchema } from './studio';

// ---- languages (A08) ---------------------------------------------------------------------------

export const LanguageSettingsSchema = z.object({
  code: LanguageCodeSchema,
  englishName: z.string(),
  /** Endonym, shown in every language picker. */
  nativeName: z.string(),
  script: z.string().nullable(),
  direction: TextDirectionSchema,
  isUiLocale: z.boolean(),
  isContentLanguage: z.boolean(),
  enabled: z.boolean(),
  sortOrder: z.int(),
  /** Reading speed limit of subtitles, characters per second (BR-1106). */
  maxReadingCps: z.int(),
  /**
   * Translated interface texts in percent. Null when it is not an interface language, and while the server has no
   * measurement of it: the texts live in the apps, not in the database.
   */
  uiCompletenessPct: z.number().min(0).max(100).nullable(),
  /** The app ships a font for the script. Null while nobody measured it. */
  hasFont: z.boolean().nullable(),
  /** Published audio and subtitle tracks in the language. */
  publishedTrackCount: z.int(),
  /** Series and films, not deleted, whose original language it is, in any state. */
  originalSeriesCount: z.int(),
  /** Published series with a published audio track in the language (the count of the public catalogue). */
  audioSeriesCount: z.int(),
  /** Published series with published subtitles in the language. */
  subtitleSeriesCount: z.int(),
  updatedAt: IsoDateTimeSchema,
});
export type LanguageSettings = z.infer<typeof LanguageSettingsSchema>;
export const LanguageSettingsListSchema = z.object({ items: z.array(LanguageSettingsSchema) });

const LANGUAGE_FIELDS = {
  englishName: text(1, 64),
  nativeName: text(1, 64),
  script: z
    .string()
    .regex(/^[A-Z][a-z]{3}$/)
    .nullable(),
  direction: TextDirectionSchema,
  isUiLocale: z.boolean(),
  isContentLanguage: z.boolean(),
  enabled: z.boolean(),
  sortOrder: z.int().min(0).max(10_000),
  maxReadingCps: z.int().min(5).max(40),
} as const;
export const CreateLanguageRequestSchema = z
  .strictObject({ code: LanguageCodeSchema, ...LANGUAGE_FIELDS })
  .partial()
  .required({ code: true, englishName: true, nativeName: true, direction: true });
export type CreateLanguageRequest = z.infer<typeof CreateLanguageRequestSchema>;
/**
 * Switches of a language that exists. Names, script, order and the reading limit are changed with adding languages
 * (U-12). The interface switch is not here: viewers and guests keep their chosen interface language, and turning it off
 * could not be undone from the admin, so the founder decides the interface list with U-12. Turning anything off needs a
 * reason, which goes to the audit log.
 */
export const UpdateLanguageRequestSchema = z
  .strictObject({
    enabled: z.boolean(),
    isContentLanguage: z.boolean(),
    reasonCode: AdminReasonCodeSchema,
    reasonText: text(10, 1000),
  })
  .partial();
export type UpdateLanguageRequest = z.infer<typeof UpdateLanguageRequestSchema>;
export const LanguageParamsSchema = z.object({ languageCode: LanguageCodeSchema });

// ---- auto-publish policies (BR-1103) -----------------------------------------------------------

export const LocalizationAutoPublishPolicySchema = z.object({
  id: IdSchema,
  seriesId: IdSchema,
  seriesTitle: z.string(),
  languageCode: LanguageCodeSchema,
  trackType: TrackTypeSchema,
  state: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED']),
  enabledBy: AiStaffRefSchema,
  enabledAt: IsoDateTimeSchema,
  /** 90 days after it was enabled or renewed. */
  expiresAt: IsoDateTimeSchema,
  revokedBy: AiStaffRefSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
});
export type LocalizationAutoPublishPolicy = z.infer<typeof LocalizationAutoPublishPolicySchema>;
export const ListLocalizationAutoPublishPoliciesQuerySchema = pageQuery({
  seriesId: IdSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  state: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED']).optional(),
  sort: sortBy(['expiresAt', 'enabledAt'], 'expiresAt'),
});
/** Never global and never for a series rated 18+. */
export const CreateLocalizationAutoPublishPolicyRequestSchema = z.strictObject({
  seriesId: IdSchema,
  languageCode: LanguageCodeSchema,
  trackType: TrackTypeSchema,
  reason: text(10, 1000),
});
export const ChangeLocalizationAutoPublishPolicyRequestSchema = z.strictObject({ reason: text(10, 1000) });

// ---- language versions (S16) -------------------------------------------------------------------

export const LocalizationVersionParamsSchema = z.object({
  episodeId: IdSchema,
  languageCode: LanguageCodeSchema,
});

export const LocalizationJobSchema = z.object({
  id: IdSchema,
  episodeId: IdSchema,
  sourceLanguageCode: LanguageCodeSchema,
  targetLanguageCode: LanguageCodeSchema,
  mode: LocalizationModeSchema,
  wantAudio: z.boolean(),
  wantSubtitles: z.boolean(),
  wantLipSync: z.boolean(),
  status: LocalizationJobStatusSchema,
  scriptVersionId: IdSchema.nullable(),
  glossaryVersion: z.int().nullable(),
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  actualMicrosUsd: UsdMicrosSchema,
  errorMessage: z.string().nullable(),
  requestedBy: AiStaffRefSchema.nullable(),
  isTest: z.boolean(),
  startedAt: IsoDateTimeSchema.nullable(),
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type LocalizationJob = z.infer<typeof LocalizationJobSchema>;

export const LocalizationVersionSummarySchema = z.object({
  episodeId: IdSchema,
  languageCode: LanguageCodeSchema,
  isOriginal: z.boolean(),
  audioState: TrackStateSchema,
  subtitleState: TrackStateSchema,
  blockingIssueCount: z.int(),
  warningCount: z.int(),
  lipSync: z.enum(['YES', 'NO', 'NOT_APPLICABLE']),
  reviewer: AiStaffRefSchema.nullable(),
  /** Track types that a policy approves automatically when QC finds nothing blocking. */
  autoPublish: z.array(TrackTypeSchema),
  activeJob: LocalizationJobSchema.nullable(),
  /** A newer approved script, voice or glossary makes the version STALE. */
  staleReasons: z.array(z.string()),
});
export type LocalizationVersionSummary = z.infer<typeof LocalizationVersionSummarySchema>;
export const LocalizationVersionListSchema = z.object({ items: z.array(LocalizationVersionSummarySchema) });

/** Adds languages, or runs the pipeline again for existing ones. Approved and published tracks stay until the new ones pass. */
export const CreateLocalizationVersionsRequestSchema = z
  .strictObject({
    languageCodes: z.array(LanguageCodeSchema).min(1).max(AI_MAX_JOBS_PER_ACTION),
    mode: LocalizationModeSchema,
    wantAudio: z.boolean().default(true),
    wantSubtitles: z.boolean().default(true),
    wantLipSync: z.boolean().default(false),
    reviewerId: IdSchema.optional(),
    ...AI_SPEND_SHAPE,
  })
  .refine((r) => r.wantAudio || r.wantSubtitles, {
    path: ['wantAudio'],
    error: 'Choose audio, subtitles or both',
  })
  .refine((r) => r.mode !== 'SUBTITLES_ONLY' || !r.wantAudio, {
    path: ['wantAudio'],
    error: 'This mode makes no audio',
  })
  .refine((r) => !r.wantLipSync || r.wantAudio, { path: ['wantLipSync'], error: 'Lip sync needs audio' });

/** One rule of BR-1106 that failed. A blocking issue stops G7. */
export const LocalizationIssueSchema = z.object({
  check: z.enum([
    'LINE_COUNT',
    'SPEAKER',
    'DURATION_SLOT',
    'TRUE_PEAK',
    'CUE_SYNC',
    'CUE_OVERLAP',
    'MISSING_CUE',
    'READING_SPEED',
    'VOICE_ASSIGNMENT',
    'VOICE_CONSENT',
    'GLOSSARY',
    'BACK_TRANSLATION',
    'UNTRANSLATED',
  ]),
  isBlocking: z.boolean(),
  trackType: TrackTypeSchema.nullable(),
  message: z.string(),
  lineId: IdSchema.nullable(),
  cueIndex: z.int().nullable(),
  atMs: z.int().nullable(),
});
export type LocalizationIssue = z.infer<typeof LocalizationIssueSchema>;

export const LocalizationLineSchema = z.object({
  source: SceneDialogueLineSchema,
  speaker: z.string().nullable(),
  /** Null before the translation ran, and for the original language. */
  translation: z
    .object({
      id: IdSchema,
      version: z.int().min(1),
      text: z.string(),
      startMs: z.int().nullable(),
      endMs: z.int().nullable(),
      status: LineTranslationStatusSchema,
      isMachine: z.boolean(),
      editedBy: AiStaffRefSchema.nullable(),
      updatedAt: IsoDateTimeSchema,
    })
    .nullable(),
  /** 0..1, a warning only. Null when it was not measured. */
  backTranslationSimilarity: z.number().min(0).max(1).nullable(),
  slotMs: z.int().nullable(),
  audioDurationMs: z.int().nullable(),
  /** Length of the audio in percent of its slot. More than 115 is blocking. */
  slotUsagePct: z.number().nullable(),
  voice: z.object({ voiceProfileId: IdSchema, name: z.string() }).nullable(),
  activeJob: AiJobSummarySchema.nullable(),
  issues: z.array(LocalizationIssueSchema),
});
export type LocalizationLine = z.infer<typeof LocalizationLineSchema>;

export const LocalizationVersionSchema = LocalizationVersionSummarySchema.extend({
  direction: TextDirectionSchema,
  maxReadingCps: z.int(),
  /** Newest track of each type, published or not. */
  audioTrack: MediaAudioTrackSchema.nullable(),
  subtitleTrack: MediaSubtitleTrackSchema.nullable(),
  lines: z.array(LocalizationLineSchema),
  /** Issues without a line. */
  issues: z.array(LocalizationIssueSchema),
  /** What viewers will see (BR-1107). */
  labels: z.array(z.enum(['AI_VOICE', 'AUTO_TRANSLATED', 'AI_ASSISTED_TRANSLATION'])),
  gate: GateStatusSchema,
  /** Reasons of BR-1104 and similar that will hold the publication back. */
  publicationNotes: z.array(z.string()),
  costMicrosUsd: UsdMicrosSchema,
});
export type LocalizationVersion = z.infer<typeof LocalizationVersionSchema>;

export const SetLocalizationReviewerRequestSchema = z.strictObject({ reviewerId: IdSchema.nullable() });
export const LocalizationLineParamsSchema = z.object({
  episodeId: IdSchema,
  languageCode: LanguageCodeSchema,
  lineId: IdSchema,
});
/** Creates the next version of the line and voids the G7 approval (BR-1108). */
export const UpdateLocalizationLineRequestSchema = z
  .strictObject({
    text: text(1, 4000),
    startMs: z.int().min(0).max(3_600_000).nullable(),
    endMs: z.int().min(1).max(3_600_000).nullable(),
    /** Version that was edited. */
    version: z.int().min(1),
  })
  .partial()
  .required({ version: true });
export const RegenerateLocalizationLinesRequestSchema = z.strictObject({
  lineIds: z.array(IdSchema).min(1).max(AI_MAX_JOBS_PER_ACTION),
  /** TRANSLATION also speaks the new text when the version has audio. */
  part: z.enum(['TRANSLATION', 'AUDIO']),
  instruction: text(1, 1000).optional(),
  ...AI_SPEND_SHAPE,
});

/** Gate G7, for one track or for both. */
export const DecideLocalizationVersionRequestSchema = z
  .strictObject({
    tracks: z
      .array(z.strictObject({ trackType: TrackTypeSchema, trackId: IdSchema }))
      .min(1)
      .max(2),
    decision: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'REJECTED']),
    comment: text(1, 4000).optional(),
    /** Accept the audio although lip sync was wanted and is missing (S17). */
    withoutLipSync: z.boolean().default(false),
  })
  .refine((d) => d.decision === 'APPROVED' || d.comment !== undefined, {
    path: ['comment'],
    error: 'Say what must change',
  });
export const UnpublishLocalizationVersionRequestSchema = z.strictObject({
  trackTypes: z.array(TrackTypeSchema).min(1).max(2),
  reason: text(10, 1000),
});

export const ListLocalizationReviewsQuerySchema = pageQuery({
  languageCode: queryList(LanguageCodeSchema).optional(),
  projectId: IdSchema.optional(),
  assignee: z.enum(['me', 'all']).default('me'),
  hasBlockingIssues: queryBoolean().optional(),
  sort: sortBy(['submittedAt'], 'submittedAt'),
});
export const LocalizationReviewItemSchema = LocalizationVersionSummarySchema.extend({
  projectId: IdSchema.nullable(),
  seriesTitle: z.string(),
  episodeNumber: z.int(),
  submittedAt: IsoDateTimeSchema.nullable(),
});

// ---- subtitles (S18) ---------------------------------------------------------------------------

const SubtitleCueInputSchema = z
  .strictObject({
    startMs: z.int().min(0).max(3_600_000),
    endMs: z.int().min(1).max(3_600_000),
    text: text(1, 500),
    lineId: IdSchema.nullable().default(null),
    speaker: text(1, 120).nullable().default(null),
  })
  .refine((cue) => cue.endMs > cue.startMs, { path: ['endMs'], error: 'A cue must end after it starts' });
export const SubtitleCueSchema = z.object({
  index: z.int().min(0),
  startMs: z.int(),
  endMs: z.int(),
  text: z.string(),
  lineId: IdSchema.nullable(),
  speaker: z.string().nullable(),
  cps: z.number(),
});
export const SubtitleDocumentSchema = z.object({
  track: MediaSubtitleTrackSchema.nullable(),
  direction: TextDirectionSchema,
  maxReadingCps: z.int(),
  cues: z.array(SubtitleCueSchema),
  issues: z.array(LocalizationIssueSchema),
});
export type SubtitleDocument = z.infer<typeof SubtitleDocumentSchema>;
export const SubtitleQuerySchema = z.object({
  kind: SubtitleKindSchema.optional(),
  /** An older version. Default: the newest. */
  trackId: IdSchema.optional(),
});
/** Saves a new track version. Blocking issues do not stop the save, they stop G7. */
export const SaveSubtitlesRequestSchema = z.strictObject({
  kind: SubtitleKindSchema,
  /** Track that was edited. Null for the first one. A newer track gives VERSION_CONFLICT. */
  baseTrackId: IdSchema.nullable(),
  cues: z.array(SubtitleCueInputSchema).max(5000),
});
/** Speech recognition with forced alignment against the audio of this language. */
export const SyncSubtitlesRequestSchema = z.strictObject({
  trackId: IdSchema,
  ...AI_SPEND_SHAPE,
});

// ---- lip sync (S17) ----------------------------------------------------------------------------

export const DubLipSyncGridSchema = z.object({
  /** AWAITING_CONFIGURATION: no enabled model declares the capability. Versions can be approved without lip sync. */
  integration: z.enum(['READY', 'AWAITING_CONFIGURATION']),
  scenes: z.array(z.object({ sceneId: IdSchema, sceneNumber: z.int(), status: SceneStatusSchema })),
  cells: z.array(
    z.object({
      sceneId: IdSchema,
      languageCode: LanguageCodeSchema,
      state: z.enum(['NOT_STARTED', 'RUNNING', 'READY', 'FAILED', 'STALE', 'BLOCKED']),
      blockedReason: z.string().nullable(),
      estimateMicrosUsd: UsdMicrosSchema.nullable(),
      before: MediaAssetSummarySchema.nullable(),
      after: MediaAssetSummarySchema.nullable(),
      activeJob: AiJobSummarySchema.nullable(),
    }),
  ),
});
export type DubLipSyncGrid = z.infer<typeof DubLipSyncGridSchema>;
export const RunDubLipSyncRequestSchema = z.strictObject({
  items: z
    .array(z.strictObject({ sceneId: IdSchema, languageCode: LanguageCodeSchema }))
    .min(1)
    .max(AI_MAX_JOBS_PER_ACTION),
  modelId: IdSchema.optional(),
  ...AI_SPEND_SHAPE,
});

// ---- glossary (BR-1105) ------------------------------------------------------------------------

export const LocalizationGlossaryTermSchema = z.object({
  id: IdSchema,
  seriesId: IdSchema,
  languageCode: LanguageCodeSchema,
  kind: GlossaryTermKindSchema,
  sourceTerm: z.string(),
  targetTerm: z.string().nullable(),
  notes: z.string().nullable(),
  /** A translation that deviates from a locked term is a blocking issue. */
  locked: z.boolean(),
  version: z.int(),
  updatedAt: IsoDateTimeSchema,
});
export type LocalizationGlossaryTerm = z.infer<typeof LocalizationGlossaryTermSchema>;
export const ListLocalizationGlossaryQuerySchema = pageQuery(
  {
    languageCode: LanguageCodeSchema.optional(),
    kind: GlossaryTermKindSchema.optional(),
    q: text(1, 100).optional(),
    sort: sortBy(['sourceTerm', 'updatedAt'], 'sourceTerm'),
  },
  { defaultLimit: 100 },
);
export const CreateLocalizationGlossaryTermRequestSchema = z
  .strictObject({
    languageCode: LanguageCodeSchema,
    kind: GlossaryTermKindSchema,
    sourceTerm: text(1, 200),
    /** Not needed for DO_NOT_TRANSLATE. */
    targetTerm: text(1, 200).optional(),
    notes: text(1, 1000).optional(),
    locked: z.boolean().default(true),
  })
  .refine((t) => t.kind === 'DO_NOT_TRANSLATE' || t.targetTerm !== undefined, {
    path: ['targetTerm'],
    error: 'A translation is required',
  });
export const UpdateLocalizationGlossaryTermRequestSchema = z
  .strictObject({
    kind: GlossaryTermKindSchema,
    targetTerm: text(1, 200).nullable(),
    notes: text(1, 1000).nullable(),
    locked: z.boolean(),
  })
  .partial();

// ---- titles and synopses -----------------------------------------------------------------------

export const LocalizationMetadataSubjectSchema = z.enum(['SERIES', 'EPISODE']);
export const LocalizationMetadataSchema = z.object({
  subjectType: LocalizationMetadataSubjectSchema,
  subjectId: IdSchema,
  episodeNumber: z.int().nullable(),
  languageCode: LanguageCodeSchema,
  source: z.object({ title: z.string(), synopsis: z.string().nullable(), tagline: z.string().nullable() }),
  /** Null when there is no translation yet. */
  title: z.string().nullable(),
  synopsis: z.string().nullable(),
  /** Only a series has one. */
  tagline: z.string().nullable(),
  reviewState: TranslationReviewStateSchema.nullable(),
  isMachineTranslated: z.boolean(),
});
export type LocalizationMetadata = z.infer<typeof LocalizationMetadataSchema>;
export const ListLocalizationMetadataQuerySchema = pageQuery(
  {
    languageCode: LanguageCodeSchema,
    reviewState: queryList(TranslationReviewStateSchema).optional(),
  },
  { defaultLimit: 50 },
);
/** Machine text gets the state MACHINE and must be approved by a person before publication. */
export const GenerateLocalizationMetadataRequestSchema = z.strictObject({
  languageCodes: z.array(LanguageCodeSchema).min(1).max(30),
  /** Default: the series and every episode without a translation. */
  subjects: z
    .array(z.strictObject({ subjectType: LocalizationMetadataSubjectSchema, subjectId: IdSchema }))
    .min(1)
    .max(AI_MAX_JOBS_PER_ACTION)
    .optional(),
  ...AI_SPEND_SHAPE,
});
export const SetLocalizationMetadataRequestSchema = z.strictObject({
  subjectType: LocalizationMetadataSubjectSchema,
  subjectId: IdSchema,
  languageCode: LanguageCodeSchema,
  title: text(1, 200),
  synopsis: text(1, 5000).nullable(),
  tagline: text(1, 300).nullable().optional(),
  /** APPROVED needs `localization.approve`. */
  reviewState: TranslationReviewStateSchema.extract(['DRAFT', 'IN_REVIEW', 'APPROVED']),
});

/** Result of a localization QC run, one per track. */
export const LocalizationQcResultSchema = z.object({
  result: QcResultSchema,
  issues: z.array(LocalizationIssueSchema),
  checkedAt: IsoDateTimeSchema,
});
