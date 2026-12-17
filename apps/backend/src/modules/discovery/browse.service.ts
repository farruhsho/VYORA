import {
  parseSort,
  type CatalogCollection,
  type CatalogCollectionList,
  type CatalogCollectionPage,
  type CatalogCollectionQuery,
  type CatalogGenre,
  type CatalogGenreList,
  type CatalogGenrePage,
  type CatalogGenreQuery,
  type CatalogLanguageList,
  type CatalogLanguagePage,
  type CatalogTrendingPage,
  type CatalogTrendingQuery,
  type ContentType,
  type SeriesCompletion,
  type SeriesList,
  type SeriesListQuery,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { Clock } from '../../kernel/clock/clock';
import { iso, isoOrNull } from '../../kernel/util/time';
import type { CollectionView, GenreView, SeriesView } from '../catalog/catalog.types';
import { isRunningIn, matchesLanguages, sameLanguage, speaksOneOf, type LanguageFilter } from './audience';
import { Cards, image } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { countLanguages } from './languages';
import { listPage } from './list-page';
import { PopularityService } from './popularity/popularity.service';
import { Rails } from './rails.service';
import { Viewers, type DiscoveryViewer } from './viewers.service';

const POPULAR_IN_GENRE = 10;
const RELATED = 8;

interface ListingFilter extends LanguageFilter {
  contentType?: ContentType | undefined;
  status?: SeriesCompletion | undefined;
  genre?: string | undefined;
}

/** Lists of titles by filter, genre, collection and language (V04 to V07, V32 to V34). */
@Injectable()
export class BrowseService {
  constructor(
    private readonly clock: Clock,
    private readonly viewers: Viewers,
    private readonly index: CatalogIndex,
    private readonly popularity: PopularityService,
    private readonly cards: Cards,
    private readonly rails: Rails,
  ) {}

  async series(query: SeriesListQuery): Promise<SeriesList> {
    const viewer = await this.viewers.current(query.locale);
    const found = filterSeries(await this.viewers.visible(viewer), query, viewer);
    const toCard = await this.cards.mapper();
    return listPage(await this.sort(found, query.sort, viewer.locale), query, idOf, toCard);
  }

  async trending(query: CatalogTrendingQuery): Promise<CatalogTrendingPage> {
    const viewer = await this.viewers.current(query.locale);
    const found = filterSeries(await this.viewers.visible(viewer), query, viewer);
    const { ranking, computedAt } = await this.popularity.current();
    const rising = new Set(ranking.filter(({ isRising }) => isRising).map(({ seriesId }) => seriesId));
    const toCard = await this.cards.mapper();
    const { items, nextCursor } = listPage(
      await this.popularity.sort(found),
      query,
      idOf,
      // The place in the list the person sees, also when it shows one genre only.
      (view, index) => ({ rank: index + 1, isRising: rising.has(view.id), series: toCard(view) }),
    );
    return { items, nextCursor, computedAt };
  }

  // ---- genres ----

  async genres(locale?: string): Promise<CatalogGenreList> {
    const viewer = await this.viewers.current(locale);
    const popular = await this.popularity.sort(await this.viewers.visible(viewer));
    const genres = (await this.index.genres(viewer.locale)).map((genre) => genreTile(genre, popular));
    return { items: genres.filter(({ seriesCount }) => seriesCount > 0) };
  }

  async genre(slug: string, query: CatalogGenreQuery): Promise<CatalogGenrePage> {
    const viewer = await this.viewers.current(query.locale);
    const genres = await this.index.genres(viewer.locale);
    const genre = genres.find((item) => item.slug === slug);
    if (!genre) throw notFound('genre');
    const [popular, languages, toCard] = await Promise.all([
      this.viewers.visible(viewer).then((visible) => this.popularity.sort(visible)),
      this.index.languages(),
      this.cards.mapper(),
    ]);
    const all = popular.filter((view) => hasGenre(view, slug));
    const found = filterSeries(all, query, viewer);
    return {
      ...listPage(await this.sort(found, query.sort, viewer.locale), query, idOf, toCard),
      genre: genreTile(genre, popular),
      popular: filterSeries(all, {}, viewer).slice(0, POPULAR_IN_GENRE).map(toCard),
      relatedGenres: relatedGenres(genre, all, genres),
      languages: countLanguages(languages, all),
    };
  }

  // ---- collections ----

  async collections(locale?: string): Promise<CatalogCollectionList> {
    const viewer = await this.viewers.current(locale);
    return { items: await this.running(viewer) };
  }

  async collection(slug: string, query: CatalogCollectionQuery): Promise<CatalogCollectionPage> {
    const viewer = await this.viewers.current(query.locale);
    const dates = (await this.index.collectionDates()).get(slug);
    const now = this.clock.now();
    if (!dates || (dates.startsAt !== null && dates.startsAt > now)) throw notFound('collection');
    if (dates.endsAt !== null && dates.endsAt <= now) throw new AppError('GONE');
    const collection = (await this.index.collections(viewer.locale)).find((item) => item.slug === slug);
    if (!collection || !isRunningIn(collection.countryCodes, viewer.countryCode)) {
      throw notFound('collection');
    }
    const members = inOrder(collection.seriesIds, await this.viewers.visible(viewer));
    const found = filterSeries(members, query, viewer);
    const toCard = await this.cards.mapper();
    const { items, nextCursor } = listPage(
      query.sort ? await this.sort(found, query.sort, viewer.locale) : found,
      query,
      idOf,
      // Nobody can write such a note yet. Null says so, and the synopsis must not stand in for it (V33).
      (view) => ({ series: toCard(view), editorNote: null }),
    );
    return {
      items,
      nextCursor,
      collection: {
        ...collectionTile(collection, members),
        endsAt: isoOrNull(dates.endsAt),
        updatedAt: iso(dates.updatedAt),
      },
      related: (await this.running(viewer)).filter(({ id }) => id !== collection.id).slice(0, RELATED),
    };
  }

  /** Collections with at least one title for this person. */
  private async running(viewer: DiscoveryViewer): Promise<CatalogCollection[]> {
    const visible = await this.viewers.visible(viewer);
    const collections = (await this.index.collections(viewer.locale)).filter(({ countryCodes }) =>
      isRunningIn(countryCodes, viewer.countryCode),
    );
    const dates = await this.index.collectionDates();
    return collections
      .map((collection) => ({
        ...collectionTile(collection, inOrder(collection.seriesIds, visible)),
        endsAt: isoOrNull(dates.get(collection.slug)?.endsAt ?? null),
      }))
      .filter(({ seriesCount }) => seriesCount > 0);
  }

  // ---- languages ----

  async languages(): Promise<CatalogLanguageList> {
    const viewer = await this.viewers.current();
    return {
      items: countLanguages(await this.index.languages(), await this.viewers.visible(viewer)),
    };
  }

  /** A language without titles is a page with an empty state, an unknown one is not found (V34). */
  async language(code: string, locale?: string): Promise<CatalogLanguagePage> {
    const viewer = await this.viewers.current(locale);
    const languages = await this.index.languages();
    const language =
      languages.find((item) => item.code === code) ?? languages.find((item) => sameLanguage(item.code, code));
    if (!language) throw notFound('language');
    const visible = await this.viewers.visible(viewer);
    const inLanguage = visible.filter(
      (view) =>
        speaksOneOf(view.audioLanguages, [language.code]) ||
        speaksOneOf(view.subtitleLanguages, [language.code]),
    );
    const [count] = countLanguages([language], visible);
    const genres = await this.index.genres(viewer.locale);
    return {
      language: count ?? {
        code: language.code,
        nativeName: language.nativeName,
        englishName: language.englishName,
        direction: language.direction,
        isUiLanguage: language.isUiLanguage,
        audioSeriesCount: 0,
        subtitleSeriesCount: 0,
      },
      rails: await this.rails.ofLanguage(language.code, inLanguage, viewer.locale),
      genres: genres
        .filter(({ slug }) => inLanguage.some((view) => hasGenre(view, slug)))
        .map(({ slug, name }) => ({ slug, name })),
    };
  }

  private async sort(
    series: readonly SeriesView[],
    sort: SeriesListQuery['sort'],
    locale: string,
  ): Promise<SeriesView[]> {
    const { field, direction } = parseSort(sort);
    const ascending =
      field === 'title'
        ? [...series].sort((a, b) => a.title.localeCompare(b.title, locale) || (a.id < b.id ? -1 : 1))
        : field === 'publishedAt'
          ? [...series].sort(
              (a, b) => a.publishedAt.getTime() - b.publishedAt.getTime() || (a.id < b.id ? -1 : 1),
            )
          : (await this.popularity.sort(series)).reverse();
    return direction === 'asc' ? ascending : ascending.reverse();
  }
}

const idOf = ({ id }: { id: string }): string => id;

const hasGenre = (view: SeriesView, slug: string): boolean =>
  view.genres.some((genre) => genre.slug === slug);

export const filterSeries = (
  series: readonly SeriesView[],
  { contentType, status, genre, ...languages }: ListingFilter,
  viewer: DiscoveryViewer,
): SeriesView[] =>
  series.filter(
    (view) =>
      (contentType === undefined || view.contentType === contentType) &&
      (status === undefined || view.completion === status) &&
      (genre === undefined || hasGenre(view, genre)) &&
      matchesLanguages(view, languages, viewer.contentLanguages),
  );

/** `popular`: visible titles, most popular first. The picture of the first one stands for the genre. */
function genreTile({ id, slug, name }: GenreView, popular: readonly SeriesView[]): CatalogGenre {
  const own = popular.filter((view) => hasGenre(view, slug));
  return {
    id,
    slug,
    name,
    seriesCount: own.length,
    cover: image(own.find(({ cover }) => cover !== null)?.cover ?? null),
  };
}

/** Genres that the titles of this genre also have, the most common first. */
function relatedGenres(
  genre: GenreView,
  series: readonly SeriesView[],
  genres: readonly GenreView[],
): { slug: string; name: string }[] {
  return genres
    .filter(({ id }) => id !== genre.id)
    .map(({ slug, name }) => ({ slug, name, shared: series.filter((view) => hasGenre(view, slug)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, RELATED)
    .map(({ slug, name }) => ({ slug, name }));
}

const inOrder = (ids: readonly string[], series: readonly SeriesView[]): SeriesView[] => {
  const known = new Map(series.map((view) => [view.id, view]));
  return ids.flatMap((id) => known.get(id) ?? []);
};

const collectionTile = (
  { id, slug, title, subtitle }: CollectionView,
  members: readonly SeriesView[],
): Omit<CatalogCollection, 'endsAt'> => ({
  id,
  slug,
  title,
  subtitle,
  cover: image(members[0]?.cover ?? null),
  seriesCount: members.length,
});
