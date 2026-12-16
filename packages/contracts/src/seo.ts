/**
 * SEO metadata, index gate, redirects, editorial pages, sitemap data.
 * Schemas for routes/seo.routes.ts. Name prefixes: Seo*, Editorial*. Conventions: README.md.
 *
 * Screens: V30-V34 public pages, A42 SEO dashboard. Every public page is `noindex` until it passes the index gate: the
 * content is published, a person reviewed exactly this text in this language, the page is not thin and the series is not
 * 18+ (UR-10). Nobody can override the gate toward `index`.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  Sha256HexSchema,
  pageOf,
  text,
} from './common';
import {
  EditorialPageKindSchema,
  EditorialPageStatusSchema,
  GateDecisionSchema,
  RunStatusSchema,
  SearchEngineSchema,
  SeoEntityTypeSchema,
  TranslationReviewStateSchema,
} from './generated/enums';

const person = z.object({ id: IdSchema, displayName: z.string() });
const count = z.int().min(0);

// ---- fields ------------------------------------------------------------------------------------

/** Public slug. Unlike `SlugSchema` it allows localized letters. For a series the server keeps the `-shortId` ending. */
export const SeoSlugSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[^\s/?#%&"'<>\\]+$/)
  .refine((value) => value === value.toLowerCase(), { error: 'Use lower-case letters' });

/** Entity id; language code for LANGUAGE; route key such as `home` or `trending` for STATIC_PAGE. */
export const SeoEntityKeySchema = z.string().min(1).max(64);

// ---- public pages ------------------------------------------------------------------------------

/** Everything the `<head>` and the structured data of a public page need. Paths are relative to the web origin. */
export const SeoPublicPageSchema = z.object({
  entityType: SeoEntityTypeSchema,
  entityKey: z.string(),
  /** Language of the URL. */
  locale: LanguageCodeSchema,
  /** Language of the text; differs from `locale` when nobody translated it yet. Goes into the `lang` attribute. */
  textLanguage: LanguageCodeSchema,
  isMachineTranslated: z.boolean(),
  title: z.string(),
  description: z.string().nullable(),
  keywords: z.array(z.string()),
  /** Human-written copy of genre, collection, language and static pages. */
  introText: z.string().nullable(),
  canonicalPath: InternalPathSchema,
  /** `false` is served as `noindex,follow`. */
  isIndexable: z.boolean(),
  /** Only indexable versions, this page included. Empty when the page itself is not indexable. */
  alternates: z.array(z.object({ hreflang: z.string(), path: InternalPathSchema })),
  openGraph: z.object({
    type: z.enum(['WEBSITE', 'ARTICLE', 'VIDEO']),
    imageUrl: z.string().nullable(),
    imageWidth: z.int().nullable(),
    imageHeight: z.int().nullable(),
    imageAlt: z.string().nullable(),
  }),
  breadcrumbs: z.array(z.object({ name: z.string(), path: InternalPathSchema })),
  /** Input of `VideoObject`: the trailer of a series, or a free episode. Null for locked and premium episodes. */
  video: z
    .object({
      name: z.string(),
      description: z.string().nullable(),
      thumbnailUrl: z.string(),
      uploadDate: IsoDateTimeSchema,
      durationSeconds: z.number().min(0),
      /** Only for public files. Episode media needs a token, so episodes have none. */
      contentUrl: z.string().nullable(),
    })
    .nullable(),
  lastModifiedAt: IsoDateTimeSchema,
});
export type SeoPublicPage = z.infer<typeof SeoPublicPageSchema>;

/** What the web server does with a public path: 200, 308, 404 or 410. */
export const SeoResolutionSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('FOUND'),
    entityType: SeoEntityTypeSchema,
    entityKey: z.string(),
    locale: LanguageCodeSchema,
    canonicalPath: InternalPathSchema,
  }),
  z.object({ status: z.literal('REDIRECT'), location: InternalPathSchema }),
  z.object({ status: z.literal('NOT_FOUND') }),
  z.object({ status: z.literal('GONE') }),
]);
export type SeoResolution = z.infer<typeof SeoResolutionSchema>;

