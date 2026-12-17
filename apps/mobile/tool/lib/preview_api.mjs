// Answers of the API for the screen pictures of tool/preview.mjs, in the shape of the contract. They exist only on this
// computer, while the pictures are taken: the app itself has no such answers and always talks to a real server.
const titles = {
  en: ['Night Shift', 'Under the Rain', 'The Will', 'Salt and Silver', 'The Last Ferry'],
  ru: ['Ночная смена', 'Под дождём', 'Завещание', 'Соль и серебро', 'Последний паром'],
  ar: ['المناوبة الليلية', 'تحت المطر', 'الوصية', 'ملح وفضة', 'العبّارة الأخيرة'],
};
const taglines = {
  en: 'One night in the city, one secret he cannot keep.',
  ru: 'Одна ночь в городе и тайна, которую ему не сохранить.',
  ar: 'ليلة واحدة في المدينة، وسرّ لا يستطيع إخفاءه.',
};
const genres = { en: 'Drama', ru: 'Драма', ar: 'دراما' };
const rails = {
  en: ['Trending now', 'New episodes'],
  ru: ['Сейчас смотрят', 'Новые серии'],
  ar: ['الأكثر مشاهدة', 'حلقات جديدة'],
};
// Where the faces are in the posters, so the locked card can keep them in view.
const faces = [
  { head: 0.13, brows: 0.235, lips: 0.31, chin: 0.35 },
  null,
  { head: 0.25, brows: 0.33, lips: 0.4, chin: 0.43 },
  null,
  null,
];

const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const languageOf = (request) => {
  const code = (request.headers['accept-language'] ?? 'en').slice(0, 2);
  return titles[code] ? code : 'en';
};

function card(index, language, stills) {
  const n = index + 1;
  return {
    id: `s${n}`,
    contentType: 'SERIES',
    slug: `series-${n}`,
    title: titles[language][index],
    poster: stills ? { url: `/stills/poster-${n}.webp`, width: 720, height: 1280, dominantColor: '#1A1620', focus: faces[index] } : null,
    isAiGenerated: true,
    cover: stills ? { url: `/stills/cover-${n}.webp`, width: 1080, height: 608, dominantColor: '#1A1620', focus: null } : null,
    genres: [{ slug: 'drama', name: genres[language] }],
    rating: 'AGE_16',
    completion: index === 2 ? 'COMPLETED' : 'ONGOING',
    episodeCount: 40 + index * 6,
    accessTier: 'STANDARD',
    badges: index === 0 ? ['NEW'] : index === 1 ? ['HOT'] : [],
    audioLanguages: ['en', 'ru'],
    subtitleLanguages: ['en', 'ru', 'ar'],
  };
}

const access = (open) => ({ label: open ? 'FREE' : 'LOCKED', canWatch: open, price: open ? null : 60, opensAt: null, until: null });

function episodes(index, language, stills) {
  const count = 40 + index * 6;
  return {
    items: Array.from({ length: count }, (_, i) => ({
      id: `s${index + 1}-e${i + 1}`,
      number: i + 1,
      title: null,
      durationMs: 95_000 + (i % 5) * 7000,
      thumbnail: stills ? card(index, language, stills).cover : null,
      seasonNumber: 1,
      publishedAt: at(-30 + i / 4),
      access: access(i < 8),
      progress: i === 0 ? { positionMs: 101_000, durationMs: 101_000, completed: true } : null,
    })),
    nextCursor: null,
    totalCount: count,
    freeEpisodeCount: 8,
  };
}

function details(index, language, stills) {
  return {
    ...card(index, language, stills),
    languages: {
      audio: [
        { code: 'en', nativeName: 'English', englishName: 'English', direction: 'LTR', isOriginal: true, isAiVoice: false },
        { code: 'ru', nativeName: 'Русский', englishName: 'Russian', direction: 'LTR', isOriginal: false, isAiVoice: true },
      ],
      subtitles: [],
    },
    tagline: taglines[language],
    synopsis: null,
    textLanguage: language,
    isTextMachineTranslated: false,
    originalLanguage: 'en',
    freeEpisodeCount: 8,
    aiDisclosure: { video: true, audio: true, translation: false, label: null },
    trailer: null,
    characters: [],
    likeCount: 12_400,
    favoriteCount: 3100,
    followCount: 940,
    publishedAt: at(-30),
    latestEpisodePublishedAt: at(-1),
    nextEpisodeAt: null,
  };
}

function continueItem(index, language, stills) {
  const series = card(index, language, stills);
  return {
    series: { id: series.id, contentType: 'SERIES', slug: series.slug, title: series.title, poster: series.poster, isAiGenerated: true },
    episode: { id: `${series.id}-e2`, number: 2, title: null, durationMs: 102_000, thumbnail: series.cover },
    resume: { episodeId: `${series.id}-e2`, number: 2, positionMs: 41_000, durationMs: 102_000, reason: 'CONTINUE' },
    access: access(true),
    lastWatchedAt: at(-0.1),
  };
}

