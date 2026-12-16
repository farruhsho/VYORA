/**
 * Corporate and production brand kits, promo assets, templates.
 * Schemas for routes/branding.routes.ts. Name prefixes: Brand*. Conventions: README.md.
 *
 * Screens: S27 film branding kit, A40 media library, A44 brand kits. The approved assets are the media library that posts,
 * pages and experiments choose from. Approved versions and assets never change: an edit creates a new version.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  Sha256HexSchema,
  UrlSchema,
  UsdMicrosSchema,
  pageOf,
  text,
} from './common';
import {
  ArtifactStatusSchema,
  BrandAssetKindSchema,
  GateDecisionSchema,
  GenerationJobStatusSchema,
  MalwareScanStatusSchema,
  MarketingPostStatusSchema,
  MediaKindSchema,
  MediaStatusSchema,
  RenderJobStatusSchema,
  RoutingModeSchema,
  SocialPlatformSchema,
  TrademarkCheckStatusSchema,
} from './generated/enums';

const person = z.object({ id: IdSchema, displayName: z.string() });

// ---- brand book --------------------------------------------------------------------------------

const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const prose = text(1, 4000).optional();
const rules = z.array(text(1, 500)).max(30).optional();

/**
 * Content of a kit version (`brand_kit_versions.content`). Every section is optional, so a direction can start with a
 * concept and grow. Corporate kits use the sections of brief 5; production kits add `production` (S27, tab Direction).
 */
export const BrandBookSchema = z.strictObject({
  concept: prose,
  mission: prose,
  positioning: prose,
  personality: z.array(text(1, 100)).max(10).optional(),
  logo: z
    .strictObject({
      construction: prose,
      safeArea: text(1, 1000).optional(),
      minimumSizes: z
        .array(
          z.strictObject({
            variant: text(1, 64),
            medium: z.enum(['SCREEN', 'PRINT']),
            /** Pixels on a screen, millimetres in print. */
            size: z.number().positive().max(10_000),
          }),
        )
        .max(20)
        .optional(),
      misuse: rules,
    })
    .optional(),
  colors: z
    .array(
      z.strictObject({
        name: text(1, 64),
        role: z.enum(['PRIMARY', 'SECONDARY', 'ACCENT', 'NEUTRAL']),
        hex: HexColorSchema,
        /** Print value, for example `C0 M80 Y60 K0`. */
        cmyk: text(1, 32).optional(),
        usage: text(1, 500).optional(),
      }),
    )
    .max(40)
    .optional(),
  typography: z
    .array(
      z.strictObject({
        role: z.enum(['DISPLAY', 'HEADING', 'BODY', 'MONO', 'TITLE_TREATMENT']),
        family: text(1, 100),
        weights: z.array(z.int().min(1).max(1000)).max(18),
        /** Licence that allows this use, for example `OFL-1.1`. */
        license: text(1, 100),
        languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
      }),
    )
    .max(20)
    .optional(),
  headings: z
    .array(
      z.strictObject({
        level: z.int().min(1).max(6),
        sizePx: z.number().positive().max(400),
        lineHeight: z.number().positive().max(4),
        weight: z.int().min(1).max(1000),
      }),
    )
    .max(6)
    .optional(),
  graphicElements: prose,
  iconography: prose,
  photography: prose,
  motion: prose,
  uiLanguage: prose,
  socialMedia: prose,
  production: z
    .strictObject({
      logline: text(1, 1000).optional(),
      genreCues: z.array(text(1, 200)).max(20).optional(),
      dos: rules,
      donts: rules,
      keyArtAssetIds: z.array(IdSchema).max(20).optional(),
    })
    .optional(),
});
export type BrandBook = z.infer<typeof BrandBookSchema>;

// ---- kits --------------------------------------------------------------------------------------

/** One search in a register. It says what was found on a day, never that a name or logo is legally unique. */
export const BrandTrademarkEvidenceSchema = z.strictObject({
  register: text(1, 120),
  query: text(1, 200),
  /** Nice classes searched. */
  classes: z.array(z.int().min(1).max(45)).max(45),
  hits: z.int().min(0),
  url: UrlSchema.nullable(),
});
export type BrandTrademarkEvidence = z.infer<typeof BrandTrademarkEvidenceSchema>;

