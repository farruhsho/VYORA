/**
 * Users, roles, approvals, catalog and monetization configuration, settings, flags, integrations, audit, exports.
 * Schemas for routes/admin.routes.ts. Name prefixes: Admin*. Conventions: README.md.
 *
 * Prices, plans, reward limits, payment and ad providers are owner-only (brief 6): see permissions.ts.
 *
 * Owned elsewhere: wallet, unlock and premium overrides, payments, refunds and subscribers (finance); cases, copyright
 * and rights records (moderation); dashboards (analytics); languages (localization); AI configuration (ai); uploads,
 * episode files, storage and CDN (media); notification campaigns (notifications); sessions and risk flags (security).
 *
 * `dryRun: true` validates a change and returns its effect without saving anything and without an audit record. The
 * client must always send the flag, so a preview and the real change are never confused (ADM-002).
 */
import { z } from 'zod';
import { EmailSchema, LegalVersionRefSchema, SessionSummarySchema } from './auth';
import {
  CoinPriceSchema,
  CoinsSchema,
  CountryCodeSchema,
  CurrencyCodeSchema,
  DATE_RANGE_SHAPE,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  MoneySchema,
  OVERRIDE_REASON_SHAPE,
  Sha256HexSchema,
  SlugSchema,
  TimeZoneSchema,
  UsdMicrosSchema,
  pageOf,
  pageQuery,
  queryBoolean,
  queryList,
  sortBy,
  text,
} from './common';
import {
  AccessOverrideSchema,
  ActorTypeSchema,
  AdFormatSchema,
  AdNetworkSchema,
  type AdRuleType,
  AdRuleTypeSchema,
  AdVerificationMethodSchema,
  type AdVerificationMethod,
  AdminReasonCodeSchema,
  AgeBandSchema,
  ApprovalActionSchema,
  ApprovalStatusSchema,
  AuditResultSchema,
  BillingStoreSchema,
  ClientPlatformSchema,
  CollectionKindSchema,
  ConsentPurposeSchema,
  ContentOriginSchema,
  ContentRatingSchema,
  ContentTypeSchema,
  DataRequestStatusSchema,
  DataRequestTypeSchema,
  EntitlementStateSchema,
  EpisodeKindSchema,
  EpisodeStatusSchema,
  ExportFormatSchema,
  ExportStatusSchema,
  GeoAvailabilityModeSchema,
  GuestSessionStatusSchema,
  IntegrationStatusSchema,
  LegalDocTypeSchema,
  ModerationPrioritySchema,
  OAuthProviderSchema,
  PaymentMethodKindSchema,
  PlanAdExperienceSchema,
  PlanContentAccessSchema,
  PlanPeriodSchema,
  PlanTierSchema,
  ProductTypeSchema,
  ProductionGateSchema,
  PromotionStatusSchema,
  PromotionTypeSchema,
  QcResultSchema,
  ReferralStatusSchema,
  ReportFrequencySchema,
  RewardSourceSchema,
  RewardStatusSchema,
  RightsChecklistStatusSchema,
  SeriesAccessTierSchema,
  SeriesCompletionSchema,
  SeriesStatusSchema,
  SessionRevokeReasonSchema,
  SupportTicketCategorySchema,
  SupportTicketStatusSchema,
  TaskRecurrenceSchema,
  TranslationReviewStateSchema,
  UnlockDurationModeSchema,
  UnlockScopeSchema,
  UserStatusSchema,
  VideoAssetStatusSchema,
  WalletStatusSchema,
} from './generated/enums';
import { MediaEpisodeSchema } from './media';
import { PERMISSION_KEYS, PermissionKeySchema, type PermissionName } from './permissions';
import {
  FeatureFlagKeySchema,
  RankingWeightsSchema,
  SETTING_KEYS,
  type SettingKey,
  SettingKeySchema,
  settingSpec,
} from './settings';

// ---- shared by the staff domains ---------------------------------------------------------------

/** A staff member next to an action. */
export const AdminStaffRefSchema = z.object({ id: IdSchema, displayName: z.string() });
export type AdminStaffRef = z.infer<typeof AdminStaffRefSchema>;

/** The person behind a row. No contact data: the profile shows more, depending on the permissions of the caller. */
export const AdminUserRefSchema = z.object({
  id: IdSchema,
  displayName: z.string(),
  isTestAccount: z.boolean(),
});
export type AdminUserRef = z.infer<typeof AdminUserRefSchema>;

/** One changed field for a before/after view. Secrets are never part of it. */
export const AdminFieldChangeSchema = z.object({
  path: z.string(),
  before: z.unknown(),
  after: z.unknown(),
});
export type AdminFieldChange = z.infer<typeof AdminFieldChangeSchema>;

/** An episode where only a reference is needed. `title` is in the original language. */
export const AdminEpisodeRefSchema = z.object({
  id: IdSchema,
  seriesId: IdSchema,
  seriesTitle: z.string(),
  seasonNumber: z.int(),
  episodeNumber: z.int(),
  title: z.string(),
});
export type AdminEpisodeRef = z.infer<typeof AdminEpisodeRefSchema>;

/** Body of an override that needs nothing but a reason (BR-852). */
export const AdminReasonRequestSchema = z.strictObject(OVERRIDE_REASON_SHAPE);
export type AdminReasonRequest = z.infer<typeof AdminReasonRequestSchema>;

/** Countries of an offer. An empty list means everywhere. */
const CountryListSchema = z.array(CountryCodeSchema).max(250);
/** Free note on a configuration change, stored in the audit record. */
const NoteSchema = text(0, 1000).optional();
/** The person confirmed that this cannot be undone (type-to-confirm in the interface). */
const IrreversibleSchema = z.literal(true);

const windowIsValid = (v: { startsAt?: string | null; endsAt?: string | null }) =>
  !v.startsAt || !v.endsAt || Date.parse(v.endsAt) > Date.parse(v.startsAt);
const WINDOW_ERROR = { path: ['endsAt'], error: 'The end must be after the start' };

// ---- users (A02) -------------------------------------------------------------------------------

/** `q` matches an email, a user id, the start of a display name or a store transaction id. Access logs drop it. */
export const AdminUserListQuerySchema = pageQuery({
  q: z.string().trim().min(2).max(254).optional(),
  status: queryList(UserStatusSchema).optional(),
  roleKey: z.string().max(64).optional(),
  isPremium: queryBoolean().optional(),
  countryCode: CountryCodeSchema.optional(),
  isTestAccount: queryBoolean().optional(),
  /** Window of `createdAt`. */
  ...DATE_RANGE_SHAPE,
  /** `lastActiveAt` orders by the last sign-in (or the creation without one), which an index serves at any size. */
  sort: sortBy(['createdAt', 'lastActiveAt'], '-createdAt'),
});

export const AdminUserListItemSchema = AdminUserRefSchema.extend({
  email: z.string().nullable(),
  /** True = shown as `a***@example.com`. Support and privacy staff see the full address. */
  isEmailMasked: z.boolean(),
  status: UserStatusSchema,
  roles: z.array(z.string()),
  isPremium: z.boolean(),
  /** Null without `finance.user_billing.read`. */
  coinBalance: CoinsSchema.nullable(),
  countryCode: CountryCodeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  lastActiveAt: IsoDateTimeSchema.nullable(),
});
export type AdminUserListItem = z.infer<typeof AdminUserListItemSchema>;
export const AdminUserPageSchema = pageOf(AdminUserListItemSchema);

export const AdminUserDetailSchema = AdminUserListItemSchema.extend({
  emailVerified: z.boolean(),
  suspension: z.object({ until: IsoDateTimeSchema.nullable(), reason: z.string() }).nullable(),
  deletionScheduledFor: IsoDateTimeSchema.nullable(),
  /** The birth date itself is never shown. */
  ageBand: AgeBandSchema,
  uiLocale: LanguageCodeSchema,
  contentLanguages: z.array(LanguageCodeSchema),
  linkedProviders: z.array(OAuthProviderSchema),
  mfaEnabled: z.boolean(),
  lastLoginAt: IsoDateTimeSchema.nullable(),
  consents: z.array(
    z.object({ purpose: ConsentPurposeSchema, granted: z.boolean(), updatedAt: IsoDateTimeSchema }),
  ),
  legalAcceptances: z.array(
    z.object({ docType: LegalDocTypeSchema, version: z.string(), acceptedAt: IsoDateTimeSchema }),
  ),
  mergedGuestSessions: z.array(z.object({ id: IdSchema, mergedAt: IsoDateTimeSchema })),
  premium: z.object({
    isActive: z.boolean(),
    state: EntitlementStateSchema.nullable(),
    accessUntil: IsoDateTimeSchema.nullable(),
  }),
  /**
   * Null without `finance.user_billing.read`, and also when the account has no coin wallet yet (then `coinBalance` is 0,
   * not null). Details: finance.getWallet.
   */
  wallet: z.object({ status: WalletStatusSchema, balance: CoinsSchema, coinDebt: CoinsSchema }).nullable(),
  counts: z.object({
    activeSessions: z.int().min(0),
    unlocks: z.int().min(0),
    reportsAgainst: z.int().min(0),
    activeStrikes: z.int().min(0),
    openTickets: z.int().min(0),
    openRiskFlags: z.int().min(0),
  }),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

export const AdminUserSessionSchema = SessionSummarySchema.omit({ isCurrent: true }).extend({
  isStaffSession: z.boolean(),
  revokedAt: IsoDateTimeSchema.nullable(),
  revokeReason: SessionRevokeReasonSchema.nullable(),
});
export type AdminUserSession = z.infer<typeof AdminUserSessionSchema>;
/** A device the account signed in on (DeviceAccountLink), with the signals the fraud rules set on it. */
export const AdminUserDeviceSchema = z.object({
  id: IdSchema,
  platform: ClientPlatformSchema,
  model: z.string().nullable(),
  osVersion: z.string().nullable(),
  appVersion: z.string().nullable(),
  riskScore: z.int(),
  /** Rewarded unlocks are refused on this device until then (set by the risk rules, BR-217). */
  rewardsBlockedUntil: IsoDateTimeSchema.nullable(),
  firstLinkedAt: IsoDateTimeSchema,
  lastSeenAt: IsoDateTimeSchema,
  /** Other accounts that signed in on the same device. */
  otherAccounts: z.int().min(0),
});
export type AdminUserDevice = z.infer<typeof AdminUserDeviceSchema>;
/** The last 50 sessions, open ones first, and every linked device. */
export const AdminUserSessionListSchema = z.object({
  items: z.array(AdminUserSessionSchema),
  devices: z.array(AdminUserDeviceSchema),
});
export type AdminUserSessionList = z.infer<typeof AdminUserSessionListSchema>;

export const AdminSuspendUserRequestSchema = z.strictObject({
  duration: z.enum(['DAYS_7', 'DAYS_30', 'INDEFINITE']),
  /** Shown to the person. */
  userMessage: text(10, 500),
  ...OVERRIDE_REASON_SHAPE,
});
export type AdminSuspendUserRequest = z.infer<typeof AdminSuspendUserRequestSchema>;

export const AdminUserStateSchema = z.object({
  id: IdSchema,
  status: UserStatusSchema,
  suspendedUntil: IsoDateTimeSchema.nullable(),
  isTestAccount: z.boolean(),
});
export type AdminUserState = z.infer<typeof AdminUserStateSchema>;

export const AdminMarkTestAccountRequestSchema = z.strictObject({
  confirmIrreversible: IrreversibleSchema,
  ...OVERRIDE_REASON_SHAPE,
});
export type AdminMarkTestAccountRequest = z.infer<typeof AdminMarkTestAccountRequestSchema>;

// ---- privacy requests (NFR-PRIV-06) ------------------------------------------------------------

export const AdminDataRequestListQuerySchema = pageQuery({
  type: DataRequestTypeSchema.optional(),
  status: queryList(DataRequestStatusSchema).optional(),
  userId: IdSchema.optional(),
  sort: sortBy(['dueAt', 'requestedAt'], 'dueAt'),
});

export const AdminDataRequestSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  type: DataRequestTypeSchema,
  status: DataRequestStatusSchema,
  requestedAt: IsoDateTimeSchema,
  dueAt: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.nullable(),
  handledBy: AdminStaffRefSchema.nullable(),
  notes: z.string().nullable(),
});
export type AdminDataRequest = z.infer<typeof AdminDataRequestSchema>;
export const AdminDataRequestPageSchema = pageOf(AdminDataRequestSchema);

/** EXPORT and DELETION run by themselves. RETRY restarts a failed run; COMPLETE closes a correction done by hand. */
export const AdminResolveDataRequestRequestSchema = z.strictObject({
  decision: z.enum(['COMPLETE', 'REJECT', 'RETRY']),
  notes: text(10, 1000),
});
export type AdminResolveDataRequestRequest = z.infer<typeof AdminResolveDataRequestRequestSchema>;

// ---- support tickets (A02, PROF-005) -----------------------------------------------------------

export const AdminTicketListQuerySchema = pageQuery({
  /** Ticket reference, user id or store transaction id. */
  q: z.string().trim().min(2).max(200).optional(),
  status: queryList(SupportTicketStatusSchema).optional(),
  category: queryList(SupportTicketCategorySchema).optional(),
  priority: queryList(ModerationPrioritySchema).optional(),
  assignee: z.union([z.enum(['ME', 'NONE']), IdSchema]).optional(),
  userId: IdSchema.optional(),
  sort: sortBy(['createdAt', 'priority'], '-createdAt'),
});

export const AdminTicketSchema = z.object({
  id: IdSchema,
  reference: z.string(),
  user: AdminUserRefSchema.nullable(),
  category: SupportTicketCategorySchema,
  priority: ModerationPrioritySchema,
  status: SupportTicketStatusSchema,
  subject: z.string(),
  assignee: AdminStaffRefSchema.nullable(),
  /** Created by the system for staff, for example after an unknown product (BR-402). */
  isInternal: z.boolean(),
  createdAt: IsoDateTimeSchema,
  closedAt: IsoDateTimeSchema.nullable(),
});
export type AdminTicket = z.infer<typeof AdminTicketSchema>;
export const AdminTicketPageSchema = pageOf(AdminTicketSchema);

