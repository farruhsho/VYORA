import type {
  AccessOverride,
  AdminHomeRail,
  CollectionKind,
  ContentRating,
  ContentType,
  EpisodeKind,
  EpisodeStatus,
  GeoAvailabilityMode,
  SeriesAccessTier,
  SeriesCompletion,
  SeriesStatus,
  TextDirection,
  UnlockScope,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import { Registry } from '../../kernel/registry/registry';
import type { ImageView, PublicationBlocker } from '../media/media.types';

// ---- access (ARCHITECTURE 5.1) -----------------------------------------------------------------

/** Everything the access resolver needs to know about an episode. No personal data, so it can be cached. */
export interface EpisodeAccessFacts {
  episodeId: string;
  seriesId: string;
  kind: EpisodeKind;
  /** BR-100. Null for a trailer. */
  sequenceIndex: number | null;
  status: EpisodeStatus;
  publishAt: Date | null;
  publishedAt: Date | null;
  isDeleted: boolean;
  videoAssetId: string | null;
  durationMs: number | null;
  seriesStatus: SeriesStatus;
  accessTier: SeriesAccessTier;
  freeEpisodeCount: number;
  accessOverride: AccessOverride;
  contentType: ContentType;
  seasonId: string;
  adUnlockScope: UnlockScope;
  /** Active bundles with ad unlock that contain the series. */
  bundleIds: readonly string[];
  /** Effective price in coins (BR-109). */
  price: number;
  coinUnlockEnabled: boolean;
  adUnlockEnabled: boolean;
  premiumEligible: boolean;
  earlyAccessUntil: Date | null;
  /** The rating of the episode when it has one, otherwise the rating of the series. */
  rating: ContentRating;
  countryRatings: Readonly<Record<string, ContentRating>>;
  /** Rule of the episode when it has one, otherwise the rule of the series. */
  geo: GeoRule;
}

export interface GeoRule {
  mode: GeoAvailabilityMode;
  countries: readonly string[];
}

/** Only `AccessConfigService` sends one, because grandfathering belongs into the same transaction (BR-106). */
export interface AccessFieldChange {
  seriesId: string;
  /** Null: the whole series. */
  episodeId: string | null;
  set: {
    accessTier?: SeriesAccessTier;
    freeEpisodeCount?: number;
    /** True: the number follows BR-101. False: a person chose it. */
    freeEpisodeCountAuto?: boolean;
    accessOverride?: AccessOverride;
    adUnlockScope?: UnlockScope;
    /** The default price of a series, or the own price of an episode. Null: inherited. */
    coinPrice?: number | null;
    coinUnlockEnabled?: boolean;
    adUnlockEnabled?: boolean;
    premiumEligible?: boolean;
    earlyAccessUntil?: Date | null;
  };
}

/** Counted by `discovery.counters`. Same names as `EngagementService.countsOf`. */
export interface SeriesCounters {
  likes: number;
  favorites: number;
  follows: number;
  /** Likes per episode id of this series. */
  episodeLikes?: Readonly<Record<string, number>>;
}

// ---- publication (ARCHITECTURE 13.3) -----------------------------------------------------------

export type { PublicationBlocker };
/** The one code that does not stop a submission, because the decision comes after it. */
export const APPROVAL_MISSING = 'APPROVAL_MISSING';

export interface PublicationCheck {
  /** `at`: the moment the episode would go live. Absent: its scheduled moment, or now. */
  check(tx: Tx, episodeId: string, at?: Date): Promise<PublicationBlocker[]>;
  /**
   * Expression on `episodes e`: when the approval of the episode stopped counting while nobody approved it again, else
   * NULL. A public episode that only lost viewers through a change stays online and waits in the queue with it. Written by
   * the module that keeps the decisions.
   */
  readonly approvalVoidedAt?: Prisma.Sql;
}
/** Publication refuses to run while one of these is not registered, so a missing module never opens the gate. */
export const REQUIRED_PUBLICATION_CHECKS = ['gates', 'production'] as const;

@Injectable()
export class PublicationChecks extends Registry<PublicationCheck> {
  constructor() {
    super('PublicationChecks');
  }
}

/** CUT: the episode has another video. DETAILS: what `EpisodeDetails` holds changed. */
export interface EpisodeContentChange {
  episodeId: string;
  kind: 'CUT' | 'DETAILS';
  /** Hash of the cut that counts from now on. Null: unchanged. */
  cutHash: string | null;
  /** DETAILS only: viewers can only lose something, through a stricter rating, fewer countries or more AI labels. */
  isNarrowing?: boolean;
}
/** Hears of every change that people may have approved before. Part of the transaction of the change (BR-1003). */
export interface EpisodeContentListener {
  changed(tx: Tx, change: EpisodeContentChange): Promise<void>;
}
@Injectable()
export class EpisodeContentListeners extends Registry<EpisodeContentListener> {
  constructor() {
    super('EpisodeContentListeners');
  }
}

export interface AiDisclosure {
  video: boolean;
  audio: boolean;
  translation: boolean;
  label: string | null;
}

/** What a reviewer approves about an episode besides its cut: what viewers read, and who may watch it where (BR-1003). */
export interface EpisodeDetails {
  kind: EpisodeKind;
  seasonNumber: number;
  episodeNumber: number;
  creditsStartMs: number | null;
  /** In the original language. */
  title: string | null;
  synopsis: string | null;
  /** The rating of the episode when it has one, otherwise the rating of the series. */
  rating: ContentRating;
  countryRatings: Readonly<Record<string, ContentRating>>;
  /** Countries sorted. */
  geo: GeoRule;
  isAiGenerated: boolean;
  isSeriesAiGenerated: boolean;
  aiDisclosure: AiDisclosure | null;
}

/** Everything a reviewer decides about except the cut itself, which belongs to media. */
export interface PublicationFacts {
  episodeId: string;
  seriesId: string;
  projectId: string | null;
  kind: EpisodeKind;
  status: EpisodeStatus;
  publishAt: Date | null;
  videoAssetId: string | null;
  /** Content hash of the current cut, read in the transaction. */
  cutHash: string | null;
  originalLanguageCode: string;
  isAiGenerated: boolean;
  aiDisclosure: AiDisclosure | null;
  /** Rule of the episode when it has one, otherwise the rule of the series. */
  geo: GeoRule;
  /** Who sent it to review last, and when. */
  submittedById: string | null;
  submittedAt: Date | null;
  /** Owner of the series, uploader of the cut and who submitted it. They produced the episode (ROLE-005). */
  makerIds: readonly string[];
  /** Hash of the `EpisodeDetails`. */
  detailsHash: string;
}

// ---- read side for discovery -------------------------------------------------------------------

export type { ImageView };

export interface GenreView {
  id: string;
  slug: string;
  name: string;
  /** Published series and films. */
  seriesCount: number;
}

/** A text that may come from another language than the one that was asked for. */
export interface TextOrigin {
  textLanguage: string;
  isTextMachineTranslated: boolean;
}

export interface SeriesView extends TextOrigin {
  id: string;
  /** Internal handle (`series.slug`). */
  handle: string;
  /** Public slug in the locale of the texts: `{title}-{shortId}` (NAVIGATION 5.1). */
  slug: string;
  contentType: ContentType;
  title: string;
  synopsis: string | null;
  tagline: string | null;
  originalLanguage: string;
  poster: ImageView | null;
  cover: ImageView | null;
  /** The primary genre comes first. */
  genres: { id: string; slug: string; name: string }[];
  rating: ContentRating;
  countryRatings: Readonly<Record<string, ContentRating>>;
  geo: GeoRule;
  completion: SeriesCompletion;
  accessTier: SeriesAccessTier;
  freeEpisodeCount: number;
  premiumEligible: boolean;
  isAiGenerated: boolean;
  aiDisclosure: AiDisclosure | null;
  publishedEpisodeCount: number;
  /** Languages with a published track of a published episode. The original language comes first. */
  audioLanguages: { code: string; isOriginal: boolean; isAiVoice: boolean }[];
  subtitleLanguages: { code: string; isMachineTranslated: boolean }[];
  trailer: TrailerView | null;
  likeCount: number;
  favoriteCount: number;
  followCount: number;
  publishedAt: Date;
  latestEpisodePublishedAt: Date | null;
  /** Next scheduled episode. */
  nextEpisodeAt: Date | null;
}

export interface TrailerView {
  episodeId: string;
  title: string | null;
  durationMs: number | null;
  poster: ImageView | null;
  publishedAt: Date;
}

export interface EpisodeView extends TextOrigin {
  id: string;
  seriesId: string;
  kind: EpisodeKind;
  seasonNumber: number;
  episodeNumber: number;
  /** Position in the series (`sequence_index`). Null for a trailer. */
  number: number | null;
  title: string | null;
  synopsis: string | null;
  durationMs: number | null;
  thumbnail: ImageView | null;
  isAiGenerated: boolean;
  likeCount: number;
  publishedAt: Date;
}

export interface CollectionView extends TextOrigin {
  id: string;
  slug: string;
  kind: CollectionKind;
  title: string;
  subtitle: string | null;
  /** Empty: everywhere. */
  countryCodes: readonly string[];
  /** Published series in the order of the editor. */
  seriesIds: readonly string[];
}

type RailRule = Pick<AdminHomeRail, 'audience' | 'countryCodes'>;
export type SystemRailKey = Extract<AdminHomeRail, { source: 'SYSTEM' }>['key'];
/** A rail that is switched on, in display order. Audience and countries are checked by discovery. */
export type HomeRailView = RailRule &
  (
    | { source: 'SYSTEM'; key: SystemRailKey }
    | { source: 'COLLECTION'; collection: CollectionView }
    | { source: 'GENRE'; genre: GenreView }
  );

export interface LanguageView {
  code: string;
  nativeName: string;
  englishName: string;
  direction: TextDirection;
  isUiLanguage: boolean;
  /** Published series with a published track in this language. */
  audioSeriesCount: number;
  subtitleSeriesCount: number;
}
