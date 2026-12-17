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

interface Matches {
  matching: SearchResultPage['matching'];
  series: SeriesView[];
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
    const { matching, series } = await this.matches(query.q, viewer, visible);
    const found = filterSeries(series, query, viewer);
    const toCard = await this.cards.mapper();
    return {
      ...listPage(found, query, ({ id }) => id, toCard),
      matching,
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

  /** Best match first. When the search does not answer, titles that begin with the text still do (J-16 F2). */
  private async matches(
    text: string,
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
  ): Promise<Matches> {
    try {
      const ids = await this.cache.wrap(`search:${viewer.locale}:${fold(text)}`, TTL_SECONDS, () =>
        this.matchingIds(text, viewer.locale),
      );
      const known = new Map(visible.map((view) => [view.id, view]));
      return { matching: 'FULL', series: ids.flatMap((id) => known.get(id) ?? []) };
    } catch (error) {
      this.logger.error({ err: error }, 'Search failed, titles are matched by their beginning');
      this.metrics.error(error, { part: 'search' });
      return { matching: 'TITLE_PREFIX', series: visible.filter(({ title }) => startsAWord(title, text)) };
    }
  }

  private async matchingIds(text: string, locale: string): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<CatalogReadService['searchTitles']>> = await this.catalog.searchTitles({
        text,
        locale,
        cursor,
        limit: PAGE,
      });
      ids.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor !== null && ids.length < MAX_MATCHES);
    return ids;
  }
}

const fold = (text: string): string => text.normalize('NFKC').toLocaleLowerCase().replaceAll('ё', 'е').trim();

function startsAWord(title: string, text: string): boolean {
  const wanted = fold(text);
  const name = fold(title);
  return name.startsWith(wanted) || name.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(wanted));
}
