/**
 * Access decisions, playback tokens, stream leases, progress and history.
 * Schemas for routes/playback.routes.ts. Name prefixes: Playback*, Access*, History*, Progress*. Conventions: README.md.
 *
 * The server decides (BR-200): a token exists only after ALLOW, and clients render what the resolver returned.
 */
import { z } from 'zod';
import {
  CatalogImageSchema,
  EpisodeAccessStateSchema,
  EpisodeRefSchema,
  SeriesRefSchema,
  SeriesResumeSchema,
} from './catalog';
import {
  CoinPriceSchema,
  CoinsSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  MoneySchema,
  UrlSchema,
  pageOf,
} from './common';
import {
  AccessSourceSchema,
  AudioTrackKindSchema,
  ClientPlatformSchema,
  NetworkModeSchema,
  PlanTierSchema,
  SubtitleKindSchema,
  UnlockScopeSchema,
} from './generated/enums';

/** Seconds between progress reports (BR-761) and stream heartbeats, and the life of a stream lease (BR-1421). */
export const PLAYBACK_INTERVALS = { progress: 10, heartbeat: 30, lease: 60 } as const;
/** Offline queue: reports per batch and the oldest accepted `clientTs` (BR-763). */
export const PROGRESS_BATCH_LIMITS = { maxEvents: 500, maxAgeDays: 30 } as const;

// ---- access ------------------------------------------------------------------------------------

/** How long an unlock by a rewarded ad lasts. The owner configures it (BR-218). */
export const AccessDurationSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('PERIOD'), hours: z.int().min(1) }),
  z.object({ mode: z.literal('FIXED_END'), endsAt: IsoDateTimeSchema }),
  z.object({ mode: z.literal('PERMANENT') }),
]);
export type AccessDuration = z.infer<typeof AccessDurationSchema>;

/** "9 of 10 rewarded unlocks left today". Counts the account, not the device or the platform (BR-216). */
export const AccessRewardQuotaSchema = z.object({
  dailyLimit: z.int().min(0),
  usedToday: z.int().min(0),
  remainingToday: z.int().min(0),
  /** Next midnight in the reset time zone. */
  resetsAt: IsoDateTimeSchema,
  /** Null = no weekly limit. */
  remainingThisWeek: z.int().min(0).nullable(),
});
export type AccessRewardQuota = z.infer<typeof AccessRewardQuotaSchema>;

/**
 * LIMIT_DAILY           every unlock of today is used: disable the option until `quota.resetsAt`
 * LIMIT_WEEKLY, _TITLE  the optional limits per week and per title
 * ACCOUNT_NOT_ELIGIBLE  a rule of the owner, for example the age of the account or an unverified email
 * UNAVAILABLE           temporarily not possible. Fraud signals are never disclosed (BR-545)
 */
export const AccessRewardBlockSchema = z.enum([
  'LIMIT_DAILY',
  'LIMIT_WEEKLY',
  'LIMIT_TITLE',
  'COOLDOWN',
  'ATTEMPT_IN_PROGRESS',
  'ACCOUNT_NOT_ELIGIBLE',
  'UNAVAILABLE',
]);
export type AccessRewardBlock = z.infer<typeof AccessRewardBlockSchema>;

/**
 * Ways to open a locked episode or film. Only methods that are switched on for this title, platform and country are listed
 * (BR-201). A rewarded ad that only the person's limit blocks stays in the list with `blockedBy`.
 */
export const AccessOfferSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('COINS'),
    price: CoinPriceSchema,
    /** "approx. EUR 0.59" for EU users; null = not required or not computable, never guessed (BR-412). */
    approximateMoney: MoneySchema.nullable(),
  }),
  z.object({
    /** One verified ad opens this: the episode, the film, the season or the bundle (BR-214). Say so before the ad. */
    type: z.literal('REWARDED_AD'),
    scope: UnlockScopeSchema,
    duration: AccessDurationSchema,
    /** Null for guests, who sign up first. */
    quota: AccessRewardQuotaSchema.nullable(),
    /** A real block only; a consent form to answer first is `consentRequired`, which blocks nothing. */
    blockedBy: AccessRewardBlockSchema.nullable(),
    /**
     * The consent form of the ad network comes first here (BR-1404). Not a block: the tap shows the form, and its answer
     * goes with the ad session as `adConsent`.
     */
    consentRequired: z.boolean(),
    /** When a cooldown or a limit ends. */
    retryAt: IsoDateTimeSchema.nullable(),
  }),
  z.object({
    type: z.literal('PREMIUM'),
    /** The lowest plan that opens this title. */
    fromTier: PlanTierSchema,
  }),
]);
export type AccessOffer = z.infer<typeof AccessOfferSchema>;

