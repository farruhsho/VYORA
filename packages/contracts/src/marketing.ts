/**
 * Campaigns, posts, calendar, social accounts, short links and /go redirects, attribution, experiments, spend.
 * Schemas for routes/marketing.routes.ts. Name prefixes: Marketing*, Campaign*, Social*, Experiment*. Conventions: README.md.
 *
 * Screens: S28 campaign builder, A36-A39 and A41 marketing. The logos, posters and clips themselves are brand assets
 * (branding.ts); every `assetId` here is the id of a brand asset. Figures of a platform are always labelled as imported
 * and never added to what DASTOVIA measured itself.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  CurrencyCodeSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  Sha256HexSchema,
  TimeZoneSchema,
  UrlSchema,
  UsdMicrosSchema,
  pageOf,
  text,
} from './common';
import {
  AttributionChannelSchema,
  AttributionModelSchema,
  ExpenseCategorySchema,
  ExpenseSourceSchema,
  ExperimentFactorSchema,
  ExperimentStatusSchema,
  GateDecisionSchema,
  MarketingCampaignStatusSchema,
  MarketingPostFormatSchema,
  MarketingPostStatusSchema,
  MetricBasisSchema,
  SocialAccountStatusSchema,
  SocialPlatformSchema,
  StageRunStateSchema,
} from './generated/enums';

const person = z.object({ id: IdSchema, displayName: z.string() });
const named = z.object({ id: IdSchema, name: z.string() });
const count = z.int().min(0);
const ratio = z.number().min(0).max(1);
const reason = text(10, 1000);
const prose = text(1, 4000).optional();
/** The cost the person saw and confirmed; 0 for self-hosted models. Nothing starts when it would cost more. */
const confirmedCostMicrosUsd = UsdMicrosSchema.min(0);

const COMMENT_REQUIRED = { error: 'Say what has to change', path: ['comment'] };
const hasComment = (value: { decision: string; comment?: string | undefined }) =>
  value.decision === 'APPROVED' || value.comment !== undefined;

// ---- campaign pipeline (brief 5, steps 1-13) ---------------------------------------------------

/** Who does the work: the twelve roles of the marketing agency. */
export const CampaignAgentRoleSchema = z.enum([
  'BRAND_STRATEGIST',
  'CREATIVE_DIRECTOR',
  'GRAPHIC_DESIGNER',
  'MOTION_DESIGNER',
  'TRAILER_EDITOR',
  'COPYWRITER',
  'SEO_SPECIALIST',
  'SMM_MANAGER',
  'ADVERTISING_STRATEGIST', // `CampaignStrategy.advertising`
  'GROWTH_ANALYST',
  'COMMUNITY_MANAGER', // `CampaignStrategy.community`
  'MARKETING_QA', // the QA report
]);
export type CampaignAgentRole = z.infer<typeof CampaignAgentRoleSchema>;

export const CAMPAIGN_STEPS = [
  { step: 1, key: 'ANALYSIS', role: 'BRAND_STRATEGIST' },
  { step: 2, key: 'CONCEPT', role: 'CREATIVE_DIRECTOR' },
  { step: 3, key: 'LOGO_AND_POSTERS', role: 'GRAPHIC_DESIGNER' },
  { step: 4, key: 'TRAILERS', role: 'TRAILER_EDITOR' },
  { step: 5, key: 'VERTICAL_CLIPS', role: 'TRAILER_EDITOR' },
  { step: 6, key: 'CHARACTER_INTRODUCTIONS', role: 'MOTION_DESIGNER' },
  { step: 7, key: 'BEHIND_THE_SCENES', role: 'SMM_MANAGER' },
  { step: 8, key: 'CAPTIONS', role: 'COPYWRITER' },
  { step: 9, key: 'HASHTAGS_AND_SEO', role: 'SEO_SPECIALIST' },
  { step: 10, key: 'CALENDAR', role: 'SMM_MANAGER' },
  { step: 11, key: 'PACKAGES', role: 'SMM_MANAGER' },
  { step: 12, key: 'RESULTS', role: 'GROWTH_ANALYST' },
  { step: 13, key: 'LEARNINGS', role: 'GROWTH_ANALYST' },
] as const satisfies readonly { step: number; key: string; role: CampaignAgentRole }[];
export const CampaignStepNumberSchema = z.int().min(1).max(CAMPAIGN_STEPS.length);

/** The 17 results that make a campaign complete (brief 5, final marketing acceptance test). */
export const CampaignDeliverableKeySchema = z.enum([
  'FILM',
  'FILM_LOGO',
  'MAIN_POSTER',
  'ALTERNATIVE_POSTERS',
  'CHARACTER_POSTERS',
  'TRAILER',
  'PROMO_VIDEOS',
  'INSTAGRAM_PACKAGE',
  'YOUTUBE_PACKAGE',
  'TIKTOK_PACKAGE',
  'CAPTIONS',
  'HASHTAGS',
  'SEO_METADATA',
  'PUBLISHING_CALENDAR',
  'CAMPAIGN_STRATEGY',
  'BRAND_ASSETS',
  'PERFORMANCE_DASHBOARD',
]);
export type CampaignDeliverableKey = z.infer<typeof CampaignDeliverableKeySchema>;

export const CampaignKeySchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+([-_][a-z0-9]+)*$/);

/** Campaign document (`marketing_campaigns.strategy`). Every part is optional, so the steps can fill it one by one. */
export const CampaignStrategySchema = z.strictObject({
  analysis: prose,
  concept: prose,
  positioning: prose,
  toneOfVoice: text(1, 1000).optional(),
  /** What counts as success, for example 500 attributed registrations. */
  target: z.strictObject({ metric: text(1, 64), value: z.int().min(1) }).optional(),
  audiences: z
    .array(
      z.strictObject({
        name: text(1, 100),
        description: text(1, 1000),
        countryCodes: z.array(CountryCodeSchema).max(250).optional(),
        languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
      }),
    )
    .max(10)
    .optional(),
  pillars: z
    .array(z.strictObject({ key: text(1, 64), title: text(1, 100), description: text(1, 1000) }))
    .max(10)
    .optional(),
  channels: z
    .array(
      z.strictObject({
        platform: SocialPlatformSchema,
        role: text(1, 500),
        formats: z.array(MarketingPostFormatSchema).max(MarketingPostFormatSchema.options.length),
        postsPerWeek: z.int().min(0).max(100),
      }),
    )
    .max(20)
    .optional(),
  community: prose,
  /** A proposal only. DASTOVIA never buys advertising (UR-13). */
  advertising: z
    .strictObject({
      rationale: text(1, 4000),
      proposedBudgetMicrosUsd: UsdMicrosSchema.min(0),
      split: z
        .array(z.strictObject({ platform: SocialPlatformSchema, sharePct: z.int().min(0).max(100) }))
        .max(10),
    })
    .optional(),
});
export type CampaignStrategy = z.infer<typeof CampaignStrategySchema>;

