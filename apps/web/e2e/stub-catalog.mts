/**
 * The catalog of the stand-in: the demo catalog of the plan (a series of 12 with 10 free episodes, one of 5 with 3 free,
 * a film), two longer series, and enough lists to open every screen. Texts are in English and Russian; any other
 * language gets English, as in the real API when nobody translated a text yet.
 */
import type {
  AccessDecision,
  CatalogGenre,
  CatalogImage,
  CatalogLanguageCount,
  EpisodeAccessState,
  EpisodeListItem,
  EpisodePage,
  EpisodeRef,
  SeriesCard,
  SeriesDetails,
} from '@platform/contracts';

export const STUB_PORT = Number(process.env.STUB_PORT ?? 4010);
/** This server is also the media server, so the pages load media from another origin, as in production. */
export const MEDIA = `http://localhost:${STUB_PORT}`;

const NOW = Date.now();
export const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
export const id = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

type Text = readonly [en: string, ru: string];
export const inLocale = ([en, ru]: Text, locale: string | undefined): string => (locale === 'ru' ? ru : en);

interface Title {
  n: number;
  slug: string;
  name: Text;
  synopsis: Text;
  genre: 'mystery' | 'romance' | 'thriller';
  still: number;
  film?: boolean;
  episodes: number;
  free: number;
  completed?: boolean;
  rating: SeriesCard['rating'];
  episodeNames: readonly Text[];
}

export const TITLES: readonly Title[] = [
  {
    n: 0,
    slug: 'the-last-platform-stub0001',
    name: ['The Last Platform', 'Последняя платформа'],
    synopsis: [
      'A conductor finds a letter addressed to herself on the night train, dated nine years ahead. Whoever wrote it knows which passenger will not arrive, and the train has only one stop left before the mountains.',
      'Проводница находит в ночном поезде письмо, адресованное ей самой и датированное на девять лет вперёд. Тот, кто его написал, знает, кто из пассажиров не доедет, а до гор осталась одна остановка.',
    ],
    genre: 'mystery',
    still: 5,
    episodes: 12,
    free: 10,
    completed: true,
    rating: 'AGE_16',
    episodeNames: [
      ['The letter', 'Письмо'],
      ['Compartment nine', 'Девятое купе'],
      ['Nobody called', 'Никто не звонил'],
      ['The wrong ticket', 'Чужой билет'],
    ],
  },
  {
    n: 1,
    slug: 'letters-to-osh-stub0002',
    name: ['Letters to Osh', 'Письма в Ош'],
    synopsis: [
      'Two people who never met share one post box for a whole winter. In spring the box is sold.',
      'Двое незнакомых людей целую зиму делят один почтовый ящик. Весной ящик продают.',
    ],
    genre: 'romance',
    still: 2,
    episodes: 5,
    free: 3,
    rating: 'AGE_13',
    episodeNames: [
      ['Box 214', 'Ящик 214'],
      ['Snow on the pass', 'Снег на перевале'],
    ],
  },
  {
    n: 2,
    slug: 'cold-harbour-stub0003',
    name: ['Cold Harbour', 'Холодная гавань'],
    synopsis: [
      'The last ferry of the season leaves without its captain. A harbour pilot has one night to find out why.',
      'Последний паром сезона уходит без капитана. У лоцмана есть одна ночь, чтобы понять почему.',
    ],
    genre: 'thriller',
    still: 3,
    film: true,
    episodes: 1,
    free: 1,
    completed: true,
    rating: 'AGE_13',
    episodeNames: [['Cold Harbour', 'Холодная гавань']],
  },
  {
    n: 3,
    slug: 'the-name-on-the-will-stub0004',
    name: ['The Name on the Will', 'Имя в завещании'],
    synopsis: [
      'The family gathers to hear the will. The house goes to a woman nobody has ever heard of, and she is already in the room.',
      'Семья собирается, чтобы услышать завещание. Дом достаётся женщине, о которой никто не слышал, и она уже в комнате.',
    ],
    genre: 'mystery',
    still: 4,
    episodes: 40,
    free: 8,
    rating: 'AGE_16',
    episodeNames: [],
  },
  {
    n: 4,
    slug: 'ash-and-amber-stub0005',
    name: ['Ash and Amber', 'Пепел и янтарь'],
    synopsis: [
      'A perfumer recognises the scent of a fire she survived as a child. The bottle is new.',
      'Парфюмер узнаёт запах пожара, в котором выжила ребёнком. Флакон совсем новый.',
    ],
    genre: 'romance',
    still: 1,
    episodes: 24,
    free: 5,
    rating: 'AGE_13',
    episodeNames: [],
  },
];
export const FILM = TITLES[2]!;