/** Result of the resolver (BR-201). */
export const AccessDecisionSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ALLOW'),
    source: AccessSourceSchema,
    /** End of a temporary grant (rewarded ad, promotion, plan period); null = permanent or free. */
    until: IsoDateTimeSchema.nullable(),
  }),
  z.object({
    status: z.literal('LOCKED'),
    /** Guests see the offers as information and sign up first (BR-203). */
    requiresAccount: z.boolean(),
    offers: z.array(AccessOfferSchema),
  }),
  z.object({
    status: z.literal('LOCKED_PREMIUM'),
    requiresAccount: z.boolean(),
    /** PREMIUM_ONLY: BR-111. EARLY_RELEASE: other offers open at `opensAt` (BR-110). */
    reason: z.enum(['PREMIUM_ONLY', 'EARLY_RELEASE']),
    opensAt: IsoDateTimeSchema.nullable(),
    offers: z.array(AccessOfferSchema),
  }),
  z.object({
    status: z.literal('DENY'),
    reason: z.enum(['NOT_PUBLISHED', 'GEO_BLOCKED', 'RATING_RESTRICTED', 'ACCOUNT_RESTRICTED']),
  }),
]);
export type AccessDecision = z.infer<typeof AccessDecisionSchema>;

/** Everything the locked sheet needs (V11). An episode that was never public is NOT_FOUND instead. */
export const AccessResultSchema = z.object({
  episodeId: IdSchema,
  seriesId: IdSchema,
  /** Null for a trailer. */
  number: z.int().min(1).nullable(),
  decision: AccessDecisionSchema,
  /** Decides between "Unlock for N coins" and "Get coins" (BR-204). Null for guests and while the wallet is frozen. */
  spendableCoins: CoinsSchema.nullable(),
  isWalletFrozen: z.boolean(),
});
export type AccessResult = z.infer<typeof AccessResultSchema>;

// ---- playback token ----------------------------------------------------------------------------

/** Viewers get PUBLISHED tracks only (BR-1101). */
export const PlaybackAudioTrackSchema = z.object({
  id: IdSchema,
  languageCode: LanguageCodeSchema,
  kind: AudioTrackKindSchema,
  /** NAME attribute of the HLS rendition: players match a track by language and name. */
  label: z.string(),
  isDefault: z.boolean(),
  /** Label "AI voice" (BR-1107). */
  isAiVoice: z.boolean(),
});
export type PlaybackAudioTrack = z.infer<typeof PlaybackAudioTrackSchema>;

export const PlaybackSubtitleTrackSchema = z.object({
  id: IdSchema,
  languageCode: LanguageCodeSchema,
  kind: SubtitleKindSchema,
  label: z.string(),
  /** Label "Auto-translated" (BR-1107). */
  isMachineTranslated: z.boolean(),
  /** Signed WebVTT file for players that cannot select subtitles from the manifest. Expires with the token. */
  url: UrlSchema,
});
export type PlaybackSubtitleTrack = z.infer<typeof PlaybackSubtitleTrackSchema>;

export const PlaybackQualitySchema = z.object({
  height: z.int(),
  /** Offered with a crown: above the cap of this actor's tier and absent from the manifest (PLAY-008). */
  requiresPremium: z.boolean(),
});
export type PlaybackQuality = z.infer<typeof PlaybackQualitySchema>;

export const PlaybackTokenRequestSchema = z.strictObject({
  /** The running session when a token is renewed; left out for a new one. */
  playbackSessionId: IdSchema.optional(),
  /** Bitrate cap (NFR-PERF-08). DATA_SAVER when the person switched it on. */
  networkMode: NetworkModeSchema.default('UNKNOWN'),
  /** Own quality limit, for example the cellular cap from the settings. */
  maxHeight: z.int().min(144).max(2160).optional(),
});
export type PlaybackTokenRequest = z.infer<typeof PlaybackTokenRequestSchema>;

