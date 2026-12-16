/**
 * Report queue, cases, copyright notices, strikes, appeals, rights records.
 * Schemas for routes/moderation.routes.ts. Name prefixes: Moderation*, Copyright*, Rights*, Appeal*. Conventions: README.md.
 *
 * - People send reports through the engagement domain. Staff see them here, grouped into cases.
 * - Reporters and claimants are never named to the reported person, and the reverse.
 * - A decision always carries a statement of reasons, which the affected person receives (BR-1312).
 */
import { z } from 'zod';
import { AdminEpisodeRefSchema, AdminStaffRefSchema, AdminUserRefSchema } from './admin';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  UrlSchema,
  pageOf,
  pageQuery,
  queryBoolean,
  queryInt,
  queryList,
  sortBy,
  text,
} from './common';
import {
  AppealStatusSchema,
  ContentRatingSchema,
  CopyrightNoticeKindSchema,
  CopyrightNoticeStatusSchema,
  CopyrightSubjectTypeSchema,
  EpisodeStatusSchema,
  ModerationActionTypeSchema,
  ModerationCaseStatusSchema,
  ModerationPrioritySchema,
  ReportCategorySchema,
  ReportStatusSchema,
  ReportTargetTypeSchema,
  RightsConsentStatusSchema,
  RightsTypeSchema,
  UserStatusSchema,
} from './generated/enums';
import { MediaRightsInputSchema, MediaRightsRecordSchema } from './media';

const count = z.int().min(0);

// ---- targets -----------------------------------------------------------------------------------

/** What was reported. The shape staff see. */
export const ModerationTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SERIES'), seriesId: IdSchema, title: z.string(), rating: ContentRatingSchema }),
  z.object({
    type: z.literal('EPISODE'),
    episode: AdminEpisodeRefSchema,
    status: EpisodeStatusSchema,
    rating: ContentRatingSchema,
  }),
  z.object({
    type: z.literal('COMMENT'),
    commentId: IdSchema,
    /** Null when it was deleted. */
    body: z.string().nullable(),
    author: AdminUserRefSchema.nullable(),
  }),
  z.object({ type: z.literal('USER'), user: AdminUserRefSchema, status: UserStatusSchema }),
]);
export type ModerationTarget = z.infer<typeof ModerationTargetSchema>;

// ---- strikes (A17) -----------------------------------------------------------------------------

/** BR-1322: 3 valid strikes within 12 months end creator privileges. */
export const CopyrightStrikeSchema = z.object({
  id: IdSchema,
  user: AdminUserRefSchema,
  noticeId: IdSchema,
  issuedAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  isActive: z.boolean(),
  /** Active strikes of this person, with this one. */
  activeCount: count,
  removedAt: IsoDateTimeSchema.nullable(),
  removedReason: z.string().nullable(),
});
export type CopyrightStrike = z.infer<typeof CopyrightStrikeSchema>;
export const CopyrightStrikePageSchema = pageOf(CopyrightStrikeSchema);
export const CopyrightStrikeListQuerySchema = pageQuery({
  userId: IdSchema.optional(),
  isActive: queryBoolean().default(true),
  sort: sortBy(['issuedAt', 'expiresAt'], '-issuedAt'),
});
export const CopyrightRemoveStrikeRequestSchema = z.strictObject({ reason: text(10, 200) });
export type CopyrightRemoveStrikeRequest = z.infer<typeof CopyrightRemoveStrikeRequestSchema>;

// ---- cases (A16) -------------------------------------------------------------------------------

export const ModerationCaseListQuerySchema = pageQuery(
  {
    status: queryList(ModerationCaseStatusSchema).optional(),
    priority: queryList(ModerationPrioritySchema).optional(),
    category: queryList(ReportCategorySchema).optional(),
    targetType: ReportTargetTypeSchema.optional(),
    /** Staff id, `me`, or `none` for cases that nobody took. */
    assignee: z.union([z.enum(['me', 'none']), IdSchema]).optional(),
    overdue: queryBoolean().optional(),
    /** Default: most urgent first, by priority and then by due time (BR-1310). */
    sort: sortBy(['urgency', 'slaDueAt', 'createdAt'], 'urgency'),
  },
  { defaultLimit: 50 },
);

