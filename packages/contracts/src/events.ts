/**
 * Analytics events (BI-001, SCREENS section 2). Names are snake_case and stable; payload keys are camelCase.
 *
 * - `server` events are written by the backend in the transaction that causes them. Money, access and reward KPIs use
 *   only these. The ingestion endpoint rejects them from clients.
 * - `client` events are interface telemetry, sent in batches (`ClientEventBatchSchema`).
 * - Payloads are strict and carry no personal data: no emails, no search text, no free text (send lengths and counts).
 * - Change a payload by adding optional fields. Any other change needs a new `version`.
 *
 * Where the reports of brief 1 section 16 and brief 3 sections 4-6 come from:
 *   DAU, MAU, returning users, retention      session_start
 *   guest conversion                          guest_session_created, merge_completed, signup_completed
 *   watch time, average duration, drop-off    playback_session_ended
 *   completion                                playback_start, playback_complete
 *   unlock conversion                         locked_episode_view, episode_unlocked
 *   search and discovery                      search_submit, series_view, home_item_click
 *   CAC, LTV and revenue per channel          campaign_click, attribution_assigned, conversion_attributed + payments
 *   failed generations, generation time       generation_job_finished
 *   experiments                               experiment_exposure
 * Revenue, refunds, fees, AI and infrastructure costs come from the ledgers (payments, refunds, coin_transactions,
 * ad_revenue_daily, generation_cost_lines, expense_records), never from events. Concurrent viewers come from live
 * stream leases. Reach, impressions, saves and comments come from imported social metrics.
 */
import { z } from 'zod';
import {
  CoinsSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  SlugSchema,
} from './common';
import {
  AccessSourceSchema,
  AdFormatSchema,
  AdPurposeSchema,
  AiErrorClassSchema,
  AiTaskTypeSchema,
  AttributionChannelSchema,
  AttributionModelSchema,
  BillingStoreSchema,
  ConversionTypeSchema,
  EntitlementStateSchema,
  FeedFeedbackKindSchema,
  GateDecisionSchema,
  GenerationJobStatusSchema,
  NotificationCategorySchema,
  NotificationChannelSchema,
  ProductionGateSchema,
  ProductionStageSchema,
  QualityStageSchema,
  QualityVerdictSchema,
  ReportCategorySchema,
  ReviewerKindSchema,
  SeoEntityTypeSchema,
  SocialPlatformSchema,
  SupportTicketCategorySchema,
  UnlockScopeSchema,
  UnlockSourceSchema,
} from './generated/enums';

type Origin = 'client' | 'server';

interface EventSpec<O extends Origin = Origin, P extends z.ZodObject = z.ZodObject> {
  readonly origin: O;
  readonly version: number;
  readonly properties: P;
}

const client = <S extends z.ZodRawShape>(shape: S) =>
  ({ origin: 'client', version: 1, properties: z.strictObject(shape) }) as const;
const server = <S extends z.ZodRawShape>(shape: S) =>
  ({ origin: 'server', version: 1, properties: z.strictObject(shape) }) as const;

/** Short machine token such as a rail id, a UI source or an error code. Not for text a person typed. */
const token = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/);
const ms = z.int().min(0);
const seconds = z.number().min(0);
const position = z.int().min(0);

const series = { seriesId: IdSchema };
const episode = { seriesId: IdSchema, episodeId: IdSchema };
const ad = { adSessionId: IdSchema, adUnit: z.string().max(200), provider: token };