// ---- sitemaps ----------------------------------------------------------------------------------

export const SeoSitemapNameSchema = z.enum([
  'series',
  'episodes',
  'genres',
  'collections',
  'languages',
  'pages',
]);
export type SeoSitemapName = z.infer<typeof SeoSitemapNameSchema>;

/** URLs per sitemap file. Every entry also lists its languages, so files stay well below the 50,000 URL limit. */
export const SEO_SITEMAP_PAGE_SIZE = 5000;

export const SeoSitemapIndexSchema = z.object({
  sitemaps: z.array(
    z.object({ name: SeoSitemapNameSchema, pageCount: count, lastModifiedAt: IsoDateTimeSchema.nullable() }),
  ),
});
export type SeoSitemapIndex = z.infer<typeof SeoSitemapIndexSchema>;

export const SeoSitemapPageSchema = z.object({
  urls: z.array(
    z.object({
      path: InternalPathSchema,
      lastModifiedAt: IsoDateTimeSchema,
      alternates: z.array(z.object({ hreflang: z.string(), path: InternalPathSchema })),
    }),
  ),
});
export type SeoSitemapPage = z.infer<typeof SeoSitemapPageSchema>;

export const SeoSitemapStatusSchema = z.object({
  sitemaps: z.array(
    z.object({
      name: SeoSitemapNameSchema,
      urlCount: count,
      pageCount: count,
      path: InternalPathSchema,
      builtAt: IsoDateTimeSchema.nullable(),
    }),
  ),
  lastRun: z
    .object({
      status: RunStatusSchema,
      startedAt: IsoDateTimeSchema,
      finishedAt: IsoDateTimeSchema.nullable(),
      errorMessage: z.string().nullable(),
    })
    .nullable(),
});
export type SeoSitemapStatus = z.infer<typeof SeoSitemapStatusSchema>;

// ---- editorial pages ---------------------------------------------------------------------------

/** Structured text of an editorial page. Never HTML: the interface renders each block. */
export const EditorialBlocksSchema = z
  .array(
    z.discriminatedUnion('type', [
      z.strictObject({
        type: z.literal('HEADING'),
        level: z.union([z.literal(2), z.literal(3)]),
        text: text(1, 200),
      }),
      z.strictObject({ type: z.literal('PARAGRAPH'), text: text(1, 5000) }),
      z.strictObject({
        type: z.literal('LIST'),
        isOrdered: z.boolean(),
        items: z.array(text(1, 1000)).min(1).max(50),
      }),
      z.strictObject({
        type: z.literal('QUOTE'),
        text: text(1, 1000),
        attribution: text(1, 200).optional(),
      }),
      z.strictObject({
        type: z.literal('IMAGE'),
        assetId: IdSchema,
        altText: text(1, 500),
        caption: text(1, 500).optional(),
      }),
      /** Series card with the editor's reason to watch. */
      z.strictObject({ type: z.literal('SERIES'), seriesId: IdSchema, note: text(1, 500).optional() }),
      z.strictObject({ type: z.literal('LINK'), label: text(1, 100), path: InternalPathSchema }),
    ]),
  )
  .max(200);
export type EditorialBlocks = z.infer<typeof EditorialBlocksSchema>;