export const BrandKitVersionSummarySchema = z.object({
  id: IdSchema,
  brandKitId: IdSchema,
  version: z.int().min(1),
  /** Name of the creative direction. Directions are parallel drafts of one kit. */
  direction: z.string(),
  status: ArtifactStatusSchema,
  trademarkCheck: TrademarkCheckStatusSchema,
  trademarkCheckedAt: IsoDateTimeSchema.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type BrandKitVersionSummary = z.infer<typeof BrandKitVersionSummarySchema>;

export const BrandKitVersionSchema = BrandKitVersionSummarySchema.extend({
  content: BrandBookSchema,
  /** Send it back when deciding: the approval binds to exactly this content. */
  contentHash: Sha256HexSchema,
  /** Exported brand book. */
  bookAssetId: IdSchema.nullable(),
  trademarkEvidence: z.array(BrandTrademarkEvidenceSchema),
  lastDecision: z
    .object({
      decision: GateDecisionSchema,
      comment: z.string().nullable(),
      decidedBy: person,
      decidedAt: IsoDateTimeSchema,
    })
    .nullable(),
  approvedBy: person.nullable(),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type BrandKitVersion = z.infer<typeof BrandKitVersionSchema>;

export const BrandKitSummarySchema = z.object({
  id: IdSchema,
  /** Null for the one corporate kit. */
  project: z.object({ id: IdSchema, title: z.string() }).nullable(),
  name: z.string(),
  /** The approved version. Approving another one supersedes it, so a kit has at most one. */
  activeVersion: BrandKitVersionSummarySchema.nullable(),
  openVersionCount: z.int().min(0),
  /** "11 of 16 asset kinds approved". */
  completeness: z.object({ approvedKinds: z.int().min(0), requiredKinds: z.int().min(0) }),
  updatedAt: IsoDateTimeSchema,
});
export type BrandKitSummary = z.infer<typeof BrandKitSummarySchema>;
export const BrandKitPageSchema = pageOf(BrandKitSummarySchema);

export const BrandKitSchema = BrandKitSummarySchema.extend({
  versions: z.array(BrandKitVersionSummarySchema),
  assetKinds: z.array(
    z.object({ kind: BrandAssetKindSchema, isRequired: z.boolean(), approvedCount: z.int().min(0) }),
  ),
});
export type BrandKit = z.infer<typeof BrandKitSchema>;

export const CreateBrandKitRequestSchema = z.strictObject({
  /** Leave out for the corporate kit. */
  projectId: IdSchema.optional(),
  name: text(1, 200),
});
export type CreateBrandKitRequest = z.infer<typeof CreateBrandKitRequestSchema>;

export const UpdateBrandKitRequestSchema = z.strictObject({ name: text(1, 200) });
export type UpdateBrandKitRequest = z.infer<typeof UpdateBrandKitRequestSchema>;

export const CreateBrandKitVersionRequestSchema = z.strictObject({
  direction: text(1, 120),
  /** Version to copy, also an old one: this is how a former version comes back. */
  basedOnVersionId: IdSchema.optional(),
  /** Replaces the copied content. */
  content: BrandBookSchema.optional(),
});
export type CreateBrandKitVersionRequest = z.infer<typeof CreateBrandKitVersionRequestSchema>;

export const UpdateBrandKitVersionRequestSchema = z.strictObject({
  direction: text(1, 120).optional(),
  content: BrandBookSchema.optional(),
  /** `contentHash` of the version that was opened. CONFLICT when somebody saved since. */
  baseContentHash: Sha256HexSchema,
});
export type UpdateBrandKitVersionRequest = z.infer<typeof UpdateBrandKitVersionRequestSchema>;

const commentUnlessApproved = (value: { decision: string; comment?: string | undefined }) =>
  value.decision === 'APPROVED' || value.decision === 'SHORTLISTED' || value.comment !== undefined;
const COMMENT_REQUIRED = { error: 'Say what has to change', path: ['comment'] };

export const DecideBrandKitVersionRequestSchema = z
  .strictObject({
    decision: GateDecisionSchema,
    contentHash: Sha256HexSchema,
    comment: text(1, 4000).optional(),
  })
  .refine(commentUnlessApproved, COMMENT_REQUIRED);
export type DecideBrandKitVersionRequest = z.infer<typeof DecideBrandKitVersionRequestSchema>;

/** `CLEARED_BY_COUNSEL` needs the opinion of a lawyer as evidence. */
export const RecordBrandTrademarkCheckRequestSchema = z.strictObject({
  status: TrademarkCheckStatusSchema.exclude(['NOT_CHECKED']),
  checkedAt: IsoDateTimeSchema,
  evidence: z.array(BrandTrademarkEvidenceSchema).min(1).max(50),
});
export type RecordBrandTrademarkCheckRequest = z.infer<typeof RecordBrandTrademarkCheckRequestSchema>;

// ---- assets ------------------------------------------------------------------------------------

/**
 * Right to use the asset (`brand_assets.license`). `territories` empty = worldwide. Territory and term repeat the rights
 * record when `copyrightRecordId` is set; the record wins.
 */
export const BrandLicenseSchema = z.strictObject({
  basis: z.enum(['MODEL_TERMS', 'OWN_WORK', 'COMMISSIONED', 'LICENSED']),
  termsUrl: UrlSchema.nullable(),
  /** When somebody last read the terms (BR-1337). */
  checkedAt: IsoDateTimeSchema,
  coversAdvertising: z.boolean(),
  restrictions: text(1, 1000).nullable(),
  copyrightRecordId: IdSchema.nullable(),
  territories: z.array(CountryCodeSchema).max(250),
  validUntil: IsoDateTimeSchema.nullable(),
});
export type BrandLicense = z.infer<typeof BrandLicenseSchema>;

/** Why an asset cannot be approved, or what to look at before approving it. */
export const BrandAssetIssueSchema = z.object({
  code: z.enum([
    'COMPARE_MORE_CONCEPTS', // at least 3 concepts before the first approval
    'NOT_A_VECTOR', // logos need an editable vector with real type
    'FACE_NOT_LINKED', // a person without a locked identity version of this project (UR-05)
    'TEXT_IN_IMAGE',
    'SPELLING',
    'ASPECT_RATIO',
    'ALT_TEXT_MISSING',
    'LICENSE_MISSING',
    'LICENSE_EXPIRING', // ends in less than 30 days
    'LICENSE_EXPIRED',
    'OLD_KIT_VERSION',
    'MEDIA_NOT_READY', // still processing, not scanned or quarantined
  ]),
  isBlocking: z.boolean(),
  /** English detail, for example the misspelled word. */
  detail: z.string().nullable(),
});
export type BrandAssetIssue = z.infer<typeof BrandAssetIssueSchema>;

/** The record brief 5 asks for with every asset. */
export const BrandAssetSchema = z.object({
  id: IdSchema,
  /** Shared by all versions of one asset. */
  lineageId: IdSchema,
  version: z.int().min(1),
  kind: BrandAssetKindSchema,
  variant: z.string().nullable(),
  title: z.string(),
  altText: z.string().nullable(),
  /** IN_REVIEW = shortlisted. SUPERSEDED = replaced by a newer version, or withdrawn. */
  status: ArtifactStatusSchema,
  projectId: IdSchema.nullable(),
  campaignId: IdSchema.nullable(),
  brandKitVersion: z.object({ id: IdSchema, version: z.int(), isActive: z.boolean() }).nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  media: z.object({
    assetId: IdSchema,
    kind: MediaKindSchema,
    status: MediaStatusSchema,
    scanStatus: MalwareScanStatusSchema,
    mimeType: z.string(),
    width: z.int().nullable(),
    height: z.int().nullable(),
    durationMs: z.int().nullable(),
    sizeBytes: z.int().nullable(),
    /** Short-lived link; null until the file is ready. */
    previewUrl: z.string().nullable(),
  }),
  /** Master this file was exported or cut from. */
  sourceAssetId: IdSchema.nullable(),
  creationModel: z.object({ id: IdSchema, name: z.string() }).nullable(),
  creationTool: z.string().nullable(),
  prompt: z.string().nullable(),
  generationResultId: IdSchema.nullable(),
  /** Identity versions of the characters shown. */
  identityVersionIds: z.array(IdSchema),
  commercialUse: z.boolean(),
  license: BrandLicenseSchema.nullable(),
  issues: z.array(BrandAssetIssueSchema),
  approvedBy: person.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type BrandAsset = z.infer<typeof BrandAssetSchema>;
export const BrandAssetPageSchema = pageOf(BrandAssetSchema);

const postUse = z.object({
  variantId: IdSchema,
  postTitle: z.string(),
  platform: SocialPlatformSchema,
  status: MarketingPostStatusSchema,
  externalUrl: z.string().nullable(),
});

export const BrandAssetDetailSchema = BrandAssetSchema.extend({
  versions: z.array(
    z.object({
      id: IdSchema,
      version: z.int(),
      status: ArtifactStatusSchema,
      createdAt: IsoDateTimeSchema,
    }),
  ),
  usedIn: z.object({
    posts: z.array(postUse),
    seoPages: z.array(z.object({ id: IdSchema, path: z.string() })),
    experiments: z.array(z.object({ id: IdSchema, name: z.string() })),
  }),
});
export type BrandAssetDetail = z.infer<typeof BrandAssetDetailSchema>;

export const BrandAspectRatioSchema = z.enum(['2:3', '16:9', '1:1', '9:16']);

const EDITABLE_ASSET_SHAPE = {
  title: text(1, 200),
  variant: text(1, 64).optional(),
  altText: text(1, 500).optional(),
  campaignId: IdSchema.optional(),
  /** Versions of the characters shown. Required for character posters and introductions (UR-05). */
  identityVersionIds: z.array(IdSchema).max(20).optional(),
} as const;

/** Registers an uploaded file. The file itself goes through the upload routes of the media domain first. */
export const CreateBrandAssetRequestSchema = z.strictObject({
  ...EDITABLE_ASSET_SHAPE,
  kind: BrandAssetKindSchema,
  mediaAssetId: IdSchema,
  projectId: IdSchema.optional(),
  brandKitVersionId: IdSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  sourceAssetId: IdSchema.optional(),
  /** For example `Illustrator`. */
  creationTool: text(1, 100),
  /** The rights source is mandatory for uploads. */
  license: BrandLicenseSchema,
  commercialUse: z.boolean(),
});
export type CreateBrandAssetRequest = z.infer<typeof CreateBrandAssetRequestSchema>;

/** Drafts only. `null` clears a field. */
export const UpdateBrandAssetRequestSchema = z.strictObject({
  title: text(1, 200).optional(),
  variant: text(1, 64).nullable().optional(),
  altText: text(1, 500).nullable().optional(),
  campaignId: IdSchema.nullable().optional(),
  brandKitVersionId: IdSchema.optional(),
  identityVersionIds: z.array(IdSchema).max(20).optional(),
  license: BrandLicenseSchema.optional(),
  commercialUse: z.boolean().optional(),
});
export type UpdateBrandAssetRequest = z.infer<typeof UpdateBrandAssetRequestSchema>;

const GENERATION_SHAPE = {
  /** Wishes on top of the kit, the story and the linked characters. */
  prompt: text(1, 4000).optional(),
  modelId: IdSchema.optional(),
  routingMode: RoutingModeSchema.optional(),
  /** The total the person saw and confirmed; 0 for self-hosted models. Nothing starts when it would cost more. */
  confirmedCostMicrosUsd: UsdMicrosSchema.min(0),
} as const;

export const GenerateBrandAssetsRequestSchema = z.strictObject({
  ...GENERATION_SHAPE,
  kind: BrandAssetKindSchema,
  title: text(1, 200),
  brandKitVersionId: IdSchema,
  projectId: IdSchema.optional(),
  campaignId: IdSchema.optional(),
  aspectRatio: BrandAspectRatioSchema,
  /** The first concept is never approved alone, so a first round has at least 3. */
  count: z.int().min(1).max(8).default(3),
  identityVersionIds: z.array(IdSchema).max(20).optional(),
  referenceAssetIds: z.array(IdSchema).max(10).optional(),
  languageCode: LanguageCodeSchema.optional(),
});
export type GenerateBrandAssetsRequest = z.infer<typeof GenerateBrandAssetsRequestSchema>;

/** Jobs are followed through the routes of the AI domain. Each finished one adds a DRAFT asset. */
export const BrandGenerationSchema = z.object({
  jobs: z.array(
    z.object({
      jobId: IdSchema,
      status: GenerationJobStatusSchema,
      estimateMicrosUsd: UsdMicrosSchema.nullable(),
    }),
  ),
});
export type BrandGeneration = z.infer<typeof BrandGenerationSchema>;

export const CreateBrandAssetVersionRequestSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('UPLOAD'),
    mediaAssetId: IdSchema,
    creationTool: text(1, 100),
    license: BrandLicenseSchema,
  }),
  /** New text on the title layer; the picture stays. Another language starts a localized asset with its own versions. */
  z.strictObject({
    source: z.literal('RETYPESET'),
    titleText: text(1, 200),
    languageCode: LanguageCodeSchema.optional(),
  }),
  z.strictObject({ source: z.literal('REGENERATE'), ...GENERATION_SHAPE }),
]);
export type CreateBrandAssetVersionRequest = z.infer<typeof CreateBrandAssetVersionRequestSchema>;

/** UPLOAD answers CREATED; the other two run as a job. */
export const BrandAssetVersionResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('CREATED'), asset: BrandAssetSchema }),
  z.object({ status: z.literal('QUEUED'), jobId: IdSchema, jobKind: z.enum(['GENERATION', 'RENDER']) }),
]);
export type BrandAssetVersionResult = z.infer<typeof BrandAssetVersionResultSchema>;

