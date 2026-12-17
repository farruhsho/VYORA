import { Injectable, Logger } from '@nestjs/common';
import { CacheService } from '../../../kernel/cache/cache.service';
import { Clock } from '../../../kernel/clock/clock';
import { isoOrNull } from '../../../kernel/util/time';
import type { SeriesView } from '../../catalog/catalog.types';
import { CATALOG_TAG } from '../../catalog/catalog.service';
import { CatalogIndex } from '../catalog-index.service';
import { compare } from '../feed/signals';
import { SeriesStats, type SeriesSignals, type StatsSnapshot } from './series-stats';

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
    return {
      ranking: order(series, scoreOf).map(({ id }, place) => ({
        seriesId: id,
        rank: place + 1,
        isRising: hasViewers && before.get(id)! - place >= RISING_PLACES,
      })),
      scores: Object.fromEntries(series.map((view) => [view.id, scoreOf(view)])),
      signals: bySeries,
      computedAt: isoOrNull(computedAt),
    };
  }

  /** Most popular first. */
  async sort(series: readonly SeriesView[]): Promise<SeriesView[]> {
    const { scores } = await this.current();
    return order(series, ({ id }) => scores[id] ?? 0);
  }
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
