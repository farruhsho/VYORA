import type { HomeHero, HomePage, HomeRail } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { EntitlementsService } from '../access/entitlements.service';
import type {
  CollectionView,
  GenreView,
  HomeRailView,
  SeriesView,
  SystemRailKey,
} from '../catalog/catalog.types';
import { isRunningIn, matchesLanguages, speaksOneOf } from './audience';
import { Cards, trailer } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { PopularityService, type TopSeries } from './popularity/popularity.service';
import type { DiscoveryViewer } from './viewers.service';

const ITEMS = 20;
const HEROES = 5;
/** «Топ-10»: never more, and fewer when fewer titles have viewers (the title then drops the number). */
const TOP = 10;

/** "Continue watching" comes from `playback`, so the rail has no content here. */
type ComputedKey = Exclude<SystemRailKey, 'CONTINUE_WATCHING'>;
/** The argument is the language of a language rail, and the number of titles of the top. */
type RailTexts = Record<ComputedKey, (value: string) => string>;

/** Says what the top counts, so the list does not pretend to be more than it is. */
const TOP_BASIS: Record<'en' | 'ru', Record<TopSeries['basis'], string>> = {
  en: { VIEWERS: 'By viewers over 7 days', COUNTERS: 'By likes and saves' },
  ru: { VIEWERS: 'По зрителям за 7 дней', COUNTERS: 'По лайкам и сохранениям' },
};

/** Other languages get the English names until they are translated. The apps can name a rail by its `kind`. */
const TITLES: Record<'en' | 'ru', RailTexts> = {
  en: {
    TOP_10: (size) => (Number(size) >= TOP ? `Top ${TOP} this week` : 'Top this week'),
    TRENDING: () => 'Trending',
    NEW_RELEASES: () => 'New releases',
    FILMS: () => 'Films',
    PREMIUM: () => 'Only with a plan',
    AUDIO_LANGUAGE: (language) => `Audio: ${language}`,
    SUBTITLE_LANGUAGE: (language) => `Subtitles: ${language}`,
  },
  ru: {
    TOP_10: (size) => (Number(size) >= TOP ? `Топ-${TOP} недели` : 'Топ недели'),
    TRENDING: () => 'Сейчас смотрят',
    NEW_RELEASES: () => 'Новинки',
    FILMS: () => 'Фильмы',
    PREMIUM: () => 'Только по подписке',
    AUDIO_LANGUAGE: (language) => `Озвучка: ${language}`,
    SUBTITLE_LANGUAGE: (language) => `Субтитры: ${language}`,
  },
};

const isRussian = (locale: string): boolean => locale.split('-')[0] === 'ru';
const textsOf = (locale: string): RailTexts => (isRussian(locale) ? TITLES.ru : TITLES.en);

type Draft = Omit<HomeRail, 'items'> & { series: readonly SeriesView[] };

/** The rows of titles on the home screen, the landing page and the pages of a language (V01, V03, V34). */
@Injectable()
export class Rails {
  private readonly logger = new Logger(Rails.name);

  constructor(
    private readonly clock: Clock,
    private readonly index: CatalogIndex,
    private readonly popularity: PopularityService,
    private readonly entitlements: EntitlementsService,
    private readonly cards: Cards,
  ) {}

  /** A row that cannot be made is left out, and the page stays. */
  async home(viewer: DiscoveryViewer, visible: readonly SeriesView[]): Promise<HomePage> {
    const understood = visible.filter((view) => matchesLanguages(view, {}, viewer.contentLanguages));
    // Titles in another language are better than an empty platform.
    const series = understood.length > 0 ? understood : visible;
    const [heroes, configured] = await Promise.all([
      this.attempt('heroes', () => this.heroes(viewer, series)),
      this.attempt('order', () => this.index.homeRails(viewer.locale)),
    ]);
    const isPremium = await this.attempt('premium', () => this.hasPlan(viewer));
    const rails = await Promise.all(
      (configured ?? FALLBACK)
        .filter(
          ({ audience, countryCodes }) =>
            isRunningIn(countryCodes, viewer.countryCode) &&
            (audience === 'ALL' || (audience === 'REGISTERED' ? viewer.actor.kind === 'user' : isPremium)),
        )
        .map((rail) => this.attempt(keyOf(rail), () => this.draft(rail, viewer, series))),
    );
    return { heroes: heroes ?? [], rails: await this.fill(rails.flatMap((rail) => rail ?? [])) };
  }

