import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import type { Actor } from '../../../kernel/context/actor';
import type { DomainEvents } from '../../../kernel/events/domain-events';
import { OnDomainEvent } from '../../../kernel/events/outbox.service';
import { DAY, addMs } from '../../../kernel/util/time';
import { isFan, ownerOf } from '../../engagement/engagement.service';
import type { Fan } from '../../engagement/engagement.types';
import { CatalogIndex } from '../catalog-index.service';
import { WatchRecords } from '../watching/watch-records';
import type { GenreAffinity } from './signals';

const WINDOW_MS = 30 * DAY;
/** BR-910: one "not interested" answer. */
const STEP = 0.05;
const LOWEST = -1;

/** What a person likes to watch: seconds per primary genre in the last 30 days, and what they refused (BR-903, BR-910). */
@Injectable()
export class AffinityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly index: CatalogIndex,
    private readonly records: WatchRecords,
  ) {}

  async of(actor: Actor): Promise<GenreAffinity[]> {
    if (!isFan(actor)) return [];
    const rows = await this.prisma.userGenreAffinity.findMany({
      where: ownerOf(actor),
      orderBy: { genreId: 'asc' },
    });
    return rows.map((row) => ({
      genreId: row.genreId,
      watchSeconds: row.watchSeconds30d,
      adjustment: row.adjustment.toNumber(),
    }));
  }

  @OnDomainEvent('episode.completed', { id: 'discovery.affinity' })
  async onCompleted({ userId, guestSessionId }: DomainEvents['episode.completed']): Promise<void> {
    const fan = fanOf(userId, guestSessionId);
    if (fan) await this.refresh(fan);
  }

  @OnDomainEvent('guest.merged', { id: 'discovery.affinity-merge' })
  onMerged({ userId }: DomainEvents['guest.merged']): Promise<void> {
    return this.refresh({ kind: 'user', userId });
  }

  /** Counts the window again. Genres that are no longer watched go to zero. */
  async refresh(fan: Fan): Promise<void> {
    const since = addMs(this.clock.now(), -WINDOW_MS);
    const watched = await this.records.watchSeconds(fan, since);
    const series = await this.index.seriesByIds([...watched.keys()], 'en-US');
    const seconds = new Map<string, number>();
    for (const [seriesId, value] of watched) {
      const genreId = series.get(seriesId)?.genres[0]?.id;
      if (genreId) seconds.set(genreId, (seconds.get(genreId) ?? 0) + value);
    }
    const owner = ownerOf(fan);
    const now = this.clock.now();
    await this.prisma.inTransaction(async (tx) => {
      await lockPerson(tx, owner);
      await tx.userGenreAffinity.updateMany({
        where: { ...owner, genreId: { notIn: [...seconds.keys()] } },
        data: { watchSeconds30d: 0, updatedAt: now },
      });
      for (const [genreId, watchSeconds30d] of seconds) {
        await this.upsert(tx, owner, genreId, { watchSeconds30d, updatedAt: now });
      }
    });
  }

  /** People who stopped watching keep old seconds until somebody counts again. Called every hour. */
  async refreshStale(limit: number): Promise<number> {
    const rows = await this.prisma.userGenreAffinity.findMany({
      where: { watchSeconds30d: { gt: 0 }, updatedAt: { lt: addMs(this.clock.now(), -DAY) } },
      distinct: ['userId', 'guestSessionId'],
      orderBy: { updatedAt: 'asc' },
      select: { userId: true, guestSessionId: true },
      take: limit,
    });
    for (const { userId, guestSessionId } of rows) {
      const fan = fanOf(userId, guestSessionId);
      if (fan) await this.refresh(fan);
    }
    return rows.length;
  }

  /** The person is not interested in a title of this genre, or took that back (BR-910). */
  lower(tx: Tx, owner: Owner, genreId: string): Promise<void> {
    return this.adjust(tx, owner, genreId, -STEP);
  }
  raise(tx: Tx, owner: Owner, genreId: string): Promise<void> {
    return this.adjust(tx, owner, genreId, STEP);
  }

  /** What a guest refused counts for the account too. The watch time is counted again after the merge. */
  async merge(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
    const rows = await tx.userGenreAffinity.findMany({ where: { guestSessionId } });
    for (const { genreId, adjustment } of rows) {
      await this.adjust(tx, { userId }, genreId, adjustment.toNumber());
    }
    await tx.userGenreAffinity.deleteMany({ where: { guestSessionId } });
  }

  private async adjust(tx: Tx, owner: Owner, genreId: string, change: number): Promise<void> {
    if (change === 0) return;
    const row = await tx.userGenreAffinity.findFirst({ where: { ...owner, genreId } });
    const value = Math.min(0, Math.max(LOWEST, (row?.adjustment.toNumber() ?? 0) + change));
    await this.upsert(tx, owner, genreId, { adjustment: new Prisma.Decimal(value.toFixed(3)) });
  }

  private async upsert(
    tx: Tx,
    owner: Owner,
    genreId: string,
    data: { watchSeconds30d?: number; adjustment?: Prisma.Decimal; updatedAt?: Date },
  ): Promise<void> {
    const { count } = await tx.userGenreAffinity.updateMany({ where: { ...owner, genreId }, data });
    if (count === 0) await tx.userGenreAffinity.create({ data: { ...owner, genreId, ...data } });
  }
}

export type Owner = ReturnType<typeof ownerOf>;

const fanOf = (userId: string | null, guestSessionId: string | null): Fan | null =>
  userId !== null
    ? { kind: 'user', userId }
    : guestSessionId !== null
      ? { kind: 'guest', guestSessionId }
      : null;

/** Feedback, event handlers and the hourly job write the same rows. One at a time per person. */
export async function lockPerson(tx: Tx, owner: Owner): Promise<void> {
  const key = `discovery:${'userId' in owner ? owner.userId : owner.guestSessionId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
