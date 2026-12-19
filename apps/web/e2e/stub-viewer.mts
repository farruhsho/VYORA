/** The viewer routes of the stand-in: catalog, feed, search, playback, what a person saved, preferences, statistics. */
import type { CatalogCollection, FeedItem, HomeRail, PlaybackGrant, SeriesCard } from '@platform/contracts';
import { analyticsRoutes } from '@platform/contracts/dist/routes/analytics.routes.js';
import { catalogRoutes as catalog } from '@platform/contracts/dist/routes/catalog.routes.js';
import { engagementRoutes as engagement } from '@platform/contracts/dist/routes/engagement.routes.js';
import { playbackRoutes as playback } from '@platform/contracts/dist/routes/playback.routes.js';
import { usersRoutes as users } from '@platform/contracts/dist/routes/users.routes.js';
import {
  accessState,
  ago,
  card,
  decision,
  details,
  DURATION_MS,
  episodeId,
  episodeOf,
  episodePage,
  genres,
  id,
  inLocale,
  LANGUAGES,
  listItem,
  MEDIA,
  ref,
  TITLES,
} from './stub-catalog.mts';
import { on, Refusal, type Caller } from './stub-router.mts';

const missing = () => new Refusal(404, 'NOT_FOUND');

// ---- what one person did -----------------------------------------------------------------------

interface Person {
  favorites: Set<string>;
  follows: Set<string>;
  likes: Set<string>;
  /** Position by episode id, the newest last. */
  watched: Map<string, number>;
  preferences: Record<string, unknown>;
  /** Answer to the question about statistics. Undefined: not asked yet. */
  analytics?: boolean;
  events: { name: string; properties: Record<string, unknown> }[];
}
const people = new Map<string, Person>();
export function personOf({ key }: Caller): Person {
  let person = people.get(key);
  if (!person) {
    person = {
      favorites: new Set(),
      follows: new Set(),
      likes: new Set(),
      watched: new Map(),
      preferences: {},
      events: [],
    };
    people.set(key, person);
  }
  return person;
}

// ---- catalog -----------------------------------------------------------------------------------

const bySlug = (slug: string) => {
  // The real API finds a series by the short id at the end, also under an old title.
  const title = TITLES.find((known) => known.slug.split('-').at(-1) === slug.split('-').at(-1));
  if (!title) throw missing();
  return title;
};
const byId = (seriesId: string) => {
  const title = TITLES.find((known) => id(100 + known.n) === seriesId);
  if (!title) throw missing();
  return title;
};
const rail = (
  railId: string,
  kind: HomeRail['kind'],
  title: string,
  items: SeriesCard[],
  path: string | null = null,
): HomeRail => ({ id: railId, kind, title, subtitle: null, path, items });

const COLLECTION: Omit<CatalogCollection, 'title' | 'subtitle' | 'cover'> = {
  id: id(70),
  slug: 'one-night',
  seriesCount: 3,
  endsAt: null,
};
const collection = (locale?: string): CatalogCollection => ({
  ...COLLECTION,
  title: inLocale(['Stories of one night', 'Истории одной ночи'], locale),
  subtitle: inLocale(['Everything is decided before the morning.', 'Всё решается до утра.'], locale),
  cover: card(TITLES[2]!).cover,
});

const hero = (locale?: string) => ({
  series: card(TITLES[0]!, locale),
  tagline: inLocale(
    ['A letter from nine years ahead, and one stop left.', 'Письмо из будущего, и всего одна остановка.'],
    locale,
  ),
  trailer: null,
});
const rails = (locale?: string): HomeRail[] => {
  const all = TITLES.map((title) => card(title, locale));
  return [
    rail(
      'trending',
      'TRENDING',
      inLocale(['Trending now', 'Сейчас смотрят'], locale),
      all,
      '/discover/trending',
    ),
    rail('new', 'NEW_RELEASES', inLocale(['New this week', 'Новое за неделю'], locale), [...all].reverse()),
    rail('films', 'FILMS', inLocale(['Films', 'Фильмы'], locale), all.slice(2, 3)),
  ];
};