  /** `series`: every title with audio or subtitles in this language. */
  async ofLanguage(code: string, series: readonly SeriesView[], locale: string): Promise<HomeRail[]> {
    const language = await this.languageName(code, locale);
    const texts = textsOf(locale);
    const popular = await this.popularity.sort(series);
    const path = `/discover/explore?audio=${code}`;
    const drafts: Draft[] = [
      {
        id: `audio:${code}`,
        kind: 'AUDIO_LANGUAGE',
        title: texts.AUDIO_LANGUAGE(language),
        subtitle: null,
        path,
        series: popular.filter((view) => speaksOneOf(view.audioLanguages, [code])),
      },
      {
        id: `subtitles:${code}`,
        kind: 'SUBTITLE_LANGUAGE',
        title: texts.SUBTITLE_LANGUAGE(language),
        subtitle: null,
        path: `/discover/explore?subtitles=${code}`,
        series: popular.filter((view) => speaksOneOf(view.subtitleLanguages, [code])),
      },
      {
        id: `new:${code}`,
        kind: 'NEW_RELEASES',
        title: texts.NEW_RELEASES(language),
        subtitle: null,
        path: `${path}&sort=-publishedAt`,
        series: newest(series),
      },
      {
        id: `trending:${code}`,
        kind: 'TRENDING',
        title: texts.TRENDING(language),
        subtitle: null,
        path: `/discover/trending?audio=${code}`,
        series: popular,
      },
    ];
    return this.fill(drafts);
  }

  /** The banners of the editor, otherwise the most popular titles that have a wide picture. */
  private async heroes(viewer: DiscoveryViewer, series: readonly SeriesView[]): Promise<HomeHero[]> {
    const banners = (await this.index.collections(viewer.locale))
      .filter(
        ({ kind, countryCodes }) => kind === 'HERO_BANNER' && isRunningIn(countryCodes, viewer.countryCode),
      )
      .flatMap(({ seriesIds }) => pick(seriesIds, series));
    const chosen = banners.length
      ? [...new Set(banners)]
      : (await this.popularity.sort(series)).filter(({ cover }) => cover !== null);
    const toCard = await this.cards.mapper();
    return chosen.slice(0, HEROES).map((view) => ({
      series: toCard(view),
      tagline: view.tagline,
      trailer: trailer(view.trailer),
    }));
  }

  private async draft(
    rail: HomeRailView,
    viewer: DiscoveryViewer,
    series: readonly SeriesView[],
  ): Promise<Draft | null> {
    switch (rail.source) {
      case 'COLLECTION':
        return isRunningIn(rail.collection.countryCodes, viewer.countryCode)
          ? collectionRail(rail.collection, series)
          : null;
      case 'GENRE':
        return genreRail(rail.genre, await this.popularity.sort(series));
      case 'SYSTEM':
        return rail.key === 'CONTINUE_WATCHING' ? null : this.systemRail(rail.key, viewer, series);
    }
  }

