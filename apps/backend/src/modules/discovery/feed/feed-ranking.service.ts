import type { FeedMode, RankingWeights } from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../../kernel/clock/clock';
import { MetricsService } from '../../../kernel/metrics/metrics.service';
import { DAY, HOUR, addMs } from '../../../kernel/util/time';
import type { SeriesView } from '../../catalog/catalog.types';
import { EngagementService, isFan } from '../../engagement/engagement.service';
import { matchesLanguages } from '../audience';
import {
  PopularityService,
  freshestOf,
  orderByCounters,
  type Popularity,
} from '../popularity/popularity.service';
import { Viewers, type DiscoveryViewer } from '../viewers.service';
import { WatchRecords } from '../watching/watch-records';
import { WatchStates, completedOf, type SeriesWatchState } from '../watching/watch-state.service';
import { AffinityService } from './affinity.service';
import { FeedFeedbackService } from './feed-feedback.service';
import { DEFAULT_RANKING, RankingConfigs } from './ranking-config.service';
import {
  affinitySignal,
  compare,
  freshnessSignal,
  languageSignal,
  meanCompletion,
  percentileRanks,
  qualitySignal,
  score,
  skipPenalty,
  topGenres,
  type Signals,
} from './signals';

const CONTINUATION_MS = 14 * DAY;
const SKIP_MS = 7 * DAY;
const FRESH_EPISODE_MS = 72 * HOUR;
/** BR-908 */
const WARM_AFTER_EPISODES = 5;
const TOP_GENRES = 3;

/** One series of the feed, before anybody asked which of its episodes comes. */
export interface RankedSeriesItem {
  view: SeriesView;
  score: number;
  quality: number;
  isNovel: boolean;
  /** The person finished an episode of it in the last 14 days (BR-901a). */
  isContinuation: boolean;
  /** For the log of BR-911. Null in modes without signals. */
  signals: Signals | null;
}

export interface FeedPlan {
  /** Best first. */
  series: RankedSeriesItem[];
  states: ReadonlyMap<string, SeriesWatchState>;
  weightsVersion: number;
  isPersonalized: boolean;
  /** Diversity and exploration (BR-906, BR-907). The other modes are plain rankings with one episode per series. */
  isVaried: boolean;
  explorationEvery: number;
}

@Injectable()
export class FeedRanking {
  private readonly logger = new Logger(FeedRanking.name);

  constructor(
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
    private readonly viewers: Viewers,
    private readonly configs: RankingConfigs,
    private readonly feedback: FeedFeedbackService,
    private readonly affinity: AffinityService,
    private readonly popularity: PopularityService,
    private readonly engagement: EngagementService,
    private readonly records: WatchRecords,
    private readonly watching: WatchStates,
  ) {}

  /** `visible`: the titles this person may see where they are. */
  async rank(
    mode: FeedMode,
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
    allLanguages: boolean,
  ): Promise<FeedPlan> {
    switch (mode) {
      case 'FOR_YOU':
        return this.forYou(viewer, visible, allLanguages);
      case 'FOLLOWING':
        return this.following(viewer, visible);
      case 'TRENDING':
        return this.trending(viewer, visible, allLanguages);
    }
  }

  /**
   * The feed when ranking does not work: the popularity list of "Trending" (NFR-AVAIL-03). Every part of it that fails as
   * well is left out and logged: then the titles stand in the order of their counters, and what the person hid can come
   * back.
   */
  async fallback(viewer: DiscoveryViewer, visible: readonly SeriesView[]): Promise<FeedPlan> {
    const [excluded, states] = await Promise.all([
      this.feedback
        .excluded(viewer.actor)
        .catch((error: unknown) => this.without('feed-feedback', error, new Set<string>())),
      this.watching
        .of(viewer.actor)
        .catch((error: unknown) => this.without('watch-states', error, new Map<string, SeriesWatchState>())),
    ]);
    const understood = visible.filter((view) => matchesLanguages(view, {}, viewer.contentLanguages));
    const eligible = (understood.length > 0 ? understood : visible).filter(({ id }) => !excluded.has(id));
    const series = await this.popularity
      .sort(eligible)
      .catch((error: unknown) => this.without('popularity', error, orderByCounters(eligible)));
    return {
      series: plain(series),
      states,
      weightsVersion: 0,
      isPersonalized: false,
      isVaried: true,
      explorationEvery: Infinity,
    };
  }

  private async forYou(
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
    allLanguages: boolean,
  ): Promise<FeedPlan> {
    const { actor } = viewer;
    const now = this.clock.now();
    const [config, popularity, excluded, states, affinities, engaged, skips, wantsPersonal] =
      await Promise.all([
        this.configs.active(),
        this.popularity.current(),
        this.feedback.excluded(actor),
        this.watching.of(actor),
        this.affinity.of(actor),
        this.engagement.engagedSeriesIds(actor),
        isFan(actor) ? this.records.fastSkips(actor, addMs(now, -SKIP_MS)) : new Map<string, number>(),
        this.viewers.wantsPersonalFeed(actor),
      ]);
    const eligible = visible.filter(
      (view) => !excluded.has(view.id) && matchesLanguages(view, { allLanguages }, viewer.contentLanguages),
    );
    const completed = [...states.values()].reduce((sum, state) => sum + completedOf(state).size, 0);
    const isCold = actor.kind !== 'user' || completed < WARM_AFTER_EPISODES || !wantsPersonal;
    const weights: RankingWeights = isCold ? config.coldStartWeights : config.weights;
    // Without personal signals the taste of the person decides nothing, not even what counts as new to them.
    const favourites = new Set(wantsPersonal ? topGenres(affinities, TOP_GENRES) : []);

    const signalsOf = this.signals(viewer, eligible, popularity, { affinities, engaged, states, now });
    const series = eligible
      .map((view) => {
        const signals = signalsOf(view);
        return {
          view,
          signals,
          quality: signals.qual,
          isContinuation: signals.cont === 1,
          isNovel:
            !favourites.has(view.genres[0]?.id ?? '') ||
            now.getTime() - freshestOf(view).getTime() <= FRESH_EPISODE_MS,
          score: score(signals, weights, [skipPenalty(skips.get(view.id) ?? 0)]),
        };
      })
      .sort((a, b) => b.score - a.score || compare(a.view.id, b.view.id));
    return {
      series,
      states,
      weightsVersion: config.version,
      isPersonalized: wantsPersonal,
      isVaried: true,
      explorationEvery: config.explorationEvery,
    };
  }