/**
 * Right to play one episode for 10 minutes (PLAY-001). Renew it before `expiresAt` with the same session: access is
 * checked again, so an expired subscription stops at the end of the running token. A token alone does not count as a
 * stream; the first heartbeat does, so the next item can be preloaded.
 */
export const PlaybackGrantSchema = z.object({
  playbackSessionId: IdSchema,
  episodeId: IdSchema,
  seriesId: IdSchema,
  accessSource: AccessSourceSchema,
  /** HLS master playlist including the token. Use it as it is. */
  manifestUrl: UrlSchema,
  /** The same token alone: a player that keeps its playlist puts it on later segment requests after a renewal. */
  token: z.string(),
  expiresAt: IsoDateTimeSchema,
  /** Highest rendition in the manifest after tier, network and own limit. */
  maxHeight: z.int(),
  qualities: z.array(PlaybackQualitySchema),
  audioTracks: z.array(PlaybackAudioTrackSchema),
  subtitleTracks: z.array(PlaybackSubtitleTrackSchema),
  /** Picked from the content languages, the subtitle preference and what exists (LANG-003). Null = subtitles off. */
  selectedAudioTrackId: IdSchema.nullable(),
  selectedSubtitleTrackId: IdSchema.nullable(),
  /** Preferred audio language that this episode lacks ("German audio isn't available for this episode"). */
  missingAudioLanguage: LanguageCodeSchema.nullable(),
  startPositionMs: z.int().min(0),
  durationMs: z.int().min(0),
  /** Reaching the credits counts as completed (BR-760). */
  creditsStartMs: z.int().nullable(),
  poster: CatalogImageSchema.nullable(),
  /** Signed WebVTT index of the thumbnails for scrubbing; null = none. */
  thumbnailsUrl: UrlSchema.nullable(),
});
export type PlaybackGrant = z.infer<typeof PlaybackGrantSchema>;

// ---- download (VIP) ----------------------------------------------------------------------------------------------

/** One episode as a file to keep, for plans with `downloadsAllowed`. */
export const EpisodeDownloadRequestSchema = z.strictObject({
  /** A published sound of the episode, from `PlaybackGrant.audioTracks`. Left out: the default sound. */
  audioTrackId: IdSchema.optional(),
});
export type EpisodeDownloadRequest = z.infer<typeof EpisodeDownloadRequestSchema>;

/**
 * A signed link to an MP4 of the episode: the best picture that the plan allows, with one sound. Subtitles are not
 * burned in. Open it before `expiresAt`; asking again gives a fresh link and counts as another download.
 */
export const EpisodeDownloadSchema = z.object({
  episodeId: IdSchema,
  url: UrlSchema,
  expiresAt: IsoDateTimeSchema,
  /** Suggested name of the file, also sent as Content-Disposition. */
  fileName: z.string(),
  height: z.int(),
  /** Null: the episode has no published sound yet, the file is picture only. */
  audioLanguageCode: LanguageCodeSchema.nullable(),
  sizeBytes: z.int().min(0),
  /** Downloads left today, this one counted. */
  remainingToday: z.int().min(0),
});
export type EpisodeDownload = z.infer<typeof EpisodeDownloadSchema>;

/**
 * Staff preview (BR-206). Plays unpublished work and lists every finished track, published or not. It never counts as a
 * view and never reaches a viewer client.
 */
export const PlaybackPreviewRequestSchema = z.strictObject({
  /** A certain render of the episode; left out = the current one. */
  videoAssetId: IdSchema.optional(),
});
export type PlaybackPreviewRequest = z.infer<typeof PlaybackPreviewRequestSchema>;

// ---- streams -----------------------------------------------------------------------------------

export const PlaybackHeartbeatRequestSchema = z.strictObject({ playbackSessionId: IdSchema });
export type PlaybackHeartbeatRequest = z.infer<typeof PlaybackHeartbeatRequestSchema>;

export const PlaybackHeartbeatResultSchema = z.object({ leaseExpiresAt: IsoDateTimeSchema });
export type PlaybackHeartbeatResult = z.infer<typeof PlaybackHeartbeatResultSchema>;

