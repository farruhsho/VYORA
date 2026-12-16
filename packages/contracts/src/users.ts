/**
 * The signed-in person's own data: profile, preferences, security, devices, guest merge, consents, legal acceptance,
 * export and deletion. Routes: routes/users.routes.ts. What staff see of a user belongs to the admin domain.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  TimeZoneSchema,
  pageOf,
  text,
} from './common';
import {
  EmailSchema,
  LegalVersionRefSchema,
  NewPasswordSchema,
  OAuthCredentialSchema,
  OAuthProviderParamSchema,
  SessionSummarySchema,
} from './auth';
import {
  AgeBandSchema,
  ConsentPurposeSchema,
  ConsentSourceSchema,
  DataRequestStatusSchema,
  EntitlementStateSchema,
  SecurityEventTypeSchema,
  UserStatusSchema,
} from './generated/enums';
import { PermissionKeySchema } from './permissions';

// ---- me ----------------------------------------------------------------------------------------

export const MeSchema = z.object({
  id: IdSchema,
  email: EmailSchema.nullable(),
  emailVerified: z.boolean(),
  status: UserStatusSchema,
  displayName: z.string(),
  avatarPresetKey: z.string().nullable(),
  countryCode: CountryCodeSchema.nullable(),
  ageBand: AgeBandSchema,
  uiLocale: LanguageCodeSchema,
  createdAt: IsoDateTimeSchema,
  /** Empty for viewers. Role keys are data, so a role added by a super admin can appear here. */
  roles: z.array(z.string()),
  /** Union of all roles. Use `hasPermission` and `permissionScope`. It only hides controls: the API decides. */
  permissions: z.array(PermissionKeySchema),
  mfa: z.object({
    enabled: z.boolean(),
    /** Staff accounts must enrol before any staff route accepts them (ROLE-003). */
    required: z.boolean(),
    verifiedThisSession: z.boolean(),
  }),
  /** Expiry of a staff session (12 h absolute, 30 min idle). Null for viewers. */
  staffSession: z
    .object({ absoluteExpiresAt: IsoDateTimeSchema, idleExpiresAt: IsoDateTimeSchema })
    .nullable(),
  premium: z.object({
    isActive: z.boolean(),
    state: EntitlementStateSchema.nullable(),
    accessUntil: IsoDateTimeSchema.nullable(),
  }),
  /** Feature flags evaluated for this person and platform. */
  flags: z.record(z.string(), z.boolean()),
  /** Legal versions to accept. `blocking` = major change: money, rewards and unlocks are refused until then (BR-1411). */
  pendingDocuments: z.array(LegalVersionRefSchema.extend({ blocking: z.boolean() })),
  suspension: z.object({ until: IsoDateTimeSchema.nullable(), reason: z.string() }).nullable(),
  deletionScheduledFor: IsoDateTimeSchema.nullable(),
});
export type Me = z.infer<typeof MeSchema>;

export const UpdateMeRequestSchema = z.strictObject({
  displayName: text(1, 50).optional(),
  avatarPresetKey: z.string().max(64).nullable().optional(),
});
export type UpdateMeRequest = z.infer<typeof UpdateMeRequestSchema>;

// ---- preferences -------------------------------------------------------------------------------