export const DecideBrandAssetRequestSchema = z
  .strictObject({
    decision: z.enum(['SHORTLISTED', ...GateDecisionSchema.options]),
    comment: text(1, 4000).optional(),
  })
  .refine(commentUnlessApproved, COMMENT_REQUIRED);
export type DecideBrandAssetRequest = z.infer<typeof DecideBrandAssetRequestSchema>;

export const WithdrawBrandAssetRequestSchema = z.strictObject({ reason: text(10, 1000) });
export type WithdrawBrandAssetRequest = z.infer<typeof WithdrawBrandAssetRequestSchema>;

/** Scheduled posts that use the asset go back to a draft. Live posts stay up until a person removes them. */
export const BrandAssetWithdrawalSchema = z.object({ asset: BrandAssetSchema, livePosts: z.array(postUse) });
export type BrandAssetWithdrawal = z.infer<typeof BrandAssetWithdrawalSchema>;

// ---- exports -----------------------------------------------------------------------------------

/** SOURCE = the editable master. A format that the master cannot produce gives VALIDATION_FAILED. */
export const BrandExportFormatSchema = z.enum(['SVG', 'PDF', 'PNG', 'PNG_TRANSPARENT', 'MP4', 'SOURCE']);

export const ExportBrandAssetsRequestSchema = z.strictObject({
  formats: z.array(BrandExportFormatSchema).min(1).max(BrandExportFormatSchema.options.length),
  /** Pixel widths of raster files; the original size when left out. */
  widths: z.array(z.int().min(16).max(8192)).max(10).optional(),
});
export type ExportBrandAssetsRequest = z.infer<typeof ExportBrandAssetsRequestSchema>;

export const ExportBrandKitRequestSchema = ExportBrandAssetsRequestSchema.extend({
  /** Also renders the content of the version as a PDF brand book and stores it as `bookAssetId`. */
  includeBook: z.boolean(),
});
export type ExportBrandKitRequest = z.infer<typeof ExportBrandKitRequestSchema>;

export const BrandExportSchema = z.object({
  id: IdSchema,
  status: RenderJobStatusSchema,
  progressPct: z.int().min(0).max(100),
  errorMessage: z.string().nullable(),
  /** Short-lived links; empty until the export succeeded. */
  files: z.array(
    z.object({ fileName: z.string(), mimeType: z.string(), sizeBytes: z.int(), url: z.string() }),
  ),
  linksExpireAt: IsoDateTimeSchema.nullable(),
});
export type BrandExport = z.infer<typeof BrandExportSchema>;