export const EVENTS = {
  // ---- session ----
  session_start: server({ isFirst: z.boolean() }),
  guest_session_created: server({}),
  app_open: client({ start: z.enum(['COLD', 'WARM']), startupMs: ms }),
  screen_view: client({ screenId: token, referrerScreen: token.optional() }),

  // ---- feed ----
  feed_impression: client({
    ...episode,
    position,
    mode: z.enum(['FOR_YOU', 'FOLLOWING', 'TRENDING']),
    feedSessionId: IdSchema,
    weightsVersion: z.int().min(0),
  }),
  feed_swipe: client({ direction: z.enum(['NEXT', 'PREVIOUS']), dwellMs: ms }),
  feed_feedback: client({ ...series, kind: FeedFeedbackKindSchema }),
  why_shown: client(series),
  continue_card_click: client(episode),
  continue_remove: client(series),
  locked_card_dismiss: client(episode),

  // ---- playback ----
  playback_start: client({
    ...episode,
    playbackSessionId: IdSchema,
    accessSource: AccessSourceSchema,
    audioLanguage: LanguageCodeSchema,
    subtitleLanguage: LanguageCodeSchema.nullable(),
    maxHeight: z.int().min(0),
    startupMs: ms,
  }),
  playback_pause: client({ episodeId: IdSchema, positionS: seconds }),
  playback_seek: client({ episodeId: IdSchema, fromS: seconds, toS: seconds }),
  playback_complete: server({
    ...episode,
    accessSource: AccessSourceSchema,
    audioLanguage: LanguageCodeSchema,
  }),
  /** Closes a playback session: input of watch time, average duration and the drop-off curve. */
  playback_session_ended: server({
    ...episode,
    playbackSessionId: IdSchema,
    accessSource: AccessSourceSchema,
    audioLanguage: LanguageCodeSchema,
    subtitleLanguage: LanguageCodeSchema.nullable(),
    watchedS: seconds,
    maxPositionS: seconds,
    durationS: seconds,
    isRewatch: z.boolean(),
  }),
  playback_error: client({ episodeId: IdSchema, code: token }),
  rebuffer: client({ episodeId: IdSchema, durationMs: ms }),
  next_episode_click: client(episode),
  autoplay_next: client({ ...episode, cancelled: z.boolean() }),
  subtitle_change: client({ episodeId: IdSchema, language: LanguageCodeSchema.nullable() }),
  audio_track_change: client({ episodeId: IdSchema, language: LanguageCodeSchema }),
  quality_change: client({ episodeId: IdSchema, maxHeight: z.int().min(0).nullable() }),
  trailer_play: client(series),
  stream_limit_hit: server({ limit: z.int() }),

  // ---- discovery ----
  landing_cta_click: client({ cta: token }),
  home_rail_impression: client({ railId: token }),
  home_item_click: client({ ...series, railId: token, position }),
  trending_item_click: client({ ...series, rank: z.int().min(1) }),
  trending_filter_change: client({ filter: token }),
  category_view: client({ slug: SlugSchema, type: z.enum(['GENRE', 'COLLECTION']) }),
  explore_filter_apply: client({ filters: z.array(token).max(20), resultCount: z.int().min(0) }),
  search_submit: client({
    queryLength: z.int().min(0),
    filters: z.array(token).max(20),
    resultCount: z.int().min(0),
  }),
  search_result_click: client({ ...series, position }),
  search_no_results: client({ queryLength: z.int().min(0) }),
  series_view: client({ ...series, source: token }),
  episode_list_open: client({ ...series, source: token }),
  episode_tile_click: client({ ...episode, locked: z.boolean() }),

  // ---- engagement ----
  like_toggle: client({ ...episode, on: z.boolean() }),
  favorite_toggle: client({ ...series, on: z.boolean() }),
  follow_toggle: client({ ...series, on: z.boolean(), notify: z.boolean() }),
  share_initiated: client({ ...series, episodeId: IdSchema.optional(), target: token }),
  share_completed: client({ ...series, episodeId: IdSchema.optional(), target: token }),
  history_item_remove: client({ episodeId: IdSchema }),
  history_clear_all: client({}),
  report_submit: server({ category: ReportCategorySchema }),

  // ---- access and monetization ----
  locked_episode_view: client({
    ...episode,
    status: z.enum(['LOCKED', 'LOCKED_PREMIUM']),
    offers: z.array(z.enum(['COINS', 'REWARDED_AD', 'PREMIUM'])).max(3),
    balanceVsPrice: z.enum(['NONE', 'BELOW', 'ENOUGH']),
    source: token,
  }),
  unlock_offer_tap: client({
    ...episode,
    offer: z.enum(['COINS', 'REWARDED_AD', 'PREMIUM', 'GET_COINS', 'SIGN_UP']),
  }),
  episode_unlocked: server({
    ...episode,
    source: z.enum([...UnlockSourceSchema.options, 'REWARDED_AD']),
    scope: UnlockScopeSchema,
    coinsSpent: CoinsSchema,
    auto: z.boolean(),
  }),
  unlock_failed: client({ ...episode, code: token }),
  coin_store_view: client({ source: token, shortfall: CoinsSchema.optional() }),
  coin_purchase_start: client({ productId: IdSchema }),
  coin_purchase_credited: server({
    productId: IdSchema,
    paymentId: IdSchema,
    coins: CoinsSchema,
    store: BillingStoreSchema,
    isFirstPurchase: z.boolean(),
  }),
  coin_purchase_failed: client({ productId: IdSchema, code: token }),
  ledger_filter_change: client({ filter: token }),
  paywall_view: client({ source: token }),
  purchase_start: client({ planId: IdSchema }),
  purchase_failed: client({ planId: IdSchema, code: token }),
  double_billing_warning_shown: client({ activeStore: BillingStoreSchema }),
  subscription_activated: server({ planId: IdSchema, store: BillingStoreSchema, isTrial: z.boolean() }),
  subscription_renewed: server({ planId: IdSchema, store: BillingStoreSchema }),
  subscription_state_changed: server({ from: EntitlementStateSchema, to: EntitlementStateSchema }),
  restore_result: server({ restoredCount: z.int().min(0) }),
  promo_redeemed: server({ promotionId: IdSchema }),
  refund_recorded: server({ paymentId: IdSchema, store: BillingStoreSchema, isChargeback: z.boolean() }),

  // ---- rewards and ads ----
  daily_claimed: server({ streak: z.int().min(1).max(7), coins: CoinsSchema }),
  task_claimed: server({ taskId: IdSchema, coins: CoinsSchema }),
  task_go_tap: client({ taskId: IdSchema }),
  referral_qualified: server({ referralId: IdSchema }),
  ad_reward_prompt_view: client({ purpose: AdPurposeSchema }),
  ad_requested: client({ ...ad, format: AdFormatSchema }),
  ad_impression: client({ ...ad, format: AdFormatSchema }),
  ad_start: client(ad),
  ad_complete: client(ad),
  ad_closed_early: client(ad),
  ad_no_fill: client({ adUnit: z.string().max(200), provider: token }),
  reward_verified: server(ad),
  reward_credited: server({ ...ad, purpose: AdPurposeSchema, coins: CoinsSchema }),
  reward_rejected: server({ ...ad, purpose: AdPurposeSchema, code: token }),
  reward_limit_reached: server({ period: z.enum(['DAY', 'WEEK', 'TITLE']), limit: z.int().min(0) }),

  // ---- account and security ----
  signup_view: client({ reason: token }),
  signup_completed: server({ method: z.enum(['EMAIL', 'GOOGLE', 'APPLE']) }),
  login_success: server({ method: z.enum(['EMAIL', 'GOOGLE', 'APPLE']) }),
  login_failed: client({ code: token }),
  merge_prompt_shown: client({}),
  merge_completed: server({ progress: z.int().min(0), favorites: z.int().min(0), likes: z.int().min(0) }),
  merge_declined: client({}),
  verify_email_resend: client({}),
  password_reset_completed: server({}),
  password_change: server({}),
  reset_link_invalid: client({}),
  profile_edit_save: client({}),
  settings_change: client({ key: token }),
  ui_language_change: client({ from: LanguageCodeSchema, to: LanguageCodeSchema }),
  content_language_set: client({ language: LanguageCodeSchema, source: token }),
  data_export_request: server({}),
  account_delete_request: server({}),
  mfa_enabled: server({}),
  mfa_disabled: server({}),
  recovery_codes_created: server({}),
  session_revoked: server({ scope: z.enum(['ONE', 'OTHERS', 'ALL']) }),

  // ---- notifications and support ----
  notification_sent: server({ category: NotificationCategorySchema, channel: NotificationChannelSchema }),
  notification_open: client({ category: NotificationCategorySchema, notificationId: IdSchema }),
  push_permission_result: client({ granted: z.boolean() }),
  help_search: client({ queryLength: z.int().min(0) }),
  ticket_submit: server({ category: SupportTicketCategorySchema }),

  // ---- acquisition, attribution, experiments (brief 3 section 4) ----
  seo_landing_view: client({
    entityType: SeoEntityTypeSchema,
    pageLocale: LanguageCodeSchema,
    path: InternalPathSchema,
    referrerClass: z.enum(['SEARCH', 'SOCIAL', 'REFERRAL', 'INTERNAL', 'DIRECT']),
  }),
  campaign_click: server({
    linkId: IdSchema,
    campaignId: IdSchema.nullable(),
    channel: AttributionChannelSchema,
  }),
  /** Credit given to a touch at registration (UR-08). `campaignId` null = "Direct or unknown". */
  attribution_assigned: server({
    channel: AttributionChannelSchema,
    campaignId: IdSchema.nullable(),
    linkId: IdSchema.nullable(),
    model: AttributionModelSchema,
  }),
  /** First view, purchase or subscription credited to the same source. The amount is joined from payments. */
  conversion_attributed: server({
    type: ConversionTypeSchema,
    channel: AttributionChannelSchema,
    campaignId: IdSchema.nullable(),
    linkId: IdSchema.nullable(),
    model: AttributionModelSchema,
  }),
  experiment_exposure: server({ experimentId: IdSchema, variantId: IdSchema }),

  // ---- studio ----
  project_created: server({ projectId: IdSchema }),
  wizard_step: client({ step: z.int().min(1) }),
  bible_version_published: server({ projectId: IdSchema, version: z.int().min(1) }),
  character_created: server({ projectId: IdSchema, characterId: IdSchema }),
  studio_job_submitted: server({
    jobId: IdSchema,
    taskType: AiTaskTypeSchema,
    modelKey: z.string().max(160),
    estimatedUsdMicros: z.int().min(0).nullable(),
  }),
  generation_job_finished: server({
    jobId: IdSchema,
    taskType: AiTaskTypeSchema,
    modelKey: z.string().max(160),
    status: GenerationJobStatusSchema,
    errorClass: AiErrorClassSchema.nullable(),
    attempts: z.int().min(0),
    durationMs: ms,
    costUsdMicros: z.int().min(0),
  }),
  prompt_safety_block: server({ rule: token }),
  gate_decision: server({
    gate: ProductionGateSchema,
    decision: GateDecisionSchema,
    language: LanguageCodeSchema.optional(),
  }),
  stage_resumed: server({ episodeId: IdSchema, stage: ProductionStageSchema }),
  identity_locked: server({ characterId: IdSchema, version: z.int().min(1) }),
  consistency_resolved: server({ resolution: z.enum(['REGENERATE', 'ACCEPT_DEVIATION', 'FALSE_POSITIVE']) }),
  quality_decision: server({
    stage: QualityStageSchema,
    verdict: QualityVerdictSchema,
    reviewer: ReviewerKindSchema,
  }),
  publish_submitted: server({ episodeId: IdSchema }),

  // ---- branding and marketing ----
  brand_kit_approved: server({ brandKitId: IdSchema, version: z.int().min(1) }),
  campaign_step_completed: server({ campaignId: IdSchema, step: z.int().min(1).max(13) }),
  campaign_submitted: server({ campaignId: IdSchema }),
  campaign_decision: server({
    campaignId: IdSchema,
    scope: z.enum(['CAMPAIGN', 'POST']),
    decision: GateDecisionSchema,
  }),
  post_published: server({
    postId: IdSchema,
    platform: SocialPlatformSchema,
    channel: z.enum(['API', 'MANUAL']),
  }),
} as const satisfies Record<string, EventSpec>;

