import {
  type AccessDecision,
  type EpisodeAccessState,
  type FeedItem,
  type FeedPage,
  type FeedQuery,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { actorKey } from '../../../kernel/context/actor';
import { MetricsService } from '../../../kernel/metrics/metrics.service';
import { accessStateOf } from '../../access/access-rules';
import type { EpisodeView, SeriesView } from '../../catalog/catalog.types';
import { EngagementService } from '../../engagement/engagement.service';
import { Cards, episodeRef } from '../cards.service';
import { CatalogIndex } from '../catalog-index.service';
import { LockStates } from '../lock-states.service';
import { PopularityService } from '../popularity/popularity.service';
import { Viewers, type DiscoveryViewer } from '../viewers.service';
import { completedOf, resumeOf } from '../watching/watch-state.service';
import { ShownEpisodes, decodeFeedCursor, encodeFeedCursor, markOf, type FeedCursor } from './feed-cursor';
import { FeedRanking, type FeedPlan, type RankedSeriesItem } from './feed-ranking.service';
import { arrange, unitOf, type FeedTail, type PlacedItem, type RankedItem } from './rerank';
import { UNAFFORDABLE_PENALTY } from './signals';

/** Enough series for a page after the diversity rules. */
const POOL = 60;
/** BR-907 draws from this many titles. */
const EXPLORABLE = 50;
const CHUNK = 20;
/** A small catalog fills the page with the next episodes of the same series, so many per series. */
const DEPTH = 20;
const MAX_CANDIDATES = 300;
/** BR-911 */
const LOGGED_SHARE = 0.01;

interface Candidate extends RankedItem {
  ranked: RankedSeriesItem;
  episode: EpisodeView;
  next: EpisodeView | null;
  access: EpisodeAccessState;
  positionMs: number;
}
/** A candidate that does not know its lock state yet. */
type Draft = Omit<Candidate, 'access' | 'isLocked'>;

/** Pages of the vertical feed (BR-900 to BR-912). */
@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(
    private readonly crypto: CryptoService,
    private readonly metrics: MetricsService,
    private readonly viewers: Viewers,
    private readonly index: CatalogIndex,
    private readonly ranking: FeedRanking,
    private readonly locks: LockStates,
    private readonly engagement: EngagementService,
    private readonly cards: Cards,
    private readonly popularity: PopularityService,
  ) {}

  async page(query: FeedQuery): Promise<FeedPage> {
    const cursor = query.cursor === undefined ? null : decodeFeedCursor(query.cursor, query.mode);
    const viewer = await this.viewers.current(query.locale);
    const visible = await this.viewers.visible(viewer);
    const plan = await this.plan(query, viewer, visible);
    const feedSessionId = cursor?.feedSessionId ?? this.crypto.newId();
    const shown = cursor?.episodes ?? ShownEpisodes.none(feedSessionId);
    const { items, hasMore } = arrange(await this.candidates(plan, viewer, shown), {
      tail: tailOf(cursor, visible),
      limit: query.limit,
      explorationEvery: plan.explorationEvery,
      isVaried: plan.isVaried,
      seed: `${actorKey(viewer.actor)}:${feedSessionId}`,
    });
    this.logSample(items, feedSessionId, plan.weightsVersion);
    return {
      items: await this.present(items, viewer),
      nextCursor: hasMore ? nextCursor(cursor, query, shown, feedSessionId, items) : null,
      mode: query.mode,
      feedSessionId,
      weightsVersion: plan.weightsVersion,
      isPersonalized: plan.isPersonalized,
    };
  }

  private async plan(
    { mode, allLanguages }: FeedQuery,
    viewer: DiscoveryViewer,
    visible: readonly SeriesView[],
  ): Promise<FeedPlan> {
    try {
      return await this.ranking.rank(mode, viewer, visible, allLanguages);
    } catch (error) {
      this.logger.error({ err: error, mode }, 'Ranking failed, the feed shows popular titles');
      this.metrics.error(error, { part: 'feed-ranking' });
      return this.ranking.fallback(viewer, visible);
    }
  }

  /**
   * One episode per series in the order of the plan, until the pool is full. When the catalog is too small for that, the
   * following episodes of the same series come behind all first ones.
   */
  private async candidates(
    plan: FeedPlan,
    viewer: DiscoveryViewer,
    shown: ShownEpisodes,
  ): Promise<Candidate[]> {
    const series = await this.collect(plan, plan.series, POOL, viewer.locale, shown);
    const firsts = firstOf(series, shown);
    const isSmall = plan.isVaried && firsts.length < POOL;
    const drafts = isSmall
      ? evenly(series, MAX_CANDIDATES)
      : [...firsts, ...firstOf(await this.explorable(plan, series, viewer.locale, shown), shown)];
    const decisions = await this.locks.decide(
      viewer,
      drafts.map(({ episode }) => episode.id),
    );
    const canPay = await this.locks.affordable(viewer, [...decisions.values()]);
    const closed = new Set<string>();
    return drafts.flatMap((draft) => {
      const decision = decisions.get(draft.episode.id);
      if (!decision || decision.status === 'DENY' || closed.has(draft.seriesId)) return [];
      const candidate = withLock(draft, decision, canPay);
      // Behind a lock there is nothing to show before it is open.
      if (candidate.isLocked) closed.add(draft.seriesId);
      return isShown(draft, shown) ? [] : [candidate];
    });
  }

  /** Reads episodes in the given order until `wanted` series have a first episode that was not shown yet. */
  private async collect(
    plan: FeedPlan,
    order: readonly RankedSeriesItem[],
    wanted: number,
    locale: string,
    shown: ShownEpisodes,
  ): Promise<Draft[][]> {
    const found: Draft[][] = [];
    for (let start = 0; start < order.length && firstOf(found, shown).length < wanted; start += CHUNK) {
      const part = order.slice(start, start + CHUNK);
      const episodes = await this.index.episodesOfMany(
        part.map(({ view }) => view.id),
        locale,
      );
      found.push(...part.map((ranked) => draftsOf(ranked, episodes.get(ranked.view.id) ?? [], plan)));
    }
    return found.filter((drafts) => drafts.length > 0);
  }

  /** The best titles outside the taste of the person, which can stand far down in the order (BR-907). */
  private explorable(
    plan: FeedPlan,
    known: readonly Draft[][],
    locale: string,
    shown: ShownEpisodes,
  ): Promise<Draft[][]> {
    const have = new Set(known.map(([first]) => first!.seriesId));
    const order = plan.series
      .filter(({ view, isNovel }) => isNovel && !have.has(view.id))
      .sort((a, b) => b.quality - a.quality)
      .slice(0, EXPLORABLE);
    return this.collect(plan, order, EXPLORABLE, locale, shown);
  }

  private async present(
    items: readonly PlacedItem<Candidate>[],
    viewer: DiscoveryViewer,
  ): Promise<FeedItem[]> {
    const episodeIds = items.map(({ item }) => item.episode.id);
    const seriesIds = [...new Set(items.map(({ item }) => item.seriesId))];
    const [likes, liked, states, toCard, topRankOf] = await Promise.all([
      this.engagement.likesOfEpisodes(episodeIds),
      this.engagement.likedEpisodeIds(viewer.actor, episodeIds),
      this.engagement.stateOf(viewer.actor, seriesIds),
      this.cards.mapper(),
      this.popularity.topRanker(viewer.locale),
    ]);
    return items.map(({ item, position }) => {
      const { view } = item.ranked;
      const isContinue = position === 1 && item.isContinuation && !item.isLocked;
      const { isFavorite, isFollowing } = states.get(view.id)!;
      return {
        kind: item.isLocked ? 'LOCKED' : isContinue ? 'CONTINUE' : 'VIDEO',
        series: toCard(view),
        episode: { ...episodeRef(item.episode), isTrailer: false },
        caption: view.tagline ?? view.synopsis,
        access: item.access,
        resumePositionMs: isContinue || item.positionMs > 0 ? item.positionMs : null,
        nextEpisodeNumber: item.next?.number ?? null,
        likeCount: likes.get(item.episode.id)!,
        isLiked: liked.has(item.episode.id),
        isFavorite,
        isFollowing,
        freeEpisodeCount: view.freeEpisodeCount,
        topRank: topRankOf(view),
      };
    });
  }

  /** Why an item was placed where it was, for one of a hundred items. Without the person (BR-911). */
  private logSample(
    items: readonly PlacedItem<Candidate>[],
    feedSessionId: string,
    weightsVersion: number,
  ): void {
    for (const { item, position, isExploration } of items) {
      const { signals } = item.ranked;
      if (!signals || unitOf(`log:${feedSessionId}:${position}`) >= LOGGED_SHARE) continue;
      this.logger.log(
        { feedSessionId, position, episodeId: item.episode.id, isExploration, weightsVersion, signals },
        'Ranked feed item',
      );
    }
  }
}

