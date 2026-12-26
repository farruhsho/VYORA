import type {
  SearchQuery,
  SearchResultPage,
  SearchSuggestQuery,
  SearchSuggestions,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { CacheService } from '../../kernel/cache/cache.service';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import type { SeriesView } from '../catalog/catalog.types';
import { fold, fuzzyMatches, searchPhrase, startsAWord } from '../catalog/search-text';
import { filterSeries } from './browse.service';
import { Cards, seriesRef } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { listPage } from './list-page';
import { PopularityService } from './popularity/popularity.service';
import { Viewers, type DiscoveryViewer } from './viewers.service';

/** Nobody reads further than this, and a text that matches more says nothing about what the person wants. */
const MAX_MATCHES = 200;
const PAGE = 100;
const TTL_SECONDS = 60;
const FALLBACK = 12;
/** Fewer titles than this that the person may see and that contain the text, and titles one typing error away are
 * added after them (SRCH-002). */
const FEW = 3;

interface Typo {
  id: string;
  /** The text as this title spells it, for "Did you mean". */
  correction: string;
}

interface Matches {
  matching: SearchResultPage['matching'];
  /** Best first: real matches, then titles one typing error away, then near trigram matches. */
  series: SeriesView[];
  /** Series that really contain the text. */
  strict: ReadonlySet<string>;
  /** Series one typing error away, closest first. */
  typos: Typo[];
}

/** What one search text finds in one language, before the person's region, age and languages are applied. */
interface Found {
  /** Best first: real matches, then near trigram matches. */
  ids: string[];
  /** Series whose title, tagline or synopsis contains the text. */
  strict: string[];
  /** Series whose title contains the text. */
  titled: string[];
}

/** Search by title in every language of a title (V06, SRCH-001, SRCH-002). */
@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly cache: CacheService,
    private readonly metrics: MetricsService,
    private readonly catalog: CatalogReadService,
    private readonly index: CatalogIndex,
    private readonly viewers: Viewers,
    private readonly popularity: PopularityService,
    private readonly cards: Cards,
  ) {}

  async search(query: SearchQuery): Promise<SearchResultPage> {
    const viewer = await this.viewers.current(query.locale);
    const visible = await this.viewers.visible(viewer);
    const { matching, series, strict, typos } = await this.matches(query.q, viewer, visible);
    const found = filterSeries(series, query, viewer);
    const toCard = await this.cards.mapper();
    // "Did you mean" only for what the page shows: a title that the filters removed would lead to an empty search.
    const shown = new Set(found.map(({ id }) => id));
    const suggestion = [...strict].some((id) => shown.has(id))
      ? undefined
      : typos.find(({ id }) => shown.has(id))?.correction;
    return {
      ...listPage(found, query, ({ id }) => id, toCard),
      matching,
      ...(suggestion !== undefined && fold(suggestion) !== searchPhrase(query.q) ? { suggestion } : {}),
      fallback:
        found.length > 0
          ? []
          : (await this.popularity.sort(filterSeries(visible, {}, viewer))).slice(0, FALLBACK).map(toCard),
    };
  }

  async suggest({ q, locale, limit }: SearchSuggestQuery): Promise<SearchSuggestions> {
    const viewer = await this.viewers.current(locale);
    const visible = await this.viewers.visible(viewer);
    const { series } = await this.matches(q, viewer, visible);
    const genres = await this.index.genres(viewer.locale);
    return {
      series: series.slice(0, limit).map(seriesRef),
      genres: genres
        .filter(
          ({ slug, name }) =>
            startsAWord(name, q) && visible.some((view) => view.genres.some((genre) => genre.slug === slug)),
        )
        .slice(0, limit)
        .map(({ slug, name }) => ({ slug, name })),
    };
  }

  /**
   * Best match first. When the person may see few titles that contain the text, titles with one typing error in a
   * word follow them. When the search does not answer, titles that begin with the text still do (J-16 F2).
   */
  private async matches(
    text: string,
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
  ): Promise<Matches> {
    try {
      const key = fold(text);
      const found = await this.cache.wrap(`search:${viewer.locale}:${key}`, TTL_SECONDS, () =>
        this.find(text, viewer.locale),
      );
      const known = new Map(visible.map((view) => [view.id, view]));
      const strict = new Set(found.strict.filter((id) => known.has(id)));
      // Counted after region, age and languages: matches the person cannot see do not hide the typing errors.
      const few = found.titled.filter((id) => known.has(id)).length < FEW;
      const typos = few
        ? (await this.cache.wrap(`search-typos:${key}`, TTL_SECONDS, () => this.typos(text))).filter(
            ({ id }) => known.has(id) && !strict.has(id),
          )
        : [];
      const order = [...new Set([...strict, ...typos.map(({ id }) => id), ...found.ids])];
      const series = order.slice(0, MAX_MATCHES).flatMap((id) => known.get(id) ?? []);
      return { matching: 'FULL', series, strict, typos };
    } catch (error) {
      this.logger.error({ err: error }, 'Search failed, titles are matched by their beginning');
      this.metrics.error(error, { part: 'search' });
      return {
        matching: 'TITLE_PREFIX',
        series: visible.filter(({ title }) => startsAWord(title, text)),
        strict: new Set(),
        typos: [],
      };
    }
  }

  private async find(text: string, locale: string): Promise<Found> {
    const ids: string[] = [];
    const strict: string[] = [];
    const titled: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<CatalogReadService['searchTitles']>> = await this.catalog.searchTitles({
        text,
        locale,
        cursor,
        limit: PAGE,
      });
      ids.push(...page.items.map(({ id }) => id));
      strict.push(...page.strictIds);
      titled.push(...page.titleIds);
      cursor = page.nextCursor;
    } while (cursor !== null && ids.length < MAX_MATCHES);
    return { ids, strict, titled };
  }

  /** Every public series one typing error from the text, in any language and for any viewer (SRCH-002). */
  private async typos(text: string): Promise<Typo[]> {
    return fuzzyMatches(text, await this.catalog.publicTitles())
      .slice(0, MAX_MATCHES)
      .map(({ seriesId, correction }) => ({ id: seriesId, correction }));
  }
}