export const AdminTicketDetailSchema = AdminTicketSchema.extend({
  body: z.string(),
  /** Reply address of a ticket without an account. */
  contactEmail: z.string().nullable(),
  storeTransactionId: z.string().nullable(),
  relatedEntity: z.object({ type: z.string(), id: IdSchema }).nullable(),
  attachments: z.array(z.object({ assetId: IdSchema, fileName: z.string().nullable() })),
  messages: z.array(
    z.object({
      id: IdSchema,
      author: z.enum(['USER', 'STAFF', 'SYSTEM']),
      staff: AdminStaffRefSchema.nullable(),
      body: z.string(),
      /** Note between staff, never shown to the person. */
      isInternal: z.boolean(),
      createdAt: IsoDateTimeSchema,
    }),
  ),
});
export type AdminTicketDetail = z.infer<typeof AdminTicketDetailSchema>;

export const AdminUpdateTicketRequestSchema = z.strictObject({
  status: SupportTicketStatusSchema.optional(),
  priority: ModerationPrioritySchema.optional(),
  category: SupportTicketCategorySchema.optional(),
  assigneeId: IdSchema.nullable().optional(),
});
export type AdminUpdateTicketRequest = z.infer<typeof AdminUpdateTicketRequestSchema>;

export const AdminReplyTicketRequestSchema = z.strictObject({
  body: text(1, 8000),
  isInternal: z.boolean(),
  /** Status after the reply. Absent = PENDING_USER for a reply, unchanged for a note. */
  status: SupportTicketStatusSchema.optional(),
});
export type AdminReplyTicketRequest = z.infer<typeof AdminReplyTicketRequestSchema>;

// ---- guests (A03) ------------------------------------------------------------------------------

/** One guest session without personal data. Figures and funnel: analytics.getGuestReport. */
export const AdminGuestSessionSchema = z.object({
  id: IdSchema,
  platform: ClientPlatformSchema,
  status: GuestSessionStatusSchema,
  countryCode: CountryCodeSchema.nullable(),
  uiLocale: LanguageCodeSchema,
  episodesInProgress: z.int().min(0),
  createdAt: IsoDateTimeSchema,
  lastActiveAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  mergedIntoUserId: IdSchema.nullable(),
  mergedAt: IsoDateTimeSchema.nullable(),
});
export type AdminGuestSession = z.infer<typeof AdminGuestSessionSchema>;

// ---- roles (A04) -------------------------------------------------------------------------------

/** Roles are rows in the database, so a key is a string. The seeded ones are in permissions.ts. */
export const AdminRoleKeySchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/);

export const AdminRoleSchema = z.object({
  id: IdSchema,
  key: AdminRoleKeySchema,
  name: z.string(),
  description: z.string().nullable(),
  /** System roles are read-only (SYSTEM_ROLE_READ_ONLY). */
  isSystem: z.boolean(),
  permissions: z.array(PermissionKeySchema),
  memberCount: z.int().min(0),
  updatedAt: IsoDateTimeSchema,
});
export type AdminRole = z.infer<typeof AdminRoleSchema>;

export const AdminRoleMatrixSchema = z.object({
  roles: z.array(AdminRoleSchema),
  permissions: z.array(
    z.object({
      key: PermissionKeySchema,
      domain: z.string(),
      description: z.string(),
      isSensitive: z.boolean(),
      /** Some or all uses need a second person (BR-853). */
      needsSecondApprover: z.boolean(),
      ownerOnly: z.boolean(),
    }),
  ),
});
export type AdminRoleMatrix = z.infer<typeof AdminRoleMatrixSchema>;

export const AdminUpdateRoleRequestSchema = z.strictObject({
  name: text(1, 100),
  description: text(0, 500).nullable(),
  /** The complete new set. Keys marked `ownerOnly` are refused. */
  permissions: z.array(PermissionKeySchema).max(PERMISSION_KEYS.length),
  note: NoteSchema,
});
export type AdminUpdateRoleRequest = z.infer<typeof AdminUpdateRoleRequestSchema>;

export const AdminStaffListQuerySchema = pageQuery({
  q: z.string().trim().min(2).max(254).optional(),
  roleKey: AdminRoleKeySchema.optional(),
  mfaEnabled: queryBoolean().optional(),
});

export const AdminStaffMemberSchema = AdminStaffRefSchema.extend({
  email: z.string().nullable(),
  status: UserStatusSchema,
  roles: z.array(
    z.object({
      key: AdminRoleKeySchema,
      name: z.string(),
      grantedAt: IsoDateTimeSchema,
      grantedBy: AdminStaffRefSchema.nullable(),
      expiresAt: IsoDateTimeSchema.nullable(),
    }),
  ),
  mfaEnabled: z.boolean(),
  lastLoginAt: IsoDateTimeSchema.nullable(),
  activeSessions: z.int().min(0),
});
export type AdminStaffMember = z.infer<typeof AdminStaffMemberSchema>;
export const AdminStaffPageSchema = pageOf(AdminStaffMemberSchema);

/** Replaces all roles of a person. Only an owner may add the role `owner` or change the roles of an owner (BR-860). */
export const AdminSetUserRolesRequestSchema = z.strictObject({
  roles: z
    .array(z.strictObject({ key: AdminRoleKeySchema, expiresAt: IsoDateTimeSchema.nullable().optional() }))
    .max(20),
  reasonText: text(10, 500),
});
export type AdminSetUserRolesRequest = z.infer<typeof AdminSetUserRolesRequestSchema>;

// ---- approvals (A33) ---------------------------------------------------------------------------

export const AdminApprovalListQuerySchema = pageQuery({
  /** TO_DECIDE = open requests the caller may decide; MINE = started by the caller. */
  view: z.enum(['TO_DECIDE', 'MINE', 'ALL']).default('TO_DECIDE'),
  status: queryList(ApprovalStatusSchema).optional(),
  action: queryList(ApprovalActionSchema).optional(),
  sort: sortBy(['expiresAt', 'createdAt'], 'expiresAt'),
});

export const AdminApprovalSchema = z.object({
  id: IdSchema,
  action: ApprovalActionSchema,
  status: ApprovalStatusSchema,
  requiredPermission: PermissionKeySchema,
  /** One English sentence, for example `Grant 8,000 bonus coins`. */
  summary: z.string(),
  targetUser: AdminUserRefSchema.nullable(),
  requestedBy: AdminStaffRefSchema,
  requestReason: z.string(),
  createdAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  decidedBy: AdminStaffRefSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  decisionNote: z.string().nullable(),
  /** The owner decided without a second person, which is allowed, flagged and audited (BR-859). */
  isOwnerDecision: z.boolean(),
  /** Why the caller cannot decide it. Null = the caller can. OWN_REQUEST does not apply to an owner. */
  blockedBy: z.enum(['OWN_REQUEST', 'SELF_TARGET', 'MISSING_PERMISSION', 'CLOSED']).nullable(),
});
export type AdminApproval = z.infer<typeof AdminApprovalSchema>;
export const AdminApprovalPageSchema = pageOf(AdminApprovalSchema);

export const AdminApprovalDetailSchema = AdminApprovalSchema.extend({
  /** The exact command that runs after approval. It cannot change any more. */
  payload: z.record(z.string(), z.unknown()),
  changes: z.array(AdminFieldChangeSchema),
  executedAt: IsoDateTimeSchema.nullable(),
  /** What the command created, or the error code of a failed run. */
  resultRef: z.string().nullable(),
});
export type AdminApprovalDetail = z.infer<typeof AdminApprovalDetailSchema>;

export const AdminDecideApprovalRequestSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('APPROVE'), note: NoteSchema }),
  z.strictObject({ decision: z.literal('REJECT'), note: text(10, 1000) }),
]);
export type AdminDecideApprovalRequest = z.infer<typeof AdminDecideApprovalRequestSchema>;

/** Badge counts. `elsewhere` are decisions of other screens, limited to what the caller may decide. */
export const AdminApprovalSummarySchema = z.object({
  toDecide: z.int().min(0),
  mine: z.int().min(0),
  elsewhere: z.array(
    z.object({
      kind: z.enum(['AI_SPEND', 'PUBLICATION', 'BRAND_KIT', 'MARKETING_CAMPAIGN', 'MARKETING_POST']),
      count: z.int().min(0),
    }),
  ),
});
export type AdminApprovalSummary = z.infer<typeof AdminApprovalSummarySchema>;

// ---- catalog: shared parts ---------------------------------------------------------------------

/** FREE, LOCKED or PREMIUM_ONLY after series and episode configuration are applied (BR-101..105). */
export const AdminEffectiveAccessSchema = AccessOverrideSchema.exclude(['INHERIT']);
export type AdminEffectiveAccess = z.infer<typeof AdminEffectiveAccessSchema>;

export const AdminGeoSchema = z.object({
  mode: GeoAvailabilityModeSchema,
  countryCodes: z.array(CountryCodeSchema),
});
export type AdminGeo = z.infer<typeof AdminGeoSchema>;
const GeoRequestSchema = z
  .strictObject({ mode: GeoAvailabilityModeSchema, countryCodes: CountryListSchema })
  .refine((geo) => (geo.mode === 'WORLDWIDE') === (geo.countryCodes.length === 0), {
    path: ['countryCodes'],
    error: 'WORLDWIDE takes no countries; the other modes need at least one',
  });

/** Machine-readable AI disclosure (BR-1336). */
export const AdminAiDisclosureSchema = z.strictObject({
  aiVideo: z.boolean(),
  aiAudio: z.boolean(),
  aiTranslation: z.boolean(),
  labelText: text(1, 200).nullable(),
});
export type AdminAiDisclosure = z.infer<typeof AdminAiDisclosureSchema>;

/** `url` is a short-lived preview link. */
export const AdminImageSchema = z.object({ assetId: IdSchema, url: z.string() });

const TRANSLATION_META_SHAPE = {
  languageCode: LanguageCodeSchema,
  reviewState: TranslationReviewStateSchema,
  isMachineTranslated: z.boolean(),
} as const;
/** States a person can set. MACHINE comes from a translation job, PUBLISHED from publication. */
const ReviewStateRequestSchema = TranslationReviewStateSchema.extract(['DRAFT', 'IN_REVIEW', 'APPROVED']);

/** Outcome per row of a bulk action. `code` is the error code of a refused row. */
export const AdminBulkResultSchema = z.object({
  applied: z.boolean(),
  matched: z.int().min(0),
  changed: z.int().min(0),
  results: z.array(
    z.object({
      id: IdSchema,
      outcome: z.enum(['CHANGED', 'UNCHANGED', 'REFUSED']),
      code: z.string().nullable(),
    }),
  ),
});
export type AdminBulkResult = z.infer<typeof AdminBulkResultSchema>;

// ---- series (A05) ------------------------------------------------------------------------------

export const AdminSeriesListQuerySchema = pageQuery({
  q: z.string().trim().min(1).max(200).optional(),
  status: queryList(SeriesStatusSchema).optional(),
  contentType: ContentTypeSchema.optional(),
  accessTier: SeriesAccessTierSchema.optional(),
  origin: ContentOriginSchema.optional(),
  genreId: IdSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  rating: queryList(ContentRatingSchema).optional(),
  ownerId: IdSchema.optional(),
  sort: sortBy(['updatedAt', 'createdAt', 'publishedAt', 'title'], '-updatedAt'),
});

export const AdminSeriesListItemSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  contentType: ContentTypeSchema,
  /** In the original language. */
  title: z.string(),
  poster: AdminImageSchema.nullable(),
  status: SeriesStatusSchema,
  /** Earliest scheduled episode. The interface shows "Scheduled" for a draft that has one. */
  nextPublishAt: IsoDateTimeSchema.nullable(),
  episodeCount: z.int().min(0),
  publishedEpisodeCount: z.int().min(0),
  /** Languages with at least one published audio or subtitle track. */
  languages: z.array(LanguageCodeSchema),
  accessTier: SeriesAccessTierSchema,
  freeEpisodeCount: z.int(),
  coinPriceDefault: CoinPriceSchema.nullable(),
  rating: ContentRatingSchema,
  origin: ContentOriginSchema,
  owner: AdminStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminSeriesListItem = z.infer<typeof AdminSeriesListItemSchema>;
export const AdminSeriesPageSchema = pageOf(AdminSeriesListItemSchema);

export const AdminSeriesTranslationSchema = z.object({
  ...TRANSLATION_META_SHAPE,
  title: z.string(),
  synopsis: z.string().nullable(),
  tagline: z.string().nullable(),
  reviewedBy: AdminStaffRefSchema.nullable(),
  reviewedAt: IsoDateTimeSchema.nullable(),
});
export type AdminSeriesTranslation = z.infer<typeof AdminSeriesTranslationSchema>;

export const AdminSeriesAccessSchema = z.object({
  accessTier: SeriesAccessTierSchema,
  freeEpisodeCount: z.int(),
  /** True: nobody chose the number, it follows BR-101 while episodes are added. */
  freeEpisodeCountAuto: z.boolean().optional(),
  coinPriceDefault: CoinPriceSchema.nullable(),
  /** What applies while `coinPriceDefault` is null (BR-109). */
  platformDefaultPrice: CoinPriceSchema,
  coinUnlockEnabled: z.boolean(),
  adUnlockEnabled: z.boolean(),
  /** What one rewarded ad opens: the episode or the whole season; always FILM for a film (BR-214). */
  adUnlockScope: UnlockScopeSchema.exclude(['BUNDLE']),
  premiumEligible: z.boolean(),
});
export type AdminSeriesAccess = z.infer<typeof AdminSeriesAccessSchema>;