function feedItem(index, language, stills, { locked }) {
  const series = card(index, language, stills);
  const number = locked ? 9 : 1;
  return {
    kind: locked ? 'LOCKED' : 'VIDEO',
    series,
    episode: { id: `${series.id}-e${number}`, number, title: null, durationMs: 102_000, thumbnail: series.poster, isTrailer: false },
    caption: null,
    access: access(!locked),
    resumePositionMs: null,
    nextEpisodeNumber: null,
    likeCount: 12_400,
    isLiked: false,
    isFavorite: false,
    isFollowing: false,
  };
}

/** Returns [status, body] for an API call, or null when the preview does not know the address. */
export function answerApi(request, { stills }) {
  const url = new URL(request.url, 'http://x');
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const route = `${request.method} ${path}`;
  const language = languageOf(request);
  const seriesIndex = (id) => Math.max(0, Math.min(4, Number(/\d+/.exec(id)?.[0] ?? 1) - 1));
  const empty = { items: [], nextCursor: null };
  const preferences = {
    uiLocale: language, contentLanguages: [language], subtitlesEnabled: true, subtitleLanguage: null, autoplayEnabled: true,
    dataSaverEnabled: false, autoUnlockEnabled: false, personalizedFeed: true, reduceMotion: false, timeZone: null,
  };
  const fixed = {
    'POST /guest-sessions': {
      id: 'preview-guest', token: null, uiLocale: language, contentLanguages: [language], countryCode: 'KG', maxRating: 'AGE_16',
      cmpRequired: false, expiresAt: at(30),
    },
    'GET /me/preferences': preferences,
    'PATCH /me/preferences': preferences,
    'GET /home': {
      heroes: [{ series: card(1, language, stills), tagline: taglines[language], trailer: null }],
      rails: [
        { id: 'trending', kind: 'TRENDING', title: rails[language][0], subtitle: null, path: '/discover/trending', items: [0, 2, 3, 4, 1].map((i) => card(i, language, stills)) },
        { id: 'new', kind: 'NEW_RELEASES', title: rails[language][1], subtitle: null, path: null, items: [3, 4, 0].map((i) => card(i, language, stills)) },
      ],
    },
    'GET /me/continue-watching': { items: [continueItem(0, language, stills), continueItem(2, language, stills)], nextCursor: null },
    'GET /feed': {
      items: [feedItem(0, language, stills, { locked: true }), feedItem(2, language, stills, { locked: false })],
      nextCursor: null, mode: 'FOR_YOU', feedSessionId: 'preview-feed', weightsVersion: 1, isPersonalized: false,
    },
    'GET /auth/config': {
      registrationOpen: true, password: { minLength: 8, maxLength: 128 }, providers: [],
      requiredDocuments: [{ docType: 'TERMS', version: '1.0' }, { docType: 'PRIVACY', version: '1.0' }],
    },
    'GET /me/favorites': empty,
    'GET /me/follows': empty,
    'GET /me/history': empty,
    'POST /feed/feedback': {},
    'POST /progress': { accepted: 0, rejected: [], completedEpisodeIds: [], autoUnlocks: [] },
  };
  if (route in fixed) return [200, fixed[route]];

  let match;
  if ((match = /^GET \/series\/(series-\d)$/.exec(route))) return [200, details(seriesIndex(match[1]), language, stills)];
  if ((match = /^GET \/series\/(s\d)\/viewer-state$/.exec(route))) {
    const index = seriesIndex(match[1]);
    const resume = index === 0 ? continueItem(0, language, stills).resume : null;
    return [200, { isFavorite: false, isFollowing: false, notifyNewEpisodes: false, isHidden: false, resume }];
  }
  if ((match = /^GET \/series\/(s\d)\/episodes$/.exec(route))) return [200, episodes(seriesIndex(match[1]), language, stills)];
  if ((match = /^GET \/series\/(s\d)\/related$/.exec(route))) {
    const index = seriesIndex(match[1]);
    return [200, { items: [0, 1, 2, 3, 4].filter((i) => i !== index).map((i) => card(i, language, stills)), nextCursor: null }];
  }
  if ((match = /^GET \/episodes\/(s(\d)-e(\d+))\/access$/.exec(route))) {
    const number = Number(match[3]);
    const decision =
      number <= 8
        ? { status: 'ALLOW', source: 'FREE', until: null }
        : { status: 'LOCKED', requiresAccount: true, offers: [{ type: 'COINS', price: 60, approximateMoney: null }] };
    return [200, { episodeId: match[1], seriesId: `s${match[2]}`, number, decision, spendableCoins: 0, isWalletFrozen: false }];
  }
  return null;
}