export const EditorialPublicPageSchema = z.object({
  id: IdSchema,
  kind: EditorialPageKindSchema,
  slug: z.string(),
  languageCode: LanguageCodeSchema,
  title: z.string(),
  heroUrl: z.string().nullable(),
  blocks: EditorialBlocksSchema,
  /** Links of the IMAGE blocks by asset id. */
  images: z.record(z.string(), z.object({ url: z.string(), width: z.int(), height: z.int() })),
  isMachineTranslated: z.boolean(),
  publishedAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type EditorialPublicPage = z.infer<typeof EditorialPublicPageSchema>;

export const EditorialTeaserSchema = EditorialPublicPageSchema.pick({
  id: true,
  kind: true,
  slug: true,
  languageCode: true,
  title: true,
  heroUrl: true,
  publishedAt: true,
});
export type EditorialTeaser = z.infer<typeof EditorialTeaserSchema>;
export const EditorialTeaserPageSchema = pageOf(EditorialTeaserSchema);

export const EditorialTranslationSchema = z.object({
  languageCode: LanguageCodeSchema,
  title: z.string(),
  body: EditorialBlocksSchema,
  isMachineTranslated: z.boolean(),
  reviewState: TranslationReviewStateSchema,
  /** Page that holds the slug, the metadata and the review of this text. */
  seoPageId: IdSchema,
  slug: z.string(),
  updatedAt: IsoDateTimeSchema,
});
export type EditorialTranslation = z.infer<typeof EditorialTranslationSchema>;

export const EditorialSummarySchema = z.object({
  id: IdSchema,
  kind: EditorialPageKindSchema,
  status: EditorialPageStatusSchema,
  /** Title in the language of the signed-in person, else in the first language. */
  title: z.string(),
  translations: z.array(
    z.object({ languageCode: LanguageCodeSchema, reviewState: TranslationReviewStateSchema }),
  ),
  publishedAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type EditorialSummary = z.infer<typeof EditorialSummarySchema>;
export const EditorialSummaryPageSchema = pageOf(EditorialSummarySchema);

export const EditorialDetailSchema = z.object({
  id: IdSchema,
  kind: EditorialPageKindSchema,
  status: EditorialPageStatusSchema,
  heroAssetId: IdSchema.nullable(),
  translations: z.array(EditorialTranslationSchema),
  createdBy: person.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type EditorialDetail = z.infer<typeof EditorialDetailSchema>;

export const UpsertEditorialTranslationRequestSchema = z.strictObject({
  title: text(1, 200),
  body: EditorialBlocksSchema,
  slug: SeoSlugSchema,
  isMachineTranslated: z.boolean(),
});
export type UpsertEditorialTranslationRequest = z.infer<typeof UpsertEditorialTranslationRequestSchema>;

export const CreateEditorialPageRequestSchema = z.strictObject({
  kind: EditorialPageKindSchema,
  heroAssetId: IdSchema.optional(),
  languageCode: LanguageCodeSchema,
  translation: UpsertEditorialTranslationRequestSchema,
});
export type CreateEditorialPageRequest = z.infer<typeof CreateEditorialPageRequestSchema>;

/** `null` clears the hero image. */
export const UpdateEditorialPageRequestSchema = z.strictObject({
  kind: EditorialPageKindSchema.optional(),
  heroAssetId: IdSchema.nullable().optional(),
});
export type UpdateEditorialPageRequest = z.infer<typeof UpdateEditorialPageRequestSchema>;

// ---- page administration and index gate ---------------------------------------------------------

/** Rules of the index gate that a page fails. Empty = the page is indexable. */
export const SeoIndexBlockerSchema = z.enum([
  'NOT_PUBLISHED',
  'NOT_REVIEWED',
  'TEXT_CHANGED', // edited after the review
  'THIN_CONTENT', // no own text, or fewer series than `seo.min_items_per_listing`
  'ADULT_RATING',
  'LOCKED_EPISODE', // only free episodes are indexed (N-D7)
  'FORCED_NOINDEX',
]);
export type SeoIndexBlocker = z.infer<typeof SeoIndexBlockerSchema>;

export const SeoPageSummarySchema = z.object({
  id: IdSchema,
  entityType: SeoEntityTypeSchema,
  entityKey: z.string(),
  languageCode: LanguageCodeSchema,
  path: InternalPathSchema,
  metaTitle: z.string(),
  metaDescription: z.string().nullable(),
  isMachineTranslated: z.boolean(),
  reviewState: TranslationReviewStateSchema,
  /** Automatic translation score, advisory only. It never replaces the review. */
  qualityScore: z.int().min(0).max(100).nullable(),
  isIndexable: z.boolean(),
  indexBlockers: z.array(SeoIndexBlockerSchema),
  publishedAt: IsoDateTimeSchema.nullable(),
  contentChangedAt: IsoDateTimeSchema,
});
export type SeoPageSummary = z.infer<typeof SeoPageSummarySchema>;
export const SeoPageListSchema = pageOf(SeoPageSummarySchema);

export const SeoPageDetailSchema = SeoPageSummarySchema.extend({
  /** Null for episodes and static pages: their address has no text of its own. */
  slug: z.string().nullable(),
  keywords: z.array(z.string()),
  introText: z.string().nullable(),
  imageAssetId: IdSchema.nullable(),
  imageUrl: z.string().nullable(),
  canonicalPath: InternalPathSchema,
  qualityFindings: z.array(z.object({ rule: z.string(), detail: z.string() })),
  noindexReason: z.string().nullable(),
  /** Hash of everything the page shows in this language. Send it back with the review. */
  contentHash: Sha256HexSchema.nullable(),
  reviewedBy: person.nullable(),
  reviewedAt: IsoDateTimeSchema.nullable(),
  /** Text of the entity shown on this page, next to its original, for the translation gate. */
  entityText: z.array(z.object({ field: z.string(), source: z.string().nullable(), text: z.string() })),
  sourceLanguageCode: LanguageCodeSchema.nullable(),
  redirects: z.array(z.object({ oldSlug: z.string(), createdAt: IsoDateTimeSchema })),
  /** Last answer of Google's URL inspection. Null = never inspected or not connected. */
  inspection: z
    .object({
      isIndexed: z.boolean(),
      coverageState: z.string(),
      googleCanonical: z.string().nullable(),
      lastCrawledAt: IsoDateTimeSchema.nullable(),
      inspectedAt: IsoDateTimeSchema,
    })
    .nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type SeoPageDetail = z.infer<typeof SeoPageDetailSchema>;

/** Any change returns the page to review. A changed slug of a published page leaves a redirect. `null` clears a field. */
export const UpdateSeoPageRequestSchema = z.strictObject({
  slug: SeoSlugSchema.optional(),
  metaTitle: text(1, 120).optional(),
  metaDescription: text(1, 320).nullable().optional(),
  keywords: z.array(text(1, 80)).max(20).optional(),
  introText: text(1, 4000).nullable().optional(),
  imageAssetId: IdSchema.nullable().optional(),
});
export type UpdateSeoPageRequest = z.infer<typeof UpdateSeoPageRequestSchema>;

export const ReviewSeoPageRequestSchema = z
  .strictObject({
    decision: GateDecisionSchema.extract(['APPROVED', 'CHANGES_REQUESTED']),
    contentHash: Sha256HexSchema,
    comment: text(1, 1000).optional(),
  })
  .refine((value) => value.decision === 'APPROVED' || value.comment !== undefined, {
    error: 'Say what has to change',
    path: ['comment'],
  });
export type ReviewSeoPageRequest = z.infer<typeof ReviewSeoPageRequestSchema>;

/** `isForced: false` gives the decision back to the gate; it does not make the page indexable. */
export const SetSeoNoindexRequestSchema = z.discriminatedUnion('isForced', [
  z.strictObject({ isForced: z.literal(true), reason: text(1, 200) }),
  z.strictObject({ isForced: z.literal(false) }),
]);
export type SetSeoNoindexRequest = z.infer<typeof SetSeoNoindexRequestSchema>;

// ---- redirects ---------------------------------------------------------------------------------

/** A redirect points to a page, not to a path, so chains and loops cannot exist. */
export const SeoRedirectSchema = z.object({
  entityType: SeoEntityTypeSchema,
  languageCode: LanguageCodeSchema,
  oldSlug: z.string(),
  oldPath: InternalPathSchema,
  seoPageId: IdSchema,
  currentPath: InternalPathSchema,
  createdAt: IsoDateTimeSchema,
});
export type SeoRedirect = z.infer<typeof SeoRedirectSchema>;
export const SeoRedirectPageSchema = pageOf(SeoRedirectSchema);

/** Entity type and language are those of the target page. */
export const CreateSeoRedirectRequestSchema = z.strictObject({ oldSlug: SeoSlugSchema, seoPageId: IdSchema });
export type CreateSeoRedirectRequest = z.infer<typeof CreateSeoRedirectRequestSchema>;

export const SeoRedirectParamsSchema = z.object({
  entityType: SeoEntityTypeSchema,
  languageCode: LanguageCodeSchema,
  oldSlug: SeoSlugSchema,
});

// ---- performance -------------------------------------------------------------------------------

/**
 * Imported values come from the search engines and are null without a connection. Measured values come from DASTOVIA's own
 * events and are always there. The two groups are never added up.
 */
const IMPORTED_SHAPE = {
  clicks: count.nullable(),
  impressions: count.nullable(),
  /** 0..1, computed from clicks and impressions. */
  ctr: z.number().min(0).max(1).nullable(),
  averageRank: z.number().min(0).nullable(),
} as const;
const MEASURED_SHAPE = {
  organicVisits: count,
  organicRegistrations: count,
  organicWatchSeconds: count,
} as const;

export const SeoConnectionSchema = z.object({
  service: z.enum(['GOOGLE_SEARCH_CONSOLE', 'BING_WEBMASTER_TOOLS', 'GOOGLE_ANALYTICS_4']),
  /** Connected in A32 Integrations. */
  status: z.enum(['CONNECTED', 'AWAITING_CONFIGURATION', 'ERROR']),
  lastImportAt: IsoDateTimeSchema.nullable(),
  /** Last day with data. */
  dataUntil: IsoDateSchema.nullable(),
  lastError: z.string().nullable(),
});
export type SeoConnection = z.infer<typeof SeoConnectionSchema>;

export const SeoOverviewSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  imported: z.object(IMPORTED_SHAPE),
  measured: z.object(MEASURED_SHAPE),
  /** Search engines revise the latest days: those are `isPreliminary`. */
  series: z.array(
    z.object({ date: IsoDateSchema, isPreliminary: z.boolean(), ...IMPORTED_SHAPE, ...MEASURED_SHAPE }),
  ),
  pages: z.object({
    total: count,
    indexable: count,
    awaitingReview: count,
    blockedBy: z.array(z.object({ blocker: SeoIndexBlockerSchema, count })),
    /** Counted from inspected URLs, so "indexed" is a part of "inspected" and never a total. */
    inspected: count,
    indexed: count,
    lastInspectedAt: IsoDateTimeSchema.nullable(),
  }),
  connections: z.array(SeoConnectionSchema),
});
export type SeoOverview = z.infer<typeof SeoOverviewSchema>;

export const SeoPerformanceGroupSchema = z.enum(['PAGE', 'QUERY', 'COUNTRY', 'LANGUAGE', 'DEVICE']);

export const SeoPerformanceRowSchema = z.object({
  /** Path, query, country code, language code or device. Null = not reported by the source. */
  key: z.string().nullable(),
  seoPageId: IdSchema.nullable(),
  ...IMPORTED_SHAPE,
  /** Landing-page conversion. Null for QUERY: search engines do not say which visit used which query. */
  measured: z.object(MEASURED_SHAPE).nullable(),
});
export type SeoPerformanceRow = z.infer<typeof SeoPerformanceRowSchema>;
export const SeoPerformancePageSchema = pageOf(SeoPerformanceRowSchema);

export const SEO_PERFORMANCE_FILTER_SHAPE = {
  source: SearchEngineSchema.optional(),
  countryCode: CountryCodeSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
} as const;