const firstOf = (series: readonly Draft[][], shown: ShownEpisodes): Draft[] =>
  series.flatMap(([first]) => (first && !isShown(first, shown) ? [first] : []));

/** Every series gets the same share of the places. */
const evenly = (series: readonly Draft[][], places: number): Draft[] =>
  series.flatMap((drafts) => drafts.slice(0, Math.max(1, Math.floor(places / series.length))));

/** The episode where this person goes on, and what follows it. Nothing when they have seen it all. */
function draftsOf(ranked: RankedSeriesItem, episodes: readonly EpisodeView[], plan: FeedPlan): Draft[] {
  const { view } = ranked;
  const state = plan.states.get(view.id);
  const found = resumeOf(state, episodes);
  if (!found || found.isFinished) return [];
  const completed = completedOf(state);
  const place = episodes.findIndex(({ id }) => id === found.resume.episodeId);
  const left = episodes.slice(place).filter(({ id }, index) => index === 0 || !completed.has(id));
  return left.slice(0, plan.isVaried ? DEPTH : 1).map((episode, depth) => ({
    seriesId: view.id,
    genreId: view.genres[0]?.id ?? null,
    sequence: episode.number!,
    // Scores are below 1 in "For you": every further episode stands behind all episodes before it.
    score: ranked.score - depth * plan.series.length,
    quality: ranked.quality,
    isNovel: ranked.isNovel && depth === 0,
    isContinuation: ranked.isContinuation && depth === 0,
    ranked,
    episode,
    next: episodes[episodes.indexOf(episode) + 1] ?? null,
    positionMs: depth === 0 ? found.resume.positionMs : 0,
  }));
}

