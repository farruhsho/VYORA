/**
 * Inbox, push tokens, notification preferences, campaigns.
 * Schemas for routes/notifications.routes.ts. Name prefixes: Notification*, Push*. Conventions: README.md.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  LocalTimeSchema,
  pageOf,
  pageQuery,
  queryList,
  sortBy,
  text,
} from './common';
import {
  CampaignStatusSchema,
  ClientPlatformSchema,
  NotificationCategorySchema,
  NotificationChannelSchema,
  PushProviderSchema,
} from './generated/enums';

// ---- inbox -------------------------------------------------------------------------------------

/** Texts are stored in the language they were written in (BR-1505) and hold no personal data or tokens. */
export const NotificationItemSchema = z.object({
  id: IdSchema,
  category: NotificationCategorySchema,
  title: z.string(),
  body: z.string(),
  /** Page a tap opens. Null = only a text. */
  path: InternalPathSchema.nullable(),
  readAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type NotificationItem = z.infer<typeof NotificationItemSchema>;

/** Tabs of V22: New episodes = NEW_EPISODES, Rewards = REWARDS, Account = SECURITY and TRANSACTIONAL. */
export const NotificationListQuerySchema = pageQuery({
  category: queryList(NotificationCategorySchema, 5).optional(),
});
export type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>;

export const NotificationPageSchema = pageOf(NotificationItemSchema);
export type NotificationPage = z.infer<typeof NotificationPageSchema>;

export const NotificationUnreadCountSchema = z.object({ unreadCount: z.int().min(0) });
export type NotificationUnreadCount = z.infer<typeof NotificationUnreadCountSchema>;

export const NotificationReadRequestSchema = z.union([
  z.strictObject({ ids: z.array(IdSchema).min(1).max(100) }),
  z.strictObject({ all: z.literal(true) }),
]);
export type NotificationReadRequest = z.infer<typeof NotificationReadRequestSchema>;

// ---- preferences -------------------------------------------------------------------------------

/** Local times, 22:00 to 08:00 by default. Pushes wait until `end`, except SECURITY (BR-1502). */
export const NotificationQuietHoursSchema = z.strictObject({ start: LocalTimeSchema, end: LocalTimeSchema });
export type NotificationQuietHours = z.infer<typeof NotificationQuietHoursSchema>;

export const NotificationPreferencesSchema = z.object({
  /** One entry per category. */
  categories: z.array(
    z.object({
      category: NotificationCategorySchema,
      pushEnabled: z.boolean(),
      emailEnabled: z.boolean(),
      inAppEnabled: z.boolean(),
      /** Always on and shown as such: all of SECURITY, the email of TRANSACTIONAL (BR-1500). */
      mandatoryChannels: z.array(NotificationChannelSchema),
    }),
  ),
  quietHours: NotificationQuietHoursSchema,
});
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

/** What is left out stays as it is. `emailEnabled` of PROMOTIONS is the "Marketing emails" switch (V24). */
export const NotificationPreferencesUpdateRequestSchema = z.strictObject({
  categories: z
    .array(
      z.strictObject({
        category: NotificationCategorySchema.exclude(['SECURITY']),
        pushEnabled: z.boolean().optional(),
        emailEnabled: z.boolean().optional(),
        inAppEnabled: z.boolean().optional(),
      }),
    )
    .max(4)
    .optional(),
  quietHours: NotificationQuietHoursSchema.optional(),
});
export type NotificationPreferencesUpdateRequest = z.infer<typeof NotificationPreferencesUpdateRequestSchema>;

/** Token from an email link, readable without signing in. It can only switch that category off. */
export const NotificationUnsubscribeQuerySchema = z.object({ token: z.string().min(20).max(512) });
export type NotificationUnsubscribeQuery = z.infer<typeof NotificationUnsubscribeQuerySchema>;

export const NotificationUnsubscribeResultSchema = z.object({ category: NotificationCategorySchema });
export type NotificationUnsubscribeResult = z.infer<typeof NotificationUnsubscribeResultSchema>;

// ---- push tokens -------------------------------------------------------------------------------

/** Send at every app start and when the OS permission changes. A token moves to the account that sent it last. */
export const PushTokenRequestSchema = z.strictObject({
  provider: PushProviderSchema,
  token: z.string().min(1).max(512),
  /** False = the person refused or switched pushes off in the OS (BR-1501). */
  permissionGranted: z.boolean(),
});
export type PushTokenRequest = z.infer<typeof PushTokenRequestSchema>;

export const PushTokenSchema = z.object({
  id: IdSchema,
  provider: PushProviderSchema,
  permissionGranted: z.boolean(),
  /** False while the push provider has no credentials: the inbox still works. */
  isDeliveryConfigured: z.boolean(),
});
export type PushToken = z.infer<typeof PushTokenSchema>;

// ---- campaigns (A29) ---------------------------------------------------------------------------

/** Campaigns above this number of recipients need a super admin (BR-1506). */
export const NOTIFICATION_CAMPAIGN_APPROVAL_THRESHOLD = 10_000;

/** SECURITY and TRANSACTIONAL messages are triggered by events only, never by a campaign. */
export const NotificationCampaignCategorySchema = NotificationCategorySchema.exclude([
  'SECURITY',
  'TRANSACTIONAL',
]);
export type NotificationCampaignCategory = z.infer<typeof NotificationCampaignCategorySchema>;

/**
 * Conditions are combined with AND; a missing or empty one does not filter. People who opted out, quiet hours and the
 * daily limits (BR-1501..1503) are always applied on top. Single people cannot be targeted.
 */
export const NotificationAudienceSchema = z.strictObject({
  countries: z.array(CountryCodeSchema).max(250).optional(),
  /** UI languages. */
  languages: z.array(LanguageCodeSchema).max(16).optional(),
  platforms: z.array(ClientPlatformSchema).max(3).optional(),
  followsSeriesIds: z.array(IdSchema).max(50).optional(),
  inactiveForDays: z.int().min(1).max(365).optional(),
  premium: z.enum(['ONLY', 'EXCLUDE']).optional(),
});
export type NotificationAudience = z.infer<typeof NotificationAudienceSchema>;

export const NotificationCampaignTextSchema = z.strictObject({ title: text(1, 200), body: text(1, 1000) });
export type NotificationCampaignText = z.infer<typeof NotificationCampaignTextSchema>;

/** Texts per UI language. People whose language is missing get `fallbackLocale`, or nothing when it is null. */
export const NotificationCampaignContentSchema = z
  .strictObject({
    texts: z.record(LanguageCodeSchema, NotificationCampaignTextSchema),
    fallbackLocale: LanguageCodeSchema.nullable(),
    path: InternalPathSchema,
  })
  .refine((content) => Object.keys(content.texts).length > 0, {
    error: 'Write at least one text',
    path: ['texts'],
  })
  .refine((content) => content.fallbackLocale === null || content.fallbackLocale in content.texts, {
    error: 'The fallback language has no text',
    path: ['fallbackLocale'],
  });
export type NotificationCampaignContent = z.infer<typeof NotificationCampaignContentSchema>;

export const NotificationCampaignRequestSchema = z.strictObject({
  name: text(3, 200),
  category: NotificationCampaignCategorySchema,
  channels: z.array(NotificationChannelSchema).min(1).max(3),
  audience: NotificationAudienceSchema,
  content: NotificationCampaignContentSchema,
});
export type NotificationCampaignRequest = z.infer<typeof NotificationCampaignRequestSchema>;

export const NotificationCampaignUpdateRequestSchema = z.strictObject(
  NotificationCampaignRequestSchema.partial().shape,
);
export type NotificationCampaignUpdateRequest = z.infer<typeof NotificationCampaignUpdateRequestSchema>;

/** Counted from the delivery records. `sent` = accepted by the provider; nobody reports the display on the device. */
export const NotificationCampaignMetricsSchema = z.object({
  recipients: z.int().min(0),
  sent: z.int().min(0),
  deferred: z.int().min(0),
  failed: z.int().min(0),
  /** Not sent because of an opt-out, a missing permission or a limit. */
  suppressed: z.int().min(0),
  opened: z.int().min(0),
});
export type NotificationCampaignMetrics = z.infer<typeof NotificationCampaignMetricsSchema>;

export const NotificationCampaignSchema = z.object({
  id: IdSchema,
  name: z.string(),
  category: NotificationCategorySchema,
  channels: z.array(NotificationChannelSchema),
  audience: NotificationAudienceSchema,
  content: NotificationCampaignContentSchema,
  status: CampaignStatusSchema,
  scheduledAt: IsoDateTimeSchema.nullable(),
  estimatedAudience: z.int().min(0).nullable(),
  /** Set while PENDING_APPROVAL: the request in the approval queue. */
  approvalId: IdSchema.nullable(),
  /** Null before the first message. */
  metrics: NotificationCampaignMetricsSchema.nullable(),
  createdBy: z.object({ id: IdSchema, displayName: z.string() }).nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type NotificationCampaign = z.infer<typeof NotificationCampaignSchema>;

export const NotificationCampaignListQuerySchema = pageQuery({
  status: queryList(CampaignStatusSchema).optional(),
  sort: sortBy(['createdAt', 'scheduledAt'], '-createdAt'),
});
export type NotificationCampaignListQuery = z.infer<typeof NotificationCampaignListQuerySchema>;

export const NotificationCampaignPageSchema = pageOf(NotificationCampaignSchema);
export type NotificationCampaignPage = z.infer<typeof NotificationCampaignPageSchema>;

export const NotificationAudienceEstimateRequestSchema = z.strictObject({
  category: NotificationCampaignCategorySchema,
  channels: z.array(NotificationChannelSchema).min(1).max(3),
  audience: NotificationAudienceSchema,
});
export type NotificationAudienceEstimateRequest = z.infer<typeof NotificationAudienceEstimateRequestSchema>;

export const NotificationAudienceEstimateSchema = z.object({
  /** People who match and can be reached on at least one channel. */
  recipients: z.int().min(0),
  byChannel: z.array(z.object({ channel: NotificationChannelSchema, recipients: z.int().min(0) })),
  byLanguage: z.array(z.object({ language: LanguageCodeSchema, recipients: z.int().min(0) })),
  needsApproval: z.boolean(),
});
export type NotificationAudienceEstimate = z.infer<typeof NotificationAudienceEstimateSchema>;

export const NotificationCampaignSendRequestSchema = z.strictObject({
  /** Null = now. A push that falls into somebody's quiet hours waits until they end (BR-1502). */
  scheduledAt: IsoDateTimeSchema.nullable(),
});
export type NotificationCampaignSendRequest = z.infer<typeof NotificationCampaignSendRequestSchema>;

export const NotificationCampaignTestRequestSchema = z.strictObject({ locale: LanguageCodeSchema });
export type NotificationCampaignTestRequest = z.infer<typeof NotificationCampaignTestRequestSchema>;
