import type { TopRank } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { CacheService } from '../../../kernel/cache/cache.service';
import { Clock } from '../../../kernel/clock/clock';
import { isoOrNull } from '../../../kernel/util/time';
import type { SeriesView } from '../../catalog/catalog.types';
import { CATALOG_TAG } from '../../catalog/catalog.service';
import { CatalogIndex } from '../catalog-index.service';
import { compare } from '../feed/signals';
import { SeriesStats, type SeriesSignals, type StatsSnapshot } from './series-stats';
import { topPlacesOf, topRankOf, type TopPlaces } from './top-rank';

const TTL_SECONDS = 30;
/** "Rising": this many places or more since the ranking of the day before (V04). */
const RISING_PLACES = 5;

export interface RankedSeries {
  seriesId: string;
  rank: number;
  isRising: boolean;
}
export interface Popularity {
  /** Every published title, most popular first. */
  ranking: RankedSeries[];
  /** Viewers of 7 days, or the counters of likes, favorites and follows while there are no statistics. */
  scores: Record<string, number>;
  signals: Record<string, SeriesSignals>;
  /** When the statistics were computed. Null: there are none yet. */
  computedAt: string | null;
  /** The places in the overall Top-10 and in the Top-10 of the primary genre (chips of the feed and the player). */
  top: TopPlaces;
}

/** One order of popularity for trending, sorting, badges and the feed. */
@Injectable()
export class PopularityService {
  private readonly logger = new Logger(PopularityService.name);

  constructor(
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly index: CatalogIndex,
    private readonly stats: SeriesStats,
  ) {}

  current(): Promise<Popularity> {
    return this.cache.wrap('discovery:popularity', TTL_SECONDS, () => this.compute(), [CATALOG_TAG]);
  }

  private async compute(): Promise<Popularity> {
    const [series, { computedAt, bySeries }] = await Promise.all([
      this.index.series('en-US'),
      this.stats.latest(this.clock.now()).catch((error: unknown): StatsSnapshot => {
        this.logger.error({ err: error }, 'No statistics, titles are ordered by their counters');
        return { computedAt: null, bySeries: {} };
      }),
    ]);
    const hasViewers = Object.values(bySeries).some(({ viewers }) => viewers > 0);
    const scoreOf = (view: SeriesView): number =>
      hasViewers ? (bySeries[view.id]?.viewers ?? 0) : countersOf(view);
    const before = new Map(
      order(series, (view) => bySeries[view.id]?.previousViewers ?? 0).map(({ id }, place) => [id, place]),
    );
    const ordered = order(series, scoreOf);
    return {
      ranking: ordered.map(({ id }, place) => ({
        seriesId: id,
        rank: place + 1,
        isRising: hasViewers && before.get(id)! - place >= RISING_PLACES,
      })),
      scores: Object.fromEntries(series.map((view) => [view.id, scoreOf(view)])),
      signals: bySeries,
      computedAt: isoOrNull(computedAt),
      top: topPlacesOf(ordered, scoreOf),
    };
  }

  /**
   * Gives each title its place in a Top-10 in the language of `locale`, from the cached ranking (30 s). Without a ranking
   * nobody has a place: a missing chip is no reason to fail a page, and no place is made up.
   */
  async topRanker(locale: string): Promise<(view: Pick<SeriesView, 'id' | 'genres'>) => TopRank | null> {
    try {
      // A value cached by an older build has no places until it expires.
      const { top = { places: {}, rankedCount: 0 } } = await this.current();
      return (view) => topRankOf(top, view, locale);
    } catch (error) {
      this.logger.warn({ err: error }, 'The places in the Top-10 are shown without popularity');
      return () => null;
    }
  }

  /** Most popular first. */
  async sort(series: readonly SeriesView[]): Promise<SeriesView[]> {
    const { scores } = await this.current();
    return order(series, ({ id }) => scores[id] ?? 0);
  }

  /**
   * The top of the ranking: only titles that somebody watched (or liked, saved or followed while there are no
   * statistics yet). A title with nothing is not "top", so the list can be shorter than `limit` or empty.
   */
  async top(series: readonly SeriesView[], limit: number): Promise<TopSeries> {
    const { scores, signals } = await this.current();
    const byViewers = Object.values(signals).some(({ viewers }) => viewers > 0);
    return {
      basis: byViewers ? 'VIEWERS' : 'COUNTERS',
      series: order(series, ({ id }) => scores[id] ?? 0)
        .filter(({ id }) => (scores[id] ?? 0) > 0)
        .slice(0, limit),
    };
  }
}

export interface TopSeries {
  /** VIEWERS: distinct viewers of the last 7 days. COUNTERS: likes, favorites and follows (no statistics yet). */
  basis: 'VIEWERS' | 'COUNTERS';
  series: SeriesView[];
}

/** What the titles say about themselves: the order when nothing else works (NFR-AVAIL-03). */
export const orderByCounters = (series: readonly SeriesView[]): SeriesView[] => order(series, countersOf);

const countersOf = ({ likeCount, favoriteCount, followCount }: SeriesView): number =>
  likeCount + favoriteCount + followCount;

/** Highest score first, then the latest episode, then the id, so equal numbers never jump. */
function order(series: readonly SeriesView[], scoreOf: (view: SeriesView) => number): SeriesView[] {
  return [...series].sort(
    (a, b) =>
      scoreOf(b) - scoreOf(a) || freshestOf(b).getTime() - freshestOf(a).getTime() || compare(a.id, b.id),
  );
}

/** The instant that `fresh` counts from (BR-903). */
export const freshestOf = (view: SeriesView): Date => view.latestEpisodePublishedAt ?? view.publishedAt;