  private async systemRail(
    key: ComputedKey,
    viewer: DiscoveryViewer,
    series: readonly SeriesView[],
  ): Promise<Draft> {
    const [code = viewer.locale] = viewer.contentLanguages;
    const isLanguage = key === 'AUDIO_LANGUAGE' || key === 'SUBTITLE_LANGUAGE';
    const language = isLanguage ? await this.languageName(code, viewer.locale) : '';
    const rail = {
      id: keyOfSystem(key),
      kind: key,
      title: textsOf(viewer.locale)[key](language),
      subtitle: null,
    };
    switch (key) {
      case 'TOP_10': {
        const top = await this.popularity.top(series, TOP);
        return {
          ...rail,
          title: textsOf(viewer.locale).TOP_10(String(top.series.length)),
          subtitle: TOP_BASIS[isRussian(viewer.locale) ? 'ru' : 'en'][top.basis],
          path: '/discover/trending',
          series: top.series,
        };
      }
      case 'TRENDING':
        return { ...rail, path: '/discover/trending', series: await this.popularity.sort(series) };
      case 'NEW_RELEASES':
        return { ...rail, path: '/discover/explore?sort=-publishedAt', series: newest(series) };
      case 'FILMS':
        return {
          ...rail,
          path: '/discover/explore?contentType=FILM',
          series: newest(series.filter(({ contentType }) => contentType === 'FILM')),
        };
      case 'PREMIUM':
        return {
          ...rail,
          path: null,
          series: newest(series.filter(({ accessTier }) => accessTier === 'PREMIUM_ONLY')),
        };
      case 'AUDIO_LANGUAGE':
        return {
          ...rail,
          path: `/discover/language/${code}`,
          series: newest(series.filter((view) => speaksOneOf(view.audioLanguages, [code]))),
        };
      case 'SUBTITLE_LANGUAGE':
        return {
          ...rail,
          path: `/discover/language/${code}`,
          series: newest(series.filter((view) => speaksOneOf(view.subtitleLanguages, [code]))),
        };
    }
  }

  private async fill(drafts: readonly Draft[]): Promise<HomeRail[]> {
    const toCard = await this.cards.mapper();
    return drafts
      .filter(({ series }) => series.length > 0)
      .map(({ series, ...rail }) => ({ ...rail, items: series.slice(0, ITEMS).map(toCard) }));
  }

  private async hasPlan({ actor }: DiscoveryViewer): Promise<boolean> {
    if (actor.kind !== 'user') return false;
    return (await this.entitlements.effective(actor.userId, this.clock.now())).accessUntil !== null;
  }

  /** Languages are shown by their own name (COMPONENTS 2.6). */
  private async languageName(code: string, locale: string): Promise<string> {
    const known = (await this.index.languages()).find((language) => language.code === code);
    return known?.nativeName ?? new Intl.DisplayNames(locale, { type: 'language' }).of(code) ?? code;
  }

  private async attempt<T>(part: string, load: () => Promise<T>): Promise<T | null> {
    try {
      return await load();
    } catch (error) {
      this.logger.error({ err: error, part }, 'A part of the home page is missing');
      return null;
    }
  }
}

/** For the minutes in which the order of the editor cannot be read. */
const FALLBACK = (['TOP_10', 'NEW_RELEASES', 'FILMS', 'PREMIUM'] as const).map((key): HomeRailView => ({
  source: 'SYSTEM',
  key,
  audience: 'ALL',
  countryCodes: [],
}));

const newest = (series: readonly SeriesView[]): SeriesView[] =>
  [...series].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || (a.id < b.id ? -1 : 1));

const pick = (ids: readonly string[], series: readonly SeriesView[]): SeriesView[] =>
  ids.flatMap((id) => series.find((view) => view.id === id) ?? []);

const keyOfSystem = (key: ComputedKey): string => key.toLowerCase();
const keyOf = (rail: HomeRailView): string =>
  rail.source === 'SYSTEM'
    ? rail.key.toLowerCase()
    : rail.source === 'GENRE'
      ? `genre:${rail.genre.slug}`
      : `collection:${rail.collection.slug}`;

const collectionRail = (collection: CollectionView, series: readonly SeriesView[]): Draft => ({
  id: `collection:${collection.slug}`,
  kind: 'COLLECTION',
  title: collection.title,
  subtitle: collection.subtitle,
  path: `/discover/collection/${collection.slug}`,
  series: pick(collection.seriesIds, series),
});

const genreRail = (genre: GenreView, popular: readonly SeriesView[]): Draft => ({
  id: `genre:${genre.slug}`,
  kind: 'GENRE',
  title: genre.name,
  subtitle: null,
  path: `/discover/genre/${genre.slug}`,
  series: popular.filter(({ genres }) => genres.some(({ slug }) => slug === genre.slug)),
});