on(catalog.getLanding, ({ query }) => ({
  hero: hero(query.locale),
  rails: rails(query.locale),
  languages: [...LANGUAGES],
  freeEpisodeCount: 10,
}));
on(catalog.getHome, ({ query }) => ({
  heroes: [hero(query.locale), { series: card(TITLES[1]!, query.locale), tagline: null, trailer: null }],
  rails: rails(query.locale),
}));

const filtered = (
  query: { locale?: string; audio?: string; subtitles?: string; status?: string; contentType?: string },
  genre?: string,
) =>
  TITLES.filter(
    (title) =>
      (!genre || title.genre === genre) &&
      (!query.contentType || (query.contentType === 'FILM') === Boolean(title.film)) &&
      (!query.status || (query.status === 'COMPLETED') === Boolean(title.completed)) &&
      (!query.audio || ['en-US', 'ru'].includes(query.audio)) &&
      (!query.subtitles || ['en-US', 'ru', 'ar'].includes(query.subtitles)),
  ).map((title) => card(title, query.locale));

on(catalog.listTrending, ({ query }) => ({
  items: filtered(query, query.genre).map((series, n) => ({ rank: n + 1, isRising: n === 2, series })),
  nextCursor: null,
  computedAt: ago(30),
}));
on(catalog.listSeries, ({ query }) => {
  const all = filtered(query, query.genre);
  const start = Number(query.cursor ?? 0);
  // Short pages, so that "load more" has something to do.
  const items = all.slice(start, start + 3);
  const end = start + items.length;
  return { items, nextCursor: end < all.length ? String(end) : null, totalCount: all.length };
});
on(catalog.listGenres, ({ query }) => ({ items: genres(query.locale) }));
on(catalog.getGenre, ({ params, query }) => {
  const all = genres(query.locale);
  const genre = all.find(({ slug }) => slug === params.slug);
  if (!genre) throw missing();
  const items = filtered(query, genre.slug);
  return {
    genre,
    items,
    nextCursor: null,
    totalCount: items.length,
    popular: items,
    relatedGenres: all.filter((other) => other !== genre).map(({ slug, name }) => ({ slug, name })),
    languages: [...LANGUAGES].slice(0, 3),
  };
});
on(catalog.listCollections, ({ query }) => ({ items: [collection(query.locale)] }));
on(catalog.getCollection, ({ params, query }) => {
  if (params.slug !== COLLECTION.slug) throw missing();
  const note = inLocale(
    [
      'Watch it with the light off: the last minute is silent.',
      'Смотрите в темноте: последняя минута без слов.',
    ],
    query.locale,
  );
  return {
    collection: { ...collection(query.locale), updatedAt: ago(3000) },
    items: TITLES.slice(0, 3).map((title, n) => ({
      series: card(title, query.locale),
      editorNote: n === 0 ? note : null,
    })),
    nextCursor: null,
    related: [],
  };
});
on(catalog.listLanguages, () => ({ items: LANGUAGES.slice(0, 3) }));
on(catalog.getLanguage, ({ params, query }) => {
  const language = LANGUAGES.find(({ code }) => code === params.languageCode);
  if (!language) throw missing();
  const items = TITLES.map((title) => card(title, query.locale));
  return {
    language,
    rails: language.subtitleSeriesCount
      ? [
          rail(
            'subtitles',
            'SUBTITLE_LANGUAGE',
            inLocale(['With subtitles', 'С субтитрами'], query.locale),
            items,
          ),
        ]
      : [],
    genres: language.subtitleSeriesCount ? genres().map(({ slug, name }) => ({ slug, name })) : [],
  };
});

const matches = (q: string, locale?: string) =>
  TITLES.filter(({ name }) => name.some((text) => text.toLowerCase().includes(q.trim().toLowerCase()))).map(
    (title) => card(title, locale),
  );
on(catalog.search, ({ query }) => {
  const items = matches(query.q, query.locale).filter(
    (series) => !query.contentType || series.contentType === query.contentType,
  );
  return {
    items,
    nextCursor: null,
    totalCount: items.length,
    matching: 'FULL' as const,
    fallback: items.length > 0 ? [] : TITLES.map((title) => card(title, query.locale)),
  };
});
on(catalog.suggestSearch, ({ query }) => ({
  series: matches(query.q, query.locale).map(({ id, contentType, slug, title, poster, isAiGenerated }) => ({
    id,
    contentType,
    slug,
    title,
    poster,
    isAiGenerated,
  })),
  genres: genres(query.locale)
    .filter(({ name }) => name.toLowerCase().startsWith(query.q.trim().toLowerCase()))
    .map(({ slug, name }) => ({ slug, name })),
}));