const COLOURS = ['#1b1a2a', '#20242b', '#2a1d12', '#3a241a', '#1a1c22'];
const image = (kind: 'poster' | 'cover', still: number): CatalogImage => ({
  url: `${MEDIA}/stills/${kind}-${still}.webp`,
  width: kind === 'poster' ? 720 : 1080,
  height: kind === 'poster' ? 1280 : 608,
  dominantColor: COLOURS[still - 1]!,
});

const GENRES: Record<Title['genre'], Text> = {
  mystery: ['Mystery', 'Детектив'],
  romance: ['Romance', 'Романтика'],
  thriller: ['Thriller', 'Триллер'],
};

export const LANGUAGES: readonly CatalogLanguageCount[] = (
  [
    ['en-US', 'English', 'English', 5, 5],
    ['ru', 'Русский', 'Russian', 5, 5],
    ['ar', 'العربية', 'Arabic', 0, 5],
    ['kk', 'Қазақша', 'Kazakh', 0, 0],
  ] as const
).map(([code, nativeName, englishName, audioSeriesCount, subtitleSeriesCount]) => ({
  code,
  nativeName,
  englishName,
  direction: code === 'ar' ? 'RTL' : 'LTR',
  audioSeriesCount,
  subtitleSeriesCount,
  isUiLanguage: true,
}));

export const card = (title: Title, locale?: string): SeriesCard => ({
  id: id(100 + title.n),
  contentType: title.film ? 'FILM' : 'SERIES',
  slug: title.slug,
  title: inLocale(title.name, locale),
  poster: image('poster', title.still),
  cover: image('cover', title.still),
  isAiGenerated: true,
  genres: [{ slug: title.genre, name: inLocale(GENRES[title.genre], locale) }],
  rating: title.rating,
  completion: title.completed ? 'COMPLETED' : 'ONGOING',
  episodeCount: title.episodes,
  accessTier: 'STANDARD',
  badges: title.n === 1 ? ['NEW'] : title.film ? ['FREE'] : [],
  audioLanguages: ['en-US', 'ru'],
  subtitleLanguages: ['en-US', 'ru', 'ar'],
});

export const genres = (locale?: string): CatalogGenre[] =>
  Object.entries(GENRES).map(([slug, name], n) => {
    const titles = TITLES.filter((title) => title.genre === slug);
    return {
      id: id(50 + n),
      slug,
      name: inLocale(name, locale),
      seriesCount: titles.length,
      cover: image('cover', titles[0]!.still),
    };
  });