export const ModerationCaseSchema = z.object({
  id: IdSchema,
  target: ModerationTargetSchema,
  priority: ModerationPrioritySchema,
  status: ModerationCaseStatusSchema,
  reportCount: count,
  /** Reasons given in the linked reports, most frequent first. */
  categories: z.array(z.object({ category: ReportCategorySchema, count })),
  assignedTo: AdminStaffRefSchema.nullable(),
  slaDueAt: IsoDateTimeSchema,
  isOverdue: z.boolean(),
  hasPendingAppeal: z.boolean(),
  decisionAction: ModerationActionTypeSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ModerationCase = z.infer<typeof ModerationCaseSchema>;
export const ModerationCasePageSchema = pageOf(ModerationCaseSchema);

/** Numbers on the tabs of A16 and the badge in the menu. */
export const ModerationSummarySchema = z.object({
  byStatus: z.record(ModerationCaseStatusSchema, count),
  openByPriority: z.record(ModerationPrioritySchema, count),
  overdue: count,
  unassigned: count,
  pendingAppeals: count,
  newNotices: count,
});
export type ModerationSummary = z.infer<typeof ModerationSummarySchema>;

/** A report as staff see it. Reporters appear by id only: the case does not depend on who they are. */
export const ModerationReportSchema = z.object({
  id: IdSchema,
  caseId: IdSchema.nullable(),
  target: ModerationTargetSchema,
  category: ReportCategorySchema,
  priority: ModerationPrioritySchema,
  description: z.string().nullable(),
  status: ReportStatusSchema,
  reporter: z.object({
    kind: z.enum(['USER', 'GUEST', 'UNKNOWN']),
    userId: IdSchema.nullable(),
    /** Most of the earlier reports were rejected (BR-1315). */
    isDeprioritized: z.boolean(),
  }),
  slaDueAt: IsoDateTimeSchema,
  acknowledgedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ModerationReport = z.infer<typeof ModerationReportSchema>;
export const ModerationReportPageSchema = pageOf(ModerationReportSchema);
export const ModerationReportListQuerySchema = pageQuery({
  status: queryList(ReportStatusSchema).optional(),
  priority: queryList(ModerationPrioritySchema).optional(),
  category: queryList(ReportCategorySchema).optional(),
  targetType: ReportTargetTypeSchema.optional(),
  caseId: IdSchema.optional(),
  sort: sortBy(['createdAt', 'slaDueAt'], '-createdAt'),
});

export const ModerationActionRecordSchema = z.object({
  id: IdSchema,
  action: ModerationActionTypeSchema,
  /** Null for automatic measures. */
  actor: AdminStaffRefSchema.nullable(),
  automated: z.boolean(),
  notes: z.string().nullable(),
  effectiveAt: IsoDateTimeSchema,
  reversedAt: IsoDateTimeSchema.nullable(),
});
export type ModerationActionRecord = z.infer<typeof ModerationActionRecordSchema>;

/** Statement of reasons, as the affected person receives it (BR-1312). */
export const ModerationStatementSchema = z.object({
  action: ModerationActionTypeSchema,
  /** The broken rule, for example "Guidelines 4.2: harassment". */
  ground: z.string(),
  facts: z.string(),
  /** True when software alone decided. */
  automated: z.boolean(),
  decidedAt: IsoDateTimeSchema,
  appealDeadlineAt: IsoDateTimeSchema.nullable(),
});
export type ModerationStatement = z.infer<typeof ModerationStatementSchema>;

/** An appeal as staff see it. */
export const AppealSchema = z.object({
  id: IdSchema,
  caseId: IdSchema,
  appellant: AdminUserRefSchema,
  body: z.string(),
  status: AppealStatusSchema,
  /** The person who decided the case cannot decide the appeal. False for that person. */
  canDecide: z.boolean(),
  dueAt: IsoDateTimeSchema,
  decidedBy: AdminStaffRefSchema.nullable(),
  decidedAt: IsoDateTimeSchema.nullable(),
  decisionNote: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type Appeal = z.infer<typeof AppealSchema>;
export const AppealPageSchema = pageOf(AppealSchema);

export const ModerationCaseDetailSchema = ModerationCaseSchema.extend({
  /** The newest 50. All of them: listReports with `caseId`. */
  reports: z.array(ModerationReportSchema),
  statement: ModerationStatementSchema.nullable(),
  decidedBy: AdminStaffRefSchema.nullable(),
  actions: z.array(ModerationActionRecordSchema),
  appeals: z.array(AppealSchema),
  /** Who made the content: the producer of a series, the author of a comment. */
  owner: z
    .object({
      user: AdminUserRefSchema,
      /** Decisions against this person in the last 12 months. */
      priorDecisions: count,
      activeStrikes: count,
    })
    .nullable(),
  noticeId: IdSchema.nullable(),
  /** P0 child safety: the content stays hidden until requested, and only the protocol of BR-1314 is allowed. */
  isProtected: z.boolean(),
  closedAt: IsoDateTimeSchema.nullable(),
});
export type ModerationCaseDetail = z.infer<typeof ModerationCaseDetailSchema>;

/** A case without a report, for something that staff found. The category sets priority and due time. */
export const ModerationCreateCaseRequestSchema = z.strictObject({
  targetType: ReportTargetTypeSchema,
  targetId: IdSchema,
  category: ReportCategorySchema,
  note: text(10, 2000),
});
export type ModerationCreateCaseRequest = z.infer<typeof ModerationCreateCaseRequestSchema>;

/** Null gives the case back to the queue. */
export const ModerationAssignRequestSchema = z.strictObject({ assigneeId: IdSchema.nullable() });
export type ModerationAssignRequest = z.infer<typeof ModerationAssignRequestSchema>;

const DECISION_SHAPE = {
  ground: text(3, 200),
  /** Sent to the affected person. Never name reporters here. */
  facts: text(20, 4000),
  /** Internal. */
  notes: text(0, 2000).optional(),
} as const;
/** NONE rejects the reports. Content actions take effect within 60 seconds (BR-1313). */
export const ModerationDecideRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['NONE', 'WARN', 'UNPUBLISH']), ...DECISION_SHAPE }),
  z.strictObject({
    action: z.literal('AGE_RESTRICT'),
    rating: ContentRatingSchema.exclude(['ALL']),
    ...DECISION_SHAPE,
  }),
  z.strictObject({
    action: z.literal('GEO_RESTRICT'),
    blockedCountries: z.array(CountryCodeSchema).min(1).max(250),
    ...DECISION_SHAPE,
  }),
  /** Permanent, and refunds unlocks (BR-260). Also needs content.remove for a series or episode. */
  z.strictObject({ action: z.literal('REMOVE'), confirmIrreversible: z.literal(true), ...DECISION_SHAPE }),
  /** Accounts. Also needs users.suspend. */
  z.strictObject({ action: z.enum(['SUSPEND_7D', 'SUSPEND_30D', 'TERMINATE']), ...DECISION_SHAPE }),
]);
export type ModerationDecideRequest = z.infer<typeof ModerationDecideRequestSchema>;

/** Undo a measure without an appeal, for example after a mistake. Books a RESTORE. */
export const ModerationReverseRequestSchema = z.strictObject({
  actionId: IdSchema,
  facts: DECISION_SHAPE.facts,
  notes: DECISION_SHAPE.notes,
});
export type ModerationReverseRequest = z.infer<typeof ModerationReverseRequestSchema>;

/** The reviewer asks for it with an explicit click. Every access is recorded. */
export const ModerationEvidenceRequestSchema = z.strictObject({ purpose: text(10, 500) });
export type ModerationEvidenceRequest = z.infer<typeof ModerationEvidenceRequestSchema>;
export const ModerationEvidenceSchema = z.object({
  items: z.array(
    z.object({
      kind: z.enum(['VIDEO', 'IMAGE', 'TEXT']),
      /** Short-lived link to the content as it was reported. */
      url: UrlSchema.nullable(),
      text: z.string().nullable(),
    }),
  ),
  expiresAt: IsoDateTimeSchema,
});
export type ModerationEvidence = z.infer<typeof ModerationEvidenceSchema>;

/**
 * Suspected child sexual abuse material (BR-1314): removes the content at once, keeps the evidence, terminates the
 * uploader and records where it was reported. The report itself is made by staff at the authority.
 */
export const ModerationChildSafetyRequestSchema = z.strictObject({
  authority: text(2, 200),
  /** Null until the authority answered. It can be added with a second call. */
  authorityReference: text(1, 200).nullable(),
  notes: text(10, 2000),
  confirmIrreversible: z.literal(true),
});
export type ModerationChildSafetyRequest = z.infer<typeof ModerationChildSafetyRequestSchema>;

/** UPHELD = the decision stays. OVERTURNED = its measures are reversed. */
export const AppealDecideRequestSchema = z.strictObject({
  decision: AppealStatusSchema.exclude(['PENDING']),
  /** Sent to the person. */
  decisionNote: text(20, 2000),
});
export type AppealDecideRequest = z.infer<typeof AppealDecideRequestSchema>;
export const AppealListQuerySchema = pageQuery({
  status: AppealStatusSchema.default('PENDING'),
  /** Only appeals that the caller may decide. */
  mine: queryBoolean().optional(),
  sort: sortBy(['createdAt', 'dueAt'], 'dueAt'),
});

/** Everything that happened to one person, for the decision about the next case. */
export const ModerationHistorySchema = z.object({
  cases: z.array(ModerationCaseSchema),
  strikes: z.array(CopyrightStrikeSchema),
  reportsMade: z.object({ total: count, rejected: count }),
});
export type ModerationHistory = z.infer<typeof ModerationHistorySchema>;

// ---- decisions about the own account or content ------------------------------------------------

export const ModerationMyDecisionSchema = z.object({
  caseId: IdSchema,
  /** "Case M-1234", for support. */
  reference: z.string(),
  targetType: ReportTargetTypeSchema,
  targetTitle: z.string().nullable(),
  statement: ModerationStatementSchema,
  /** End of a suspension. Null = permanent or not a suspension. */
  endsAt: IsoDateTimeSchema.nullable(),
  canAppeal: z.boolean(),
  appeal: z
    .object({
      status: AppealStatusSchema,
      decisionNote: z.string().nullable(),
      createdAt: IsoDateTimeSchema,
      decidedAt: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
});
export type ModerationMyDecision = z.infer<typeof ModerationMyDecisionSchema>;
export const ModerationMyDecisionPageSchema = pageOf(ModerationMyDecisionSchema);
/** Within 6 months, once per decision (BR-1312). */
export const AppealCreateRequestSchema = z.strictObject({ body: text(20, 4000) });
export type AppealCreateRequest = z.infer<typeof AppealCreateRequestSchema>;

// ---- copyright notices (A17, BR-1320..1326) ----------------------------------------------------

const STATEMENTS_SHAPE = {
  /** Typed full name. */
  signature: text(2, 200),
  goodFaithStatement: z.literal(true),
  /** Accuracy under penalty of perjury. */
  accuracyStatement: z.literal(true),
} as const;

/** Public web form. Every element of the law is required, so a notice from the form is always complete. */
export const CopyrightNoticeRequestSchema = z.strictObject({
  claimantName: text(2, 200),
  claimantEmail: z.email().max(254),
  /** Postal address and phone number. */
  claimantContact: text(10, 1000),
  workDescription: text(10, 4000),
  targetUrls: z.array(UrlSchema).min(1).max(50),
  ...STATEMENTS_SHAPE,
});
export type CopyrightNoticeRequest = z.infer<typeof CopyrightNoticeRequestSchema>;
export const CopyrightNoticeReceiptSchema = z.object({
  reference: z.string(),
  receivedAt: IsoDateTimeSchema,
});
export type CopyrightNoticeReceipt = z.infer<typeof CopyrightNoticeReceiptSchema>;

/** A notice against the own content. The claimant's contact data is removed (BR-1321). */
export const CopyrightMyNoticeSchema = z.object({
  id: IdSchema,
  reference: z.string(),
  episode: AdminEpisodeRefSchema.nullable(),
  seriesTitle: z.string().nullable(),
  claimantName: z.string(),
  workDescription: z.string(),
  status: CopyrightNoticeStatusSchema,
  receivedAt: IsoDateTimeSchema,
  actionedAt: IsoDateTimeSchema.nullable(),
  canCounter: z.boolean(),
  counterNotice: z
    .object({
      status: CopyrightNoticeStatusSchema,
      receivedAt: IsoDateTimeSchema,
      /** Restoration window if the claimant does not go to court (BR-1323). */
      restoreEligibleFrom: IsoDateTimeSchema.nullable(),
      restoreDeadline: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
});
export type CopyrightMyNotice = z.infer<typeof CopyrightMyNoticeSchema>;
export const CopyrightMyNoticePageSchema = pageOf(CopyrightMyNoticeSchema);

/** The producer says that the takedown was a mistake. It is forwarded to the claimant with this data. */
export const CopyrightCounterNoticeRequestSchema = z.strictObject({
  fullName: text(2, 200),
  email: z.email().max(254),
  contact: text(10, 1000),
  explanation: text(20, 4000),
  /** Consent to jurisdiction and service of process (512(g)(3)). The wording needs legal review. */
  jurisdictionConsent: z.literal(true),
  ...STATEMENTS_SHAPE,
});
export type CopyrightCounterNoticeRequest = z.infer<typeof CopyrightCounterNoticeRequestSchema>;

/** The 512(c)(3) elements (BR-1320). */
export const CopyrightElementSchema = z.enum([
  'SIGNATURE',
  'WORK',
  'MATERIAL',
  'CONTACT',
  'GOOD_FAITH',
  'ACCURACY',
]);
export type CopyrightElement = z.infer<typeof CopyrightElementSchema>;

export const CopyrightNoticeListQuerySchema = pageQuery({
  kind: CopyrightNoticeKindSchema.optional(),
  status: queryList(CopyrightNoticeStatusSchema).optional(),
  episodeId: IdSchema.optional(),
  overdue: queryBoolean().optional(),
  sort: sortBy(['receivedAt', 'restoreDeadline'], '-receivedAt'),
});
export const CopyrightNoticeSchema = z.object({
  id: IdSchema,
  reference: z.string(),
  kind: CopyrightNoticeKindSchema,
  parentNoticeId: IdSchema.nullable(),
  claimantName: z.string(),
  status: CopyrightNoticeStatusSchema,
  seriesId: IdSchema.nullable(),
  episode: AdminEpisodeRefSchema.nullable(),
  missing: z.array(CopyrightElementSchema),
  caseId: IdSchema.nullable(),
  receivedAt: IsoDateTimeSchema,
  /** Complete notices: 24 hours after receipt (BR-1321). */
  actionDueAt: IsoDateTimeSchema.nullable(),
  actionedAt: IsoDateTimeSchema.nullable(),
  restoreEligibleFrom: IsoDateTimeSchema.nullable(),
  restoreDeadline: IsoDateTimeSchema.nullable(),
  courtActionReportedAt: IsoDateTimeSchema.nullable(),
});
export type CopyrightNotice = z.infer<typeof CopyrightNoticeSchema>;
export const CopyrightNoticePageSchema = pageOf(CopyrightNoticeSchema);

export const CopyrightNoticeDetailSchema = CopyrightNoticeSchema.extend({
  claimantEmail: z.string(),
  claimantContact: z.string().nullable(),
  workDescription: z.string(),
  targetUrls: z.array(z.string()),
  signature: z.string(),
  goodFaithStatement: z.boolean(),
  accuracyStatement: z.boolean(),
  /** The producer of the named content. */
  respondent: AdminUserRefSchema.nullable(),
  related: z.array(CopyrightNoticeSchema),
  strike: CopyrightStrikeSchema.nullable(),
  /** Until then the record is kept (BR-1326). */
  retainUntil: IsoDateTimeSchema,
});
export type CopyrightNoticeDetail = z.infer<typeof CopyrightNoticeDetailSchema>;

/** A notice that came by e-mail to the designated agent. What is missing becomes a request for completion. */
export const CopyrightRecordNoticeRequestSchema = z
  .strictObject({
    kind: CopyrightNoticeKindSchema,
    /** Required for a counter-notice. */
    parentNoticeId: IdSchema.optional(),
    receivedAt: IsoDateTimeSchema,
    claimantName: text(1, 200),
    claimantEmail: z.email().max(254),
    claimantContact: text(1, 1000).optional(),
    workDescription: text(1, 4000),
    targetUrls: z.array(UrlSchema).max(50).default([]),
    signature: text(0, 200).default(''),
    goodFaithStatement: z.boolean(),
    accuracyStatement: z.boolean(),
  })
  .refine((n) => (n.kind === 'COUNTER_NOTICE') === (n.parentNoticeId !== undefined), {
    path: ['parentNoticeId'],
    error: 'A counter-notice names the notice it answers; a notice does not',
  });
export type CopyrightRecordNoticeRequest = z.infer<typeof CopyrightRecordNoticeRequestSchema>;

const NOTE = { note: text(0, 2000).optional() } as const;
/**
 * REQUEST_COMPLETION  asks the claimant for the missing elements; no takedown (BR-1320)
 * ACCEPT              unpublishes the episode, tells the producer and adds a strike (BR-1321, BR-1322)
 * REJECT              refuses an invalid or abusive notice
 * WITHDRAW            the claimant took it back: content is restored and the strike removed
 * FORWARD             sends a counter-notice to the claimant and starts the restoration window (BR-1323)
 * COURT_ACTION        the claimant went to court: content stays down
 * RESTORE             puts the content back inside the window and removes the strike
 * REMOVE              final removal after the dispute, with refunds (BR-1324). Also needs content.remove
 */
export const CopyrightDecideRequestSchema = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('REQUEST_COMPLETION'),
    missing: z.array(CopyrightElementSchema).min(1).max(6),
    /** Sent to the claimant. */
    message: text(10, 2000),
  }),
  z.strictObject({
    decision: z.literal('ACCEPT'),
    /** Exactly the identified material, from `targetUrls`. */
    episodeIds: z.array(IdSchema).min(1).max(200),
    ...NOTE,
  }),
  z.strictObject({ decision: z.literal('REJECT'), message: text(10, 2000), ...NOTE }),
  z.strictObject({ decision: z.literal('WITHDRAW'), ...NOTE }),
  z.strictObject({ decision: z.literal('FORWARD'), ...NOTE }),
  z.strictObject({
    decision: z.literal('COURT_ACTION'),
    reportedAt: IsoDateTimeSchema,
    caseReference: text(1, 200),
    ...NOTE,
  }),
  z.strictObject({ decision: z.literal('RESTORE'), ...NOTE }),
  z.strictObject({ decision: z.literal('REMOVE'), confirmIrreversible: z.literal(true), ...NOTE }),
]);
export type CopyrightDecideRequest = z.infer<typeof CopyrightDecideRequestSchema>;

// ---- rights records (A17, BR-1015, BR-1325) ----------------------------------------------------

export const RightsRecordListQuerySchema = pageQuery({
  q: z.string().trim().min(2).max(200).optional(),
  subjectType: CopyrightSubjectTypeSchema.optional(),
  rightsType: queryList(RightsTypeSchema).optional(),
  seriesId: IdSchema.optional(),
  isVerified: queryBoolean().optional(),
  /** Licence calendar: terms that end in this many days. */
  endsWithinDays: queryInt(0, 730).optional(),
  sort: sortBy(['createdAt', 'endsAt'], '-createdAt'),
});

export const RightsRecordSchema = MediaRightsRecordSchema.extend({
  subject: z.object({
    type: CopyrightSubjectTypeSchema,
    mediaAssetId: IdSchema.nullable(),
    episodeId: IdSchema.nullable(),
    seriesId: IdSchema.nullable(),
    title: z.string().nullable(),
  }),
  verifiedBy: AdminStaffRefSchema.nullable(),
  createdBy: AdminStaffRefSchema.nullable(),
  /** Public episodes that use the subject. They go offline when the term ends (BR-1325). */
  publishedEpisodes: count,
});
export type RightsRecord = z.infer<typeof RightsRecordSchema>;
export const RightsRecordPageSchema = pageOf(RightsRecordSchema);

/** The subject needs at least one of the three references. */
export const RightsCreateRecordRequestSchema = z.strictObject({
  subject: z
    .strictObject({
      type: CopyrightSubjectTypeSchema,
      mediaAssetId: IdSchema.optional(),
      episodeId: IdSchema.optional(),
      seriesId: IdSchema.optional(),
    })
    .refine((s) => Boolean(s.mediaAssetId ?? s.episodeId ?? s.seriesId), {
      error: 'Name the file, episode or series',
    }),
  rights: MediaRightsInputSchema,
});
export type RightsCreateRecordRequest = z.infer<typeof RightsCreateRecordRequestSchema>;

/** Replaces the terms and clears the verification. */
export const RightsUpdateRecordRequestSchema = z.strictObject({ rights: MediaRightsInputSchema });
export type RightsUpdateRecordRequest = z.infer<typeof RightsUpdateRecordRequestSchema>;

// ---- consents and releases (BR-1331, BR-1335) --------------------------------------------------

export const RightsConsentListQuerySchema = pageQuery({
  q: z.string().trim().min(2).max(200).optional(),
  status: queryList(RightsConsentStatusSchema).optional(),
  projectId: IdSchema.optional(),
  endsWithinDays: queryInt(0, 730).optional(),
  sort: sortBy(['createdAt', 'termEnd'], '-createdAt'),
});

/** Contact data of a real person: shown to holders of rights.record.manage only, and every read is recorded. */
const CONSENT_SHAPE = {
  id: IdSchema,
  personName: z.string(),
  scopeAllProjects: z.boolean(),
  scopeProjectIds: z.array(IdSchema),
  termStart: IsoDateTimeSchema,
  termEnd: IsoDateTimeSchema.nullable(),
  documentAssetId: IdSchema.nullable(),
  status: RightsConsentStatusSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
  createdBy: AdminStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
} as const;

const consentScope = (s: { scopeAllProjects: boolean; scopeProjectIds: readonly string[] }): boolean =>
  s.scopeAllProjects !== s.scopeProjectIds.length > 0;
const consentTerm = (s: { termStart: string; termEnd?: string | null | undefined }): boolean =>
  !s.termEnd || Date.parse(s.termEnd) > Date.parse(s.termStart);
const SCOPE_ERROR = {
  path: ['scopeProjectIds'],
  error: 'Choose all projects or name the projects, not both',
};
const TERM_ERROR = { path: ['termEnd'], error: 'The term must end after it starts' };

const CONSENT_REQUEST_SHAPE = {
  personName: text(2, 200),
  scopeAllProjects: z.boolean(),
  scopeProjectIds: z.array(IdSchema).max(500).default([]),
  termStart: IsoDateTimeSchema,
  termEnd: IsoDateTimeSchema.nullable().optional(),
  /** Signed document, uploaded before. */
  documentAssetId: IdSchema.nullable().optional(),
} as const;

export const RightsVoiceConsentSchema = z.object({
  ...CONSENT_SHAPE,
  personContact: z.string().nullable(),
  identityVerifiedAt: IsoDateTimeSchema.nullable(),
  scopeLanguages: z.array(LanguageCodeSchema),
  allowsCloning: z.boolean(),
  allowsTranslation: z.boolean(),
  allowsLipSync: z.boolean(),
  compensationRef: z.string().nullable(),
  revocationContact: z.string().nullable(),
});
export type RightsVoiceConsent = z.infer<typeof RightsVoiceConsentSchema>;
export const RightsVoiceConsentPageSchema = pageOf(RightsVoiceConsentSchema);

/** All elements of BR-1335 are required. Cloning starts only after the identity was checked. */
export const RightsSaveVoiceConsentRequestSchema = z
  .strictObject({
    ...CONSENT_REQUEST_SHAPE,
    personContact: text(3, 500),
    identityVerified: z.boolean(),
    scopeLanguages: z.array(LanguageCodeSchema).min(1).max(100),
    allowsCloning: z.boolean(),
    allowsTranslation: z.boolean(),
    allowsLipSync: z.boolean(),
    compensationRef: text(1, 200),
    revocationContact: text(3, 500),
  })
  .refine(consentScope, SCOPE_ERROR)
  .refine(consentTerm, TERM_ERROR);
export type RightsSaveVoiceConsentRequest = z.infer<typeof RightsSaveVoiceConsentRequestSchema>;

export const RightsLikenessReleaseSchema = z.object({
  ...CONSENT_SHAPE,
  /** Empty = worldwide. */
  territories: z.array(CountryCodeSchema),
});
export type RightsLikenessRelease = z.infer<typeof RightsLikenessReleaseSchema>;
export const RightsLikenessReleasePageSchema = pageOf(RightsLikenessReleaseSchema);

export const RightsSaveLikenessReleaseRequestSchema = z
  .strictObject({ ...CONSENT_REQUEST_SHAPE, territories: z.array(CountryCodeSchema).max(250).default([]) })
  .refine(consentScope, SCOPE_ERROR)
  .refine(consentTerm, TERM_ERROR);
export type RightsSaveLikenessReleaseRequest = z.infer<typeof RightsSaveLikenessReleaseRequestSchema>;

/** No generation after this. Published episodes are listed for review within 30 days (BR-1335). */
export const RightsRevokeConsentRequestSchema = z.strictObject({
  revokedAt: IsoDateTimeSchema,
  reason: text(10, 1000),
});
export type RightsRevokeConsentRequest = z.infer<typeof RightsRevokeConsentRequestSchema>;
export const RightsRevokedVoiceConsentSchema = z.object({
  consent: RightsVoiceConsentSchema,
  episodesToReview: z.array(AdminEpisodeRefSchema),
  reviewDueAt: IsoDateTimeSchema,
});
export type RightsRevokedVoiceConsent = z.infer<typeof RightsRevokedVoiceConsentSchema>;
export const RightsRevokedLikenessReleaseSchema = z.object({
  release: RightsLikenessReleaseSchema,
  episodesToReview: z.array(AdminEpisodeRefSchema),
});
export type RightsRevokedLikenessRelease = z.infer<typeof RightsRevokedLikenessReleaseSchema>;
