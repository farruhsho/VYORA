/**
 * Likes, favorites, follows, shares, user reports, support tickets.
 * Schemas for routes/engagement.routes.ts. Name prefixes: Engagement*, Like*, Favorite*, Follow*, Share*, Report*, Ticket*. Conventions: README.md.
 *
 * Shares have no route: the client shares the canonical page path and records `share_initiated` and `share_completed`.
 * Copyright notices and appeals are in the moderation domain, the staff side of tickets in admin.
 */
import { z } from 'zod';
import { EmailSchema } from './auth';
import { SeriesCardSchema, SeriesResumeSchema } from './catalog';
import {
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  SlugSchema,
  pageOf,
  pageQuery,
  sortBy,
  text,
} from './common';
import {
  ReportCategorySchema,
  ReportTargetTypeSchema,
  SupportTicketCategorySchema,
  SupportTicketStatusSchema,
} from './generated/enums';

// ---- likes, favorites, follows -----------------------------------------------------------------

/** Likes belong to an episode (SOC-001). Both directions can be repeated without effect. */
export const LikeStateSchema = z.object({ isLiked: z.boolean(), likeCount: z.int().min(0) });
export type LikeState = z.infer<typeof LikeStateSchema>;

export const FavoriteStateSchema = z.object({ isFavorite: z.boolean(), favoriteCount: z.int().min(0) });
export type FavoriteState = z.infer<typeof FavoriteStateSchema>;

/** Recently added, recently watched, A-Z (V20). */
export const FavoriteListQuerySchema = pageQuery({
  locale: LanguageCodeSchema.optional(),
  sort: sortBy(['addedAt', 'watchedAt', 'title'], '-addedAt'),
});
export type FavoriteListQuery = z.infer<typeof FavoriteListQuerySchema>;

export const FavoriteItemSchema = z.object({
  series: SeriesCardSchema,
  addedAt: IsoDateTimeSchema,
  completedEpisodes: z.int().min(0),
  /** Null = not started, or no episode yet. */
  resume: SeriesResumeSchema.nullable(),
});
export type FavoriteItem = z.infer<typeof FavoriteItemSchema>;

export const FavoritePageSchema = pageOf(FavoriteItemSchema);
export type FavoritePage = z.infer<typeof FavoritePageSchema>;

/** Also changes the alert of an existing follow. A push additionally needs the OS permission (BR-1501). */
export const FollowRequestSchema = z.strictObject({ notifyNewEpisodes: z.boolean().default(true) });
export type FollowRequest = z.infer<typeof FollowRequestSchema>;

export const FollowStateSchema = z.object({ isFollowing: z.boolean(), notifyNewEpisodes: z.boolean() });
export type FollowState = z.infer<typeof FollowStateSchema>;

export const FollowItemSchema = z.object({
  series: SeriesCardSchema,
  notifyNewEpisodes: z.boolean(),
  followedAt: IsoDateTimeSchema,
});
export type FollowItem = z.infer<typeof FollowItemSchema>;

export const FollowPageSchema = pageOf(FollowItemSchema);
export type FollowPage = z.infer<typeof FollowPageSchema>;

// ---- content reports ---------------------------------------------------------------------------