export const details = (title: Title, locale?: string): SeriesDetails => ({
  ...card(title, locale),
  languages: {
    audio: [
      { ...LANGUAGES[0]!, isOriginal: true, isAiVoice: false },
      { ...LANGUAGES[1]!, isOriginal: false, isAiVoice: true },
    ],
    subtitles: [
      { ...LANGUAGES[0]!, isMachineTranslated: false },
      { ...LANGUAGES[1]!, isMachineTranslated: false },
      { ...LANGUAGES[2]!, isMachineTranslated: true },
    ],
  },
  tagline: null,
  synopsis: inLocale(title.synopsis, locale),
  textLanguage: locale === 'ru' ? 'ru' : 'en-US',
  isTextMachineTranslated: false,
  originalLanguage: 'en-US',
  freeEpisodeCount: title.free,
  aiDisclosure: { video: true, audio: true, translation: true, label: null },
  trailer: null,
  characters: [],
  likeCount: 1240,
  favoriteCount: 310,
  followCount: 96,
  publishedAt: ago(60 * 24 * 12),
  latestEpisodePublishedAt: ago(60 * 24 * 2),
  nextEpisodeAt: null,
});

/** Episode ids say which title and which episode they are: 3012 is episode 12 of title 3. */
export const episodeId = (title: Title, number: number): string => id(1_000_000 + title.n * 1000 + number);
export function episodeOf(episode: string): { title: Title; number: number } | undefined {
  const value = Number(episode.slice(-12)) - 1_000_000;
  const title = TITLES[Math.floor(value / 1000)];
  const number = value % 1000;
  return title && number >= 1 && number <= title.episodes ? { title, number } : undefined;
}

export const DURATION_MS = 24_000;

export const ref = (title: Title, number: number, locale?: string): EpisodeRef => {
  const name = title.episodeNames[number - 1];
  return {
    id: episodeId(title, number),
    number,
    title: name ? inLocale(name, locale) : null,
    durationMs: DURATION_MS,
    thumbnail: image('poster', title.film ? title.still : ((title.still + number) % 5) + 1),
  };
};

/** Wave 1: what is not free cannot be opened by anybody yet, so no way to open it is offered. */
export const accessState = (title: Title, number: number): EpisodeAccessState => ({
  label: number <= title.free ? 'FREE' : 'LOCKED',
  canWatch: number <= title.free,
  price: null,
  opensAt: null,
  until: null,
});
export const decision = (title: Title, number: number): AccessDecision =>
  number <= title.free
    ? { status: 'ALLOW', source: 'FREE', until: null }
    : { status: 'LOCKED', requiresAccount: false, offers: [] };

export const listItem = (
  title: Title,
  number: number,
  locale: string | undefined,
  positionMs: number | undefined,
  isLiked = false,
): EpisodeListItem => ({
  ...ref(title, number, locale),
  seasonNumber: 1,
  publishedAt: ago(60 * 24 * 12 - number),
  access: accessState(title, number),
  // The same count as the episode page; the person's own like is part of it.
  likeCount: 420 + (isLiked ? 1 : 0),
  isLiked,
  progress:
    positionMs === undefined
      ? null
      : { positionMs, durationMs: DURATION_MS, completed: positionMs >= DURATION_MS - 1500 },
});

export const episodePage = (title: Title, number: number, locale?: string): EpisodePage => {
  const isFree = number <= title.free;
  return {
    series: card(title, locale),
    seriesSynopsis: inLocale(title.synopsis, locale),
    episode: {
      ...ref(title, number, locale),
      seasonNumber: 1,
      publishedAt: ago(60 * 24 * 12 - number),
      isAiGenerated: true,
      likeCount: 420,
    },
    isFree,
    recap: isFree ? inLocale(title.synopsis, locale) : null,
    textLanguage: locale === 'ru' ? 'ru' : 'en-US',
    isTextMachineTranslated: false,
    transcriptExcerpt:
      isFree && number === 1
        ? {
            languageCode: locale === 'ru' ? 'ru' : 'en-US',
            text: inLocale(
              [
                'She kept the letter for nine years.\nHe never asked who had signed it.',
                'Она хранила письмо девять лет.\nОн ни разу не спросил, кто его подписал.',
              ],
              locale,
            ),
          }
        : null,
    previous: number > 1 ? ref(title, number - 1, locale) : null,
    next: number < title.episodes ? ref(title, number + 1, locale) : null,
  };
};