// ---- series and episodes -----------------------------------------------------------------------

on(catalog.getSeries, ({ params, query }) => details(bySlug(params.slug), query.locale));
on(catalog.getEpisodePage, ({ params, query }) => {
  const title = bySlug(params.slug);
  if (params.episodeNumber > title.episodes) throw missing();
  return episodePage(title, params.episodeNumber, query.locale);
});
on(catalog.listRelatedSeries, ({ params, query }) => {
  const items = TITLES.filter((title) => title !== byId(params.seriesId)).map((title) =>
    card(title, query.locale),
  );
  return { items, nextCursor: null, totalCount: items.length };
});
on(catalog.listEpisodes, ({ params, query, caller }) => {
  const title = byId(params.seriesId);
  const { watched, likes } = personOf(caller);
  return {
    items: Array.from({ length: title.episodes }, (_, index) => {
      const id = episodeId(title, index + 1);
      return listItem(title, index + 1, query.locale, watched.get(id), likes.has(id));
    }),
    nextCursor: null,
    totalCount: title.episodes,
    freeEpisodeCount: title.free,
  };
});

function resumeOf(caller: Caller, title = TITLES[0]!) {
  const last = [...personOf(caller).watched.entries()]
    .reverse()
    .find(([episode]) => episodeOf(episode)?.title === title);
  const number = last ? episodeOf(last[0])!.number : 1;
  const done = last !== undefined && last[1] >= DURATION_MS - 1500;
  const target = done && number < title.episodes ? number + 1 : number;
  return {
    episodeId: episodeId(title, target),
    number: target,
    positionMs: !last || done ? 0 : last[1],
    durationMs: DURATION_MS,
    reason: !last ? ('START' as const) : done ? ('NEXT_EPISODE' as const) : ('CONTINUE' as const),
  };
}
on(catalog.getSeriesViewerState, ({ params, caller }) => {
  const title = byId(params.seriesId);
  const person = personOf(caller);
  return {
    isFavorite: person.favorites.has(params.seriesId),
    isFollowing: person.follows.has(params.seriesId),
    notifyNewEpisodes: false,
    isHidden: false,
    resume: resumeOf(caller, title),
  };
});

// ---- feed --------------------------------------------------------------------------------------

on(catalog.getFeed, ({ query, caller }) => {
  const person = personOf(caller);
  // One of each kind: a film, episodes, and one that is closed.
  const order: [title: number, episode: number][] = [
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 9],
    [4, 1],
  ];
  // An episode this person left in the middle comes first, as the real feed does (BR-905).
  const last = [...person.watched.keys()].at(-1);
  const left = last === undefined ? undefined : episodeOf(last);
  const resume = left && resumeOf(caller, left.title);
  const going = resume?.reason === 'CONTINUE' ? resume : undefined;
  if (left && going) order.unshift([left.title.n, going.number]);
  const items = order.map(([n, number], position): FeedItem => {
    const title = TITLES[n]!;
    const series = card(title, query.locale);
    const episode = ref(title, number, query.locale);
    const access = accessState(title, number);
    const continues = position === 0 && going !== undefined;
    return {
      kind: continues ? 'CONTINUE' : access.canWatch ? 'VIDEO' : 'LOCKED',
      series,
      episode: { ...episode, isTrailer: false },
      caption: inLocale(title.synopsis, query.locale),
      access,
      resumePositionMs: continues ? going.positionMs : null,
      nextEpisodeNumber: number < title.episodes ? number + 1 : null,
      likeCount: 420 + n,
      isLiked: person.likes.has(episode.id),
      freeEpisodeCount: title.free,
      isFavorite: person.favorites.has(series.id),
      isFollowing: person.follows.has(series.id),
    };
  });
  return {
    items: query.mode === 'FOLLOWING' ? items.filter((item) => item.isFollowing) : items,
    nextCursor: null,
    mode: query.mode,
    feedSessionId: id(800),
    weightsVersion: 1,
    isPersonalized: query.mode === 'FOR_YOU',
  };
});
on(catalog.sendFeedFeedback, () => undefined);