export const AdminSeriesDetailSchema = AdminSeriesListItemSchema.extend({
  /** Raised by every save; sent back as `expectedVersion` (K-011). */
  version: z.int().min(0),
  originalLanguageCode: LanguageCodeSchema,
  completion: SeriesCompletionSchema,
  isAiGenerated: z.boolean(),
  aiDisclosure: AdminAiDisclosureSchema.nullable(),
  /** 16:9 hero image. */
  cover: AdminImageSchema.nullable(),
  /** The first one is the primary genre. */
  genres: z.array(z.object({ id: IdSchema, slug: z.string(), name: z.string() })),
  seasons: z.array(
    z.object({
      id: IdSchema,
      seasonNumber: z.int(),
      title: z.string().nullable(),
      episodeCount: z.int().min(0),
    }),
  ),
  translations: z.array(AdminSeriesTranslationSchema),
  access: AdminSeriesAccessSchema,
  geo: AdminGeoSchema,
  countryRatings: z.array(z.object({ countryCode: CountryCodeSchema, rating: ContentRatingSchema })),
  /** Studio project that produces the series. */
  projectId: IdSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  firstPublishedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminSeriesDetail = z.infer<typeof AdminSeriesDetailSchema>;

const SERIES_TEXT_SHAPE = {
  title: text(1, 200),
  synopsis: text(0, 5000).nullable(),
  tagline: text(0, 300).nullable(),
} as const;
const SERIES_METADATA_SHAPE = {
  /** The first one is the primary genre. */
  genreIds: z.array(IdSchema).max(5).optional(),
  completion: SeriesCompletionSchema.optional(),
  aiDisclosure: AdminAiDisclosureSchema.nullable().optional(),
  posterAssetId: IdSchema.nullable().optional(),
  coverAssetId: IdSchema.nullable().optional(),
  ownerUserId: IdSchema.nullable().optional(),
} as const;

/**
 * Creates a draft with the platform defaults for access. The text is in `originalLanguageCode`. A FILM gets its season and
 * its only episode at once. The type cannot change after the first publication (BR-113).
 */
export const AdminCreateSeriesRequestSchema = z.strictObject({
  contentType: ContentTypeSchema.default('SERIES'),
  originalLanguageCode: LanguageCodeSchema,
  /** Internal handle. Absent = made from the title. The public address per language belongs to the SEO domain. */
  slug: SlugSchema.max(120).optional(),
  title: SERIES_TEXT_SHAPE.title,
  synopsis: SERIES_TEXT_SHAPE.synopsis.optional(),
  tagline: SERIES_TEXT_SHAPE.tagline.optional(),
  rating: ContentRatingSchema,
  isAiGenerated: z.boolean(),
  ...SERIES_METADATA_SHAPE,
});
export type AdminCreateSeriesRequest = z.infer<typeof AdminCreateSeriesRequestSchema>;

export const AdminUpdateSeriesRequestSchema = z.strictObject({
  contentType: ContentTypeSchema.optional(),
  rating: ContentRatingSchema.optional(),
  isAiGenerated: z.boolean().optional(),
  ...SERIES_METADATA_SHAPE,
  geo: GeoRequestSchema.optional(),
  /** Complete list of the countries whose rating differs from `rating`. */
  countryRatings: z
    .array(z.strictObject({ countryCode: CountryCodeSchema, rating: ContentRatingSchema }))
    .max(250)
    .optional(),
  /**
   * The `version` of the detail the form was opened with. A save from an older version is refused with VERSION_CONFLICT
   * (K-011); without it the save never conflicts.
   */
  expectedVersion: z.int().min(0).optional(),
});
export type AdminUpdateSeriesRequest = z.infer<typeof AdminUpdateSeriesRequestSchema>;

export const AdminSeriesLanguageParamsSchema = z.object({
  seriesId: IdSchema,
  languageCode: LanguageCodeSchema,
});

export const AdminPutSeriesTranslationRequestSchema = z.strictObject({
  ...SERIES_TEXT_SHAPE,
  reviewState: ReviewStateRequestSchema,
});
export type AdminPutSeriesTranslationRequest = z.infer<typeof AdminPutSeriesTranslationRequestSchema>;

/** Access fields of one episode. `coinPrice: null` = the series price. Trailers accept INHERIT and FREE only. */
const EPISODE_ACCESS_SHAPE = {
  accessOverride: AccessOverrideSchema.optional(),
  coinPrice: CoinPriceSchema.nullable().optional(),
  earlyAccessUntil: IsoDateTimeSchema.nullable().optional(),
} as const;

/** Access, price and early release of a series and, in the same transaction, of its episodes (J-42). */
export const AdminUpdateSeriesAccessRequestSchema = z.strictObject({
  accessTier: SeriesAccessTierSchema.optional(),
  /** BR-103. The number stays until somebody changes it. */
  freeEpisodeCount: z.int().min(0).max(10_000).optional(),
  /** Gives the series back to the rule of BR-101. Not together with `freeEpisodeCount`. */
  freeEpisodeCountAuto: z.literal(true).optional(),
  coinPriceDefault: CoinPriceSchema.nullable().optional(),
  coinUnlockEnabled: z.boolean().optional(),
  adUnlockEnabled: z.boolean().optional(),
  /** BR-214. Refused for a film, whose scope is fixed. */
  adUnlockScope: UnlockScopeSchema.extract(['EPISODE', 'SEASON']).optional(),
  premiumEligible: z.boolean().optional(),
  episodes: z
    .array(z.strictObject({ episodeId: IdSchema, ...EPISODE_ACCESS_SHAPE }))
    .max(1000)
    .optional(),
  dryRun: z.boolean(),
  note: NoteSchema,
});
export type AdminUpdateSeriesAccessRequest = z.infer<typeof AdminUpdateSeriesAccessRequestSchema>;

export const AdminUpdateEpisodeAccessRequestSchema = z.strictObject({
  ...EPISODE_ACCESS_SHAPE,
  dryRun: z.boolean(),
  note: NoteSchema,
});
export type AdminUpdateEpisodeAccessRequest = z.infer<typeof AdminUpdateEpisodeAccessRequestSchema>;

export const AdminAccessImpactSchema = z.object({
  /** Neighbouring episodes with the same result: "Episodes 1-10 free, 11-62 locked, 50 coins". */
  ranges: z.array(
    z.object({
      fromIndex: z.int().min(1),
      toIndex: z.int().min(1),
      access: AdminEffectiveAccessSchema,
      coinPrice: CoinPriceSchema.nullable(),
    }),
  ),
  episodesChanged: z.int().min(0),
  /** People with progress on an episode that stops being free. They keep access (BR-106). */
  grandfatheredUsers: z.int().min(0),
  grandfatheredGuests: z.int().min(0),
  warnings: z.array(
    z.enum([
      /** Coin and ad unlock are both off in a standard series (BR-112). */
      'NO_UNLOCK_METHOD',
      'WHOLE_SERIES_FREE',
      'NO_FREE_EPISODE',
      'PRICE_ABOVE_SMALLEST_PACK',
    ]),
  ),
});
export type AdminAccessImpact = z.infer<typeof AdminAccessImpactSchema>;

/** With `applied: false`, `access` is the configuration as it would be. */
export const AdminAccessChangeResultSchema = z.object({
  applied: z.boolean(),
  access: AdminSeriesAccessSchema,
  impact: AdminAccessImpactSchema,
});
export type AdminAccessChangeResult = z.infer<typeof AdminAccessChangeResultSchema>;

const BULK_SERIES_SHAPE = { seriesIds: z.array(IdSchema).min(1).max(200), dryRun: z.boolean() } as const;
/** Each action also needs its own permission: publish, unpublish or edit. Prices: AdminSetSeriesPricesRequestSchema. */
export const AdminBulkSeriesRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('PUBLISH'), ...BULK_SERIES_SHAPE }),
  z.strictObject({ action: z.literal('UNPUBLISH'), ...BULK_SERIES_SHAPE, ...OVERRIDE_REASON_SHAPE }),
  z.strictObject({
    action: z.literal('ADD_GENRES'),
    ...BULK_SERIES_SHAPE,
    genreIds: z.array(IdSchema).min(1).max(5),
  }),
]);
export type AdminBulkSeriesRequest = z.infer<typeof AdminBulkSeriesRequestSchema>;

/** A route of its own, because prices belong to the owner and need a fresh sign-in (BR-858). */
export const AdminSetSeriesPricesRequestSchema = z.strictObject({
  ...BULK_SERIES_SHAPE,
  /** Null = the platform default. */
  coinPriceDefault: CoinPriceSchema.nullable(),
  note: NoteSchema,
});
export type AdminSetSeriesPricesRequest = z.infer<typeof AdminSetSeriesPricesRequestSchema>;

/** What a permanent removal refunds (BR-260): coin unlocks of viewers who watched less than 90 %. */
export const AdminRemovalImpactSchema = z.object({
  unlocks: z.int().min(0),
  refundedUnlocks: z.int().min(0),
  refundedUsers: z.int().min(0),
  refundedCoins: CoinsSchema,
});
export type AdminRemovalImpact = z.infer<typeof AdminRemovalImpactSchema>;

export const AdminRemoveContentRequestSchema = z.strictObject({
  confirmIrreversible: IrreversibleSchema,
  /** Moderation case or copyright notice behind it. */
  caseId: IdSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
});
export type AdminRemoveContentRequest = z.infer<typeof AdminRemoveContentRequestSchema>;
export const AdminRemovalResultSchema = z.object({ id: IdSchema, impact: AdminRemovalImpactSchema });

// ---- episodes (A06) ----------------------------------------------------------------------------

export const AdminEpisodeListQuerySchema = pageQuery({
  q: z.string().trim().min(1).max(200).optional(),
  seriesId: IdSchema.optional(),
  kind: EpisodeKindSchema.optional(),
  status: queryList(EpisodeStatusSchema).optional(),
  access: AdminEffectiveAccessSchema.optional(),
  processing: queryList(VideoAssetStatusSchema).optional(),
  languageCode: LanguageCodeSchema.optional(),
  sort: sortBy(['updatedAt', 'publishAt', 'sequenceIndex'], '-updatedAt'),
});

export const AdminEpisodeAccessSchema = z.object({
  accessOverride: AccessOverrideSchema,
  /** Own price. Null = inherited. */
  coinPrice: CoinPriceSchema.nullable(),
  earlyAccessUntil: IsoDateTimeSchema.nullable(),
  effectiveAccess: AdminEffectiveAccessSchema,
  /** Null when the episode cannot be bought with coins. */
  effectivePrice: CoinPriceSchema.nullable(),
});
export type AdminEpisodeAccess = z.infer<typeof AdminEpisodeAccessSchema>;

export const AdminEpisodeListItemSchema = AdminEpisodeRefSchema.extend({
  kind: EpisodeKindSchema,
  /** Null for trailers. */
  sequenceIndex: z.int().nullable(),
  status: EpisodeStatusSchema,
  durationMs: z.int().nullable(),
  access: AdminEpisodeAccessSchema,
  audioLanguages: z.array(LanguageCodeSchema),
  subtitleLanguages: z.array(LanguageCodeSchema),
  /** State of the newest encode. Null = no video yet. */
  processing: VideoAssetStatusSchema.nullable(),
  qcResult: QcResultSchema.nullable(),
  publishAt: IsoDateTimeSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminEpisodeListItem = z.infer<typeof AdminEpisodeListItemSchema>;
export const AdminEpisodePageSchema = pageOf(AdminEpisodeListItemSchema);

export const AdminEpisodeTranslationSchema = z.object({
  ...TRANSLATION_META_SHAPE,
  title: z.string(),
  synopsis: z.string().nullable(),
});
export type AdminEpisodeTranslation = z.infer<typeof AdminEpisodeTranslationSchema>;

export const AdminQcSummarySchema = z.object({
  id: IdSchema,
  result: QcResultSchema,
  blockingFailures: z.int().min(0),
  warnings: z.int().min(0),
  checks: z.array(
    z.object({
      check: z.string(),
      result: QcResultSchema,
      value: z.string().nullable(),
      threshold: z.string().nullable(),
      detail: z.string().nullable(),
    }),
  ),
  createdAt: IsoDateTimeSchema,
});
export type AdminQcSummary = z.infer<typeof AdminQcSummarySchema>;

/** Encodes, tracks and files: media.getEpisodeMedia. */
export const AdminEpisodeDetailSchema = AdminEpisodeListItemSchema.extend({
  /** Raised by every save; sent back as `expectedVersion` (K-011). */
  version: z.int().min(0),
  originalLanguageCode: LanguageCodeSchema,
  origin: ContentOriginSchema,
  isAiGenerated: z.boolean(),
  poster: AdminImageSchema.nullable(),
  translations: z.array(AdminEpisodeTranslationSchema),
  qc: AdminQcSummarySchema.nullable(),
  creditsStartMs: z.int().nullable(),
  /** Null = the series value applies. */
  ratingOverride: ContentRatingSchema.nullable(),
  geo: AdminGeoSchema.nullable(),
  rightsChecklistStatus: RightsChecklistStatusSchema.nullable(),
  /** False: the episode can only stay a draft (USER_FLOWS F30). */
  hasRightsRecord: z.boolean(),
  unlockCount: z.int().min(0),
  firstPublishedAt: IsoDateTimeSchema.nullable(),
  unpublishedAt: IsoDateTimeSchema.nullable(),
  removedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminEpisodeDetail = z.infer<typeof AdminEpisodeDetailSchema>;

const SeasonNumberSchema = z.int().min(1).max(100);
const EpisodeNumberSchema = z.int().min(0).max(10_000);

export const AdminCreateEpisodeRequestSchema = z.strictObject({
  seriesId: IdSchema,
  kind: EpisodeKindSchema.default('EPISODE'),
  seasonNumber: SeasonNumberSchema.default(1),
  episodeNumber: EpisodeNumberSchema,
  title: text(1, 200),
  synopsis: text(0, 5000).nullable().optional(),
  /** Absent = the language of the series. */
  originalLanguageCode: LanguageCodeSchema.optional(),
  isAiGenerated: z.boolean(),
});
export type AdminCreateEpisodeRequest = z.infer<typeof AdminCreateEpisodeRequestSchema>;

export const AdminUpdateEpisodeRequestSchema = z.strictObject({
  /** Numbers are fixed after publication (SEQUENCE_LOCKED, BR-100). */
  seasonNumber: SeasonNumberSchema.optional(),
  episodeNumber: EpisodeNumberSchema.optional(),
  isAiGenerated: z.boolean().optional(),
  creditsStartMs: z.int().min(0).nullable().optional(),
  ratingOverride: ContentRatingSchema.nullable().optional(),
  geo: GeoRequestSchema.nullable().optional(),
  /**
   * The `version` of the detail the form was opened with. A save from an older version is refused with VERSION_CONFLICT
   * (K-011); without it the save never conflicts.
   */
  expectedVersion: z.int().min(0).optional(),
});
export type AdminUpdateEpisodeRequest = z.infer<typeof AdminUpdateEpisodeRequestSchema>;

export const AdminEpisodeLanguageParamsSchema = z.object({
  episodeId: IdSchema,
  languageCode: LanguageCodeSchema,
});

export const AdminPutEpisodeTranslationRequestSchema = z.strictObject({
  title: text(1, 200),
  synopsis: text(0, 5000).nullable(),
  reviewState: ReviewStateRequestSchema,
});
export type AdminPutEpisodeTranslationRequest = z.infer<typeof AdminPutEpisodeTranslationRequestSchema>;

const BULK_EPISODE_SHAPE = { episodeIds: z.array(IdSchema).min(1).max(200), dryRun: z.boolean() } as const;
/** There is no bulk publication: every episode needs its own review (G8). Scheduling does the rest. */
export const AdminBulkEpisodesRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('SUBMIT'), ...BULK_EPISODE_SHAPE }),
  z.strictObject({ action: z.literal('UNPUBLISH'), ...BULK_EPISODE_SHAPE, ...OVERRIDE_REASON_SHAPE }),
]);
export type AdminBulkEpisodesRequest = z.infer<typeof AdminBulkEpisodesRequestSchema>;