type Events = typeof EVENTS;
export type EventName = keyof Events;
export type ClientEventName = {
  [K in EventName]: Events[K]['origin'] extends 'client' ? K : never;
}[EventName];
export type ServerEventName = Exclude<EventName, ClientEventName>;
export type EventProperties<N extends EventName> = z.infer<Events[N]['properties']>;

export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];
export const CLIENT_EVENT_NAMES = EVENT_NAMES.filter(
  (name): name is ClientEventName => EVENTS[name].origin === 'client',
);

/** One event as a client builds it. */
export interface ClientEvent<N extends ClientEventName = ClientEventName> {
  /** Client-generated UUID: a batch that is sent twice is stored once. */
  id: string;
  name: N;
  version: number;
  tsClient: string;
  properties: EventProperties<N>;
}

export function clientEvent<N extends ClientEventName>(
  id: string,
  name: N,
  properties: EventProperties<N>,
  at: Date = new Date(),
): ClientEvent<N> {
  return { id, name, version: EVENTS[name].version, tsClient: at.toISOString(), properties };
}

/**
 * Body of the ingestion route. Only the frame is validated here, so one outdated event does not lose a batch: the server
 * runs `parseClientEvent` on each entry and reports the rejected ones. Actor, platform, app version, country and
 * `is_test` come from the request, never from the body.
 */