// ---- playback ----------------------------------------------------------------------------------

/** Tokens by their text: when the media server stops to accept them. */
const tokens = new Map<string, number>();
let issued = 0;
/** False: never issued, or over. */
export const acceptsToken = (token: string): boolean => (tokens.get(token) ?? 0) > Date.now();

on(playback.getEpisodeAccess, ({ params }) => {
  const episode = episodeOf(params.episodeId);
  if (!episode) throw missing();
  const { title, number } = episode;
  return {
    episodeId: params.episodeId,
    seriesId: id(100 + title.n),
    number,
    decision: decision(title, number),
    spendableCoins: null,
    isWalletFrozen: false,
  };
});
on(playback.createPlaybackToken, ({ params, body, caller }): PlaybackGrant => {
  const episode = episodeOf(params.episodeId);
  if (!episode) throw missing();
  const { title, number } = episode;
  if (number > title.free) throw new Refusal(403, 'ENTITLEMENT_REQUIRED');
  issued += 1;
  const token = `t${issued}`;
  // Episode 2 of the second title gets tokens that end while it plays.
  const seconds = title.n === 1 && number === 2 ? 9 : 600;
  tokens.set(token, Date.now() + seconds * 1000);
  // Three short episodes of the test media stand for all of them.
  const base = `${MEDIA}/media/v1/${token}/episode-${((number - 1) % 3) + 1}`;
  const { preferences, watched } = personOf(caller);
  const [audio = 'en-US'] = (preferences.contentLanguages as string[] | undefined) ?? [];
  const audioTracks = (['en-US', 'ru'] as const).map((languageCode, n) => ({
    id: id(900 + n),
    languageCode,
    kind: n === 0 ? ('ORIGINAL' as const) : ('DUB' as const),
    label: n === 0 ? 'English' : 'Русский',
    isDefault: n === 0,
    isAiVoice: n === 1,
  }));
  const subtitleTracks = (['en', 'ru', 'ar'] as const).map((file, n) => ({
    id: id(910 + n),
    languageCode: file === 'en' ? 'en-US' : file,
    kind: 'SUBTITLES' as const,
    label: ['English', 'Русский', 'العربية'][n]!,
    isMachineTranslated: n === 2,
    url: `${base}/${file}.vtt`,
  }));
  const wanted =
    (preferences.subtitleLanguage as string | undefined) ?? String(preferences.uiLocale ?? 'en-US');
  const position = watched.get(params.episodeId) ?? 0;
  return {
    playbackSessionId: body.playbackSessionId ?? crypto.randomUUID(),
    episodeId: params.episodeId,
    seriesId: id(100 + title.n),
    accessSource: 'FREE',
    manifestUrl: `${base}/master.m3u8`,
    token,
    expiresAt: new Date(tokens.get(token)!).toISOString(),
    maxHeight: 720,
    qualities: [{ height: 720, requiresPremium: false }],
    audioTracks,
    subtitleTracks,
    selectedAudioTrackId: audioTracks.find((track) => track.languageCode === audio)?.id ?? audioTracks[0]!.id,
    selectedSubtitleTrackId:
      preferences.subtitlesEnabled === false
        ? null
        : (subtitleTracks.find((track) => track.languageCode === wanted)?.id ?? subtitleTracks[0]!.id),
    missingAudioLanguage: ['en-US', 'ru'].includes(audio) ? null : audio,
    startPositionMs: position < DURATION_MS - 1500 ? position : 0,
    durationMs: DURATION_MS,
    creditsStartMs: null,
    poster: null,
    thumbnailsUrl: null,
  };
});
on(playback.sendHeartbeat, () => ({ leaseExpiresAt: new Date(Date.now() + 90_000).toISOString() }));
on(playback.endPlaybackSession, () => undefined);
on(playback.reportProgress, ({ body, caller }) => {
  const { watched } = personOf(caller);
  for (const { episodeId, positionMs } of body.events) {
    watched.delete(episodeId);
    watched.set(episodeId, Math.min(positionMs, DURATION_MS));
  }
  return { accepted: body.events.length, rejected: [], completedEpisodeIds: [], autoUnlocks: [] };
});
on(playback.listContinueWatching, ({ query, caller }) => {
  const titles = new Set(
    [...personOf(caller).watched.keys()].reverse().flatMap((episode) => episodeOf(episode)?.title ?? []),
  );
  const items = [...titles].map((title) => {
    const resume = resumeOf(caller, title);
    const { id, contentType, slug, title: name, poster, isAiGenerated } = card(title, query.locale);
    return {
      series: { id, contentType, slug, title: name, poster, isAiGenerated },
      episode: ref(title, resume.number, query.locale),
      resume,
      access: accessState(title, resume.number),
      lastWatchedAt: ago(1),
    };
  });
  return { items, nextCursor: null };
});
on(playback.deleteContinueWatching, ({ params, caller }) => {
  const { watched } = personOf(caller);
  for (const episode of watched.keys()) {
    const title = episodeOf(episode)?.title;
    if (title && id(100 + title.n) === params.seriesId) watched.delete(episode);
  }
});
on(playback.listHistory, () => ({ items: [], nextCursor: null }));

