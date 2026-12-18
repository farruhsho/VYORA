import type {
  CoinBucket,
  CoinOperationType,
  CoinSource,
  CoinTxnType,
  LedgerEntry,
  LedgerFilter,
  LedgerPage,
  LedgerQuery,
  UnlockSeriesPage,
  UnlockedEpisode,
  UnlockedEpisodePage,
  Wallet,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import { decodeCursor, decodeDateCursor, toPage } from '../../kernel/util/pagination';
import { iso, isoOrNull } from '../../kernel/util/time';
import { CatalogReadService } from '../catalog/catalog-read.service';
import type { EpisodeView, SeriesView } from '../catalog/catalog.types';
import { WalletStore } from './wallet.store';
import { REWARDED_UNLOCK_LIST, type RewardedUnlockCover, type RewardedUnlockListPort } from './wallet.types';

/** Tabs of the history (V12). Corrections of a purchase stand beside it, the refund of a removed episode beside the spend. */
const TABS: Record<LedgerFilter, readonly CoinTxnType[]> = {
  PURCHASED: [
    'PURCHASE_CREDIT',
    'REFUND_CLAWBACK',
    'CHARGEBACK_CLAWBACK',
    'REFUND_REVERSAL_CREDIT',
    'DEBT_REPAYMENT',
  ],
  EARNED: ['BONUS_CREDIT', 'TEST_CREDIT'],
  SPENT: ['SPEND_UNLOCK', 'CONTENT_REMOVAL_REFUND'],
  EXPIRED: ['EXPIRY', 'FORFEIT'],
};
const ALL_TYPES: readonly CoinTxnType[] = [...Object.values(TABS).flat(), 'REVERSAL'];
const EMPTY: Wallet = {
  status: 'ACTIVE',
  balance: 0,
  purchased: 0,
  bonus: 0,
  test: 0,
  debt: 0,
  nextExpiry: null,
};

interface LedgerRow {
  id: string;
  operationId: string;
  operationType: CoinOperationType;
  type: CoinTxnType;
  source: CoinSource;
  amount: number;
  balanceAfter: number;
  isTest: boolean;
  purchased: number;
  bonus: number;
  test: number;
  expiresAt: Date | null;
  episodeRef: string | null;
  paymentId: string | null;
  createdAt: Date;
  /** Last ledger sequence of the row; 0 for an operation that only changed the debt. */
  ord: bigint;
}

interface UnlockRow {
  episodeId: string;
  source: UnlockedEpisode['source'];
  coinsSpent: number;
  unlockedAt: Date;
  accessUntil: Date | null;
}

/** What a person sees of their coins and unlocks: balance, history and the unlocked titles (WAL-001, WAL-002, V19). */
@Injectable()
export class WalletReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly ports: PortsService,
    private readonly titles: CatalogReadService,
    private readonly store: WalletStore,
  ) {}

  async wallet(userId: string, now: Date): Promise<Wallet> {
    const wallet = await this.store.find(this.prisma, userId);
    if (!wallet) return EMPTY;
    const [buckets, [next]] = await Promise.all([
      this.prisma.$queryRaw<{ bucket: CoinBucket; coins: number }[]>`
        SELECT bucket::text AS bucket, sum(remaining)::int AS coins FROM coin_lots
         WHERE wallet_id = ${wallet.id}::uuid AND remaining > 0 AND (expires_at IS NULL OR expires_at > ${now})
         GROUP BY bucket`,
      this.prisma.$queryRaw<{ expiresAt: Date; coins: number }[]>`
        SELECT expires_at AS "expiresAt", sum(remaining)::int AS coins FROM coin_lots
         WHERE wallet_id = ${wallet.id}::uuid AND bucket = 'BONUS' AND remaining > 0 AND expires_at > ${now}
         GROUP BY expires_at ORDER BY expires_at LIMIT 1`,
    ]);
    const of = (bucket: CoinBucket) => buckets.find((row) => row.bucket === bucket)?.coins ?? 0;
    const [purchased, bonus, test] = [of('PURCHASED'), of('BONUS'), of('TEST')];
    return {
      status: wallet.status,
      balance: purchased + bonus + test,
      purchased,
      bonus,
      test,
      debt: wallet.coinDebt,
      nextExpiry: next ? { coins: next.coins, expiresAt: iso(next.expiresAt) } : null,
    };
  }

  /**
   * One visible row per operation and ledger type, newest first (BR-312). An operation that only changed the debt, such
   * as a refund of coins that were already spent, is listed too, so the person sees where a debt came from (BR-710).
   */
  async ledger(
    userId: string,
    { type: tab, cursor, limit, locale = 'en-US' }: LedgerQuery & { locale?: string },
  ): Promise<LedgerPage> {
    const types = tab ? TABS[tab] : ALL_TYPES;
    const from = ledgerCursor(cursor);
    const after = from
      ? Prisma.sql`WHERE ("createdAt", ord, id) < (${from.at}, ${from.ord}::bigint, ${from.id}::uuid)`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<LedgerRow[]>`
      SELECT * FROM (
        SELECT (array_agg(t.id ORDER BY t.seq))[1] AS id, t.operation_id AS "operationId",
               o.operation_type::text AS "operationType", t.type::text AS type,
               (array_agg(t.source::text ORDER BY t.seq))[1] AS source, sum(t.amount)::int AS amount,
               (array_agg(t.balance_after ORDER BY t.seq DESC))[1] AS "balanceAfter",
               bool_and(t.bucket = 'TEST') AS "isTest",
               coalesce(sum(t.amount) FILTER (WHERE t.bucket = 'PURCHASED'), 0)::int AS purchased,
               coalesce(sum(t.amount) FILTER (WHERE t.bucket = 'BONUS'), 0)::int AS bonus,
               coalesce(sum(t.amount) FILTER (WHERE t.bucket = 'TEST'), 0)::int AS test,
               min(l.expires_at) FILTER (WHERE t.amount > 0 AND l.created_by_operation_id = t.operation_id) AS "expiresAt",
               (array_agg(t.source_ref) FILTER (WHERE t.source_ref LIKE 'episode:%'))[1] AS "episodeRef",
               (array_agg(t.payment_id) FILTER (WHERE t.payment_id IS NOT NULL))[1] AS "paymentId",
               min(t.created_at) AS "createdAt", max(t.seq) AS ord
          FROM coin_transactions t
          JOIN coin_operations o ON o.id = t.operation_id
          JOIN coin_lots l ON l.id = t.lot_id
         WHERE t.user_id = ${userId}::uuid AND t.type::text = ANY (${[...types]}::text[])
         GROUP BY t.operation_id, o.operation_type, t.type
        UNION ALL
        SELECT o.id, o.id, o.operation_type::text, x.type,
               CASE o.operation_type WHEN 'CHARGEBACK_CLAWBACK' THEN 'CHARGEBACK' ELSE 'REFUND' END, 0,
               coalesce((SELECT p.balance_after FROM coin_transactions p
                          WHERE p.wallet_id = o.wallet_id AND p.created_at <= o.created_at ORDER BY p.seq DESC LIMIT 1), 0),
               false, 0, 0, 0, NULL, NULL, (o.response ->> 'paymentId')::uuid, o.created_at, 0
          FROM coin_operations o
          CROSS JOIN LATERAL (SELECT CASE o.operation_type WHEN 'REFUND_REVERSAL' THEN 'REFUND_REVERSAL_CREDIT'
                                                           ELSE o.operation_type::text END AS type) x
         WHERE o.user_id = ${userId}::uuid
           AND o.operation_type IN ('REFUND_CLAWBACK', 'CHARGEBACK_CLAWBACK', 'REFUND_REVERSAL')
           AND x.type = ANY (${[...types]}::text[])
           AND EXISTS (SELECT 1 FROM wallet_debt_ledger d WHERE d.operation_id = o.id)
           AND NOT EXISTS (SELECT 1 FROM coin_transactions t WHERE t.operation_id = o.id)) AS entries
      ${after}
      ORDER BY "createdAt" DESC, ord DESC, id DESC LIMIT ${limit + 1}`;
    const page = toPage(
      rows,
      limit,
      (row) => [`${iso(row.createdAt)}|${row.ord}`, row.id],
      (row) => row,
    );
    const operationIds = [...new Set(page.items.map(({ operationId }) => operationId))];
    const episodeIds = [
      ...new Set(
        page.items.flatMap(({ episodeRef }) => (episodeRef ? [episodeRef.slice('episode:'.length)] : [])),
      ),
    ];
    const [debts, episodes] = await Promise.all([
      this.debtChanges(operationIds),
      this.episodes(episodeIds, locale),
    ]);
    return {
      nextCursor: page.nextCursor,
      items: page.items.map((row): LedgerEntry => {
        const episodeId = row.episodeRef?.slice('episode:'.length) ?? null;
        const parts = (['PURCHASED', 'BONUS', 'TEST'] as const)
          .map((bucket) => ({ bucket, amount: row[BUCKET_FIELD[bucket]] }))
          .filter(({ amount }) => amount !== 0);
        return {
          id: row.id,
          operationId: row.operationId,
          operationType: row.operationType,
          type: row.type,
          source: row.source,
          amount: row.amount,
          balanceAfter: row.balanceAfter,
          currency: row.isTest ? 'VYT' : 'VYC',
          parts,
          debtChange: debts.get(`${row.operationId}:${row.type}`) ?? 0,
          expiresAt: isoOrNull(row.expiresAt),
          episode: episodeId ? (episodes.get(episodeId) ?? null) : null,
          paymentId: row.paymentId,
          createdAt: iso(row.createdAt),
        };
      }),
    };
  }

  /** Series with unlocked episodes, last unlocked first. Titles that are offline now are left out (V19). */
  async unlockedSeries(
    userId: string,
    { cursor, limit, locale }: { cursor?: string; limit: number; locale: string },
  ): Promise<UnlockSeriesPage> {
    const covers = await this.covers(userId);
    const from = decodeDateCursor(cursor);
    const after = from
      ? Prisma.sql`WHERE ("lastUnlockedAt", "seriesId") < (${from.at}, ${from.id}::uuid)`
      : Prisma.empty;
    // `episode_unlocks` belongs to `access`, which has no list of unlocks yet (changeRequests of W2-1).
    const rows = await this.prisma.$queryRaw<
      { seriesId: string; episodeCount: number; lastUnlockedAt: Date }[]
    >`
      SELECT * FROM (
        SELECT series_id AS "seriesId", count(DISTINCT episode_id)::int AS "episodeCount", max(at) AS "lastUnlockedAt"
          FROM (SELECT series_id, episode_id, created_at AS at FROM episode_unlocks
                 WHERE user_id = ${userId}::uuid AND revoked_at IS NULL
                UNION ALL
                SELECT * FROM unnest(${covers.map(({ seriesId }) => seriesId)}::uuid[],
                                     ${covers.map(({ episodeId }) => episodeId)}::uuid[],
                                     ${covers.map(({ unlockedAt }) => iso(unlockedAt))}::timestamptz[])) AS u
         GROUP BY series_id) AS s
      ${after}
      ORDER BY "lastUnlockedAt" DESC, "seriesId" DESC LIMIT ${limit + 1}`;
    const page = toPage(
      rows,
      limit,
      (row) => [iso(row.lastUnlockedAt), row.seriesId],
      (row) => row,
    );
    const series = await this.titles.seriesByIds(
      page.items.map(({ seriesId }) => seriesId),
      locale,
    );
    return {
      nextCursor: page.nextCursor,
      items: page.items.flatMap(({ seriesId, episodeCount, lastUnlockedAt }) => {
        const title = series.get(seriesId);
        return title ? [{ series: seriesRef(title), episodeCount, lastUnlockedAt: iso(lastUnlockedAt) }] : [];
      }),
    };
  }

  /** Unlocked episodes of one series and how each was opened. A permanent unlock wins over a rewarded one. */
  async unlockedEpisodes(
    userId: string,
    seriesId: string,
    { cursor, limit, locale }: { cursor?: string; limit: number; locale: string },
  ): Promise<UnlockedEpisodePage> {
    const covers = (await this.covers(userId)).filter((cover) => cover.seriesId === seriesId);
    const from = decodeDateCursor(cursor);
    const after = from
      ? Prisma.sql`WHERE ("unlockedAt", "episodeId") < (${from.at}, ${from.id}::uuid)`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<UnlockRow[]>`
      SELECT * FROM (
        SELECT DISTINCT ON (episode_id) episode_id AS "episodeId", source, coins_spent AS "coinsSpent",
               at AS "unlockedAt", until AS "accessUntil"
          FROM (SELECT episode_id, source::text AS source, coins_spent, created_at AS at, NULL::timestamptz AS until,
                       0 AS rank
                  FROM episode_unlocks
                 WHERE user_id = ${userId}::uuid AND series_id = ${seriesId}::uuid AND revoked_at IS NULL
                UNION ALL
                SELECT episode_id, 'REWARDED_AD', 0, at, until, 1
                  FROM unnest(${covers.map(({ episodeId }) => episodeId)}::uuid[],
                              ${covers.map(({ unlockedAt }) => iso(unlockedAt))}::timestamptz[],
                              ${covers.map(({ accessUntil }) => isoOrNull(accessUntil))}::timestamptz[]) AS c(episode_id, at, until)
               ) AS u
         ORDER BY episode_id, rank, until DESC NULLS FIRST) AS e
      ${after}
      ORDER BY "unlockedAt" DESC, "episodeId" DESC LIMIT ${limit + 1}`;
    const page = toPage(
      rows,
      limit,
      (row) => [iso(row.unlockedAt), row.episodeId],
      (row) => row,
    );
    const episodes = await this.titles.episodesByIds(
      page.items.map(({ episodeId }) => episodeId),
      locale,
    );
    return {
      nextCursor: page.nextCursor,
      items: page.items.flatMap((row): UnlockedEpisode[] => {
        const ref = episodeRefOf(episodes.get(row.episodeId));
        if (!ref) return [];
        return [
          {
            episode: ref,
            source: row.source,
            coinsSpent: row.coinsSpent,
            unlockedAt: iso(row.unlockedAt),
            accessUntil: isoOrNull(row.accessUntil),
          },
        ];
      }),
    };
  }

  /** Live rewarded unlocks from `ads`; nothing while that module is not there. Ended ones are not listed. */
  private async covers(userId: string): Promise<RewardedUnlockCover[]> {
    const port = this.ports.find<RewardedUnlockListPort>(REWARDED_UNLOCK_LIST);
    if (!port) return [];
    const now = this.clock.now();
    return (await port.liveCovers(userId, now)).filter(
      ({ accessUntil }) => accessUntil === null || accessUntil > now,
    );
  }

  /** Change of the debt by operation and the visible row that carries it: repayments, new debt, cancelled debt. */
  private async debtChanges(operationIds: readonly string[]): Promise<Map<string, number>> {
    if (operationIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ operationId: string; type: CoinTxnType; change: number }[]>`
      SELECT d.operation_id AS "operationId",
             CASE d.type WHEN 'DEBT_REPAID' THEN 'DEBT_REPAYMENT'
                         WHEN 'DEBT_CANCELLED' THEN 'REFUND_REVERSAL_CREDIT'
                         ELSE o.operation_type::text END AS type,
             sum(CASE d.type WHEN 'DEBT_CREATED' THEN d.amount ELSE -d.amount END)::int AS change
        FROM wallet_debt_ledger d JOIN coin_operations o ON o.id = d.operation_id
       WHERE d.operation_id = ANY (${[...operationIds]}::uuid[])
       GROUP BY 1, 2`;
    return new Map(rows.map(({ operationId, type, change }) => [`${operationId}:${type}`, change]));
  }

  private async episodes(
    ids: readonly string[],
    locale: string,
  ): Promise<Map<string, LedgerEntry['episode']>> {
    if (ids.length === 0) return new Map();
    const episodes = await this.titles.episodesByIds(ids, locale);
    const series = await this.titles.seriesByIds(
      [...new Set([...episodes.values()].map(({ seriesId }) => seriesId))],
      locale,
    );
    const found = new Map<string, LedgerEntry['episode']>();
    for (const episode of episodes.values()) {
      const title = series.get(episode.seriesId);
      if (title && episode.number !== null)
        found.set(episode.id, { series: seriesRef(title), episodeId: episode.id, number: episode.number });
    }
    return found;
  }
}

const BUCKET_FIELD = { PURCHASED: 'purchased', BONUS: 'bonus', TEST: 'test' } as const;

/** `[createdAt|seq, id]`: rows of one moment are ordered by their place in the ledger. */
function ledgerCursor(cursor: string | undefined): { at: Date; ord: string; id: string } | null {
  const value = decodeCursor(cursor);
  if (!value) return null;
  const [at, ord] = String(value[0]).split('|');
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime()) || !/^\d{1,19}$/.test(ord ?? '')) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid' },
    ]);
  }
  return { at: date, ord: ord!, id: value[1] };
}

const seriesRef = ({ id, contentType, slug, title, poster, isAiGenerated }: SeriesView) => ({
  id,
  contentType,
  slug,
  title,
  poster,
  isAiGenerated,
});

const episodeRefOf = (view: EpisodeView | undefined) =>
  view && view.number !== null
    ? {
        id: view.id,
        number: view.number,
        title: view.title,
        durationMs: view.durationMs,
        thumbnail: view.thumbnail,
      }
    : null;