function withLock(
  draft: Draft,
  decision: AccessDecision,
  canPay: (price: number | null) => boolean,
): Candidate {
  const access = accessStateOf(decision);
  const isLocked = !access.canWatch;
  const factor = isLocked && draft.score > 0 && !canPay(access.price) ? UNAFFORDABLE_PENALTY : 1;
  return { ...draft, access, isLocked, score: draft.score * factor };
}

const isShown = ({ episode }: Draft, shown: ShownEpisodes): boolean => shown.has(episode.id);

function tailOf(cursor: FeedCursor | null, visible: readonly SeriesView[]): FeedTail {
  if (!cursor) return { shown: 0, recent: [], lastLocked: 0 };
  const byMark = new Map(visible.map((view) => [markOf(view.id), view]));
  return {
    shown: cursor.shown,
    lastLocked: cursor.lastLocked,
    recent: cursor.recentSeries.map((mark) => {
      const view = byMark.get(mark);
      // A title that went offline between two pages still took its place.
      return { seriesId: view?.id ?? mark, genreId: view?.genres[0]?.id ?? null };
    }),
  };
}

function nextCursor(
  before: FeedCursor | null,
  { mode }: FeedQuery,
  shown: ShownEpisodes,
  feedSessionId: string,
  items: readonly PlacedItem<Candidate>[],
): string {
  const lastLocked = items.findLast(({ item }) => item.isLocked)?.position ?? before?.lastLocked ?? 0;
  return encodeFeedCursor({
    mode,
    feedSessionId,
    shown: (before?.shown ?? 0) + items.length,
    lastLocked,
    recentSeries: [...(before?.recentSeries ?? []), ...items.map(({ item }) => markOf(item.seriesId))],
    episodes: shown.with(items.map(({ item }) => item.episode.id)),
  });
}
