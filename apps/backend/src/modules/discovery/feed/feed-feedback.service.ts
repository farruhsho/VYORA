import type { FeedFeedbackKind, FeedFeedbackRequest, FeedHiddenSeriesPage } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { notFound } from '../../../common/errors/app-error';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import type { Actor } from '../../../kernel/context/actor';
import { decodeDateCursor, keysetWhere, toPage } from '../../../kernel/util/pagination';
import { DAY, addMs, iso } from '../../../kernel/util/time';
import { isFan, ownerOf } from '../../engagement/engagement.service';
import type { Fan } from '../../engagement/engagement.types';
import { Cards } from '../cards.service';
import { CatalogIndex } from '../catalog-index.service';
import { AffinityService, lockPerson } from './affinity.service';

/** BR-910, BR-912. Hiding has no end. */
const LASTS_MS: Record<FeedFeedbackKind, number | null> = {
  NOT_INTERESTED: 90 * DAY,
  HIDE_SERIES: null,
  DISMISS_LOCKED: DAY,
};

@Injectable()
export class FeedFeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly index: CatalogIndex,
    private readonly cards: Cards,
    private readonly affinity: AffinityService,
  ) {}

  /** A repeated answer starts its time again and lowers the genre only once. */
  async send(fan: Fan, { seriesId, kind }: FeedFeedbackRequest): Promise<void> {
    const series = (await this.index.seriesByIds([seriesId], 'en-US')).get(seriesId);
    if (!series) throw notFound('series');
    const owner = ownerOf(fan);
    const now = this.clock.now();
    const lasts = LASTS_MS[kind];
    const expiresAt = lasts === null ? null : addMs(now, lasts);
    await this.prisma.inTransaction(async (tx) => {
      await lockPerson(tx, owner);
      const { count } = await tx.feedFeedback.updateMany({
        where: { ...owner, seriesId, kind, ...active(now) },
        data: { expiresAt },
      });
      if (count > 0) return;
      await tx.feedFeedback.create({ data: { ...owner, seriesId, kind, expiresAt, createdAt: now } });
      const genre = series.genres[0];
      if (kind === 'NOT_INTERESTED' && genre) await this.affinity.lower(tx, owner, genre.id);
    });
  }

  async takeBack(fan: Fan, seriesId: string, kind: FeedFeedbackKind): Promise<void> {
    const series = (await this.index.seriesByIds([seriesId], 'en-US')).get(seriesId);
    const owner = ownerOf(fan);
    const now = this.clock.now();
    await this.prisma.inTransaction(async (tx) => {
      await lockPerson(tx, owner);
      const { count } = await tx.feedFeedback.updateMany({
        where: { ...owner, seriesId, kind, ...active(now) },
        data: { removedAt: now },
      });
      const genre = series?.genres[0];
      if (count > 0 && kind === 'NOT_INTERESTED' && genre) await this.affinity.raise(tx, owner, genre.id);
    });
  }

  /** Answers of a guest move into the account, except for titles the account has answered itself. */
  async merge(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
    const now = this.clock.now();
    await lockPerson(tx, { userId });
    const own = await tx.feedFeedback.findMany({ where: { userId, ...active(now) } });
    const known = new Set(own.map(({ seriesId, kind }) => `${kind}:${seriesId}`));
    const rows = await tx.feedFeedback.findMany({ where: { guestSessionId, ...active(now) } });
    await tx.feedFeedback.updateMany({
      where: {
        id: { in: rows.filter((row) => !known.has(`${row.kind}:${row.seriesId}`)).map(({ id }) => id) },
      },
      data: { guestSessionId: null, userId },
    });
    await tx.feedFeedback.deleteMany({ where: { guestSessionId } });
    await this.affinity.merge(tx, guestSessionId, userId);
  }

  /** Series the feed must not show to this person now. */
  async excluded(actor: Actor): Promise<Set<string>> {
    if (!isFan(actor)) return new Set();
    const rows = await this.prisma.feedFeedback.findMany({
      where: { ...ownerOf(actor), ...active(this.clock.now()) },
      select: { seriesId: true },
    });
    return new Set(rows.map(({ seriesId }) => seriesId));
  }

  async isHidden(actor: Actor, seriesId: string): Promise<boolean> {
    if (!isFan(actor)) return false;
    const where = { ...ownerOf(actor), seriesId, kind: 'HIDE_SERIES', ...active(this.clock.now()) } as const;
    return (await this.prisma.feedFeedback.count({ where })) > 0;
  }

  async listHidden(
    fan: Fan,
    query: { cursor?: string | undefined; limit: number },
    locale: string,
  ): Promise<FeedHiddenSeriesPage> {
    const rows = await this.prisma.feedFeedback.findMany({
      where: {
        ...ownerOf(fan),
        kind: 'HIDE_SERIES',
        AND: [active(this.clock.now()), keysetWhere('createdAt', decodeDateCursor(query.cursor), 'desc')],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const series = await this.index.seriesByIds(
      rows.map(({ seriesId }) => seriesId),
      locale,
    );
    const toCard = await this.cards.mapper();
    const page = toPage(
      rows,
      query.limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => {
        const view = series.get(row.seriesId);
        return view ? [{ series: toCard(view), hiddenAt: iso(row.createdAt) }] : [];
      },
    );
    return { ...page, items: page.items.flat() };
  }
}

const active = (now: Date): Prisma.FeedFeedbackWhereInput => ({
  removedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});