/** Findings of Marketing QA. A blocking one refuses the submission. */
export const MarketingQaIssueSchema = z.object({
  code: z.enum([
    'SPELLING',
    'ASPECT_RATIO',
    'SAFE_ZONE', // text under the interface of the platform
    'BRAND_MISMATCH',
    'MUSIC_RIGHTS', // the licence does not cover advertising; `detail` names the track
    'TERRITORY_RIGHTS',
    'SAME_EDIT_REUSED', // make a cut for the platform
    'UNSUPPORTED_CLAIM',
    'SPOILER',
    'UNKNOWN_FACE', // a person without a locked identity version (UR-05)
    'MISSING_ALT_TEXT',
    'PLATFORM_LIMIT',
    'ASSET_NOT_APPROVED',
  ]),
  severity: z.enum(['BLOCKING', 'WARNING']),
  subject: z.object({ type: z.enum(['CAMPAIGN', 'ASSET', 'POST_VARIANT']), id: IdSchema }),
  detail: z.string(),
});
export type MarketingQaIssue = z.infer<typeof MarketingQaIssueSchema>;

export const CampaignStepSchema = z.object({
  step: CampaignStepNumberSchema,
  state: StageRunStateSchema,
  attempt: count,
  /** Results are ready and a person has to choose before the next step runs. */
  needsDecision: z.boolean(),
  /** The provider has no key yet. The results can be uploaded by hand instead. */
  isAwaitingConfiguration: z.boolean(),
  /** Cost of running the step now. Null when the price is unknown. */
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  skipReason: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  assetIds: z.array(IdSchema),
  postIds: z.array(IdSchema),
  startedAt: IsoDateTimeSchema.nullable(),
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type CampaignStep = z.infer<typeof CampaignStepSchema>;

export const CampaignLearningsSchema = z.strictObject({
  /** What the data supports, what it does not, and what to do next time. */
  supported: z.array(text(1, 1000)).max(30),
  notSupported: z.array(text(1, 1000)).max(30),
  proposals: z
    .array(
      z.strictObject({
        text: text(1, 1000),
        /** Offered to step 2 of later campaigns. */
        isTemplate: z.boolean(),
      }),
    )
    .max(30),
});
export type CampaignLearnings = z.infer<typeof CampaignLearningsSchema>;

export const CampaignSummarySchema = z.object({
  id: IdSchema,
  key: CampaignKeySchema,
  name: z.string(),
  status: MarketingCampaignStatusSchema,
  /** Last decision sent the campaign back. */
  hasChangesRequested: z.boolean(),
  objective: z.string().nullable(),
  /** Null for campaigns of the company itself. */
  project: z.object({ id: IdSchema, title: z.string() }).nullable(),
  seriesId: IdSchema.nullable(),
  countryCodes: z.array(CountryCodeSchema),
  languageCodes: z.array(LanguageCodeSchema),
  startsAt: IsoDateTimeSchema.nullable(),
  endsAt: IsoDateTimeSchema.nullable(),
  currentStep: CampaignStepNumberSchema.nullable(),
  deliverablesReady: count,
  posts: z.object({
    total: count,
    awaitingApproval: count,
    scheduled: count,
    published: count,
    failed: count,
  }),
  nextPostAt: IsoDateTimeSchema.nullable(),
  registrations: count,
  spendMicrosUsd: UsdMicrosSchema,
  isTest: z.boolean(),
  updatedAt: IsoDateTimeSchema,
});
export type CampaignSummary = z.infer<typeof CampaignSummarySchema>;
export const CampaignPageSchema = pageOf(CampaignSummarySchema);

export const CampaignDetailSchema = CampaignSummarySchema.extend({
  strategy: CampaignStrategySchema,
  brandKitVersionId: IdSchema.nullable(),
  steps: z.array(CampaignStepSchema),
  deliverables: z.array(
    z.object({
      key: CampaignDeliverableKeySchema,
      state: z.enum(['MISSING', 'IN_PROGRESS', 'READY', 'APPROVED']),
      /** "3 of 3 alternative posters". */
      have: count,
      need: count,
    }),
  ),
  /** Null until the first run, and `isStale` after an edit. */
  qa: z
    .object({ ranAt: IsoDateTimeSchema, isStale: z.boolean(), issues: z.array(MarketingQaIssueSchema) })
    .nullable(),
  /** Hash of strategy, dates, countries, languages and brand kit. Send it back with the decision (UR-06). */
  contentHash: Sha256HexSchema.nullable(),
  lastDecision: z
    .object({
      decision: GateDecisionSchema,
      comment: z.string().nullable(),
      decidedBy: person,
      decidedAt: IsoDateTimeSchema,
    })
    .nullable(),
  approvedBy: person.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  /** 0 = nothing that costs money may run for this campaign. */
  spendLimitMicrosUsd: UsdMicrosSchema,
  spendApprovedBy: person.nullable(),
  spendApprovedAt: IsoDateTimeSchema.nullable(),
  learnings: CampaignLearningsSchema.nullable(),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type CampaignDetail = z.infer<typeof CampaignDetailSchema>;

const CAMPAIGN_SHAPE = {
  name: text(1, 200),
  objective: text(1, 200).optional(),
  seriesId: IdSchema.optional(),
  brandKitVersionId: IdSchema.optional(),
  strategy: CampaignStrategySchema.optional(),
  countryCodes: z.array(CountryCodeSchema).max(250).optional(),
  languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
  startsAt: IsoDateTimeSchema.optional(),
  endsAt: IsoDateTimeSchema.optional(),
} as const;

/** A draft also appears by itself when a film passes gate G5; its paid steps wait for a person. */
export const CreateCampaignRequestSchema = z.strictObject({
  ...CAMPAIGN_SHAPE,
  /** Becomes `utm_campaign`. Derived from the name when left out; cannot change later. */
  key: CampaignKeySchema.optional(),
  projectId: IdSchema.optional(),
  /** Campaign whose strategy is copied as a starting point. */
  copyFromCampaignId: IdSchema.optional(),
});
export type CreateCampaignRequest = z.infer<typeof CreateCampaignRequestSchema>;

/** `strategy` replaces the whole document. `null` clears a field. */
export const UpdateCampaignRequestSchema = z.strictObject({
  name: CAMPAIGN_SHAPE.name.optional(),
  objective: text(1, 200).nullable().optional(),
  seriesId: IdSchema.nullable().optional(),
  brandKitVersionId: IdSchema.optional(),
  strategy: CampaignStrategySchema.optional(),
  countryCodes: CAMPAIGN_SHAPE.countryCodes,
  languageCodes: CAMPAIGN_SHAPE.languageCodes,
  startsAt: IsoDateTimeSchema.nullable().optional(),
  endsAt: IsoDateTimeSchema.nullable().optional(),
});
export type UpdateCampaignRequest = z.infer<typeof UpdateCampaignRequestSchema>;

/** One step, again if it ran before. */
export const RunCampaignStepRequestSchema = z.strictObject({
  confirmedCostMicrosUsd,
  /** Only these results are made again; the others stay. */
  assetIds: z.array(IdSchema).min(1).max(50).optional(),
  /** Wish of the person, for example "less text, more faces". */
  note: text(1, 1000).optional(),
});
export type RunCampaignStepRequest = z.infer<typeof RunCampaignStepRequestSchema>;

/** Runs the open steps in order and stops at the first one that needs a decision. */
export const RunCampaignStepsRequestSchema = z.strictObject({
  confirmedCostMicrosUsd,
  untilStep: z.int().min(1).max(11).default(11),
});
export type RunCampaignStepsRequest = z.infer<typeof RunCampaignStepsRequestSchema>;

export const CampaignReasonRequestSchema = z.strictObject({ reason });
export type CampaignReasonRequest = z.infer<typeof CampaignReasonRequestSchema>;

/** Trim and order of approved scenes. Free: it renders on our own workers. */
export const CreateCampaignCutRequestSchema = z.strictObject({
  title: text(1, 200),
  platform: SocialPlatformSchema,
  format: MarketingPostFormatSchema.extract(['SHORT_VIDEO', 'LONG_VIDEO', 'STORY', 'AD']),
  aspectRatio: z.enum(['9:16', '16:9', '1:1', '2:3']),
  segments: z
    .array(
      z
        .strictObject({ sceneId: IdSchema, startMs: z.int().min(0), endMs: z.int().min(1) })
        .refine((value) => value.endMs > value.startMs, { error: 'The end is before the start' }),
    )
    .min(1)
    .max(60),
  /** Burned-in captions. */
  captionLanguageCode: LanguageCodeSchema.optional(),
  /** Clip this cut replaces; it becomes the next version. */
  replacesAssetId: IdSchema.optional(),
});
export type CreateCampaignCutRequest = z.infer<typeof CreateCampaignCutRequestSchema>;

/** The render is followed through the routes of the studio. It ends in a draft brand asset. */
export const CampaignCutSchema = z.object({ renderJobId: IdSchema, durationMs: z.int().min(1) });
export type CampaignCut = z.infer<typeof CampaignCutSchema>;

/** What the person saw when deciding. One changed post refuses the whole request with APPROVAL_VOID (UR-06). */
const postRevisions = z.array(z.strictObject({ variantId: IdSchema, contentHash: Sha256HexSchema })).max(200);

/** Decides the campaign together with the posts in review that were shown with it. */
export const DecideCampaignRequestSchema = z
  .strictObject({
    decision: GateDecisionSchema,
    contentHash: Sha256HexSchema,
    posts: postRevisions,
    comment: text(1, 4000).optional(),
  })
  .refine(hasComment, COMMENT_REQUIRED);
export type DecideCampaignRequest = z.infer<typeof DecideCampaignRequestSchema>;

export const SetCampaignSpendLimitRequestSchema = z.strictObject({
  limitMicrosUsd: UsdMicrosSchema.min(0),
  reason,
});
export type SetCampaignSpendLimitRequest = z.infer<typeof SetCampaignSpendLimitRequestSchema>;

// ---- posts -------------------------------------------------------------------------------------

/** Without `#`. Letters of every script. */
export const MarketingHashtagSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[\p{L}\p{M}\p{N}_]+$/u);

const media = z.object({
  assetId: IdSchema,
  title: z.string(),
  mimeType: z.string(),
  altText: z.string().nullable(),
  durationMs: z.int().nullable(),
  /** Short-lived link. */
  previewUrl: z.string().nullable(),
});

/** One post on one platform in one language. */
export const MarketingPostVariantSchema = z.object({
  id: IdSchema,
  postId: IdSchema,
  platform: SocialPlatformSchema,
  account: z.object({ id: IdSchema, handle: z.string() }).nullable(),
  format: MarketingPostFormatSchema,
  languageCode: LanguageCodeSchema,
  title: z.string().nullable(),
  caption: z.string().nullable(),
  hashtags: z.array(z.string()),
  /** In the order of the carousel. */
  media: z.array(media),
  cover: media.nullable(),
  link: z.object({ id: IdSchema, code: z.string(), destinationPath: InternalPathSchema }).nullable(),
  status: MarketingPostStatusSchema,
  /** Hash of media, caption, language, link and account. Moving the time does not change it (UR-06). */
  contentHash: Sha256HexSchema.nullable(),
  issues: z.array(MarketingQaIssueSchema),
  /** Goes out without an approval of its own (UR-07). */
  automationGrantId: IdSchema.nullable(),
  /** Planned time; binding only once the post is approved. */
  scheduledAt: IsoDateTimeSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  /** API = the account is connected and may publish. MANUAL = download the package and publish by hand. */
  publishMode: z.enum(['API', 'MANUAL']),
  isManualPublish: z.boolean(),
  externalPostId: z.string().nullable(),
  externalUrl: z.string().nullable(),
  /** NEEDS_CHECK: the platform did not answer, so look at the account before trying again. */
  problem: z.enum(['FAILED', 'MISSED_SLOT', 'NEEDS_CHECK', 'ACCOUNT_NOT_CONNECTED']).nullable(),
  lastError: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type MarketingPostVariant = z.infer<typeof MarketingPostVariantSchema>;

export const MarketingPostSchema = z.object({
  id: IdSchema,
  title: z.string(),
  campaign: named.nullable(),
  seriesId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  brief: z.string().nullable(),
  /** Key of a content pillar of the campaign. */
  pillar: z.string().nullable(),
  plannedFor: IsoDateSchema.nullable(),
  owner: person.nullable(),
  variants: z.array(MarketingPostVariantSchema),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type MarketingPost = z.infer<typeof MarketingPostSchema>;
export const MarketingPostPageSchema = pageOf(MarketingPostSchema);

export const CreateMarketingPostVariantRequestSchema = z.strictObject({
  platform: SocialPlatformSchema,
  socialAccountId: IdSchema.optional(),
  format: MarketingPostFormatSchema,
  languageCode: LanguageCodeSchema,
  title: text(1, 300).optional(),
  /** The server also checks the limits of the platform. */
  caption: text(1, 8000).optional(),
  hashtags: z.array(MarketingHashtagSchema).max(30).optional(),
  assetIds: z.array(IdSchema).max(35).optional(),
  coverAssetId: IdSchema.optional(),
  linkId: IdSchema.optional(),
});
export type CreateMarketingPostVariantRequest = z.infer<typeof CreateMarketingPostVariantRequestSchema>;

/** After an approval any change here sends the post back to review. `null` clears a field. */
export const UpdateMarketingPostVariantRequestSchema = z.strictObject({
  socialAccountId: IdSchema.nullable().optional(),
  format: MarketingPostFormatSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  title: text(1, 300).nullable().optional(),
  caption: text(1, 8000).nullable().optional(),
  hashtags: z.array(MarketingHashtagSchema).max(30).optional(),
  assetIds: z.array(IdSchema).max(35).optional(),
  coverAssetId: IdSchema.nullable().optional(),
  linkId: IdSchema.nullable().optional(),
});
export type UpdateMarketingPostVariantRequest = z.infer<typeof UpdateMarketingPostVariantRequestSchema>;

/** Without variants the post is an idea in the calendar. */
export const CreateMarketingPostRequestSchema = z.strictObject({
  title: text(1, 200),
  campaignId: IdSchema.optional(),
  seriesId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  brief: text(1, 4000).optional(),
  pillar: text(1, 64).optional(),
  plannedFor: IsoDateSchema.optional(),
  ownerId: IdSchema.optional(),
  variants: z.array(CreateMarketingPostVariantRequestSchema).max(50).optional(),
});
export type CreateMarketingPostRequest = z.infer<typeof CreateMarketingPostRequestSchema>;

export const UpdateMarketingPostRequestSchema = z.strictObject({
  title: text(1, 200).optional(),
  campaignId: IdSchema.nullable().optional(),
  seriesId: IdSchema.nullable().optional(),
  episodeId: IdSchema.nullable().optional(),
  brief: text(1, 4000).nullable().optional(),
  pillar: text(1, 64).nullable().optional(),
  plannedFor: IsoDateSchema.nullable().optional(),
  ownerId: IdSchema.nullable().optional(),
});
export type UpdateMarketingPostRequest = z.infer<typeof UpdateMarketingPostRequestSchema>;

export const SubmitMarketingPostsRequestSchema = z.strictObject({
  variantIds: z.array(IdSchema).min(1).max(200),
});
export type SubmitMarketingPostsRequest = z.infer<typeof SubmitMarketingPostsRequestSchema>;

export const DecideMarketingPostsRequestSchema = z
  .strictObject({
    decision: GateDecisionSchema,
    posts: postRevisions.min(1),
    comment: text(1, 4000).optional(),
  })
  .refine(hasComment, COMMENT_REQUIRED);
export type DecideMarketingPostsRequest = z.infer<typeof DecideMarketingPostsRequestSchema>;

export const MarketingPostVariantListSchema = z.object({ items: z.array(MarketingPostVariantSchema) });
export type MarketingPostVariantList = z.infer<typeof MarketingPostVariantListSchema>;

/** `hasCheckedAccount` is required after NEEDS_CHECK: the person looked and the post is not there. */
export const PublishMarketingPostRequestSchema = z.strictObject({
  hasCheckedAccount: z.boolean().default(false),
});
export type PublishMarketingPostRequest = z.infer<typeof PublishMarketingPostRequestSchema>;

export const MarkMarketingPostPublishedRequestSchema = z.strictObject({
  externalUrl: UrlSchema.max(1024),
  publishedAt: IsoDateTimeSchema,
});
export type MarkMarketingPostPublishedRequest = z.infer<typeof MarkMarketingPostPublishedRequestSchema>;

/** Everything a person needs to publish by hand. Works for every platform without a connection. */
export const MarketingPostPackageSchema = z.object({
  files: z.array(
    z.object({
      role: z.enum(['MEDIA', 'COVER']),
      fileName: z.string(),
      mimeType: z.string(),
      sizeBytes: z.int(),
      altText: z.string().nullable(),
      url: z.string(),
    }),
  ),
  title: z.string().nullable(),
  /** Caption with hashtags, ready to paste. */
  caption: z.string().nullable(),
  linkUrl: z.string().nullable(),
  /** Remind the person to switch on the platform's label for AI content. */
  needsAiLabel: z.boolean(),
  linksExpireAt: IsoDateTimeSchema,
});
export type MarketingPostPackage = z.infer<typeof MarketingPostPackageSchema>;

// ---- calendar ----------------------------------------------------------------------------------

export const MarketingCalendarSchema = z.object({
  entries: z.array(
    z.object({
      postId: IdSchema,
      /** Null for an idea without a platform yet. */
      variantId: IdSchema.nullable(),
      title: z.string(),
      campaign: named.nullable(),
      platform: SocialPlatformSchema.nullable(),
      socialAccountId: IdSchema.nullable(),
      format: MarketingPostFormatSchema.nullable(),
      languageCode: LanguageCodeSchema.nullable(),
      status: MarketingPostStatusSchema.nullable(),
      problem: MarketingPostVariantSchema.shape.problem,
      /** Day of an idea, or of a post without a time. */
      date: IsoDateSchema,
      at: IsoDateTimeSchema.nullable(),
    }),
  ),
  /** Lanes of the week view. */
  accounts: z.array(
    z.object({
      id: IdSchema,
      platform: SocialPlatformSchema,
      handle: z.string(),
      timeZone: TimeZoneSchema.nullable(),
    }),
  ),
});
export type MarketingCalendar = z.infer<typeof MarketingCalendarSchema>;

export const ProposeMarketingSlotsRequestSchema = z.strictObject({
  variantIds: z.array(IdSchema).min(1).max(200),
  from: IsoDateSchema,
  to: IsoDateSchema,
});
export type ProposeMarketingSlotsRequest = z.infer<typeof ProposeMarketingSlotsRequestSchema>;

export const MarketingSlotProposalSchema = z.object({
  slots: z.array(
    z.object({
      variantId: IdSchema,
      scheduledAt: IsoDateTimeSchema,
      /** EVEN_SPREAD = no data of our own yet. */
      basis: z.enum(['OWN_DATA', 'EVEN_SPREAD']),
      /** Posts the proposal learned from. */
      sampleSize: count,
    }),
  ),
});
export type MarketingSlotProposal = z.infer<typeof MarketingSlotProposalSchema>;

/**
 * Sets or clears the time of one or many posts; all or none. An approved post becomes SCHEDULED, for the others it is
 * the planned time. A time in the past gives VALIDATION_FAILED.
 */
export const SetMarketingSlotsRequestSchema = z.strictObject({
  slots: z
    .array(z.strictObject({ variantId: IdSchema, scheduledAt: IsoDateTimeSchema.nullable() }))
    .min(1)
    .max(200),
});
export type SetMarketingSlotsRequest = z.infer<typeof SetMarketingSlotsRequestSchema>;

// ---- social accounts ---------------------------------------------------------------------------

/** Permission to publish without an approval per post, limited in kind, number and time (UR-07). */
export const SocialAutomationGrantSchema = z.object({
  id: IdSchema,
  account: z.object({ id: IdSchema, platform: SocialPlatformSchema, handle: z.string() }).nullable(),
  campaign: named.nullable(),
  /** Empty = every format, or every language of the account. */
  formats: z.array(MarketingPostFormatSchema),
  languageCodes: z.array(LanguageCodeSchema),
  maxPostsPerDay: z.int().min(1).max(50),
  postsToday: count,
  reason: z.string(),
  grantedBy: person,
  startsAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
  revokedBy: person.nullable(),
});
export type SocialAutomationGrant = z.infer<typeof SocialAutomationGrantSchema>;
export const SocialAutomationGrantPageSchema = pageOf(SocialAutomationGrantSchema);

/** Without account it covers the accounts of the campaign, without campaign every post of the account. */
export const CreateSocialAutomationGrantRequestSchema = z
  .strictObject({
    socialAccountId: IdSchema.optional(),
    campaignId: IdSchema.optional(),
    formats: z.array(MarketingPostFormatSchema).max(MarketingPostFormatSchema.options.length),
    languageCodes: z.array(LanguageCodeSchema).max(50),
    maxPostsPerDay: z.int().min(1).max(50),
    startsAt: IsoDateTimeSchema.optional(),
    /** At most `marketing.automation.max_days` after the start. */
    expiresAt: IsoDateTimeSchema,
    reason,
  })
  .refine((value) => value.socialAccountId !== undefined || value.campaignId !== undefined, {
    error: 'Choose an account or a campaign',
    path: ['socialAccountId'],
  });
export type CreateSocialAutomationGrantRequest = z.infer<typeof CreateSocialAutomationGrantRequestSchema>;

/** Tokens are stored encrypted and never returned. */
export const SocialAccountSchema = z.object({
  id: IdSchema,
  platform: SocialPlatformSchema,
  handle: z.string(),
  displayName: z.string(),
  status: SocialAccountStatusSchema,
  purpose: z.string().nullable(),
  region: z.string().nullable(),
  languageCodes: z.array(LanguageCodeSchema),
  timeZone: TimeZoneSchema.nullable(),
  owner: person,
  managers: z.array(person),
  externalAccountId: z.string().nullable(),
  /** What the granted scopes allow. Empty without a connection. */
  capabilities: z.array(z.enum(['PUBLISH', 'INSIGHTS', 'COMMENTS'])),
  scopes: z.array(z.string()),
  /** False = the app of the platform has no keys yet; manual packages still work. */
  isPlatformConfigured: z.boolean(),
  /** Limits of the platform, for example "private posts only until TikTok audits the app". */
  restriction: z.string().nullable(),
  postingLimit: z
    .object({ perDay: count, leftToday: count, sourceUrl: z.string(), checkedOn: IsoDateSchema })
    .nullable(),
  activeAutomation: SocialAutomationGrantSchema.nullable(),
  tokenExpiresAt: IsoDateTimeSchema.nullable(),
  authorizedBy: person.nullable(),
  authorizedAt: IsoDateTimeSchema.nullable(),
  lastError: z.string().nullable(),
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type SocialAccount = z.infer<typeof SocialAccountSchema>;
export const SocialAccountPageSchema = pageOf(SocialAccountSchema);

/** Records an account that a person already opened on the platform. DASTOVIA signs up nowhere. */
export const CreateSocialAccountRequestSchema = z.strictObject({
  platform: SocialPlatformSchema,
  handle: text(1, 100),
  displayName: text(1, 120),
  purpose: text(1, 200).optional(),
  region: text(1, 64).optional(),
  languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
  timeZone: TimeZoneSchema.optional(),
  ownerId: IdSchema,
  managerIds: z.array(IdSchema).max(50).optional(),
});
export type CreateSocialAccountRequest = z.infer<typeof CreateSocialAccountRequestSchema>;

/** `isDisabled` pauses the account without removing the connection. `null` clears a field. */
export const UpdateSocialAccountRequestSchema = z.strictObject({
  displayName: text(1, 120).optional(),
  purpose: text(1, 200).nullable().optional(),
  region: text(1, 64).nullable().optional(),
  languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
  timeZone: TimeZoneSchema.nullable().optional(),
  ownerId: IdSchema.optional(),
  managerIds: z.array(IdSchema).max(50).optional(),
  isDisabled: z.boolean().optional(),
});
export type UpdateSocialAccountRequest = z.infer<typeof UpdateSocialAccountRequestSchema>;

/** BOT_TOKEN is for Telegram (https://core.telegram.org/bots/api). The token is write-only. */
export const ConnectSocialAccountRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('OAUTH') }),
  z.strictObject({ method: z.literal('BOT_TOKEN'), botToken: z.string().min(20).max(256) }),
]);
export type ConnectSocialAccountRequest = z.infer<typeof ConnectSocialAccountRequestSchema>;

export const SocialConnectResultSchema = z.discriminatedUnion('outcome', [
  /** Open the page of the platform in a new window. */
  z.object({ outcome: z.literal('REDIRECT'), authorizationUrl: z.string(), expiresAt: IsoDateTimeSchema }),
  z.object({ outcome: z.literal('CONNECTED'), account: SocialAccountSchema }),
]);
export type SocialConnectResult = z.infer<typeof SocialConnectResultSchema>;

/** Sent by the platform. `state` works once, for ten minutes, and only for the staff session that started it. */
export const SocialOAuthCallbackQuerySchema = z.looseObject({
  state: z.string().min(16).max(512),
  code: z.string().max(4096).optional(),
  error: z.string().max(200).optional(),
});
export type SocialOAuthCallbackQuery = z.infer<typeof SocialOAuthCallbackQuerySchema>;

// ---- tracked links and attribution --------------------------------------------------------------

export const MarketingLinkCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{4,32}$/);
const UtmSchema = text(1, 64);

/** The public address is `/go/{code}`. */
export const MarketingLinkSchema = z.object({
  id: IdSchema,
  code: MarketingLinkCodeSchema,
  campaign: named.nullable(),
  channel: AttributionChannelSchema,
  /** Always a DASTOVIA page (UR-14). */
  destinationPath: InternalPathSchema,
  utmSource: z.string(),
  utmMedium: z.string(),
  /** Key of the campaign. */
  utmCampaign: z.string().nullable(),
  utmContent: z.string().nullable(),
  utmTerm: z.string().nullable(),
  /** Without bots. */
  clicks: count,
  registrations: count,
  disabledAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MarketingLink = z.infer<typeof MarketingLinkSchema>;
export const MarketingLinkPageSchema = pageOf(MarketingLinkSchema);

export const CreateMarketingLinkRequestSchema = z.strictObject({
  /** Random when left out. */
  code: MarketingLinkCodeSchema.optional(),
  campaignId: IdSchema.optional(),
  channel: AttributionChannelSchema,
  destinationPath: InternalPathSchema.max(1024),
  utmSource: UtmSchema,
  utmMedium: UtmSchema,
  utmContent: text(1, 128).optional(),
  utmTerm: text(1, 128).optional(),
});
export type CreateMarketingLinkRequest = z.infer<typeof CreateMarketingLinkRequestSchema>;

/** A link keeps its target, so published posts and their numbers stay true. A disabled one leads to the home page. */
export const UpdateMarketingLinkRequestSchema = z.strictObject({ isDisabled: z.boolean() });
export type UpdateMarketingLinkRequest = z.infer<typeof UpdateMarketingLinkRequestSchema>;

export const MarketingLinkClicksSchema = z.object({
  series: z.array(z.object({ date: IsoDateSchema, clicks: count, registrations: count })),
  byCountry: z.array(z.object({ countryCode: CountryCodeSchema.nullable(), clicks: count })),
  byReferrer: z.array(z.object({ referrerHost: z.string().nullable(), clicks: count })),
  botClicks: count,
});
export type MarketingLinkClicks = z.infer<typeof MarketingLinkClicksSchema>;

/**
 * First page of a visit that did not come through `/go`: search, referral or a URL with its own UTM values. The server
 * derives the channel and marks bots. It ties the visit to the guest session or account only with consent; without it the
 * visit is counted alone (UR-08), and one of the team is not stored at all. Robots are no persons: their visits always stay
 * with their session. No cookie of its own: the guest session is already first-party.
 */
export const RecordMarketingLandingRequestSchema = z.strictObject({
  /**
   * Random id of this one visit, kept only in the memory of the page. The same visit sent again after a yes to statistics
   * takes the place of the one that was counted without a person, so it counts once.
   */
  visitId: IdSchema.optional(),
  landingPath: InternalPathSchema.max(1024),
  referrerHost: text(1, 255).optional(),
  utmSource: UtmSchema.optional(),
  utmMedium: UtmSchema.optional(),
  utmCampaign: UtmSchema.optional(),
});
export type RecordMarketingLandingRequest = z.infer<typeof RecordMarketingLandingRequestSchema>;

// ---- metrics -----------------------------------------------------------------------------------

/**
 * Numbers as the platform reports them, as running totals; null = it does not report this one. A "view" means something
 * else on every platform, so totals over several platforms carry a note.
 */
const PLATFORM_METRICS_SHAPE = {
  impressions: count.nullable(),
  reach: count.nullable(),
  views: count.nullable(),
  watchTimeSeconds: count.nullable(),
  averageWatchMs: count.nullable(),
  /** 0..1. */
  completionRate: ratio.nullable(),
  likes: count.nullable(),
  comments: count.nullable(),
  shares: count.nullable(),
  saves: count.nullable(),
  linkClicks: count.nullable(),
} as const;
/** Counted by DASTOVIA after a click on a tracked link. */
const ATTRIBUTED_METRICS_SHAPE = {
  visits: count,
  registrations: count,
  firstEpisodeViews: count,
  subscriptions: count,
  firstPurchases: count,
  /** Net revenue of the attributed accounts. */
  revenueMicrosUsd: UsdMicrosSchema,
} as const;

export const MarketingMetricSchema = z.object({
  key: z.enum([
    'IMPRESSIONS',
    'REACH',
    'VIEWS',
    'ENGAGEMENT',
    'WATCH_TIME',
    'AUDIENCE_RETENTION',
    'FOLLOWER_GROWTH',
    'CLICK_THROUGH_RATE',
    'WEBSITE_VISITS',
    'REGISTRATIONS',
    'FIRST_EPISODE_VIEWS',
    'EPISODE_COMPLETION',
    'SUBSCRIPTION_CONVERSION',
    'FIRST_COIN_CONVERSION',
    'SPEND',
    'COST_PER_ACQUISITION',
    'ATTRIBUTED_REVENUE',
  ]),
  /** IMPORTED from a platform, MEASURED by DASTOVIA, RECORDED by finance, or COMPUTED from the others. */
  provenance: z.enum(['IMPORTED', 'MEASURED', 'RECORDED', 'COMPUTED']),
  unit: z.enum(['COUNT', 'RATIO', 'SECONDS', 'MICROS_USD']),
  value: z.number().nullable(),
  previousValue: z.number().nullable(),
  /** Why there is no value. TOO_FEW hides ratios under 30 conversions. */
  missingReason: z.enum(['TOO_FEW', 'NOT_REPORTED', 'NOT_CONNECTED', 'NO_DATA']).nullable(),
  asOf: IsoDateTimeSchema.nullable(),
});
export type MarketingMetric = z.infer<typeof MarketingMetricSchema>;

export const MarketingOverviewSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  metrics: z.array(MarketingMetricSchema),
  funnel: z.array(
    z.object({
      stage: z.enum(['IMPRESSION', 'CLICK', 'VISIT', 'REGISTRATION', 'FIRST_EPISODE_VIEW', 'FIRST_PAYMENT']),
      value: count.nullable(),
    }),
  ),
  /** "62% of registrations have no campaign source" (UR-08). */
  attribution: z.object({ registrations: count, attributed: count }),
  awaitingApproval: z.object({ campaigns: count, posts: count }),
  problems: z.array(
    z.object({
      postId: IdSchema,
      variantId: IdSchema,
      title: z.string(),
      platform: SocialPlatformSchema,
      problem: MarketingPostVariantSchema.shape.problem.unwrap(),
      message: z.string().nullable(),
      scheduledAt: IsoDateTimeSchema.nullable(),
    }),
  ),
  imports: z.array(
    z.object({
      socialAccountId: IdSchema,
      platform: SocialPlatformSchema,
      handle: z.string(),
      lastImportAt: IsoDateTimeSchema.nullable(),
      lastError: z.string().nullable(),
    }),
  ),
});
export type MarketingOverview = z.infer<typeof MarketingOverviewSchema>;

export const MarketingCampaignResultSchema = z.object({
  campaign: named,
  status: MarketingCampaignStatusSchema,
  publishedPosts: count,
  impressions: count.nullable(),
  views: count.nullable(),
  ...ATTRIBUTED_METRICS_SHAPE,
  spendMicrosUsd: UsdMicrosSchema,
  /** Null under 30 registrations, or without recorded spend. */
  costPerRegistrationMicrosUsd: UsdMicrosSchema.nullable(),
});
export type MarketingCampaignResult = z.infer<typeof MarketingCampaignResultSchema>;
export const MarketingCampaignResultPageSchema = pageOf(MarketingCampaignResultSchema);

export const MarketingPostResultSchema = z.object({
  postId: IdSchema,
  variantId: IdSchema,
  title: z.string(),
  platform: SocialPlatformSchema,
  languageCode: LanguageCodeSchema,
  externalUrl: z.string().nullable(),
  publishedAt: IsoDateTimeSchema,
  /** Published less than 48 hours ago: too early to judge. */
  isTooEarly: z.boolean(),
  asOf: IsoDateSchema.nullable(),
  ...PLATFORM_METRICS_SHAPE,
  ...ATTRIBUTED_METRICS_SHAPE,
});
export type MarketingPostResult = z.infer<typeof MarketingPostResultSchema>;
export const MarketingPostResultPageSchema = pageOf(MarketingPostResultSchema);

export const MarketingAttributionGroupSchema = z.enum([
  'CHANNEL',
  'CAMPAIGN',
  'LINK',
  'COUNTRY',
  'LANDING_PATH',
]);

export const MarketingAttributionReportSchema = z.object({
  model: AttributionModelSchema,
  /** `marketing.attribution_window_days`. */
  windowDays: z.int(),
  rows: z.array(
    z.object({
      /** Channel, country code, path, or id of the campaign or link. Null = direct or unknown. */
      key: z.string().nullable(),
      label: z.string().nullable(),
      ...ATTRIBUTED_METRICS_SHAPE,
    }),
  ),
});
export type MarketingAttributionReport = z.infer<typeof MarketingAttributionReportSchema>;

/** Last reported state per day: totals of an account, or of one post. */
export const SocialMetricSeriesSchema = z.object({
  items: z.array(
    z.object({
      date: IsoDateSchema,
      /** Null for a post. */
      followers: count.nullable(),
      profileVisits: count.nullable(),
      ...PLATFORM_METRICS_SHAPE,
      importedAt: IsoDateTimeSchema,
    }),
  ),
});
export type SocialMetricSeries = z.infer<typeof SocialMetricSeriesSchema>;

const imported = count.optional();

/** Rows of an insights file, parsed by the client. A row replaces the numbers of the same account, post and day. */
export const ImportMarketingMetricsRequestSchema = z.strictObject({
  socialAccountId: IdSchema,
  rows: z
    .array(
      z.strictObject({
        date: IsoDateSchema,
        /** Leave out for totals of the account. */
        postVariantId: IdSchema.optional(),
        followers: imported,
        impressions: imported,
        reach: imported,
        views: imported,
        watchTimeSeconds: imported,
        averageWatchMs: imported,
        completionRate: ratio.optional(),
        likes: imported,
        comments: imported,
        shares: imported,
        saves: imported,
        linkClicks: imported,
        profileVisits: imported,
      }),
    )
    .min(1)
    .max(1000),
});
export type ImportMarketingMetricsRequest = z.infer<typeof ImportMarketingMetricsRequestSchema>;

export const MarketingImportResultSchema = z.object({ created: count, replaced: count });
export type MarketingImportResult = z.infer<typeof MarketingImportResultSchema>;

// ---- spend -------------------------------------------------------------------------------------

/** Recorded by finance from invoices and imports; DASTOVIA never buys advertising (UR-13). Records are append-only. */
export const MarketingSpendSchema = z.object({
  id: IdSchema,
  category: ExpenseCategorySchema,
  source: ExpenseSourceSchema,
  vendor: z.string(),
  description: z.string().nullable(),
  incurredOn: IsoDateSchema,
  periodStart: IsoDateSchema.nullable(),
  periodEnd: IsoDateSchema.nullable(),
  /** Negative on a reversal. */
  amountMinor: z.int(),
  currency: CurrencyCodeSchema,
  usdMicros: UsdMicrosSchema,
  basis: MetricBasisSchema,
  campaign: named.nullable(),
  channel: AttributionChannelSchema.nullable(),
  countryCode: CountryCodeSchema.nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  invoiceRef: z.string().nullable(),
  reversesId: IdSchema.nullable(),
  isReversed: z.boolean(),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type MarketingSpend = z.infer<typeof MarketingSpendSchema>;
export const MarketingSpendPageSchema = pageOf(MarketingSpendSchema);

export const MarketingSpendCategorySchema = ExpenseCategorySchema.extract([
  'MARKETING_ADS',
  'MARKETING_OTHER',
]);

export const RecordMarketingSpendRequestSchema = z.strictObject({
  source: ExpenseSourceSchema.extract(['MANUAL', 'INVOICE_IMPORT']),
  records: z
    .array(
      z.strictObject({
        category: MarketingSpendCategorySchema,
        vendor: text(1, 100),
        description: text(1, 500).optional(),
        incurredOn: IsoDateSchema,
        periodStart: IsoDateSchema.optional(),
        periodEnd: IsoDateSchema.optional(),
        /** The server converts it to USD with the rate of `incurredOn`. */
        amountMinor: z.int().min(1),
        currency: CurrencyCodeSchema,
        campaignId: IdSchema.optional(),
        channel: AttributionChannelSchema.optional(),
        countryCode: CountryCodeSchema.optional(),
        languageCode: LanguageCodeSchema.optional(),
        invoiceRef: text(1, 200).optional(),
      }),
    )
    .min(1)
    .max(500),
});
export type RecordMarketingSpendRequest = z.infer<typeof RecordMarketingSpendRequestSchema>;

export const MarketingSpendListSchema = z.object({ items: z.array(MarketingSpendSchema) });
export type MarketingSpendList = z.infer<typeof MarketingSpendListSchema>;

// ---- experiments (UR-09) -----------------------------------------------------------------------

export const ExperimentMetricSchema = z.enum([
  'CLICK_THROUGH_RATE',
  'EPISODE_START_RATE',
  'EPISODE_COMPLETION_RATE',
  'TRAILER_COMPLETION_RATE',
  'REGISTRATION_RATE',
  'ENGAGEMENT_RATE',
]);
export type ExperimentMetric = z.infer<typeof ExperimentMetricSchema>;

/**
 * CONTROLLED: viewers are assigned at random on DASTOVIA pages. OBSERVED: platform posts are compared, so other factors may
 * explain a difference. It follows from the arms: brand assets are controlled, posts are observed.
 */
export const ExperimentDesignSchema = z.enum(['CONTROLLED', 'OBSERVED']);
export type ExperimentDesign = z.infer<typeof ExperimentDesignSchema>;

export const ExperimentArmSchema = z.object({
  id: IdSchema,
  key: z.string(),
  isControl: z.boolean(),
  weight: z.int().min(1).max(100),
  brandAssetId: IdSchema.nullable(),
  postVariantId: IdSchema.nullable(),
  previewUrl: z.string().nullable(),
  isWinner: z.boolean(),
});
export type ExperimentArm = z.infer<typeof ExperimentArmSchema>;

export const ExperimentSummarySchema = z.object({
  id: IdSchema,
  key: z.string(),
  name: z.string(),
  factor: ExperimentFactorSchema,
  design: ExperimentDesignSchema,
  status: ExperimentStatusSchema,
  campaignId: IdSchema.nullable(),
  seriesId: IdSchema.nullable(),
  startedAt: IsoDateTimeSchema.nullable(),
  plannedEndAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema.nullable(),
  verdict: z.enum(['LOCKED', 'WINNER', 'NO_CLEAR_DIFFERENCE', 'STOPPED_EARLY', 'UNUSABLE']),
});
export type ExperimentSummary = z.infer<typeof ExperimentSummarySchema>;
export const ExperimentPageSchema = pageOf(ExperimentSummarySchema);

export const ExperimentDetailSchema = ExperimentSummarySchema.extend({
  hypothesis: z.string(),
  episodeId: IdSchema.nullable(),
  primaryMetric: ExperimentMetricSchema,
  guardrailMetric: ExperimentMetricSchema.nullable(),
  minExposuresPerArm: z.int().min(1),
  countryCodes: z.array(CountryCodeSchema),
  languageCodes: z.array(LanguageCodeSchema),
  arms: z.array(ExperimentArmSchema),
  /** Visible while the test runs; the verdict stays LOCKED until the planned sample and end date. */
  results: z.array(
    z.object({
      armId: IdSchema,
      metric: ExperimentMetricSchema,
      exposures: count,
      outcomes: count,
      rate: ratio.nullable(),
      /** 95% interval. */
      intervalLow: ratio.nullable(),
      intervalHigh: ratio.nullable(),
    }),
  ),
  /** The split differs from the plan more than chance explains, so the result cannot be used. */
  hasAssignmentImbalance: z.boolean(),
  computedAt: IsoDateTimeSchema.nullable(),
  conclusion: z.string().nullable(),
  createdBy: person.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ExperimentDetail = z.infer<typeof ExperimentDetailSchema>;

const arm = z.strictObject({
  key: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  isControl: z.boolean(),
  weight: z.int().min(1).max(100).default(1),
  brandAssetId: IdSchema.optional(),
  postVariantId: IdSchema.optional(),
});
const arms = z
  .array(arm)
  .min(2)
  .max(4)
  .refine((list) => list.filter((item) => item.isControl).length === 1, { error: 'Choose one control' })
  .refine((list) => new Set(list.map((item) => item.key)).size === list.length, { error: 'Keys must differ' })
  .refine(
    (list) =>
      list.every((item) => item.brandAssetId !== undefined && item.postVariantId === undefined) ||
      list.every((item) => item.postVariantId !== undefined && item.brandAssetId === undefined),
    { error: 'Compare either assets or posts' },
  );

const EXPERIMENT_SHAPE = {
  name: text(1, 200),
  hypothesis: text(1, 1000),
  factor: ExperimentFactorSchema,
  campaignId: IdSchema.optional(),
  /** Where the arms are shown. Required for a controlled test. */
  seriesId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  primaryMetric: ExperimentMetricSchema,
  guardrailMetric: ExperimentMetricSchema.optional(),
  minExposuresPerArm: z.int().min(100).max(10_000_000),
  plannedEndAt: IsoDateTimeSchema,
  countryCodes: z.array(CountryCodeSchema).max(250).optional(),
  languageCodes: z.array(LanguageCodeSchema).max(50).optional(),
  arms,
} as const;

export const CreateExperimentRequestSchema = z.strictObject(EXPERIMENT_SHAPE);
export type CreateExperimentRequest = z.infer<typeof CreateExperimentRequestSchema>;

/** Drafts only: after the start the plan is fixed (EXPERIMENT_LOCKED). */
export const UpdateExperimentRequestSchema = CreateExperimentRequestSchema.partial();
export type UpdateExperimentRequest = z.infer<typeof UpdateExperimentRequestSchema>;

/** `winnerArmId: null` records "no clear difference". A winner needs the verdict WINNER. */
export const ConcludeExperimentRequestSchema = z.strictObject({
  winnerArmId: IdSchema.nullable(),
  conclusion: text(1, 2000),
});
export type ConcludeExperimentRequest = z.infer<typeof ConcludeExperimentRequestSchema>;

/** Arms of the running tests for this viewer. Empty for minors, and for people who opted out of analytics. */
export const ExperimentAssignmentListSchema = z.object({
  items: z.array(
    z.object({
      experimentId: IdSchema,
      variantId: IdSchema,
      factor: ExperimentFactorSchema,
      seriesId: IdSchema,
      episodeId: IdSchema.nullable(),
      /** Picture or clip to show instead of the normal one. */
      mediaUrl: z.string(),
    }),
  ),
});
export type ExperimentAssignmentList = z.infer<typeof ExperimentAssignmentListSchema>;

/** Sent when an arm was really visible. The first exposure counts; arms of others are ignored. */
export const RecordExperimentExposuresRequestSchema = z.strictObject({
  exposures: z
    .array(z.strictObject({ experimentId: IdSchema, variantId: IdSchema }))
    .min(1)
    .max(50),
});
export type RecordExperimentExposuresRequest = z.infer<typeof RecordExperimentExposuresRequestSchema>;
