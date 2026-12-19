import type { AccessResult, CatalogImage, EpisodeListItem, SeriesCard } from '@platform/contracts';
import type { PlayerGrant } from '@/components/player/VerticalVideoPlayer';
import type { KitText } from './strings';

const MEDIA = '/dev/media';
const COLOURS = ['#1b1a2a', '#20242b', '#2a1d12', '#3a241a', '#1a1c22'];

export const poster = (n: number): CatalogImage => ({
  url: `${MEDIA}/stills/poster-${n}.webp`,
  width: 720,
  height: 1280,
  dominantColor: COLOURS[n - 1],
});
export const cover = (n: number): CatalogImage => ({
  url: `${MEDIA}/stills/cover-${n}.webp`,
  width: 1080,
  height: 608,
  dominantColor: COLOURS[n - 1],
});

/** Example data of the kit. It is typed like the API and never leaves this page. */
export function seriesCards(text: KitText): SeriesCard[] {
  const badges: SeriesCard['badges'][] = [['NEW', 'FREE'], ['HOT'], ['PREMIUM'], [], ['NEW']];
  return [5, 2, 3, 4, 1].map((still, index) => ({
    id: `series-${index}`,
    contentType: index === 4 ? 'FILM' : 'SERIES',
    slug: `kit-${index}`,
    title: text.series[index],
    poster: poster(still),
    cover: cover(still),
    isAiGenerated: index === 4,
    genres: [{ slug: 'genre', name: text.genres[index] }],
    rating: 'AGE_13',
    completion: 'ONGOING',
    episodeCount: [48, 61, 80, 24, 1][index],
    accessTier: index === 2 ? 'PREMIUM_ONLY' : 'STANDARD',
    badges: badges[index],
    audioLanguages: ['en-US', 'ru'],
    subtitleLanguages: ['en-US', 'ru', 'ar'],
  }));
}

const DATE = '2026-12-10T09:00:00.000Z';

export function episodes(text: KitText, count = 64): EpisodeListItem[] {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const label = number <= 3 ? 'FREE' : number <= 6 ? 'UNLOCKED' : number === 8 ? 'EARLY' : 'LOCKED';
    const canWatch = label === 'FREE' || label === 'UNLOCKED';
    return {
      id: `episode-${number}`,
      number,
      title: text.episodes[index % text.episodes.length],
      durationMs: 88_000 + (number % 5) * 9000,
      thumbnail: poster((index % 5) + 1),
      seasonNumber: 1,
      publishedAt: DATE,
      access: {
        label,
        canWatch,
        price: label === 'LOCKED' ? 30 : null,
        opensAt: label === 'EARLY' ? '2026-12-24T09:00:00.000Z' : null,
        until: null,
      },
      progress:
        number <= 4
          ? { positionMs: number === 4 ? 41_000 : 88_000, durationMs: 97_000, completed: number < 4 }
          : null,
      likeCount: 1200 - number * 11,
      isLiked: number === 2,
    };
  });
}

type Locked = Extract<AccessResult['decision'], { status: 'LOCKED' }>;
const offers = (blocked: boolean): Locked['offers'] => [
  { type: 'COINS', price: 30, approximateMoney: null },
  {
    type: 'REWARDED_AD',
    scope: 'EPISODE',
    duration: { mode: 'PERIOD', hours: 48 },
    quota: {
      dailyLimit: 15,
      usedToday: blocked ? 15 : 1,
      remainingToday: blocked ? 0 : 14,
      resetsAt: '2026-12-18T00:00:00.000Z',
      remainingThisWeek: null,
    },
    blockedBy: blocked ? 'LIMIT_DAILY' : null,
    consentRequired: false,
    retryAt: null,
  },
  { type: 'PREMIUM', fromTier: 'STANDARD' },
];

export type LockedCase = 'member' | 'guest' | 'limit' | 'premium';
export function access(kind: LockedCase): AccessResult {
  const base = { episodeId: 'episode-9', seriesId: 'series-0', number: 9, isWalletFrozen: false };
  if (kind === 'premium') {
    return {
      ...base,
      spendableCoins: 120,
      decision: {
        status: 'LOCKED_PREMIUM',
        requiresAccount: false,
        reason: 'EARLY_RELEASE',
        opensAt: '2026-12-24T09:00:00.000Z',
        offers: [{ type: 'PREMIUM', fromTier: 'PREMIUM' }],
      },
    };
  }
  return {
    ...base,
    spendableCoins: kind === 'guest' ? null : kind === 'limit' ? 12 : 120,
    decision: { status: 'LOCKED', requiresAccount: kind === 'guest', offers: offers(kind === 'limit') },
  };
}

/** A grant of the local HLS files. `renewal` changes the token of the same session, as the API does. */
export function grant(number: number, token: string): PlayerGrant {
  const base = `${MEDIA}/media/v1/${token}/episode-${number}`;
  const subtitle = (id: string, languageCode: 'en-US' | 'ru' | 'ar', label: string, machine = false) => ({
    id,
    languageCode,
    kind: 'SUBTITLE' as PlayerGrant['subtitleTracks'][number]['kind'],
    label,
    isMachineTranslated: machine,
    url: `${base}/${id}.vtt`,
  });
  return {
    playbackSessionId: `kit-session-${number}`,
    token,
    manifestUrl: `${base}/master.m3u8`,
    startPositionMs: number === 1 ? 2000 : 0,
    durationMs: 24_000,
    audioTracks: [
      {
        id: 'en',
        languageCode: 'en-US',
        kind: 'ORIGINAL',
        label: 'English',
        isDefault: true,
        isAiVoice: false,
      },
      { id: 'ru', languageCode: 'ru', kind: 'DUB', label: 'Русский', isDefault: false, isAiVoice: true },
    ],
    subtitleTracks: [
      subtitle('en', 'en-US', 'English'),
      subtitle('ru', 'ru', 'Русский'),
      subtitle('ar', 'ar', 'العربية', true),
    ],
  };
}