export const ClientEventBatchSchema = z.strictObject({
  appSessionId: IdSchema,
  locale: LanguageCodeSchema,
  events: z
    .array(
      z.strictObject({
        id: IdSchema,
        name: z.string().max(64),
        version: z.int().min(1),
        tsClient: IsoDateTimeSchema,
        properties: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(100),
});
export type ClientEventBatch = z.infer<typeof ClientEventBatchSchema>;

export const ClientEventBatchResultSchema = z.object({
  accepted: z.int(),
  rejected: z.array(
    z.object({ id: IdSchema, reason: z.enum(['UNKNOWN_EVENT', 'SERVER_ONLY', 'INVALID_PROPERTIES']) }),
  ),
});
export type ClientEventBatchResult = z.infer<typeof ClientEventBatchResultSchema>;

type ParsedClientEvent =
  | { ok: true; event: ClientEvent }
  | { ok: false; reason: ClientEventBatchResult['rejected'][number]['reason'] };

export function parseClientEvent(raw: ClientEventBatch['events'][number]): ParsedClientEvent {
  if (!Object.hasOwn(EVENTS, raw.name)) return { ok: false, reason: 'UNKNOWN_EVENT' };
  const spec: EventSpec = EVENTS[raw.name as EventName];
  if (spec.origin === 'server') return { ok: false, reason: 'SERVER_ONLY' };
  const parsed = spec.properties.safeParse(raw.properties);
  if (!parsed.success) return { ok: false, reason: 'INVALID_PROPERTIES' };
  return {
    ok: true,
    event: { ...raw, name: raw.name as ClientEventName, properties: parsed.data } as ClientEvent,
  };
}

/** Columns of `analytics_events` that are copied out of the payload for indexing. */
export const INDEXED_EVENT_PROPERTIES = ['seriesId', 'episodeId'] as const;