/** Access and price of several episodes: for the owner only, like the prices of series (BR-858). */
export const AdminSetEpisodesAccessRequestSchema = z.strictObject({
  ...BULK_EPISODE_SHAPE,
  ...EPISODE_ACCESS_SHAPE,
  note: NoteSchema,
});
export type AdminSetEpisodesAccessRequest = z.infer<typeof AdminSetEpisodesAccessRequestSchema>;

// ---- publishing queue, gates G6 and G8 (A34) ---------------------------------------------------

export const AdminPublishingQueueQuerySchema = pageQuery({
  state: z.enum(['TO_REVIEW', 'SCHEDULED', 'SCHEDULE_FAILED']).default('TO_REVIEW'),
  seriesId: IdSchema.optional(),
  sort: sortBy(['submittedAt', 'publishAt'], 'submittedAt'),
});

/** A new episode, or new language tracks of an episode that is already public. */
export const AdminPublishingItemSchema = z.object({
  episode: AdminEpisodeRefSchema,
  kind: z.enum(['EPISODE', 'LANGUAGE_TRACKS']),
  languages: z.array(LanguageCodeSchema),
  producer: AdminStaffRefSchema.nullable(),
  submittedAt: IsoDateTimeSchema.nullable(),
  publishAt: IsoDateTimeSchema.nullable(),
  /** Number of missing conditions. */
  blockers: z.int().min(0),
  /** Why the last scheduled publication failed (BR-1009). */
  failure: z.string().nullable(),
});
export type AdminPublishingItem = z.infer<typeof AdminPublishingItemSchema>;
export const AdminPublishingPageSchema = pageOf(AdminPublishingItemSchema);

export const AdminPublicationReviewSchema = z.object({
  episode: AdminEpisodeDetailSchema,
  media: MediaEpisodeSchema,
  producer: AdminStaffRefSchema.nullable(),
  /** Version under review. Send it back with the decision. */
  contentHash: Sha256HexSchema,
  gates: z.array(
    z.object({
      gate: ProductionGateSchema,
      state: z.enum(['APPROVED', 'MISSING', 'REJECTED', 'STALE', 'NOT_REQUIRED']),
      languageCode: LanguageCodeSchema.nullable(),
      decidedBy: AdminStaffRefSchema.nullable(),
      decidedAt: IsoDateTimeSchema.nullable(),
    }),
  ),
  rightsChecklist: z
    .object({
      id: IdSchema,
      version: z.int(),
      status: RightsChecklistStatusSchema,
      items: z.array(z.object({ key: z.string(), isOk: z.boolean(), detail: z.string().nullable() })),
      submittedBy: AdminStaffRefSchema.nullable(),
      submittedAt: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
  /** AI and render cost. Null for uploads. */
  cost: z
    .object({
      totalMicrosUsd: UsdMicrosSchema,
      /** BR-1208. */
      perFinishedMinuteMicrosUsd: UsdMicrosSchema.nullable(),
    })
    .nullable(),
  /** Reasons why it cannot be published yet (BR-1001). Empty = ready. */
  blockers: z.array(z.object({ gate: ProductionGateSchema.nullable(), message: z.string() })),
  /** The caller produced it: refused, or allowed and flagged (ROLE-005). */
  selfApproval: z.enum(['NO', 'FORBIDDEN', 'FLAGGED']),
});
export type AdminPublicationReview = z.infer<typeof AdminPublicationReviewSchema>;

const PUBLISH_SHAPE = {
  /** From the review. Refused with APPROVAL_VOID when the content changed since. */
  contentHash: Sha256HexSchema,
  /** Approved tracks to publish with it. A first publication needs the original language (BR-1104). */
  trackIds: z.array(IdSchema).max(200),
  comment: text(0, 1000).optional(),
} as const;
export const AdminPublishEpisodeRequestSchema = z.strictObject(PUBLISH_SHAPE);
export type AdminPublishEpisodeRequest = z.infer<typeof AdminPublishEpisodeRequestSchema>;

/** All conditions are checked again at `publishAt` (BR-1009). */
export const AdminScheduleEpisodeRequestSchema = z.strictObject({
  ...PUBLISH_SHAPE,
  publishAt: IsoDateTimeSchema,
});
export type AdminScheduleEpisodeRequest = z.infer<typeof AdminScheduleEpisodeRequestSchema>;

export const AdminRequestChangesRequestSchema = z.strictObject({
  contentHash: Sha256HexSchema,
  comment: text(10, 4000),
});
export type AdminRequestChangesRequest = z.infer<typeof AdminRequestChangesRequestSchema>;

export const AdminVerifyRightsRequestSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('VERIFY'), checklistId: IdSchema, comment: NoteSchema }),
  z.strictObject({ decision: z.literal('REJECT'), checklistId: IdSchema, comment: text(10, 1000) }),
]);
export type AdminVerifyRightsRequest = z.infer<typeof AdminVerifyRightsRequestSchema>;

// ---- genres, collections, home rails (A07) -----------------------------------------------------

/** New order of all rows, first to last. */
export const AdminReorderRequestSchema = z.strictObject({ ids: z.array(IdSchema).min(1).max(500) });
export type AdminReorderRequest = z.infer<typeof AdminReorderRequestSchema>;

export const AdminGenreSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  sortOrder: z.int(),
  isActive: z.boolean(),
  names: z.array(z.object({ languageCode: LanguageCodeSchema, name: z.string() })),
  seriesCount: z.int().min(0),
});
export type AdminGenre = z.infer<typeof AdminGenreSchema>;
export const AdminGenreListSchema = z.object({ items: z.array(AdminGenreSchema) });

const GenreNamesSchema = z
  .array(z.strictObject({ languageCode: LanguageCodeSchema, name: text(1, 80) }))
  .min(1)
  .max(50);
export const AdminCreateGenreRequestSchema = z.strictObject({
  slug: SlugSchema.max(64),
  names: GenreNamesSchema,
  isActive: z.boolean().default(true),
});
export type AdminCreateGenreRequest = z.infer<typeof AdminCreateGenreRequestSchema>;
export const AdminUpdateGenreRequestSchema = z.strictObject({
  /** Complete list of names. */
  names: GenreNamesSchema.optional(),
  isActive: z.boolean().optional(),
});
export type AdminUpdateGenreRequest = z.infer<typeof AdminUpdateGenreRequestSchema>;

export const AdminCollectionListQuerySchema = pageQuery({
  kind: CollectionKindSchema.optional(),
  isActive: queryBoolean().optional(),
});
export const AdminCollectionSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  kind: CollectionKindSchema,
  isActive: z.boolean(),
  sortOrder: z.int(),
  startsAt: IsoDateTimeSchema.nullable(),
  endsAt: IsoDateTimeSchema.nullable(),
  /** Empty = all countries. */
  countryCodes: z.array(CountryCodeSchema),
  translations: z.array(
    z.object({ languageCode: LanguageCodeSchema, title: z.string(), subtitle: z.string().nullable() }),
  ),
  seriesCount: z.int().min(0),
});
export type AdminCollection = z.infer<typeof AdminCollectionSchema>;
export const AdminCollectionPageSchema = pageOf(AdminCollectionSchema);
export const AdminCollectionDetailSchema = AdminCollectionSchema.extend({
  series: z.array(AdminSeriesListItemSchema.pick({ id: true, title: true, poster: true, status: true })),
});
export type AdminCollectionDetail = z.infer<typeof AdminCollectionDetailSchema>;

const COLLECTION_SHAPE = {
  isActive: z.boolean(),
  startsAt: IsoDateTimeSchema.nullable(),
  endsAt: IsoDateTimeSchema.nullable(),
  countryCodes: CountryListSchema,
  translations: z
    .array(
      z.strictObject({
        languageCode: LanguageCodeSchema,
        title: text(1, 120),
        subtitle: text(0, 240).nullable(),
      }),
    )
    .min(1)
    .max(50),
} as const;
export const AdminCreateCollectionRequestSchema = z
  .strictObject({ slug: SlugSchema.max(64), kind: CollectionKindSchema, ...COLLECTION_SHAPE })
  .refine(windowIsValid, WINDOW_ERROR);
export type AdminCreateCollectionRequest = z.infer<typeof AdminCreateCollectionRequestSchema>;
export const AdminUpdateCollectionRequestSchema = z
  .strictObject(COLLECTION_SHAPE)
  .partial()
  .refine(windowIsValid, WINDOW_ERROR);
export type AdminUpdateCollectionRequest = z.infer<typeof AdminUpdateCollectionRequestSchema>;

/** The complete, ordered content of a collection. */
export const AdminSetCollectionSeriesRequestSchema = z.strictObject({
  seriesIds: z
    .array(IdSchema)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { error: 'A series can appear only once' }),
});
export type AdminSetCollectionSeriesRequest = z.infer<typeof AdminSetCollectionSeriesRequestSchema>;

const RAIL_SHAPE = {
  isEnabled: z.boolean(),
  audience: z.enum(['ALL', 'REGISTERED', 'PREMIUM']),
  countryCodes: CountryListSchema,
} as const;
/** One rail of the home screen (V03), in display order. */
export const AdminHomeRailSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('SYSTEM'),
    key: z.enum([
      'CONTINUE_WATCHING',
      'TOP_10',
      'TRENDING',
      'NEW_RELEASES',
      'FILMS',
      'PREMIUM',
      'AUDIO_LANGUAGE',
      'SUBTITLE_LANGUAGE',
    ]),
    ...RAIL_SHAPE,
  }),
  z.strictObject({ source: z.literal('COLLECTION'), collectionId: IdSchema, ...RAIL_SHAPE }),
  z.strictObject({ source: z.literal('GENRE'), genreId: IdSchema, ...RAIL_SHAPE }),
]);
export type AdminHomeRail = z.infer<typeof AdminHomeRailSchema>;
export const AdminHomeRailsSchema = z.object({
  version: z.int().min(0),
  rails: z.array(AdminHomeRailSchema),
});
export type AdminHomeRails = z.infer<typeof AdminHomeRailsSchema>;
export const AdminSetHomeRailsRequestSchema = z.strictObject({
  expectedVersion: z.int().min(0),
  rails: z.array(AdminHomeRailSchema).max(50),
});
export type AdminSetHomeRailsRequest = z.infer<typeof AdminSetHomeRailsRequestSchema>;

// ---- settings (A12, A18, A19, A20, A32) --------------------------------------------------------

/** Filter by the start of the key: `economy.`, `rewards.`, `ads.`. */
export const AdminSettingListQuerySchema = z.object({ prefix: z.string().max(96).optional() });

/** Only keys the caller may read are listed. */
export const AdminSettingSchema = z.object({
  key: SettingKeySchema,
  value: z.unknown(),
  defaultValue: z.unknown(),
  /** 0 = never changed. */
  version: z.int().min(0),
  description: z.string(),
  /** Rules that define it, for example `BR-109`. */
  refs: z.string(),
  needsFounderApproval: z.boolean(),
  /** The live values of these keys are in their own table and are changed there. Null = changed with updateSettings. */
  managedBy: z
    .enum([
      'ad_policy_rules',
      'ranking_configs',
      'products',
      'subscription_plans',
      'ai_budgets',
      'localization_auto_publish_policies',
    ])
    .nullable(),
  canEdit: z.boolean(),
  updatedBy: AdminStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type AdminSetting = z.infer<typeof AdminSettingSchema>;
export const AdminSettingListSchema = z.object({ items: z.array(AdminSettingSchema) });

const EDITABLE_SETTING_KEYS = SETTING_KEYS.filter((key) => settingSpec(key).table === undefined);
/** `value` is checked against the schema of its key in settings.ts. */
export const AdminSettingChangeSchema = z
  .strictObject({
    key: z.enum(EDITABLE_SETTING_KEYS as [SettingKey, ...SettingKey[]]),
    value: z.unknown(),
    expectedVersion: z.int().min(0),
  })
  .superRefine((change, ctx) => {
    const parsed = settingSpec(change.key).schema.safeParse(change.value);
    for (const issue of parsed.error?.issues ?? []) {
      ctx.addIssue({ code: 'custom', path: ['value', ...issue.path], message: issue.message });
    }
  });
export type AdminSettingChange = z.infer<typeof AdminSettingChangeSchema>;

/**
 * All changes are saved together or not at all. Each key needs its own permission (`settingPermission`). Loosening an
 * `admin.four_eyes.*` value removes a protection, so it waits for a second person (BR-853).
 */
export const AdminUpdateSettingsRequestSchema = z.strictObject({
  changes: z.array(AdminSettingChangeSchema).min(1).max(50),
  dryRun: z.boolean(),
  note: NoteSchema,
});
export type AdminUpdateSettingsRequest = z.infer<typeof AdminUpdateSettingsRequestSchema>;

export const AdminUpdateSettingsResultSchema = z.object({
  applied: z.boolean(),
  settings: z.array(AdminSettingSchema),
  /** Rows that use a changed value, for "Preview impact". */
  affected: z.array(
    z.object({ entity: z.enum(['SERIES', 'EPISODE', 'USER', 'TASK', 'PRODUCT']), count: z.int().min(0) }),
  ),
});
export type AdminUpdateSettingsResult = z.infer<typeof AdminUpdateSettingsResultSchema>;

export const AdminSettingParamsSchema = z.object({ settingKey: SettingKeySchema });
export const AdminSettingVersionSchema = z.object({
  version: z.int(),
  value: z.unknown(),
  note: z.string().nullable(),
  changedBy: AdminStaffRefSchema.nullable(),
  changedAt: IsoDateTimeSchema,
  auditId: IdSchema,
});
export type AdminSettingVersion = z.infer<typeof AdminSettingVersionSchema>;
export const AdminSettingVersionPageSchema = pageOf(AdminSettingVersionSchema);

// ---- coin packs and other products (A18, A21) --------------------------------------------------

export const AdminProductListQuerySchema = z.object({
  type: ProductTypeSchema.optional(),
  isActive: queryBoolean().optional(),
});

export const AdminPricePointSchema = z.object({
  id: IdSchema,
  store: BillingStoreSchema,
  /** Null = every country without its own price. */
  countryCode: CountryCodeSchema.nullable(),
  price: MoneySchema,
  /** Crossed-out price of a discount: one that was really charged before. */
  compareAt: MoneySchema.nullable(),
  taxInclusive: z.boolean(),
  effectiveFrom: IsoDateTimeSchema,
  effectiveTo: IsoDateTimeSchema.nullable(),
  isActive: z.boolean(),
});
export type AdminPricePoint = z.infer<typeof AdminPricePointSchema>;

export const AdminProductSchema = z.object({
  id: IdSchema,
  sku: z.string(),
  type: ProductTypeSchema,
  coins: CoinsSchema.nullable(),
  /** Part of `coins` that is shown as a bonus. Everything is credited as purchased coins (BR-303). */
  displayBonusCoins: CoinsSchema.nullable(),
  isFirstPurchaseOffer: z.boolean(),
  planId: IdSchema.nullable(),
  isActive: z.boolean(),
  sortOrder: z.int(),
  countryCodes: z.array(CountryCodeSchema),
  storeSkus: z.array(
    z.object({
      store: BillingStoreSchema,
      storeProductId: z.string(),
      basePlanId: z.string().nullable(),
      offerId: z.string().nullable(),
      isActive: z.boolean(),
    }),
  ),
  prices: z.array(AdminPricePointSchema),
  /** A web product can be active only while an equal store product is active (BR-413). */
  parity: z.object({ isOk: z.boolean(), missingStores: z.array(BillingStoreSchema) }),
});
export type AdminProduct = z.infer<typeof AdminProductSchema>;
export const AdminProductListSchema = z.object({ items: z.array(AdminProductSchema) });

const PRODUCT_SHAPE = {
  sku: z
    .string()
    .max(64)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
  sortOrder: z.int().min(0).max(10_000).default(0),
  countryCodes: CountryListSchema.default([]),
} as const;
/** A new product is inactive. It can be activated once its store mapping and web price exist. */
export const AdminCreateProductRequestSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('COIN_PACK'),
    ...PRODUCT_SHAPE,
    coins: z.int().min(1).max(1_000_000),
    displayBonusCoins: z.int().min(0).max(1_000_000).nullable().optional(),
    isFirstPurchaseOffer: z.boolean().default(false),
  }),
  z.strictObject({ type: z.literal('SUBSCRIPTION'), ...PRODUCT_SHAPE, planId: IdSchema }),
  z.strictObject({ type: z.literal('PREMIUM_PASS'), ...PRODUCT_SHAPE, planId: IdSchema }),
]);
export type AdminCreateProductRequest = z.infer<typeof AdminCreateProductRequestSchema>;