/** The server sets the priority from the category (BR-1310). */
export const ReportRequestSchema = z.strictObject({
  targetType: ReportTargetTypeSchema,
  targetId: IdSchema,
  category: ReportCategorySchema,
  description: text(1, 2000).optional(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

/**
 * DECIDED carries an `outcome` for P0 to P2 (BR-1311). Measures against a person are not disclosed to the reporter.
 */
export const ReportSchema = z.object({
  id: IdSchema,
  /** "Report R-1234": short form of the id, for support. */
  reference: z.string(),
  targetType: ReportTargetTypeSchema,
  /** Title of the series or episode; null when it is gone or a person was reported. */
  targetTitle: z.string().nullable(),
  category: ReportCategorySchema,
  state: z.enum(['RECEIVED', 'IN_REVIEW', 'DECIDED']),
  outcome: z.enum(['ACTION_TAKEN', 'NO_VIOLATION']).nullable(),
  createdAt: IsoDateTimeSchema,
  decidedAt: IsoDateTimeSchema.nullable(),
});
export type Report = z.infer<typeof ReportSchema>;

export const ReportPageSchema = pageOf(ReportSchema);
export type ReportPage = z.infer<typeof ReportPageSchema>;

// ---- help center -------------------------------------------------------------------------------

export const EngagementHelpCategorySchema = z.enum([
  'PLAYBACK',
  'COINS_PAYMENTS',
  'PREMIUM',
  'ACCOUNT',
  'SAFETY',
]);
export type EngagementHelpCategory = z.infer<typeof EngagementHelpCategorySchema>;

export const EngagementHelpQuerySchema = pageQuery({
  q: text(2, 100).optional(),
  category: EngagementHelpCategorySchema.optional(),
  locale: LanguageCodeSchema.optional(),
});
export type EngagementHelpQuery = z.infer<typeof EngagementHelpQuerySchema>;

export const EngagementHelpItemSchema = z.object({
  /** Stable key, the same in every language: `how-unlocking-works`. */
  slug: SlugSchema,
  category: EngagementHelpCategorySchema,
  title: z.string(),
  excerpt: z.string(),
});
export type EngagementHelpItem = z.infer<typeof EngagementHelpItemSchema>;

/** Best match first with `q`, otherwise the most useful first. */
export const EngagementHelpPageSchema = pageOf(EngagementHelpItemSchema);
export type EngagementHelpPage = z.infer<typeof EngagementHelpPageSchema>;

export const EngagementHelpArticleSchema = EngagementHelpItemSchema.extend({
  /** Markdown without raw HTML. */
  body: z.string(),
  textLanguage: LanguageCodeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type EngagementHelpArticle = z.infer<typeof EngagementHelpArticleSchema>;

// ---- support tickets ---------------------------------------------------------------------------

/** Categories a person sees. A ticket that staff moved to a finance or fraud review keeps its old one here (BR-545). */
export const TicketCategorySchema = SupportTicketCategorySchema.exclude(['FINANCE_REVIEW', 'FRAUD_REVIEW']);
export type TicketCategory = z.infer<typeof TicketCategorySchema>;

export const TICKET_ATTACHMENT_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxPerMessage: 5,
  mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
} as const;

/** Raw image bytes with their Content-Type. An attachment that no ticket uses is deleted after a day. */
export const TicketAttachmentQuerySchema = z.object({ fileName: text(1, 255) });
export type TicketAttachmentQuery = z.infer<typeof TicketAttachmentQuerySchema>;

export const TicketAttachmentSchema = z.object({
  id: IdSchema,
  fileName: z.string(),
  sizeBytes: z.int().min(0),
});
export type TicketAttachment = z.infer<typeof TicketAttachmentSchema>;

const attachmentIds = z.array(IdSchema).max(TICKET_ATTACHMENT_LIMITS.maxPerMessage).default([]);

export const TicketRequestSchema = z.strictObject({
  category: TicketCategorySchema,
  subject: text(3, 200),
  body: text(10, 8000),
  /** Needed without an account. Signed-in people are answered at their own address. */
  contactEmail: EmailSchema.optional(),
  /** Order number from the Apple or Google receipt (PROF-005). */
  storeTransactionId: text(1, 200).optional(),
  /** What the ticket is about; has to belong to the sender. COIN_OPERATION = `operationId` of a wallet row. */
  relatedTo: z
    .strictObject({
      type: z.enum(['PAYMENT', 'COIN_OPERATION', 'SUBSCRIPTION', 'SERIES', 'EPISODE', 'REPORT']),
      id: IdSchema,
    })
    .optional(),
  attachmentIds,
});
export type TicketRequest = z.infer<typeof TicketRequestSchema>;

export const TicketSchema = z.object({
  id: IdSchema,
  /** "Ticket T-4821". */
  reference: z.string(),
  category: TicketCategorySchema,
  subject: z.string(),
  /** PENDING_USER = support waits for an answer. */
  status: SupportTicketStatusSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Ticket = z.infer<typeof TicketSchema>;

export const TicketPageSchema = pageOf(TicketSchema);
export type TicketPage = z.infer<typeof TicketPageSchema>;

/** Staff are not named, and their internal notes are never part of this. */
export const TicketMessageSchema = z.object({
  id: IdSchema,
  author: z.enum(['USER', 'STAFF', 'SYSTEM']),
  body: z.string(),
  attachments: z.array(TicketAttachmentSchema),
  createdAt: IsoDateTimeSchema,
});
export type TicketMessage = z.infer<typeof TicketMessageSchema>;

/** Oldest message first; the first one is the text of the ticket. */
export const TicketDetailSchema = TicketSchema.extend({ messages: z.array(TicketMessageSchema) });
export type TicketDetail = z.infer<typeof TicketDetailSchema>;

export const TicketReplyRequestSchema = z.strictObject({ body: text(1, 8000), attachmentIds });
export type TicketReplyRequest = z.infer<typeof TicketReplyRequestSchema>;