  private signals(
    viewer: DiscoveryViewer,
    eligible: readonly SeriesView[],
    { scores, signals: stats }: Popularity,
    person: {
      affinities: Awaited<ReturnType<AffinityService['of']>>;
      engaged: ReadonlySet<string>;
      states: ReadonlyMap<string, SeriesWatchState>;
      now: Date;
    },
  ): (view: SeriesView) => Signals {
    const platformMean = meanCompletion(Object.values(stats));
    const genreIds = [...new Set(eligible.flatMap(({ genres }) => genres[0]?.id ?? []))];
    const taste = affinitySignal(genreIds, person.affinities);
    // Popularity is compared inside the market of the original language.
    const markets = new Set(eligible.map(({ originalLanguage }) => originalLanguage));
    const popular = new Map(
      [...markets].flatMap((market) => [
        ...percentileRanks(
          new Map(
            eligible
              .filter(({ originalLanguage }) => originalLanguage === market)
              .map(({ id }) => [id, scores[id] ?? 0]),
          ),
        ),
      ]),
    );
    const rewatched = percentileRanks(new Map(eligible.map(({ id }) => [id, stats[id]?.rewatchRate ?? 0])));
    return (view) => ({
      cont: isContinued(view, person.states.get(view.id), person.now) ? 1 : 0,
      aff: taste.get(view.genres[0]?.id ?? '') ?? 0,
      qual: qualitySignal(stats[view.id]?.starts ?? 0, stats[view.id]?.completes ?? 0, platformMean),
      lang: languageSignal(
        viewer.contentLanguages,
        view.audioLanguages.map(({ code }) => code),
        view.subtitleLanguages.map(({ code }) => code),
      ),
      pop: popular.get(view.id)!,
      fresh: freshnessSignal(freshestOf(view), person.now),
      eng: person.engaged.has(view.id) ? 1 : 0,
      rewatch: rewatched.get(view.id)!,
    });
  }

  /** New episodes first. Whoever follows a title wants it in any language. */
  private async following(viewer: DiscoveryViewer, visible: readonly SeriesView[]): Promise<FeedPlan> {
    const { actor } = viewer;
    const [followed, excluded, states] = await Promise.all([
      actor.kind === 'user' ? this.engagement.followedSeriesIds(actor.userId) : [],
      this.feedback.excluded(actor),
      this.watching.of(actor),
    ]);
    const ids = new Set(followed);
    const series = visible
      .filter(({ id }) => ids.has(id) && !excluded.has(id))
      .sort((a, b) => freshestOf(b).getTime() - freshestOf(a).getTime() || compare(a.id, b.id));
    return { ...RANKING_ONLY, series: plain(series), states, isPersonalized: true };
  }

  private async trending(
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
    allLanguages: boolean,
  ): Promise<FeedPlan> {
    const [excluded, states] = await Promise.all([
      this.feedback.excluded(viewer.actor),
      this.watching.of(viewer.actor),
    ]);
    const series = await this.popularity.sort(
      visible.filter(
        (view) => !excluded.has(view.id) && matchesLanguages(view, { allLanguages }, viewer.contentLanguages),
      ),
    );
    return { ...RANKING_ONLY, series: plain(series), states, isPersonalized: false };
  }

  private without<T>(part: string, error: unknown, instead: T): T {
    this.logger.error({ err: error, part }, 'The fallback feed goes on without this part');
    this.metrics.error(error, { part: `feed-fallback-${part}` });
    return instead;
  }
}

const RANKING_ONLY = {
  weightsVersion: DEFAULT_RANKING.version,
  isVaried: false,
  explorationEvery: Infinity,
} as const;

/** An order that is already decided, written as scores. */
const plain = (series: readonly SeriesView[]): RankedSeriesItem[] =>
  series.map((view, place) => ({
    view,
    score: series.length - place,
    quality: 0,
    isNovel: false,
    isContinuation: false,
    signals: null,
  }));

/** BR-901a: an episode finished in the last 14 days, and something left to watch. */
function isContinued(view: SeriesView, state: SeriesWatchState | undefined, now: Date): boolean {
  const done = state?.episodes.filter(({ completed }) => completed) ?? [];
  return (
    done.length > 0 &&
    done.length < view.publishedEpisodeCount &&
    !state?.episodes[0]?.isPutAway &&
    done.some(({ watchedAt }) => now.getTime() - watchedAt.getTime() <= CONTINUATION_MS)
  );
}