/** Coins and plan of a product never change: create a new product instead. */
export const AdminUpdateProductRequestSchema = z.strictObject({
  displayBonusCoins: z.int().min(0).max(1_000_000).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.int().min(0).max(10_000).optional(),
  countryCodes: CountryListSchema.optional(),
  note: NoteSchema,
});
export type AdminUpdateProductRequest = z.infer<typeof AdminUpdateProductRequestSchema>;

/** The complete store mapping of a product. */
export const AdminSetStoreSkusRequestSchema = z.strictObject({
  storeSkus: z
    .array(
      z.strictObject({
        store: BillingStoreSchema,
        storeProductId: text(1, 200),
        basePlanId: text(1, 100).nullable().optional(),
        offerId: text(1, 100).nullable().optional(),
        isActive: z.boolean(),
      }),
    )
    .max(20),
});
export type AdminSetStoreSkusRequest = z.infer<typeof AdminSetStoreSkusRequestSchema>;

/**
 * Web price list only. App Store and Google Play prices are set in the stores and read from there (BR-411). A change is a
 * new price, so old payments and reports keep the price they were made with.
 */
export const AdminCreatePriceRequestSchema = z.strictObject({
  /** STRIPE, or GATEWAY for every bank gateway. */
  store: BillingStoreSchema.extract(['STRIPE', 'GATEWAY']),
  /** Null = every country without its own price. */
  countryCode: CountryCodeSchema.nullable(),
  amountMinor: z.int().min(1).max(100_000_000),
  /** Must be higher than `amountMinor`. */
  compareAtMinor: z.int().min(1).max(100_000_000).nullable().optional(),
  currency: CurrencyCodeSchema,
  taxInclusive: z.boolean(),
  /** Absent = now. The price it replaces ends at the same moment. */
  effectiveFrom: IsoDateTimeSchema.optional(),
  note: NoteSchema,
});
export type AdminCreatePriceRequest = z.infer<typeof AdminCreatePriceRequestSchema>;

// ---- plans (A21): Free, Basic, Standard, Premium and others of the owner ------------------------

export const AdminPlanBenefitsSchema = z.strictObject({
  /** Which locked titles the plan opens (BR-601). SELECTED = `contentItems`. */
  contentAccess: PlanContentAccessSchema,
  adExperience: PlanAdExperienceSchema,
  earlyAccess: z.boolean(),
  maxQualityHeight: z.literal([360, 540, 720, 1080]),
  /** Streams at the same time (BR-1421) and signed-in devices (BR-1420). */
  maxStreams: z.int().min(1).max(10),
  maxDevices: z.int().min(1).max(50),
  /** The right to download. The apps show downloads only when they have that feature. */
  downloadsAllowed: z.boolean(),
  /** Credited as purchased coins once per paid period (BR-601). */
  monthlyBonusCoins: z.int().min(0).max(100_000),
});
export type AdminPlanBenefits = z.infer<typeof AdminPlanBenefitsSchema>;

/** SELECTED plans wait until after the MVP: nothing checks their titles yet, and the database refuses them (BR-601). */
const PlanBenefitsEditSchema = AdminPlanBenefitsSchema.extend({
  contentAccess: PlanContentAccessSchema.exclude(['SELECTED']),
});

/** A title, genre or collection that a SELECTED plan includes. */
export const AdminPlanContentItemSchema = z.strictObject({
  kind: z.enum(['SERIES', 'GENRE', 'COLLECTION']),
  id: IdSchema,
});
export type AdminPlanContentItem = z.infer<typeof AdminPlanContentItemSchema>;

export const AdminPlanSchema = z.object({
  id: IdSchema,
  code: z.string(),
  tier: PlanTierSchema,
  /** A person holds one plan per group, so a change of the tier replaces the old plan. */
  planGroup: z.string(),
  /** NONE for the one FREE plan. */
  period: PlanPeriodSchema,
  /** CUSTOM only. */
  periodDays: z.int().nullable(),
  isAutoRenewing: z.boolean(),
  trialDays: z.int(),
  graceDays: z.int(),
  benefits: AdminPlanBenefitsSchema,
  contentItems: z.array(AdminPlanContentItemSchema.extend({ title: z.string() })),
  isActive: z.boolean(),
  sortOrder: z.int(),
  translations: z.array(
    z.object({
      languageCode: LanguageCodeSchema,
      name: z.string(),
      description: z.string().nullable(),
      extraBenefits: z.array(z.string()),
    }),
  ),
  products: z.array(AdminProductSchema),
  activeSubscribers: z.int().min(0),
});
export type AdminPlan = z.infer<typeof AdminPlanSchema>;
export const AdminPlanListSchema = z.object({ items: z.array(AdminPlanSchema) });

const PLAN_EDIT_SHAPE = {
  /** No trial on the web (BR-607). The trials of the stores are set up in their own consoles. */
  trialDays: z.literal(0),
  /** Access after a failed web renewal (BR-623). The stores use their own value. */
  graceDays: z.int().min(0).max(30),
  /** Subscribers keep the benefits of the period they paid for. */
  benefits: PlanBenefitsEditSchema,
  isActive: z.boolean(),
  sortOrder: z.int().min(0).max(10_000),
  translations: z
    .array(
      z.strictObject({
        languageCode: LanguageCodeSchema,
        name: text(1, 80),
        description: text(0, 500).nullable(),
        extraBenefits: z.array(text(1, 120)).max(10).default([]),
      }),
    )
    .min(1)
    .max(50),
} as const;
export const AdminCreatePlanRequestSchema = z
  .strictObject({
    code: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
    /** The seed creates the one FREE plan, which can be edited but not added (BR-600). */
    tier: PlanTierSchema.exclude(['FREE']),
    period: PlanPeriodSchema.exclude(['NONE']),
    /** BR-600. */
    periodDays: z.int().min(1).max(365).nullable(),
    isAutoRenewing: z.boolean(),
    ...PLAN_EDIT_SHAPE,
  })
  .refine((plan) => (plan.period === 'CUSTOM') === (plan.periodDays !== null), {
    path: ['periodDays'],
    error: 'periodDays belongs to CUSTOM plans, and they need it',
  });
export type AdminCreatePlanRequest = z.infer<typeof AdminCreatePlanRequestSchema>;
/** Tier, period and renewal of a plan never change: create a new plan instead. */
export const AdminUpdatePlanRequestSchema = z
  .strictObject({ ...PLAN_EDIT_SHAPE, note: NoteSchema })
  .partial();
export type AdminUpdatePlanRequest = z.infer<typeof AdminUpdatePlanRequestSchema>;

// ---- rules of rewarded unlocks (BR-214..219) ----------------------------------------------------

const REWARD_POLICY_SHAPE = {
  /** Null = every country without its own rule. */
  countryCode: CountryCodeSchema.nullable(),
  /** Null = every platform without its own rule. */
  platform: ClientPlatformSchema.nullable(),
  isEnabled: z.boolean(),
  /** Successful unlocks per account and day over all devices and platforms. 10 by default (D-036). */
  dailyLimit: z.int().min(0).max(100),
  /** Monday to Sunday. Null = no weekly limit. */
  weeklyLimit: z.int().min(1).max(700).nullable(),
  /** Per title and day. Null = no limit per title. */
  titleDailyLimit: z.int().min(1).max(100).nullable(),
  cooldownSeconds: z.int().min(0).max(86_400),
  minAccountAgeHours: z.int().min(0).max(8760),
  requireVerifiedEmail: z.boolean(),
  /** An attempt with a higher risk score is refused (BR-541). */
  maxRiskScore: z.int().min(0).max(100),
  allowedScopes: z.array(UnlockScopeSchema).min(1).max(4),
  durationMode: UnlockDurationModeSchema,
  /** PERIOD only. */
  durationHours: z.int().min(1).max(8760).nullable(),
  /** FIXED_END only. */
  fixedEndAt: IsoDateTimeSchema.nullable(),
} as const;

/**
 * One version of the rules for a country and platform. Versions never change: a save adds one, and unlocks that are running
 * or done keep the version they started with. The most exact row wins: country and platform, country, platform, default.
 */