export const PlaybackStreamSchema = z.object({
  playbackSessionId: IdSchema,
  platform: ClientPlatformSchema,
  /** Such as "Pixel 9" or "Chrome on Windows"; null = unknown. */
  deviceName: z.string().nullable(),
  seriesTitle: z.string(),
  episodeNumber: z.int().min(1).nullable(),
  startedAt: IsoDateTimeSchema,
  isThisDevice: z.boolean(),
});
export type PlaybackStream = z.infer<typeof PlaybackStreamSchema>;

export const PlaybackStreamListSchema = z.object({ limit: z.int(), items: z.array(PlaybackStreamSchema) });
export type PlaybackStreamList = z.infer<typeof PlaybackStreamListSchema>;

export const PlaybackStoppedStreamsSchema = z.object({ stopped: z.int().min(0) });
export type PlaybackStoppedStreams = z.infer<typeof PlaybackStoppedStreamsSchema>;

// ---- progress ----------------------------------------------------------------------------------

export const ProgressEventSchema = z.strictObject({
  episodeId: IdSchema,
  playbackSessionId: IdSchema.optional(),
  /** 0 to the duration the server knows; anything else is refused (BR-761). */
  positionMs: z.int().min(0),
  /** Time really played since the previous report; capped by the wall clock on the server (BR-462). */
  watchedMs: z.int().min(0).default(0),
  audioLanguage: LanguageCodeSchema.optional(),
  clientTs: IsoDateTimeSchema,
});
export type ProgressEvent = z.infer<typeof ProgressEventSchema>;

/** In the order they happened. The later `clientTs` wins across devices, and `completed` never reverts (BR-762). */
export const ProgressBatchRequestSchema = z.strictObject({
  events: z.array(ProgressEventSchema).min(1).max(PROGRESS_BATCH_LIMITS.maxEvents),
});
export type ProgressBatchRequest = z.infer<typeof ProgressBatchRequestSchema>;

export const ProgressBatchResultSchema = z.object({
  accepted: z.int().min(0),
  /** Drop these from the queue; sending them again changes nothing. */
  rejected: z.array(
    z.object({
      index: z.int().min(0),
      reason: z.enum(['INVALID_POSITION', 'TOO_OLD', 'EPISODE_NOT_FOUND']),
    }),
  ),
  completedEpisodeIds: z.array(IdSchema),
  /** Next episode opened by auto-unlock (BR-215): show the notice with the price. */
  autoUnlocks: z.array(
    z.object({
      episodeId: IdSchema,
      seriesId: IdSchema,
      number: z.int().min(1),
      coinsSpent: CoinsSchema,
      balanceAfter: CoinsSchema,
    }),
  ),
});
export type ProgressBatchResult = z.infer<typeof ProgressBatchResultSchema>;

// ---- history and continue watching -------------------------------------------------------------

/** One row per episode, newest first (V19). */
export const HistoryItemSchema = z.object({
  series: SeriesRefSchema,
  episode: EpisodeRefSchema,
  positionMs: z.int().min(0),
  durationMs: z.int().min(0),
  completed: z.boolean(),
  watchedAt: IsoDateTimeSchema,
});
export type HistoryItem = z.infer<typeof HistoryItemSchema>;

export const HistoryPageSchema = pageOf(HistoryItemSchema);
export type HistoryPage = z.infer<typeof HistoryPageSchema>;

/** One row per series, last watched first (V21). A finished series is left out. */
export const PlaybackContinueItemSchema = z.object({
  series: SeriesRefSchema,
  episode: EpisodeRefSchema,
  /** CONTINUE at a position, or NEXT_EPISODE at 0 ("Up next"). */
  resume: SeriesResumeSchema,
  /** The next episode can be locked: show its price and open the unlock sheet. */
  access: EpisodeAccessStateSchema,
  lastWatchedAt: IsoDateTimeSchema,
});
export type PlaybackContinueItem = z.infer<typeof PlaybackContinueItemSchema>;

export const PlaybackContinuePageSchema = pageOf(PlaybackContinueItemSchema);
export type PlaybackContinuePage = z.infer<typeof PlaybackContinuePageSchema>;