// ---- what a person keeps -----------------------------------------------------------------------

const toggle = (set: Set<string>, key: string, value: boolean): boolean => {
  if (value) set.add(key);
  else set.delete(key);
  return value;
};
on(engagement.likeEpisode, ({ params, caller }) => ({
  isLiked: toggle(personOf(caller).likes, params.episodeId, true),
  likeCount: 421,
}));
on(engagement.unlikeEpisode, ({ params, caller }) => ({
  isLiked: toggle(personOf(caller).likes, params.episodeId, false),
  likeCount: 420,
}));
on(engagement.addFavorite, ({ params, caller }) => ({
  isFavorite: toggle(personOf(caller).favorites, params.seriesId, true),
  favoriteCount: 311,
}));
on(engagement.removeFavorite, ({ params, caller }) => ({
  isFavorite: toggle(personOf(caller).favorites, params.seriesId, false),
  favoriteCount: 310,
}));
on(engagement.followSeries, ({ params, body, caller }) => ({
  isFollowing: toggle(personOf(caller).follows, params.seriesId, true),
  notifyNewEpisodes: body.notifyNewEpisodes,
}));
on(engagement.unfollowSeries, ({ params, caller }) => {
  toggle(personOf(caller).follows, params.seriesId, false);
});

// ---- preferences and statistics ----------------------------------------------------------------

const preferencesOf = (caller: Caller) => ({
  uiLocale: 'en-US',
  contentLanguages: ['en-US'],
  subtitlesEnabled: true,
  subtitleLanguage: null,
  autoplayEnabled: true,
  dataSaverEnabled: false,
  autoUnlockEnabled: false,
  personalizedFeed: true,
  reduceMotion: false,
  timeZone: null,
  ...personOf(caller).preferences,
});
on(users.getPreferences, ({ caller }) => preferencesOf(caller));
on(users.updatePreferences, ({ body, caller }) => {
  Object.assign(personOf(caller).preferences, body);
  return preferencesOf(caller);
});

const consentsOf = (caller: Caller) => {
  const { analytics } = personOf(caller);
  return {
    cmpRequired: true,
    personalizedAds: 'NO_CONSENT' as const,
    consents:
      analytics === undefined
        ? []
        : [{ purpose: 'ANALYTICS' as const, granted: analytics, updatedAt: ago(0) }],
  };
};
on(users.getConsents, ({ caller }) => consentsOf(caller));
on(users.recordConsents, ({ body, caller }) => {
  const answer = body.consents.find(({ purpose }) => purpose === 'ANALYTICS');
  if (answer) personOf(caller).analytics = answer.granted;
  return consentsOf(caller);
});
on(analyticsRoutes.ingestEvents, ({ body, caller }) => {
  personOf(caller).events.push(...body.events.map(({ name, properties }) => ({ name, properties })));
  return { accepted: body.events.length, rejected: [] };
});