export const AdminRewardPolicySchema = z.object({
  id: IdSchema,
  version: z.int(),
  ...REWARD_POLICY_SHAPE,
  effectiveFrom: IsoDateTimeSchema,
  retiredAt: IsoDateTimeSchema.nullable(),
  reasonText: z.string(),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminRewardPolicy = z.infer<typeof AdminRewardPolicySchema>;

export const AdminRewardPolicyListQuerySchema = z.object({ includeRetired: queryBoolean().default(false) });
export const AdminRewardPolicyListSchema = z.object({
  /** Zone whose midnight starts a new day: settings `rewards.unlock.reset_time_zone`, then `platform.time_zone`. */
  resetTimeZone: TimeZoneSchema,
  nextResetAt: IsoDateTimeSchema,
  items: z.array(AdminRewardPolicySchema),
});
export type AdminRewardPolicyList = z.infer<typeof AdminRewardPolicyListSchema>;

/** Replaces the current version of the same country and platform now. A lower limit never takes an unlock back. */
export const AdminSetRewardPolicyRequestSchema = z
  .strictObject({ ...REWARD_POLICY_SHAPE, reasonText: text(10, 1000) })
  .refine(
    (rule) =>
      (rule.durationMode === 'PERIOD') === (rule.durationHours !== null) &&
      (rule.durationMode === 'FIXED_END') === (rule.fixedEndAt !== null),
    {
      path: ['durationMode'],
      error: 'PERIOD needs durationHours, FIXED_END needs fixedEndAt, nothing else does',
    },
  );
export type AdminSetRewardPolicyRequest = z.infer<typeof AdminSetRewardPolicyRequestSchema>;

// ---- bundles: titles that one rewarded ad opens together (BR-214) --------------------------------

const BUNDLE_SHAPE = {
  isActive: z.boolean(),
  adUnlockEnabled: z.boolean(),
  startsAt: IsoDateTimeSchema.nullable(),
  endsAt: IsoDateTimeSchema.nullable(),
  translations: z
    .array(
      z.strictObject({
        languageCode: LanguageCodeSchema,
        name: text(1, 120),
        description: text(0, 500).nullable(),
      }),
    )
    .min(1)
    .max(50),
  /** In display order. An attempt that is running keeps the titles it started with. */
  seriesIds: z.array(IdSchema).min(1).max(50),
} as const;
export const AdminBundleSchema = z.object({
  id: IdSchema,
  key: z.string(),
  ...BUNDLE_SHAPE,
  series: z.array(z.object({ id: IdSchema, title: z.string(), contentType: ContentTypeSchema })),
  updatedAt: IsoDateTimeSchema,
});
export type AdminBundle = z.infer<typeof AdminBundleSchema>;
export const AdminBundleListSchema = z.object({ items: z.array(AdminBundleSchema) });
export const AdminCreateBundleRequestSchema = z
  .strictObject({
    key: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
    ...BUNDLE_SHAPE,
  })
  .refine(windowIsValid, WINDOW_ERROR);
export type AdminCreateBundleRequest = z.infer<typeof AdminCreateBundleRequestSchema>;
export const AdminUpdateBundleRequestSchema = z
  .strictObject({ ...BUNDLE_SHAPE, note: NoteSchema })
  .partial()
  .refine(windowIsValid, WINDOW_ERROR);
export type AdminUpdateBundleRequest = z.infer<typeof AdminUpdateBundleRequestSchema>;

// ---- payment providers (BR-416, BR-417) ----------------------------------------------------------

/** Key of a provider: `stripe`, `apple-app-store`, `google-play` or the name of a bank gateway. Never reused. */
export const AdminPaymentProviderKeySchema = z
  .string()
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const PAYMENT_PROVIDER_SHAPE = {
  displayName: text(1, 100),
  /** What the contract with the provider covers. The server offers only what the code adapter can do as well. */
  methods: z.array(PaymentMethodKindSchema).max(PaymentMethodKindSchema.options.length),
  supportsThreeDs: z.boolean(),
  supportsAuthCapture: z.boolean(),
  supportsRefunds: z.boolean(),
  supportsPartialRefunds: z.boolean(),
  supportsRecurring: z.boolean(),
  currencies: z.array(CurrencyCodeSchema).max(50),
  settlementCurrency: CurrencyCodeSchema.nullable(),
  /** Days until the payout. A later one raises SETTLEMENT_OVERDUE. */
  settlementDays: z.int().min(0).max(365).nullable(),
  /** Contract fee, used for estimates until the settlement report names the real one. 290 = 2.9 %. */
  feeBps: z.int().min(0).max(5000).nullable(),
  feeFixedMinor: z.int().min(0).max(1_000_000).nullable(),
  contractRef: text(0, 200).nullable(),
} as const;
export const AdminPaymentProviderSchema = z.object({
  id: IdSchema,
  key: AdminPaymentProviderKeySchema,
  store: BillingStoreSchema,
  /** Code adapter. A provider without a registered adapter cannot leave AWAITING_CONFIGURATION. */
  adapterKey: z.string(),
  status: IntegrationStatusSchema,
  ...PAYMENT_PROVIDER_SHAPE,
  /** Public values such as the merchant id. Secrets are entered on the integrations page. */
  config: z.record(z.string(), z.string()),
  docsUrl: z.string().nullable(),
  /** What staff must know first, for example that a provider opens no accounts for companies in Kyrgyzstan. */
  notes: z.string().nullable().optional(),
  lastCheckedAt: IsoDateTimeSchema.nullable(),
  lastError: z.string().nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminPaymentProvider = z.infer<typeof AdminPaymentProviderSchema>;

/** Where a provider is offered. The most exact country wins; lower `priority` is offered first. */
export const AdminPaymentRouteSchema = z.strictObject({
  providerId: IdSchema,
  /** Null = every country without its own rows. */
  countryCode: CountryCodeSchema.nullable(),
  platform: ClientPlatformSchema,
  productType: ProductTypeSchema,
  priority: z.int().min(0).max(1000),
  isEnabled: z.boolean(),
  /** Needed for a provider other than the store inside an app: the store programme that allows it (BR-400). */
  storePolicyRef: text(1, 512).nullable(),
});
export type AdminPaymentRoute = z.infer<typeof AdminPaymentRouteSchema>;
export const AdminPaymentProviderListSchema = z.object({
  items: z.array(AdminPaymentProviderSchema),
  routes: z.array(AdminPaymentRouteSchema),
  /** Adapters in the running backend, with the fields each one needs. */
  adapters: z.array(z.object({ key: z.string(), name: z.string(), configFields: z.array(z.string()) })),
});
export type AdminPaymentProviderList = z.infer<typeof AdminPaymentProviderListSchema>;

const ProviderConfigSchema = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,63}$/),
  z.string().min(1).max(512),
);
/** Adds a bank gateway in state AWAITING_CONFIGURATION. Stripe and the two stores exist from the start. */
export const AdminCreatePaymentProviderRequestSchema = z.strictObject({
  key: AdminPaymentProviderKeySchema,
  adapterKey: text(1, 48),
  ...PAYMENT_PROVIDER_SHAPE,
  config: ProviderConfigSchema.default({}),
});
export type AdminCreatePaymentProviderRequest = z.infer<typeof AdminCreatePaymentProviderRequestSchema>;
/**
 * SANDBOX uses test credentials and is refused in production; ACTIVE needs a successful connection test. DISABLED stops new
 * payments; running ones, refunds and callbacks still work.
 */
export const AdminUpdatePaymentProviderRequestSchema = z
  .strictObject({
    ...PAYMENT_PROVIDER_SHAPE,
    status: IntegrationStatusSchema.extract(['SANDBOX', 'ACTIVE', 'DISABLED']),
    config: ProviderConfigSchema,
    notes: text(0, 2000).nullable(),
    note: NoteSchema,
  })
  .partial();
export type AdminUpdatePaymentProviderRequest = z.infer<typeof AdminUpdatePaymentProviderRequestSchema>;
/** The complete routing table of one provider. */
export const AdminSetPaymentRoutesRequestSchema = z.strictObject({
  routes: z.array(AdminPaymentRouteSchema.omit({ providerId: true })).max(500),
  note: NoteSchema,
});
export type AdminSetPaymentRoutesRequest = z.infer<typeof AdminSetPaymentRoutesRequestSchema>;

// ---- promotions (A35) --------------------------------------------------------------------------

export const AdminPromotionListQuerySchema = pageQuery({
  q: z.string().trim().min(1).max(200).optional(),
  type: PromotionTypeSchema.optional(),
  status: queryList(PromotionStatusSchema).optional(),
  sort: sortBy(['startsAt', 'endsAt', 'createdAt'], '-startsAt'),
});

export const AdminPromotionSchema = z.object({
  id: IdSchema,
  type: PromotionTypeSchema,
  status: PromotionStatusSchema,
  name: z.string(),
  description: z.string().nullable(),
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema,
  countryCodes: z.array(CountryCodeSchema),
  newUsersOnly: z.boolean(),
  coinsPerRedemption: CoinsSchema.nullable(),
  bonusExpiryDays: z.int().nullable(),
  premiumDays: z.int().nullable(),
  planId: IdSchema.nullable(),
  includesEarlyAccess: z.boolean(),
  maxRedemptions: z.int().nullable(),
  redemptionCount: z.int().min(0),
  coinBudgetCap: CoinsSchema.nullable(),
  issuedCoins: CoinsSchema,
  codeCount: z.int().min(0),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminPromotion = z.infer<typeof AdminPromotionSchema>;
export const AdminPromotionPageSchema = pageOf(AdminPromotionSchema);
export const AdminPromotionDetailSchema = AdminPromotionSchema.extend({
  targets: z.array(
    z.discriminatedUnion('scope', [
      z.object({ scope: z.literal('SERIES'), seriesId: IdSchema, title: z.string() }),
      z.object({ scope: z.literal('EPISODE'), episode: AdminEpisodeRefSchema }),
    ]),
  ),
});
export type AdminPromotionDetail = z.infer<typeof AdminPromotionDetailSchema>;

const PromoTargetIdsSchema = z.array(IdSchema).max(500);
const MaxRedemptionsSchema = z.int().min(1).max(10_000_000).nullable();
/** Values of a promotion by field. Creation picks the fields of one type; an update may name any of them. */
const PROMO_FIELDS = {
  coinsPerRedemption: z.int().min(1).max(100_000),
  /** BR-222, BR-320. */
  bonusExpiryDays: z.int().min(7).max(365),
  /** Every coin promotion has one (BR-225). */
  coinBudgetCap: z.int().min(1).max(1_000_000_000),
  /** BR-612. */
  premiumDays: z.int().min(1).max(365),
  planId: IdSchema,
} as const;
const PROMO_COMMON_SHAPE = {
  name: text(1, 200),
  description: text(0, 1000).nullable().optional(),
  startsAt: IsoDateTimeSchema,
  endsAt: IsoDateTimeSchema,
  countryCodes: CountryListSchema.default([]),
  /** Accounts up to 7 days old (BR-221). */
  newUsersOnly: z.boolean().default(false),
} as const;

/** Creates a draft. changePromotionStatus starts it. */
export const AdminCreatePromotionRequestSchema = z
  .discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('FREE_WINDOW'),
      ...PROMO_COMMON_SHAPE,
      seriesIds: PromoTargetIdsSchema.default([]),
      episodeIds: PromoTargetIdsSchema.default([]),
      includesEarlyAccess: z.boolean().default(false),
    }),
    z.strictObject({
      type: z.literal('CODE_COINS'),
      ...PROMO_COMMON_SHAPE,
      maxRedemptions: MaxRedemptionsSchema,
      coinsPerRedemption: PROMO_FIELDS.coinsPerRedemption,
      bonusExpiryDays: PROMO_FIELDS.bonusExpiryDays.default(30),
      coinBudgetCap: PROMO_FIELDS.coinBudgetCap,
    }),
    z.strictObject({
      type: z.literal('CODE_UNLOCK'),
      ...PROMO_COMMON_SHAPE,
      maxRedemptions: MaxRedemptionsSchema,
      episodeIds: PromoTargetIdsSchema.min(1),
    }),
    z.strictObject({
      type: z.literal('CODE_PREMIUM'),
      ...PROMO_COMMON_SHAPE,
      maxRedemptions: MaxRedemptionsSchema,
      premiumDays: PROMO_FIELDS.premiumDays,
      planId: PROMO_FIELDS.planId,
    }),
  ])
  .refine(windowIsValid, WINDOW_ERROR)
  .refine((promo) => promo.type !== 'FREE_WINDOW' || promo.seriesIds.length + promo.episodeIds.length > 0, {
    path: ['seriesIds'],
    error: 'A free window needs at least one series or episode',
  });
export type AdminCreatePromotionRequest = z.infer<typeof AdminCreatePromotionRequestSchema>;

/**
 * A draft accepts every field of its type. Once started, only name, description, `endsAt`, `countryCodes`,
 * `maxRedemptions` and `coinBudgetCap` can change (INVALID_STATE).
 */
export const AdminUpdatePromotionRequestSchema = z
  .strictObject({
    name: text(1, 200),
    description: text(0, 1000).nullable(),
    startsAt: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema,
    countryCodes: CountryListSchema,
    newUsersOnly: z.boolean(),
    includesEarlyAccess: z.boolean(),
    maxRedemptions: MaxRedemptionsSchema,
    ...PROMO_FIELDS,
    seriesIds: PromoTargetIdsSchema,
    episodeIds: PromoTargetIdsSchema,
  })
  .partial()
  .refine(windowIsValid, WINDOW_ERROR);
export type AdminUpdatePromotionRequest = z.infer<typeof AdminUpdatePromotionRequestSchema>;

/** ENDED is final. EXHAUSTED is set by the server when the coin budget is used up. */
export const AdminChangePromotionStatusRequestSchema = z.strictObject({
  status: PromotionStatusSchema.extract(['ACTIVE', 'PAUSED', 'ENDED']),
  note: NoteSchema,
});
export type AdminChangePromotionStatusRequest = z.infer<typeof AdminChangePromotionStatusRequestSchema>;

export const AdminPromoCodeListQuerySchema = pageQuery({
  q: z.string().trim().max(32).optional(),
  isActive: queryBoolean().optional(),
});
export const AdminPromoCodeSchema = z.object({
  id: IdSchema,
  code: z.string(),
  maxRedemptions: z.int().nullable(),
  redemptionCount: z.int().min(0),
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type AdminPromoCode = z.infer<typeof AdminPromoCodeSchema>;
export const AdminPromoCodePageSchema = pageOf(AdminPromoCodeSchema);

/** Codes are case-insensitive, 4 to 32 characters. Generated parts avoid characters that look alike. */
export const AdminCreatePromoCodesRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('CUSTOM'),
    code: z.string().regex(/^[A-Za-z0-9_-]{4,32}$/),
    maxRedemptions: MaxRedemptionsSchema,
  }),
  z.strictObject({
    mode: z.literal('GENERATED'),
    count: z.int().min(1).max(10_000),
    prefix: z
      .string()
      .regex(/^[A-Za-z0-9_-]{0,12}$/)
      .default(''),
    /** Per code. */
    maxRedemptions: MaxRedemptionsSchema,
  }),
]);
export type AdminCreatePromoCodesRequest = z.infer<typeof AdminCreatePromoCodesRequestSchema>;
export const AdminCreatePromoCodesResultSchema = z.object({
  created: z.int().min(0),
  /** The first 100. The whole batch is an export of PROMO_CODES. */
  codes: z.array(AdminPromoCodeSchema),
});
export const AdminUpdatePromoCodeRequestSchema = z.strictObject({ isActive: z.boolean() });

// ---- tasks and reward review (A19) -------------------------------------------------------------

/**
 * Conditions are a closed list of server-recorded facts, so a prohibited task (rate the app, install another app, grant
 * a permission, buy something) cannot be created (BR-461, BR-462, BR-465). `target` of the task is the count to reach.
 * The ids narrow a condition; they are stored as `TaskConditionParams` (wallet.ts).
 */
export const AdminTaskConditionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('PLAYBACK_COMPLETE_COUNT'),
    seriesId: IdSchema.optional(),
    genreId: IdSchema.optional(),
  }),
  z.strictObject({
    type: z.literal('WATCH_SECONDS'),
    seriesId: IdSchema.optional(),
    genreId: IdSchema.optional(),
  }),
  z.strictObject({ type: z.literal('DISTINCT_SERIES_STARTED'), genreId: IdSchema.optional() }),
  z.strictObject({ type: z.literal('FOLLOW_SERIES'), seriesId: IdSchema.optional() }),
  z.strictObject({ type: z.literal('DAILY_CHECKIN_STREAK') }),
  z.strictObject({ type: z.literal('PROFILE_COMPLETED') }),
  z.strictObject({ type: z.literal('EMAIL_VERIFIED') }),
]);
export type AdminTaskCondition = z.infer<typeof AdminTaskConditionSchema>;

export const AdminTaskSchema = z.object({
  id: IdSchema,
  code: z.string(),
  recurrence: TaskRecurrenceSchema,
  condition: AdminTaskConditionSchema,
  target: z.int(),
  rewardCoins: CoinsSchema,
  activeFrom: IsoDateTimeSchema,
  activeTo: IsoDateTimeSchema.nullable(),
  /** Empty = all. */
  platforms: z.array(ClientPlatformSchema),
  countryCodes: z.array(CountryCodeSchema),
  minAppVersion: z.string().nullable(),
  sortOrder: z.int(),
  isActive: z.boolean(),
  translations: z.array(
    z.object({ languageCode: LanguageCodeSchema, title: z.string(), description: z.string().nullable() }),
  ),
  claims: z.int().min(0),
});
export type AdminTask = z.infer<typeof AdminTaskSchema>;
export const AdminTaskListSchema = z.object({ items: z.array(AdminTaskSchema) });

