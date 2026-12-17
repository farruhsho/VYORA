import {
  parseSort,
  type FavoritePage,
  type FavoriteListQuery,
  type FavoriteState,
  type FollowPage,
  type FollowState,
  type LikeState,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor, GuestActor, UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { PortsService } from '../../kernel/ports/ports';
import { decodeCursor, decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { CatalogService } from '../catalog/catalog.service';
import {
  SERIES_SHELF,
  type EngagementCounts,
  type Fan,
  type SeriesEngagement,
  type SeriesShelfPort,
  type ShelfEntry,
} from './engagement.types';

/** Lists sorted by title or by the last visit need every row first. Nobody saves more than this by hand. */
const MAX_SORTED_IN_MEMORY = 1_000;

/** Likes, favorites and follows. Every change can be repeated without another effect (SOC-001, SOC-002). */
@Injectable()
export class EngagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly catalog: CatalogService,
    private readonly titles: CatalogReadService,
    private readonly ports: PortsService,
  ) {}

  // ---- likes ----

  async like(fan: Fan, episodeId: string): Promise<LikeState> {
    const facts = (await this.catalog.episodeFacts([episodeId])).get(episodeId);
    if (facts?.status !== 'PUBLISHED' || facts.seriesStatus !== 'PUBLISHED' || facts.isDeleted) {
      throw notFound('episode');
    }
    await this.prisma.like.createMany({
      data: [{ ...ownerOf(fan), ...this.stamp(), episodeId, seriesId: facts.seriesId }],
      skipDuplicates: true,
    });
    return this.likeState(episodeId, true);
  }

  /** Works for an episode that went offline in the meantime: nobody has to keep a like. */
  async unlike(fan: Fan, episodeId: string): Promise<LikeState> {
    await this.prisma.like.deleteMany({ where: { ...ownerOf(fan), episodeId } });
    return this.likeState(episodeId, false);
  }

  private async likeState(episodeId: string, isLiked: boolean): Promise<LikeState> {
    return { isLiked, likeCount: await this.prisma.like.count({ where: { episodeId } }) };
  }

  // ---- favorites ----

  async addFavorite(fan: Fan, seriesId: string): Promise<FavoriteState> {
    await this.requirePublished(seriesId);
    await this.prisma.favorite.createMany({
      data: [{ ...ownerOf(fan), ...this.stamp(), seriesId }],
      skipDuplicates: true,
    });
    return this.favoriteState(seriesId, true);
  }

  async removeFavorite(fan: Fan, seriesId: string): Promise<FavoriteState> {
    await this.prisma.favorite.deleteMany({ where: { ...ownerOf(fan), seriesId } });
    return this.favoriteState(seriesId, false);
  }

  private async favoriteState(seriesId: string, isFavorite: boolean): Promise<FavoriteState> {
    return { isFavorite, favoriteCount: await this.prisma.favorite.count({ where: { seriesId } }) };
  }

  async listFavorites(fan: Fan, query: FavoriteListQuery): Promise<FavoritePage> {
    const { field, direction } = parseSort(query.sort);
    if (field !== 'addedAt') return this.listFavoritesBy(fan, query, field, direction);
    const rows = await this.prisma.favorite.findMany({
      where: {
        ...ownerOf(fan),
        ...keysetWhere('createdAt', decodeDateCursor(query.cursor), direction),
      },
      orderBy: [{ createdAt: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const entries = await this.shelf().entries(
      rows.map(({ seriesId }) => seriesId),
      query.locale,
    );
    const page = toPage(
      rows,
      query.limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => favoriteItem(entries.get(row.seriesId), row.createdAt),
    );
    return { ...page, items: page.items.flat() };
  }

  /** Title and last visit are known only to other modules, so these two orders are made here. */
  private async listFavoritesBy(
    fan: Fan,
    query: FavoriteListQuery,
    field: 'watchedAt' | 'title',
    direction: 'asc' | 'desc',
  ): Promise<FavoritePage> {
    const rows = await this.prisma.favorite.findMany({
      where: ownerOf(fan),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_SORTED_IN_MEMORY,
    });
    const entries = await this.shelf().entries(
      rows.map(({ seriesId }) => seriesId),
      query.locale,
    );
    const sign = direction === 'asc' ? 1 : -1;
    const sorted = rows
      .flatMap((row) => {
        const entry = entries.get(row.seriesId);
        return entry ? [{ row, entry }] : [];
      })
      .sort((a, b) => {
        // What was never watched goes to the end of both directions.
        const order =
          field === 'title'
            ? sign * a.entry.series.title.localeCompare(b.entry.series.title, query.locale)
            : Number(a.entry.lastWatchedAt === null) - Number(b.entry.lastWatchedAt === null) ||
              sign * ((a.entry.lastWatchedAt?.getTime() ?? 0) - (b.entry.lastWatchedAt?.getTime() ?? 0));
        return order || (a.row.id < b.row.id ? -1 : 1);
      });
    // The cursor names the last row and its place: when that row was removed in between, the list goes on at the place.
    const last = decodeCursor(query.cursor);
    const found = last ? sorted.findIndex(({ row }) => row.id === last[1]) : -1;
    const start = !last ? 0 : found >= 0 ? found + 1 : Number(last[0]);
    const page = toPage(
      sorted
        .slice(start, start + query.limit + 1)
        .map((item, offset) => ({ ...item, index: start + offset })),
      query.limit,
      ({ row, index }) => [index, row.id],
      ({ row, entry }) => favoriteItem(entry, row.createdAt),
    );
    return { ...page, items: page.items.flat() };
  }

  // ---- follows ----

  async follow(user: UserActor, seriesId: string, notifyNewEpisodes: boolean): Promise<FollowState> {
    await this.requirePublished(seriesId);
    const { userId } = user;
    await this.prisma.follow.upsert({
      where: { userId_seriesId: { userId, seriesId } },
      create: { ...this.stamp(), userId, seriesId, notifyNewEpisodes },
      update: { notifyNewEpisodes },
    });
    return { isFollowing: true, notifyNewEpisodes };
  }

  async unfollow(user: UserActor, seriesId: string): Promise<void> {
    await this.prisma.follow.deleteMany({ where: { userId: user.userId, seriesId } });
  }

  async listFollows(
    user: UserActor,
    query: { locale?: string | undefined; cursor?: string | undefined; limit: number },
  ): Promise<FollowPage> {
    const rows = await this.prisma.follow.findMany({
      where: { userId: user.userId, ...keysetWhere('createdAt', decodeDateCursor(query.cursor), 'desc') },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const entries = await this.shelf().entries(
      rows.map(({ seriesId }) => seriesId),
      query.locale,
    );
    const page = toPage(
      rows,
      query.limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => {
        const series = entries.get(row.seriesId)?.series;
        return series
          ? [{ series, notifyNewEpisodes: row.notifyNewEpisodes, followedAt: iso(row.createdAt) }]
          : [];
      },
    );
    return { ...page, items: page.items.flat() };
  }

  // ---- for discovery and notifications ----

  async followedSeriesIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.follow.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { seriesId: true },
    });
    return rows.map(({ seriesId }) => seriesId);
  }

  /** Counted from the rows. Every id that was asked for is in the answer. */
  async countsOf(seriesIds: readonly string[]): Promise<Map<string, EngagementCounts>> {
    const where = { seriesId: { in: [...seriesIds] } };
    const [likes, favorites, follows] = await Promise.all([
      this.prisma.like.groupBy({ by: ['seriesId'], where, _count: { _all: true } }),
      this.prisma.favorite.groupBy({ by: ['seriesId'], where, _count: { _all: true } }),
      this.prisma.follow.groupBy({ by: ['seriesId'], where, _count: { _all: true } }),
    ]);
    const counts = new Map(seriesIds.map((id) => [id, { likes: 0, favorites: 0, follows: 0 }]));
    for (const { seriesId, _count } of likes) counts.get(seriesId)!.likes = _count._all;
    for (const { seriesId, _count } of favorites) counts.get(seriesId)!.favorites = _count._all;
    for (const { seriesId, _count } of follows) counts.get(seriesId)!.follows = _count._all;
    return counts;
  }

  /** Likes per episode of these series, grouped by series. Episodes without a like are missing. */
  async episodeLikesOf(seriesIds: readonly string[]): Promise<Map<string, Record<string, number>>> {
    const rows = await this.prisma.like.groupBy({
      by: ['seriesId', 'episodeId'],
      where: { seriesId: { in: [...seriesIds] } },
      _count: { _all: true },
    });
    const found = new Map<string, Record<string, number>>();
    for (const { seriesId, episodeId, _count } of rows) {
      found.set(seriesId, { ...found.get(seriesId), [episodeId]: _count._all });
    }
    return found;
  }

  async likesOfEpisodes(episodeIds: readonly string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.like.groupBy({
      by: ['episodeId'],
      where: { episodeId: { in: [...episodeIds] } },
      _count: { _all: true },
    });
    const counts = new Map(rows.map(({ episodeId, _count }) => [episodeId, _count._all]));
    return new Map(episodeIds.map((id) => [id, counts.get(id) ?? 0]));
  }

  async likedEpisodeIds(actor: Actor, episodeIds: readonly string[]): Promise<Set<string>> {
    if (!isFan(actor)) return new Set();
    const rows = await this.prisma.like.findMany({
      where: { ...ownerOf(actor), episodeId: { in: [...episodeIds] } },
      select: { episodeId: true },
    });
    return new Set(rows.map(({ episodeId }) => episodeId));
  }

  /** Series with a like, a favorite or a follow of this person: the signal `eng` of BR-903. */
  async engagedSeriesIds(actor: Actor): Promise<Set<string>> {
    if (!isFan(actor)) return new Set();
    const where = ownerOf(actor);
    const [likes, favorites, follows] = await Promise.all([
      this.prisma.like.findMany({ where, distinct: ['seriesId'], select: { seriesId: true } }),
      this.prisma.favorite.findMany({ where, select: { seriesId: true } }),
      actor.kind === 'user' ? this.followedSeriesIds(actor.userId) : [],
    ]);
    return new Set([...likes.map(idOf), ...favorites.map(idOf), ...follows]);
  }

  async stateOf(actor: Actor, seriesIds: readonly string[]): Promise<Map<string, SeriesEngagement>> {
    const among = { seriesId: { in: [...seriesIds] } };
    const [favorites, follows] = await Promise.all([
      isFan(actor)
        ? this.prisma.favorite.findMany({
            where: { ...ownerOf(actor), ...among },
            select: { seriesId: true },
          })
        : [],
      actor.kind === 'user' ? this.prisma.follow.findMany({ where: { userId: actor.userId, ...among } }) : [],
    ]);
    const saved = new Set(favorites.map(idOf));
    const alerts = new Map(follows.map((row) => [row.seriesId, row.notifyNewEpisodes]));
    return new Map(
      seriesIds.map((id) => [
        id,
        {
          isFavorite: saved.has(id),
          isFollowing: alerts.has(id),
          notifyNewEpisodes: alerts.get(id) ?? false,
        },
      ]),
    );
  }

  private async requirePublished(seriesId: string): Promise<void> {
    if (!(await this.titles.seriesByIds([seriesId], 'en-US')).has(seriesId)) throw notFound('series');
  }

  private shelf(): SeriesShelfPort {
    return this.ports.require<SeriesShelfPort>(SERIES_SHELF);
  }

  private stamp(): { id: string; createdAt: Date } {
    return { id: this.crypto.newId(), createdAt: this.clock.now() };
  }
}

export const isFan = (actor: Actor): actor is GuestActor | UserActor =>
  actor.kind === 'user' || actor.kind === 'guest';

/** For routes where the guards let only guests and accounts through. */
export function requireFan(actor: Actor): GuestActor | UserActor {
  if (!isFan(actor)) throw new AppError('UNAUTHORIZED');
  return actor;
}

/** Column that names the owner of a row. Exactly one of the two is set (CHECK in the database). */
export const ownerOf = (fan: Fan): { userId: string } | { guestSessionId: string } =>
  fan.kind === 'user' ? { userId: fan.userId } : { guestSessionId: fan.guestSessionId };

const idOf = ({ seriesId }: { seriesId: string }): string => seriesId;

const favoriteItem = (entry: ShelfEntry | undefined, addedAt: Date): FavoritePage['items'] =>
  entry
    ? [
        {
          series: entry.series,
          addedAt: iso(addedAt),
          completedEpisodes: entry.completedEpisodes,
          resume: entry.resume,
        },
      ]
    : [];