export const PreferencesSchema = z.object({
  uiLocale: LanguageCodeSchema,
  /** Ordered by preference; drives audio and subtitle defaults (LANG-003). */
  contentLanguages: z.array(LanguageCodeSchema).max(16),
  subtitlesEnabled: z.boolean(),
  /** Null = the first content language. */
  subtitleLanguage: LanguageCodeSchema.nullable(),
  autoplayEnabled: z.boolean(),
  dataSaverEnabled: z.boolean(),
  /** Coin auto-unlock of the next episode (BR-215). Always false for minors. */
  autoUnlockEnabled: z.boolean(),
  /** False = the non-personalized feed (BR-909). */
  personalizedFeed: z.boolean(),
  reduceMotion: z.boolean(),
  timeZone: TimeZoneSchema.nullable(),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const UpdatePreferencesRequestSchema = z.strictObject(PreferencesSchema.partial().shape);
export type UpdatePreferencesRequest = z.infer<typeof UpdatePreferencesRequestSchema>;

// ---- security ----------------------------------------------------------------------------------

export const LinkedAccountSchema = z.object({
  provider: OAuthProviderParamSchema,
  email: z.string().nullable(),
  linkedAt: IsoDateTimeSchema,
});
export type LinkedAccount = z.infer<typeof LinkedAccountSchema>;

export const SecurityOverviewSchema = z.object({
  hasPassword: z.boolean(),
  passwordChangedAt: IsoDateTimeSchema.nullable(),
  linkedAccounts: z.array(LinkedAccountSchema),
  mfa: z.object({
    enabled: z.boolean(),
    enrolledAt: IsoDateTimeSchema.nullable(),
    recoveryCodesLeft: z.int().min(0),
    /** False for staff (ROLE-003). */
    canDisable: z.boolean(),
  }),
});
export type SecurityOverview = z.infer<typeof SecurityOverviewSchema>;

export const SecurityEventItemSchema = z.object({
  id: IdSchema,
  type: SecurityEventTypeSchema,
  occurredAt: IsoDateTimeSchema,
  deviceName: z.string().nullable(),
  countryCode: CountryCodeSchema.nullable(),
  /** Session to end from "This wasn't me", when it is still active. */
  sessionId: IdSchema.nullable(),
});
export const SecurityEventPageSchema = pageOf(SecurityEventItemSchema);
export type SecurityEventItem = z.infer<typeof SecurityEventItemSchema>;

export const SessionListSchema = z.object({
  items: z.array(SessionSummarySchema),
  /** Maximum signed-in devices (BR-1420). */
  limit: z.int(),
});
export type SessionList = z.infer<typeof SessionListSchema>;

export const ChangeEmailRequestSchema = z.strictObject({ newEmail: EmailSchema });
export type ChangeEmailRequest = z.infer<typeof ChangeEmailRequestSchema>;

export const ChangePasswordRequestSchema = z.strictObject({ newPassword: NewPasswordSchema });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const LinkAccountRequestSchema = z.strictObject({
  provider: OAuthProviderParamSchema,
  credential: OAuthCredentialSchema,
});
export type LinkAccountRequest = z.infer<typeof LinkAccountRequestSchema>;

// ---- guest merge -------------------------------------------------------------------------------

const GuestMergeCountsSchema = z.object({
  episodesInProgress: z.int().min(0),
  historyItems: z.int().min(0),
  favorites: z.int().min(0),
  likes: z.int().min(0),
});

/** Guest data of this device that can be kept (BR-750). `offer` is null when there is nothing to ask. */
export const GuestMergePreviewSchema = z.object({
  offer: z.object({ guestSessionId: IdSchema, counts: GuestMergeCountsSchema }).nullable(),
});
export type GuestMergePreview = z.infer<typeof GuestMergePreviewSchema>;

/** `accept: false` keeps the guest data for 30 days and allows one more offer (BR-755). */
export const GuestMergeRequestSchema = z.strictObject({ guestSessionId: IdSchema, accept: z.boolean() });
export type GuestMergeRequest = z.infer<typeof GuestMergeRequestSchema>;

export const GuestMergeResultSchema = z.object({
  status: z.enum(['MERGED', 'DECLINED']),
  merged: GuestMergeCountsSchema,
});
export type GuestMergeResult = z.infer<typeof GuestMergeResultSchema>;

// ---- consents and legal documents --------------------------------------------------------------

export const ConsentStateSchema = z.object({
  /** A consent dialog is mandatory in this region. */
  cmpRequired: z.boolean(),
  /** Why ads are personalized or not (BR-1404). */
  personalizedAds: z.enum(['ALLOWED', 'NO_CONSENT', 'OPTED_OUT', 'MINOR', 'AGE_UNKNOWN']),
  consents: z.array(
    z.object({ purpose: ConsentPurposeSchema, granted: z.boolean(), updatedAt: IsoDateTimeSchema }),
  ),
});
export type ConsentState = z.infer<typeof ConsentStateSchema>;

/** Appends consent records; earlier ones are never changed (NFR-PRIV-02). */
export const RecordConsentsRequestSchema = z.strictObject({
  source: ConsentSourceSchema.extract(['CMP', 'SETTINGS', 'SIGNUP', 'OS_PROMPT', 'GPC_SIGNAL']),
  consents: z
    .array(z.strictObject({ purpose: ConsentPurposeSchema, granted: z.boolean() }))
    .min(1)
    .max(ConsentPurposeSchema.options.length),
  policyVersion: z.string().max(32).optional(),
  /** IAB TCF string. Required when `source` is CMP. */
  tcString: z.string().max(8192).optional(),
});
export type RecordConsentsRequest = z.infer<typeof RecordConsentsRequestSchema>;

export const AcceptLegalDocumentsRequestSchema = z.strictObject({
  documents: z.array(LegalVersionRefSchema).min(1).max(10),
  /** Language in which the text was shown. */
  locale: LanguageCodeSchema,
});
export type AcceptLegalDocumentsRequest = z.infer<typeof AcceptLegalDocumentsRequestSchema>;

/** Path value of a legal document; matches the web URL `/legal/{document}`. */
export const LegalDocumentParamSchema = z.enum([
  'terms',
  'privacy',
  'guidelines',
  'licenses',
  'creator-terms',
  'coin-refunds',
]);

export const LegalDocumentSchema = LegalVersionRefSchema.extend({
  locale: LanguageCodeSchema,
  title: z.string(),
  bodyMarkdown: z.string(),
  effectiveAt: IsoDateTimeSchema,
});
export type LegalDocument = z.infer<typeof LegalDocumentSchema>;

// ---- data export and deletion ------------------------------------------------------------------

export const DataExportSchema = z.object({
  id: IdSchema,
  status: DataRequestStatusSchema,
  requestedAt: IsoDateTimeSchema,
  completedAt: IsoDateTimeSchema.nullable(),
  /** The archive can be downloaded until then (7 days, BR-1432). */
  downloadExpiresAt: IsoDateTimeSchema.nullable(),
});
export type DataExport = z.infer<typeof DataExportSchema>;
export const DataExportListSchema = z.object({ items: z.array(DataExportSchema) });

/** Short-lived signed link to the archive. */
export const DataExportDownloadSchema = z.object({ url: z.string(), expiresAt: IsoDateTimeSchema });
export type DataExportDownload = z.infer<typeof DataExportDownloadSchema>;

export const RequestDeletionRequestSchema = z.strictObject({
  /** The person saw that purchased coins are lost and store subscriptions must be cancelled in the store (BR-325, BR-1431). */
  acknowledgeConsequences: z.literal(true),
});
export type RequestDeletionRequest = z.infer<typeof RequestDeletionRequestSchema>;

export const DeletionScheduledSchema = z.object({ deletionScheduledFor: IsoDateTimeSchema });
export type DeletionScheduled = z.infer<typeof DeletionScheduledSchema>;