const TASK_EDIT_SHAPE = {
  target: z.int().min(1).max(1_000_000),
  rewardCoins: z.int().min(1).max(10_000),
  activeFrom: IsoDateTimeSchema,
  activeTo: IsoDateTimeSchema.nullable(),
  platforms: z.array(ClientPlatformSchema).max(ClientPlatformSchema.options.length),
  countryCodes: CountryListSchema,
  minAppVersion: z
    .string()
    .max(32)
    .regex(/^\d+(\.\d+){0,2}$/)
    .nullable(),
  sortOrder: z.int().min(0).max(10_000),
  isActive: z.boolean(),
  translations: z
    .array(
      z.strictObject({
        languageCode: LanguageCodeSchema,
        title: text(1, 120),
        description: text(0, 500).nullable(),
      }),
    )
    .min(1)
    .max(50),
} as const;
const taskWindowIsValid = (task: { activeFrom?: string; activeTo?: string | null }) =>
  windowIsValid({ startsAt: task.activeFrom, endsAt: task.activeTo });
const TASK_WINDOW_ERROR = { ...WINDOW_ERROR, path: ['activeTo'] };
export const AdminCreateTaskRequestSchema = z
  .strictObject({
    code: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
    recurrence: TaskRecurrenceSchema,
    condition: AdminTaskConditionSchema,
    ...TASK_EDIT_SHAPE,
  })
  .refine(taskWindowIsValid, TASK_WINDOW_ERROR);
export type AdminCreateTaskRequest = z.infer<typeof AdminCreateTaskRequestSchema>;
/** Recurrence and condition never change: create a new task. `isActive: false` retires one. */
export const AdminUpdateTaskRequestSchema = z
  .strictObject(TASK_EDIT_SHAPE)
  .partial()
  .refine(taskWindowIsValid, TASK_WINDOW_ERROR);
export type AdminUpdateTaskRequest = z.infer<typeof AdminUpdateTaskRequestSchema>;

/** `status=HELD` is the risk review queue (BR-541). */
export const AdminRewardListQuerySchema = pageQuery({
  status: RewardStatusSchema.optional(),
  source: RewardSourceSchema.optional(),
  userId: IdSchema.optional(),
  includeTest: queryBoolean().default(false),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['createdAt', 'riskScore'], '-createdAt'),
});

const HELD_REVIEW_SHAPE = {
  heldReason: z.string().nullable(),
  /** For staff only. People see a generic message (BR-545). */
  signals: z.array(z.object({ signal: z.string(), points: z.int().nullable() })),
  /** 7 days after the hold. */
  reviewDueAt: IsoDateTimeSchema.nullable(),
  reviewedBy: AdminStaffRefSchema.nullable(),
  reviewedAt: IsoDateTimeSchema.nullable(),
} as const;
export const AdminRewardSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  source: RewardSourceSchema,
  amount: CoinsSchema,
  status: RewardStatusSchema,
  riskScore: z.int().nullable(),
  ...HELD_REVIEW_SHAPE,
  isTest: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type AdminReward = z.infer<typeof AdminRewardSchema>;
export const AdminRewardPageSchema = pageOf(AdminRewardSchema);

export const AdminReferralListQuerySchema = pageQuery({
  status: ReferralStatusSchema.optional(),
  userId: IdSchema.optional(),
  sort: sortBy(['appliedAt'], '-appliedAt'),
});
export const AdminReferralSchema = z.object({
  id: IdSchema,
  referrer: AdminUserRefSchema,
  referee: AdminUserRefSchema,
  status: ReferralStatusSchema,
  appliedAt: IsoDateTimeSchema,
  qualifiedAt: IsoDateTimeSchema.nullable(),
  creditedAt: IsoDateTimeSchema.nullable(),
  ...HELD_REVIEW_SHAPE,
});
export type AdminReferral = z.infer<typeof AdminReferralSchema>;
export const AdminReferralPageSchema = pageOf(AdminReferralSchema);

/** CREDIT pays the amount that was fixed when the reward was held. */
export const AdminDecideHeldRewardRequestSchema = z.strictObject({
  decision: z.enum(['CREDIT', 'REJECT']),
  note: text(10, 1000),
});
export type AdminDecideHeldRewardRequest = z.infer<typeof AdminDecideHeldRewardRequestSchema>;

// ---- advertising (A20) -------------------------------------------------------------------------

export const AdminAdPlacementSchema = z.object({
  id: IdSchema,
  key: z.string(),
  format: AdFormatSchema,
  platform: ClientPlatformSchema,
  network: AdNetworkSchema,
  adUnitId: z.string(),
  isTestUnit: z.boolean(),
  /** False = kill switch of this placement. */
  enabled: z.boolean(),
  /** Null = the policy value applies. */
  rewardAmount: CoinsSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminAdPlacement = z.infer<typeof AdminAdPlacementSchema>;

/** Caps, rewards and regions per format. `countryCode: null` is the default for every other country. */
const AD_RULE_KEY_SHAPE = {
  format: AdFormatSchema,
  countryCode: CountryCodeSchema.nullable(),
  ruleType: AdRuleTypeSchema,
} as const;
export const AdminAdRuleSchema = z.object({ ...AD_RULE_KEY_SHAPE, value: z.int() });
export type AdminAdRule = z.infer<typeof AdminAdRuleSchema>;

/**
 * What proves a view to this server. SERVER_VERIFIED: a signed callback or the API of the network. CLIENT_ATTESTED: only the
 * app or the browser says so, and that can be forged (BR-521).
 */
export const AdProofLevelSchema = z.enum(['SERVER_VERIFIED', 'CLIENT_ATTESTED']);
export type AdProofLevel = z.infer<typeof AdProofLevelSchema>;
export const adProofLevel = (method: AdVerificationMethod): AdProofLevel =>
  method === 'NONE' ? 'CLIENT_ATTESTED' : 'SERVER_VERIFIED';

/**
 * One ad network on one platform; web, Android and iOS are configured separately. It may unlock content only when the
 * owner confirmed that the current policy of the network allows it (BR-503, BR-520), and the server can verify a view or the
 * owner accepted by name that it cannot (BR-521).
 */
export const AdminAdProviderSchema = z.object({
  id: IdSchema,
  platform: ClientPlatformSchema,
  network: AdNetworkSchema,
  status: IntegrationStatusSchema,
  verificationMethod: AdVerificationMethodSchema,
  proofLevel: AdProofLevelSchema.optional(),
  contentUnlockApproved: z.boolean(),
  /** The owner lets views without a server proof open content. The panel shows the risk next to it. */
  clientAttestedAllowed: z.boolean().optional(),
  clientAttestedAllowedAt: IsoDateTimeSchema.nullable().optional(),
  policyCheckedAt: IsoDateTimeSchema.nullable(),
  policySourceUrl: z.string().nullable(),
  policyNotes: z.string().nullable(),
  /** Lower is tried first. */
  priority: z.int(),
  /** Public ids such as the app id. Secrets are entered on the integrations page. */
  config: z.record(z.string(), z.string()),
  lastCheckedAt: IsoDateTimeSchema.nullable(),
  lastError: z.string().nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminAdProvider = z.infer<typeof AdminAdProviderSchema>;
export const AdminUpdateAdProviderRequestSchema = z
  .strictObject({
    status: IntegrationStatusSchema.extract(['SANDBOX', 'ACTIVE', 'DISABLED']),
    /** True needs `policySourceUrl`: the page of the network that allows "watch an ad to open an episode". */
    contentUnlockApproved: z.boolean(),
    /** Only the owner, after a fresh sign-in, and only for a network without a server proof. Off by default (BR-521). */
    clientAttestedAllowed: z.boolean(),
    policySourceUrl: z
      .url({ protocol: /^https$/ })
      .max(512)
      .nullable(),
    policyNotes: text(0, 2000).nullable(),
    priority: z.int().min(0).max(1000),
    config: ProviderConfigSchema,
    note: NoteSchema,
  })
  .partial();
export type AdminUpdateAdProviderRequest = z.infer<typeof AdminUpdateAdProviderRequestSchema>;

export const AdminAdConfigSchema = z.object({
  providers: z.array(AdminAdProviderSchema),
  placements: z.array(AdminAdPlacementSchema),
  rules: z.array(AdminAdRuleSchema),
  /** Regions where ads need a consent dialog, and whether one is configured there (MR-17). */
  consent: z.array(z.object({ region: z.enum(['EEA', 'UK', 'CH']), isReady: z.boolean() })),
});
export type AdminAdConfig = z.infer<typeof AdminAdConfigSchema>;

const PLACEMENT_EDIT_SHAPE = {
  adUnitId: text(1, 200),
  isTestUnit: z.boolean(),
  enabled: z.boolean(),
  /** BR-514. */
  rewardAmount: z.int().min(1).max(1000).nullable(),
} as const;
export const AdminCreateAdPlacementRequestSchema = z.strictObject({
  key: z
    .string()
    .max(64)
    .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
  format: AdFormatSchema,
  platform: ClientPlatformSchema,
  network: AdNetworkSchema,
  ...PLACEMENT_EDIT_SHAPE,
});
export type AdminCreateAdPlacementRequest = z.infer<typeof AdminCreateAdPlacementRequestSchema>;
export const AdminUpdateAdPlacementRequestSchema = z
  .strictObject({ ...PLACEMENT_EDIT_SHAPE, note: NoteSchema })
  .partial();
export type AdminUpdateAdPlacementRequest = z.infer<typeof AdminUpdateAdPlacementRequestSchema>;

/** The setting whose bounds apply to a rule type. */
const AD_RULE_SETTING: Partial<Record<AdRuleType, SettingKey>> = {
  REWARD_AMOUNT: 'ads.rewarded.reward_amount',
  USER_HOURLY: 'ads.rewarded.hourly_cap',
  USER_DAILY: 'ads.rewarded.daily_cap',
  COOLDOWN_SECONDS: 'ads.rewarded.cooldown_s',
  DEVICE_DAILY: 'ads.rewarded.device_daily_cap',
  SESSION_TTL_MINUTES: 'ads.rewarded.session_ttl_min',
  WEB_HOURLY: 'ads.web_rewarded.hourly_cap',
  WEB_DAILY: 'ads.web_rewarded.daily_cap',
  INTERSTITIAL_EVERY_N_BOUNDARIES: 'ads.interstitial.every_n_boundaries',
  INTERSTITIAL_MIN_GAP_MIN: 'ads.interstitial.min_gap_min',
  INTERSTITIAL_MINOR_MIN_GAP_MIN: 'ads.interstitial.minor_min_gap_min',
};
/** Rule types without a setting: REGION_ENABLED is 0 or 1; the others have no documented range (sanity bounds). */
const AD_RULE_MAX: Partial<Record<AdRuleType, number>> = {
  REGION_ENABLED: 1,
  NEW_ACCOUNT_TOTAL: 100,
  INTERSTITIAL_FIRST_N_EPISODES: 100,
  INTERSTITIAL_INSTALL_GRACE_MIN: 1440,
};
export const AdminUpdateAdRulesRequestSchema = z.strictObject({
  set: z
    .array(
      z.strictObject({ ...AD_RULE_KEY_SHAPE, value: z.int().min(0) }).superRefine((rule, ctx) => {
        const key = AD_RULE_SETTING[rule.ruleType];
        const isValid = key
          ? settingSpec(key).schema.safeParse(rule.value).success
          : rule.value <= (AD_RULE_MAX[rule.ruleType] ?? 0);
        if (!isValid) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Value is out of range' });
      }),
    )
    .max(500),
  /** Country overrides to delete. Defaults cannot be deleted. */
  remove: z.array(z.strictObject({ ...AD_RULE_KEY_SHAPE, countryCode: CountryCodeSchema })).max(500),
  note: NoteSchema,
});
export type AdminUpdateAdRulesRequest = z.infer<typeof AdminUpdateAdRulesRequestSchema>;

// ---- feature flags and kill switches (A32) -----------------------------------------------------

/** Where a flag applies. Null = no restriction. */
export const AdminFlagRulesSchema = z.strictObject({
  platforms: z.array(ClientPlatformSchema).min(1).max(ClientPlatformSchema.options.length).nullable(),
  countries: z.array(CountryCodeSchema).min(1).max(250).nullable(),
  percentage: z.int().min(0).max(100).nullable(),
});
export type AdminFlagRules = z.infer<typeof AdminFlagRulesSchema>;

export const AdminFlagSchema = z.object({
  key: FeatureFlagKeySchema,
  description: z.string(),
  /** True = the capability is available. Switching a kill switch to false stops it. */
  enabled: z.boolean(),
  isKillSwitch: z.boolean(),
  rules: AdminFlagRulesSchema,
  updatedBy: AdminStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type AdminFlag = z.infer<typeof AdminFlagSchema>;
export const AdminFlagListSchema = z.object({ items: z.array(AdminFlagSchema) });
export const AdminFlagParamsSchema = z.object({ flagKey: FeatureFlagKeySchema });

export const AdminUpdateFlagRequestSchema = z.strictObject({
  enabled: z.boolean(),
  /** Absent = unchanged. */
  rules: AdminFlagRulesSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
});
export type AdminUpdateFlagRequest = z.infer<typeof AdminUpdateFlagRequestSchema>;

// ---- legal documents (A32) ---------------------------------------------------------------------

export const AdminLegalDocumentListQuerySchema = pageQuery({
  docType: LegalDocTypeSchema.optional(),
  locale: LanguageCodeSchema.optional(),
  isPublished: queryBoolean().optional(),
});

/** The text of one version in one language. A version goes live in all its languages at once. */
export const AdminLegalDocumentSchema = z.object({
  id: IdSchema,
  docType: LegalDocTypeSchema,
  version: z.string(),
  /** New major number: everybody must accept it before the next purchase, reward or unlock (BR-1411). */
  isMajorChange: z.boolean(),
  locale: LanguageCodeSchema,
  title: z.string(),
  effectiveAt: IsoDateTimeSchema,
  /** Null = draft. Published texts cannot change. */
  publishedAt: IsoDateTimeSchema.nullable(),
  acceptances: z.int().min(0),
  createdBy: AdminStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type AdminLegalDocument = z.infer<typeof AdminLegalDocumentSchema>;
export const AdminLegalDocumentPageSchema = pageOf(AdminLegalDocumentSchema);
export const AdminLegalDocumentDetailSchema = AdminLegalDocumentSchema.extend({ bodyMarkdown: z.string() });
export type AdminLegalDocumentDetail = z.infer<typeof AdminLegalDocumentDetailSchema>;

const LEGAL_TEXT_SHAPE = {
  title: text(1, 200),
  bodyMarkdown: text(1, 200_000),
  effectiveAt: IsoDateTimeSchema,
} as const;
export const AdminCreateLegalDocumentRequestSchema = z.strictObject({
  ...LegalVersionRefSchema.shape,
  locale: LanguageCodeSchema,
  ...LEGAL_TEXT_SHAPE,
});
export type AdminCreateLegalDocumentRequest = z.infer<typeof AdminCreateLegalDocumentRequestSchema>;
export const AdminUpdateLegalDocumentRequestSchema = z.strictObject(LEGAL_TEXT_SHAPE).partial();
export type AdminUpdateLegalDocumentRequest = z.infer<typeof AdminUpdateLegalDocumentRequestSchema>;
export const AdminPublishLegalVersionRequestSchema = z.strictObject({
  ...LegalVersionRefSchema.shape,
  confirmIrreversible: IrreversibleSchema,
});
export type AdminPublishLegalVersionRequest = z.infer<typeof AdminPublishLegalVersionRequestSchema>;
export const AdminPublishLegalVersionResultSchema = z.object({
  documents: z.array(AdminLegalDocumentSchema),
  /** Interface languages without a text of this version. */
  missingLocales: z.array(LanguageCodeSchema),
  usersToAccept: z.int().min(0),
});

// ---- integrations (A32) ------------------------------------------------------------------------

/** Services that need credentials (D-007), with the permission that may touch them. */
export const ADMIN_INTEGRATIONS = {
  stripe: 'platform.payment_provider.manage',
  'apple-app-store': 'platform.payment_provider.manage',
  'google-play': 'platform.payment_provider.manage',
  admob: 'platform.ads.edit',
  'google-ad-manager': 'platform.ads.edit',
  applixir: 'platform.ads.edit',
  'yandex-ads': 'platform.ads.edit',
  'google-sign-in': 'platform.integration.manage',
  'apple-sign-in': 'platform.integration.manage',
  'consent-platform': 'platform.integration.manage',
  email: 'platform.integration.manage',
  'push-fcm': 'platform.integration.manage',
  'push-apns': 'platform.integration.manage',
  storage: 'platform.integration.manage',
  streaming: 'platform.integration.manage',
  cdn: 'platform.integration.manage',
  'malware-scanner': 'platform.integration.manage',
  'fx-rates': 'platform.integration.manage',
  'google-search-console': 'platform.integration.manage',
  'bing-webmaster': 'platform.integration.manage',
  'google-analytics': 'platform.integration.manage',
  // The two sellers of the paid model HappyWan (D-045). Owner only, like every provider key of the AI gateway.
  'fal-ai': 'ai.credential.manage',
  'alibaba-model-studio': 'ai.credential.manage',
} as const satisfies Record<string, PermissionName>;

/** A key of ADMIN_INTEGRATIONS, or `gateway-{key}` for the bank gateway with that key in payment_providers. */
export const AdminIntegrationKeySchema = z
  .string()
  .max(64)
  .refine((key) => Object.hasOwn(ADMIN_INTEGRATIONS, key) || /^gateway-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key), {
    error: 'Unknown integration',
  });
export type AdminIntegrationKey = z.infer<typeof AdminIntegrationKeySchema>;

/** The integration routes are open to the holders of any of these; the service checks the one of the key. */
export const ADMIN_INTEGRATION_PERMISSIONS: readonly PermissionName[] = [
  ...new Set<PermissionName>(Object.values(ADMIN_INTEGRATIONS)),
];
export function integrationPermission(key: AdminIntegrationKey): PermissionName {
  if (key.startsWith('gateway-')) return 'platform.payment_provider.manage';
  return ADMIN_INTEGRATIONS[key as keyof typeof ADMIN_INTEGRATIONS];
}

export const AdminIntegrationParamsSchema = z.object({ integrationKey: AdminIntegrationKeySchema });

export const AdminIntegrationSchema = z.object({
  key: AdminIntegrationKeySchema,
  status: IntegrationStatusSchema,
  /** Test credentials. Environments other than production accept nothing else (BR-806). */
  isTestMode: z.boolean(),
  fields: z.array(
    z.object({
      name: z.string(),
      isRequired: z.boolean(),
      isSecret: z.boolean(),
      isSet: z.boolean(),
      /** Value of a public field; for a secret only a hint such as `...a1B2`. A secret is never returned. */
      display: z.string().nullable(),
      /** ENVIRONMENT = set by the deployment and read-only here. */
      source: z.enum(['ADMIN', 'ENVIRONMENT']),
    }),
  ),
  /** Address to register at the provider for its signed callbacks. */
  webhookUrl: z.string().nullable(),
  lastCheckedAt: IsoDateTimeSchema.nullable(),
  lastError: z.string().nullable(),
  updatedBy: AdminStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type AdminIntegration = z.infer<typeof AdminIntegrationSchema>;
export const AdminIntegrationListSchema = z.object({ items: z.array(AdminIntegrationSchema) });

/** Write-only. Only the named fields change; null deletes a value. */
export const AdminConfigureIntegrationRequestSchema = z.strictObject({
  values: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,63}$/), z.string().min(1).max(16_384).nullable()),
});
export type AdminConfigureIntegrationRequest = z.infer<typeof AdminConfigureIntegrationRequestSchema>;

/** Result of a free status call to the provider. */
export const AdminIntegrationTestSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.int().nullable(),
  message: z.string().nullable(),
  checkedAt: IsoDateTimeSchema,
});
export type AdminIntegrationTest = z.infer<typeof AdminIntegrationTestSchema>;

// ---- recommendation weights (A32, BR-903, BR-913) ----------------------------------------------

const RANKING_SHAPE = {
  weights: RankingWeightsSchema,
  coldStartWeights: RankingWeightsSchema,
  explorationEveryN: z.int().min(2).max(100),
} as const;
export const AdminRankingConfigSchema = z.object({
  id: IdSchema,
  version: z.int(),
  ...RANKING_SHAPE,
  isActive: z.boolean(),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  activatedAt: IsoDateTimeSchema.nullable(),
});
export type AdminRankingConfig = z.infer<typeof AdminRankingConfigSchema>;
export const AdminRankingConfigPageSchema = pageOf(AdminRankingConfigSchema);
export const AdminCreateRankingConfigRequestSchema = z.strictObject({ ...RANKING_SHAPE, note: NoteSchema });
export type AdminCreateRankingConfigRequest = z.infer<typeof AdminCreateRankingConfigRequestSchema>;

// ---- tester allowlist (A32, BR-804) ------------------------------------------------------------

export const AdminTesterSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema.nullable(),
  email: z.string().nullable(),
  /** Null = every store. */
  store: BillingStoreSchema.nullable(),
  note: z.string().nullable(),
  addedBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminTester = z.infer<typeof AdminTesterSchema>;
export const AdminTesterPageSchema = pageOf(AdminTesterSchema);
export const AdminAddTesterRequestSchema = z
  .strictObject({
    userId: IdSchema.optional(),
    email: EmailSchema.optional(),
    store: BillingStoreSchema.nullable().optional(),
    note: text(0, 500).optional(),
  })
  .refine((entry) => (entry.userId === undefined) !== (entry.email === undefined), {
    error: 'Give either userId or email',
  });
export type AdminAddTesterRequest = z.infer<typeof AdminAddTesterRequestSchema>;

// ---- audit log (A31) ---------------------------------------------------------------------------

export const AdminAuditListQuerySchema = pageQuery(
  {
    actorId: IdSchema.optional(),
    /** Exact action, or a group that ends with a dot: `finance.`. */
    action: z.string().max(96).optional(),
    entityType: z.string().max(64).optional(),
    entityId: z.string().max(64).optional(),
    result: AuditResultSchema.optional(),
    /** Records marked as self-approval (ROLE-005). */
    flagged: queryBoolean().optional(),
    requestId: z.string().max(128).optional(),
    ...DATE_RANGE_SHAPE,
    /** The calendar of `from` and `to`: the staff member's own zone. Without it the days are UTC days. */
    timeZone: TimeZoneSchema.optional(),
    sort: sortBy(['seq'], '-seq'),
  },
  { defaultLimit: 50 },
);

export const AdminAuditRecordSchema = z.object({
  id: IdSchema,
  seq: z.int(),
  occurredAt: IsoDateTimeSchema,
  actor: z.object({
    type: ActorTypeSchema,
    id: IdSchema.nullable(),
    displayName: z.string().nullable(),
    /** Roles at the time of the action. */
    roles: z.array(z.string()),
  }),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  reasonCode: AdminReasonCodeSchema.nullable(),
  reasonText: z.string().nullable(),
  approvalId: IdSchema.nullable(),
  requestId: z.string().nullable(),
  ipHash: z.string().nullable(),
  result: AuditResultSchema,
  flagged: z.boolean(),
});
export type AdminAuditRecord = z.infer<typeof AdminAuditRecordSchema>;
export const AdminAuditPageSchema = pageOf(AdminAuditRecordSchema);
export const AdminAuditDetailSchema = AdminAuditRecordSchema.extend({
  changes: z.array(AdminFieldChangeSchema),
  userAgent: z.string().nullable(),
  /** Links of the hash chain (BR-857). */
  prevHash: z.string().nullable(),
  hash: z.string().nullable(),
});
export type AdminAuditDetail = z.infer<typeof AdminAuditDetailSchema>;

export const AdminAuditChainSchema = z.object({
  state: z.enum(['VERIFIED', 'BROKEN', 'RUNNING', 'NEVER_CHECKED']),
  checkedAt: IsoDateTimeSchema.nullable(),
  checkedRecords: z.int().min(0),
  /** First record whose hash does not match. */
  brokenAtSeq: z.int().nullable(),
});
export type AdminAuditChain = z.infer<typeof AdminAuditChainSchema>;

// ---- exports and scheduled reports (A30 and every "Export" button) -----------------------------

/**
 * Reports that can be exported as CSV, XLSX or PDF, with the permission each one needs. `filters` takes the query
 * parameters of the list or report that the export copies. The full financial reports are for the owner only.
 */
export const ADMIN_EXPORTS = {
  USERS: 'users.privacy.manage',
  AUDIT_LOGS: 'audit.export',
  PROMO_CODES: 'economy.config.edit',
  PAYMENTS: 'finance.operations.export',
  REFUNDS: 'finance.operations.export',
  SUBSCRIPTIONS: 'finance.operations.export',
  WALLET_LEDGER: 'finance.operations.export',
  EXPENSES: 'finance.operations.export',
  SETTLEMENTS: 'finance.operations.export',
  BANK_STATEMENT: 'finance.operations.export',
  RECONCILIATION: 'finance.operations.export',
  REWARDED_UNLOCKS: 'finance.operations.export',
  REVENUE: 'finance.report.export',
  AD_REVENUE: 'finance.report.export',
  CASH_FLOW: 'finance.report.export',
  PROFITABILITY: 'finance.report.export',
  OWNER_SUMMARY: 'finance.report.export',
  MARKETING: 'marketing.read',
  VIEWER_ANALYTICS: 'analytics.platform.read',
  CONTENT_ANALYTICS: 'analytics.content.read',
  PRODUCTION_ANALYTICS: 'analytics.production.read',
  TRUST_ANALYTICS: 'analytics.trust.read',
} as const satisfies Record<string, PermissionName>;
export type AdminExportReport = keyof typeof ADMIN_EXPORTS;
export const AdminExportReportSchema = z.enum(
  Object.keys(ADMIN_EXPORTS) as [AdminExportReport, ...AdminExportReport[]],
);
/** Any of these opens the export routes; the service then checks the permission of the report. */
export const ADMIN_EXPORT_PERMISSIONS: readonly PermissionName[] = [...new Set(Object.values(ADMIN_EXPORTS))];

const EXPORT_SHAPE = {
  report: AdminExportReportSchema,
  format: ExportFormatSchema,
  filters: z.record(z.string().max(64), z.union([z.string().max(512), z.number(), z.boolean()])),
} as const;
export const AdminCreateExportRequestSchema = z.strictObject({
  ...EXPORT_SHAPE,
  /** Needs `analytics.test_data.read`. File name and header then say TEST DATA INCLUDED (BR-805). */
  includeTest: z.boolean().default(false),
  timeZone: TimeZoneSchema.default('UTC'),
});
export type AdminCreateExportRequest = z.infer<typeof AdminCreateExportRequestSchema>;

export const AdminExportListQuerySchema = pageQuery({ report: AdminExportReportSchema.optional() });
export const AdminExportSchema = z.object({
  id: IdSchema,
  ...EXPORT_SHAPE,
  includesTest: z.boolean(),
  status: ExportStatusSchema,
  fileName: z.string().nullable(),
  rowCount: z.int().nullable(),
  sizeBytes: z.int().nullable(),
  requestedBy: AdminStaffRefSchema.nullable(),
  /** Set when a schedule created it. */
  scheduleId: IdSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.nullable(),
  /** The file is deleted then. */
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type AdminExport = z.infer<typeof AdminExportSchema>;
export const AdminExportPageSchema = pageOf(AdminExportSchema);
/** Short-lived signed link. */
export const AdminExportDownloadSchema = z.object({ url: z.string(), expiresAt: IsoDateTimeSchema });

const SCHEDULE_SHAPE = {
  ...EXPORT_SHAPE,
  name: text(1, 200),
  /** Covers the day, the week (Monday-Sunday), the month or the calendar year before the run. */
  frequency: ReportFrequencySchema,
  timeZone: TimeZoneSchema,
  /** Staff who get an email with a link to sign in and download. The file itself is never sent. */
  recipientIds: z.array(IdSchema).min(1).max(20),
  isActive: z.boolean(),
} as const;
export const AdminReportScheduleSchema = z.object({
  id: IdSchema,
  ...SCHEDULE_SHAPE,
  nextRunAt: IsoDateTimeSchema.nullable(),
  lastExport: AdminExportSchema.nullable(),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminReportSchedule = z.infer<typeof AdminReportScheduleSchema>;
export const AdminReportSchedulePageSchema = pageOf(AdminReportScheduleSchema);
export const AdminCreateReportScheduleRequestSchema = z.strictObject(SCHEDULE_SHAPE);
export type AdminCreateReportScheduleRequest = z.infer<typeof AdminCreateReportScheduleRequestSchema>;
export const AdminUpdateReportScheduleRequestSchema = z.strictObject(SCHEDULE_SHAPE).partial();
export type AdminUpdateReportScheduleRequest = z.infer<typeof AdminUpdateReportScheduleRequestSchema>;
