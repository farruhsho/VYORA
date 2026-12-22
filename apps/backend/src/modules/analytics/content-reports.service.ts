import {
  parseSort,
  permissionScope,
  type AdminEpisodeRef,
  type AnalyticsEpisodeReport,
  type AnalyticsFilter,
  type AnalyticsSeriesReport,
  type AnalyticsSeriesRow,
  type ContentType,
  type Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import type { UserActor } from '../../kernel/context/actor';
import { decodeCursor, encodeCursor } from '../../kernel/util/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PROJECT_SCOPE, PortsService, type ProjectScopePort } from '../../kernel/ports/ports';
import {
  ReportFrames,
  filterSql,
  notTest,
  num,
  ratio,
  realAdView,
  unfilterable,
  type Frame,
} from './report-frame';

const CONTENT_READ = ['analytics.content.read'] as const;
/** The drop-off point needs this many valid views to mean something (contract). */
export const DROP_OFF_MIN_VIEWS = 50;

type SortField = 'validViews' | 'starts' | 'watchSeconds' | 'completionRatio' | 'unlocks' | 'coinRevenue';
const ORDER: Record<Exclude<SortField, 'coinRevenue'>, string> = {
  validViews: 'valid_views',
  starts: 'starts',
  watchSeconds: 'watch_seconds',
  completionRatio: 'completion',
  unlocks: 'unlocks',
};

interface PerfRow {
  key: string;
  starts: number;
  valid_views: number;
  free: number;
  rewarded_ad: number;
  coins: number;
  plan: number;
  granted: number;
  suspicious_views: number;
  viewers: number;
  watch_seconds: number;
  completes: number;
  /** Null when a filter of the frame cannot apply to these rows (`unlockSources`). */
  rewarded_unlocks: number | null;
  coin_unlocks: number | null;
  unlockers: number;
  lockers: number;
}

/**
 * Unlock rows that the filters of a frame can apply to. Rewarded unlocks know platform and country but no audio
 * language; coin unlocks know only the title. A source that a filter cannot apply to is left out and its number is null,
 * instead of a number for every platform, country or language next to filtered views.
 */
const unlockSources = (frame: Frame) => ({
  ad: !unfilterable(frame, { platform: 'p', country: 'c', series: 's' }),
  coins: !unfilterable(frame, { series: 's' }),
});

type Performance = Omit<AnalyticsSeriesRow, 'seriesId' | 'contentType' | 'title'>;

/**
 * Content analytics (A05, A30, studio): views by access method, completion, unlocks and the drop-off of an episode
 * (BI-003). Counted from playback sessions and unlock rows; staff previews, test accounts and views opened by a test ad
 * stay out, suspicious sessions count only as `suspiciousViews` (BR-765). `viewers` are people and guests with a valid
 * view, as `unique_viewers` of the dashboard. A creator sees his own titles only.
 *
 * Revenue per title is null here: coin revenue needs the value of the spent coins from the ledger (BR-311) and plan and
 * ad revenue are allocations of the owner's financial reports, which this module does not compute.
 */
@Injectable()
export class ContentReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly frames: ReportFrames,
    private readonly ports: PortsService,
  ) {}

  async listSeries(
    actor: UserActor,
    query: Partial<AnalyticsFilter> & {
      contentType?: ContentType;
      sort?: `${SortField}` | `-${SortField}`;
      cursor?: string;
      limit?: number;
    },
  ): Promise<Page<AnalyticsSeriesRow>> {
    const { field, direction } = parseSort(query.sort ?? '-validViews');
    if (field === 'coinRevenue')
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'query.sort',
          code: 'custom',
          message: 'Revenue per title is not computed in this report yet',
        },
      ]);
    const frame = await this.frames.frame(actor, query);
    const visible = await this.visible(actor);
    const offset = Number(decodeCursor(query.cursor)?.[0] ?? 0);
    const limit = query.limit ?? 20;
    const type = query.contentType
      ? Prisma.sql`s.content_type::text = ${query.contentType}`
      : Prisma.sql`true`;
    const one = query.seriesId ? Prisma.sql`s.id = ${query.seriesId}::uuid` : Prisma.sql`true`;
    const rows = await this.perf(frame, 'series', Prisma.sql`${visible} AND ${type} AND ${one}`, {
      order: Prisma.raw(`${ORDER[field]} ${direction === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, key`),
      limit: limit + 1,
      offset,
    });
    const titles = await this.titles(rows.map((row) => row.key));
    const items = rows.slice(0, limit).map((row) => this.seriesRow(row, titles));
    const last = rows[limit - 1];
    return {
      items,
      nextCursor: rows.length > limit && last ? encodeCursor([offset + limit, last.key]) : null,
    };
  }

  async seriesReport(
    actor: UserActor,
    seriesId: string,
    filter: Partial<AnalyticsFilter>,
  ): Promise<AnalyticsSeriesReport> {
    await this.requireSeries(actor, seriesId);
    const frame = await this.frames.frame(actor, { ...filter, seriesId });
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const only = Prisma.sql`s.id = ${seriesId}::uuid`;
    const [[total], episodes, titles, daily, cuts] = await Promise.all([
      this.perf(frame, 'series', only),
      this.perf(frame, 'episode', only, { order: Prisma.raw('key') }),
      this.titles([seriesId]),
      this.daily(frame, seriesId),
      this.cuts(frame, seriesId),
    ]);
    const refs = await this.episodeRefs(episodes.map((row) => row.key));
    return {
      meta,
      series: this.seriesRow(total ?? emptyRow(seriesId, frame), titles),
      daily,
      episodes: episodes
        .filter((row) => refs.has(row.key))
        .map((row) => ({ episode: refs.get(row.key)!, ...performance(row) }))
        .sort(
          (a, b) =>
            a.episode.seasonNumber - b.episode.seasonNumber ||
            a.episode.episodeNumber - b.episode.episodeNumber,
        ),
      ...cuts,
    };
  }

  async episodeReport(
    actor: UserActor,
    episodeId: string,
    filter: Partial<AnalyticsFilter>,
  ): Promise<AnalyticsEpisodeReport> {
    const refs = await this.episodeRefs([episodeId]);
    const episode = refs.get(episodeId);
    if (!episode) throw notFound('episode');
    await this.requireSeries(actor, episode.seriesId);
    const frame = await this.frames.frame(actor, { ...filter, seriesId: episode.seriesId });
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const only = Prisma.sql`s.id = ${episode.seriesId}::uuid`;
    const [rows, reach] = await Promise.all([
      this.perf(frame, 'episode', Prisma.sql`${only} AND ep.id = ${episodeId}::uuid`),
      this.reach(frame, episodeId),
    ]);
    const row = rows.find((r) => r.key === episodeId) ?? emptyRow(episodeId, frame);
    const valid = num(row.valid_views);
    const dropOff =
      valid > 0 ? reach.map((sessions, step) => ({ atPercent: step * 5, ratio: sessions / valid })) : [];
    return { meta, episode, ...performance(row), dropOff, dropOffPercent: steepestFall(dropOff, valid) };
  }

  // ---- pieces -----------------------------------------------------------------------------------

  /**
   * Condition on `series s`: the titles this person may read. `analytics.content.read:any` reads all; a creator reads
   * the titles he owns and those of production projects he is a member of (the rule of the catalog's ContentScope).
   */
  private async visible(actor: UserActor): Promise<Prisma.Sql> {
    if (CONTENT_READ.some((name) => permissionScope(actor.permissions, name) === 'any'))
      return Prisma.sql`true`;
    const projects =
      (await this.ports.find<ProjectScopePort>(PROJECT_SCOPE)?.memberProjectIds(actor.userId)) ?? [];
    return Prisma.sql`(s.owner_user_id = ${actor.userId}::uuid OR EXISTS (
      SELECT 1 FROM production_projects p WHERE p.series_id = s.id AND p.id = ANY (${projects}::uuid[])))`;
  }

  /** The other titles do not exist for a creator who may read his own only. */
  private async requireSeries(actor: UserActor, seriesId: string): Promise<void> {
    const series = await this.prisma.series.findUnique({
      where: { id: seriesId },
      select: { id: true },
    });
    if (!series) throw notFound('series');
    const visible = await this.visible(actor);
    const [row] = await this.prisma.replica.$queryRaw<{ ok: boolean }[]>`
      SELECT ${visible} AS ok FROM series s WHERE s.id = ${seriesId}::uuid`;
    if (!row?.ok) throw notFound('series');
  }

  /**
   * Views, unlocks and conversion per title or per episode. `where` is a condition on `s` (series) and `ep` (episode).
   * Only keys with a view or an unlock in the period are returned.
   */
  private async perf(
    frame: Frame,
    by: 'series' | 'episode',
    where: Prisma.Sql,
    page: { order?: Prisma.Sql; limit?: number; offset?: number } = {},
  ): Promise<PerfRow[]> {
    const key = Prisma.raw(by === 'series' ? 'ep.series_id' : 'ep.id');
    const order = page.order ?? Prisma.raw('valid_views DESC, key');
    const limit =
      page.limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${page.limit} OFFSET ${page.offset ?? 0}`;
    const ok = unlockSources(frame);
    return this.prisma.replica.$queryRaw<PerfRow[]>`
      WITH wh AS (
        SELECT ${key} AS key, coalesce(w.user_id, w.guest_session_id) AS viewer, w.access_source,
               w.valid_view_at IS NOT NULL AS valid, w.suspicion_reason IS NOT NULL AS suspicious, w.completed,
               w.watched_ms
          FROM watch_history w
          JOIN episodes ep ON ep.id = w.episode_id
          JOIN series s ON s.id = ep.series_id
          LEFT JOIN users u ON u.id = w.user_id
         WHERE w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
           AND w.access_source <> 'STAFF_PREVIEW' AND ${where}
           AND ${notTest(frame, null, 'u.is_test_account')} AND ${realAdView(frame)}
           AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code' })}
      ),
      views AS (
        SELECT key,
               count(*) FILTER (WHERE NOT suspicious)::int AS starts,
               count(*) FILTER (WHERE valid)::int AS valid_views,
               count(*) FILTER (WHERE valid AND access_source IN ('FREE', 'TRAILER'))::int AS free,
               count(*) FILTER (WHERE valid AND access_source = 'AD_UNLOCK')::int AS rewarded_ad,
               count(*) FILTER (WHERE valid AND access_source = 'COIN_UNLOCK')::int AS coins,
               count(*) FILTER (WHERE valid AND access_source = 'PREMIUM')::int AS plan,
               count(*) FILTER (WHERE valid AND access_source NOT IN
                 ('FREE', 'TRAILER', 'AD_UNLOCK', 'COIN_UNLOCK', 'PREMIUM'))::int AS granted,
               count(*) FILTER (WHERE suspicious)::int AS suspicious_views,
               count(DISTINCT viewer) FILTER (WHERE valid)::int AS viewers,
               (coalesce(sum(watched_ms) FILTER (WHERE NOT suspicious), 0) / 1000)::int AS watch_seconds,
               count(*) FILTER (WHERE completed AND NOT suspicious)::int AS completes
          FROM wh GROUP BY key
      ),
      un AS (
        SELECT ${key} AS key, r.user_id AS actor, 'AD' AS kind
          FROM rewarded_unlocks r
          JOIN users u ON u.id = r.user_id
          JOIN episodes ep ON ep.id = coalesce(r.episode_id, r.requested_episode_id)
          JOIN series s ON s.id = ep.series_id
         WHERE r.unlocked_at >= ${frame.startsAt} AND r.unlocked_at < ${frame.endsAt} AND r.status <> 'REVERSED'
           AND ${where} AND ${notTest(frame, 'r.is_test', 'u.is_test_account')} AND ${ok.ad}
           AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code' })}
        UNION ALL
        SELECT ${key}, g.guest_session_id, 'AD'
          FROM guest_ad_unlocks g
          JOIN episodes ep ON ep.id = coalesce(g.episode_id, g.requested_episode_id)
          JOIN series s ON s.id = ep.series_id
         WHERE g.unlocked_at >= ${frame.startsAt} AND g.unlocked_at < ${frame.endsAt} AND g.status = 'UNLOCKED'
           AND ${where} AND ${notTest(frame, 'g.is_test', null)} AND ${ok.ad}
           AND ${filterSql(frame, { platform: 'g.platform', country: 'g.country_code' })}
        UNION ALL
        SELECT ${key}, c.user_id, 'COINS'
          FROM episode_unlocks c
          JOIN users u ON u.id = c.user_id
          JOIN episodes ep ON ep.id = c.episode_id
          JOIN series s ON s.id = ep.series_id
         WHERE c.created_at >= ${frame.startsAt} AND c.created_at < ${frame.endsAt}
           AND c.source = 'COINS' AND c.revoked_at IS NULL
           AND ${where} AND ${notTest(frame, 'c.is_test', 'u.is_test_account')} AND ${ok.coins}
      ),
      unlocked AS (
        SELECT key, count(*) FILTER (WHERE kind = 'AD')::int AS rewarded_unlocks,
               count(*) FILTER (WHERE kind = 'COINS')::int AS coin_unlocks,
               count(DISTINCT actor)::int AS unlockers
          FROM un GROUP BY key
      ),
      locked AS (
        SELECT ${key} AS key, count(DISTINCT coalesce(e.user_id, e.guest_session_id))::int AS lockers
          FROM analytics_events e
          JOIN episodes ep ON ep.id = e.episode_id
          JOIN series s ON s.id = ep.series_id
          LEFT JOIN users u ON u.id = e.user_id
         WHERE e.event_name = 'locked_episode_view'
           AND e.occurred_at >= ${frame.startsAt} AND e.occurred_at < ${frame.endsAt}
           AND ${where} AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
           AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code', language: 'e.language_code' })}
         GROUP BY 1
      ),
      keys AS (SELECT key FROM views UNION SELECT key FROM unlocked),
      result AS (
        SELECT k.key::text AS key,
               coalesce(v.starts, 0) AS starts, coalesce(v.valid_views, 0) AS valid_views,
               coalesce(v.free, 0) AS free, coalesce(v.rewarded_ad, 0) AS rewarded_ad, coalesce(v.coins, 0) AS coins,
               coalesce(v.plan, 0) AS plan, coalesce(v.granted, 0) AS granted,
               coalesce(v.suspicious_views, 0) AS suspicious_views, coalesce(v.viewers, 0) AS viewers,
               coalesce(v.watch_seconds, 0) AS watch_seconds, coalesce(v.completes, 0) AS completes,
               CASE WHEN ${ok.ad} THEN coalesce(n.rewarded_unlocks, 0) END AS rewarded_unlocks,
               CASE WHEN ${ok.coins} THEN coalesce(n.coin_unlocks, 0) END AS coin_unlocks,
               CASE WHEN ${ok.ad} AND ${ok.coins}
                    THEN coalesce(n.rewarded_unlocks, 0) + coalesce(n.coin_unlocks, 0) END AS unlocks,
               coalesce(n.unlockers, 0) AS unlockers, coalesce(l.lockers, 0) AS lockers,
               CASE WHEN coalesce(v.starts, 0) > 0 THEN v.completes::float8 / v.starts END AS completion
          FROM keys k
          LEFT JOIN views v ON v.key = k.key
          LEFT JOIN unlocked n ON n.key = k.key
          LEFT JOIN locked l ON l.key = k.key
      )
      SELECT * FROM result ORDER BY ${order} ${limit}`;
  }

  private seriesRow(
    row: PerfRow,
    titles: Map<string, { title: string; contentType: ContentType }>,
  ): AnalyticsSeriesRow {
    const meta = titles.get(row.key);
    return {
      seriesId: row.key,
      contentType: meta?.contentType ?? 'SERIES',
      title: meta?.title ?? '',
      ...performance(row),
    };
  }

  private async titles(
    ids: readonly string[],
  ): Promise<Map<string, { title: string; contentType: ContentType }>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.replica.$queryRaw<
      { id: string; title: string | null; content_type: ContentType }[]
    >`
      SELECT s.id::text AS id, s.content_type,
             (SELECT t.title FROM series_translations t WHERE t.series_id = s.id
               ORDER BY (t.language_code = s.original_language_code) DESC, t.language_code LIMIT 1) AS title
        FROM series s WHERE s.id = ANY(${[...ids]}::uuid[])`;
    return new Map(rows.map((row) => [row.id, { title: row.title ?? '', contentType: row.content_type }]));
  }

  private async episodeRefs(ids: readonly string[]): Promise<Map<string, AdminEpisodeRef>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.replica.$queryRaw<
      {
        id: string;
        series_id: string;
        series_title: string | null;
        season_number: number;
        episode_number: number;
        title: string | null;
      }[]
    >`
      SELECT ep.id::text AS id, ep.series_id::text AS series_id, ep.season_number, ep.episode_number,
             (SELECT t.title FROM series_translations t WHERE t.series_id = s.id
               ORDER BY (t.language_code = s.original_language_code) DESC, t.language_code LIMIT 1) AS series_title,
             (SELECT t.title FROM episode_translations t WHERE t.episode_id = ep.id
               ORDER BY (t.language_code = ep.original_language_code) DESC, t.language_code LIMIT 1) AS title
        FROM episodes ep JOIN series s ON s.id = ep.series_id
       WHERE ep.id = ANY(${[...ids]}::uuid[])`;
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          seriesId: row.series_id,
          seriesTitle: row.series_title ?? '',
          seasonNumber: row.season_number,
          episodeNumber: row.episode_number,
          title: row.title ?? '',
        },
      ]),
    );
  }

  /** Days of the period with a view or an unlock of the title. Days without any stay out ("no data"). */
  private async daily(frame: Frame, seriesId: string): Promise<AnalyticsSeriesReport['daily']> {
    const ok = unlockSources(frame);
    return this.prisma.replica.$queryRaw<AnalyticsSeriesReport['daily']>`
      WITH v AS (
        SELECT (w.started_at AT TIME ZONE ${frame.zone})::date AS day,
               count(*) FILTER (WHERE w.suspicion_reason IS NULL)::int AS starts,
               (coalesce(sum(w.watched_ms) FILTER (WHERE w.suspicion_reason IS NULL), 0) / 1000)::int AS watch_seconds
          FROM watch_history w LEFT JOIN users u ON u.id = w.user_id
         WHERE w.series_id = ${seriesId}::uuid AND w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
           AND w.access_source <> 'STAFF_PREVIEW' AND ${notTest(frame, null, 'u.is_test_account')} AND ${realAdView(frame)}
           AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code' })}
         GROUP BY 1
      ),
      n AS (
        SELECT day, count(*)::int AS unlocks FROM (
          SELECT (r.unlocked_at AT TIME ZONE ${frame.zone})::date AS day
            FROM rewarded_unlocks r JOIN users u ON u.id = r.user_id
           WHERE r.series_id = ${seriesId}::uuid AND r.unlocked_at >= ${frame.startsAt} AND r.unlocked_at < ${frame.endsAt}
             AND r.status <> 'REVERSED' AND ${notTest(frame, 'r.is_test', 'u.is_test_account')} AND ${ok.ad}
             AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code' })}
          UNION ALL
          SELECT (g.unlocked_at AT TIME ZONE ${frame.zone})::date
            FROM guest_ad_unlocks g
           WHERE g.series_id = ${seriesId}::uuid AND g.unlocked_at >= ${frame.startsAt} AND g.unlocked_at < ${frame.endsAt}
             AND g.status = 'UNLOCKED' AND ${notTest(frame, 'g.is_test', null)} AND ${ok.ad}
             AND ${filterSql(frame, { platform: 'g.platform', country: 'g.country_code' })}
          UNION ALL
          SELECT (c.created_at AT TIME ZONE ${frame.zone})::date
            FROM episode_unlocks c JOIN users u ON u.id = c.user_id
           WHERE c.series_id = ${seriesId}::uuid AND c.created_at >= ${frame.startsAt} AND c.created_at < ${frame.endsAt}
             AND c.source = 'COINS' AND c.revoked_at IS NULL AND ${notTest(frame, 'c.is_test', 'u.is_test_account')}
             AND ${ok.coins}
        ) x GROUP BY day
      )
      SELECT to_char(coalesce(v.day, n.day), 'YYYY-MM-DD') AS date, coalesce(v.starts, 0) AS starts,
             coalesce(v.watch_seconds, 0) AS "watchSeconds",
             CASE WHEN ${ok.ad} AND ${ok.coins} THEN coalesce(n.unlocks, 0) END AS unlocks
        FROM v FULL JOIN n ON n.day = v.day
       ORDER BY 1`;
  }

  /** Valid views by country and platform, and watching by audio language. */
  private async cuts(frame: Frame, seriesId: string) {
    const base = Prisma.sql`
      FROM watch_history w LEFT JOIN users u ON u.id = w.user_id
     WHERE w.series_id = ${seriesId}::uuid AND w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
       AND w.access_source <> 'STAFF_PREVIEW' AND ${notTest(frame, null, 'u.is_test_account')} AND ${realAdView(frame)}
       AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code' })}`;
    const [countries, platforms, languages] = await Promise.all([
      this.prisma.replica.$queryRaw<{ countryCode: string; validViews: number }[]>`
        SELECT w.country_code AS "countryCode", count(*)::int AS "validViews" ${base}
           AND w.valid_view_at IS NOT NULL AND w.country_code IS NOT NULL
         GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.replica.$queryRaw<
        { platform: AnalyticsSeriesReport['platforms'][number]['platform']; validViews: number }[]
      >`
        SELECT w.platform::text AS platform, count(*)::int AS "validViews" ${base}
           AND w.valid_view_at IS NOT NULL AND w.platform IS NOT NULL
         GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.replica.$queryRaw<
        { languageCode: string; starts: number; watchSeconds: number; completes: number }[]
      >`
        SELECT w.audio_language_code AS "languageCode",
               count(*) FILTER (WHERE w.suspicion_reason IS NULL)::int AS starts,
               (coalesce(sum(w.watched_ms) FILTER (WHERE w.suspicion_reason IS NULL), 0) / 1000)::int AS "watchSeconds",
               count(*) FILTER (WHERE w.completed AND w.suspicion_reason IS NULL)::int AS completes ${base}
           AND w.audio_language_code IS NOT NULL
         GROUP BY 1 ORDER BY 2 DESC, 1`,
    ]);
    return {
      countries: countries.map((row) => ({ ...row, countryCode: row.countryCode.trim() })),
      platforms,
      languages: languages.map(({ completes, ...row }) => ({
        ...row,
        completionRatio: ratio(completes, row.starts),
      })),
    };
  }

  /** Valid sessions that reached 0 %, 5 % ... 95 % of the episode. */
  private async reach(frame: Frame, episodeId: string): Promise<number[]> {
    const rows = await this.prisma.replica.$queryRaw<{ step: number; sessions: number }[]>`
      WITH s AS (
        SELECT greatest(coalesce(w.end_position_ms, 0), CASE WHEN w.completed THEN ep.duration_ms ELSE 0 END) AS reach_ms,
               ep.duration_ms
          FROM watch_history w
          JOIN episodes ep ON ep.id = w.episode_id
          LEFT JOIN users u ON u.id = w.user_id
         WHERE w.episode_id = ${episodeId}::uuid AND w.valid_view_at IS NOT NULL
           AND w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
           AND w.access_source <> 'STAFF_PREVIEW' AND ${notTest(frame, null, 'u.is_test_account')} AND ${realAdView(frame)}
           AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code' })}
           AND ep.duration_ms > 0
      )
      SELECT step.n AS step,
             (SELECT count(*) FROM s WHERE s.reach_ms::bigint * 20 >= step.n::bigint * s.duration_ms)::int AS sessions
        FROM generate_series(0, 19) AS step(n)
       ORDER BY 1`;
    return rows.map((row) => row.sessions);
  }
}

const orNull = (value: number | bigint | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value);

const performance = (row: PerfRow): Performance => {
  const starts = num(row.starts);
  const watch = num(row.watch_seconds);
  const rewarded = orNull(row.rewarded_unlocks);
  const coins = orNull(row.coin_unlocks);
  const known = rewarded !== null && coins !== null;
  return {
    starts,
    validViews: num(row.valid_views),
    viewsByAccess: {
      free: num(row.free),
      rewardedAd: num(row.rewarded_ad),
      coins: num(row.coins),
      plan: num(row.plan),
      granted: num(row.granted),
    },
    suspiciousViews: num(row.suspicious_views),
    viewers: num(row.viewers),
    watchSeconds: watch,
    averageWatchSeconds: ratio(watch, starts),
    completionRatio: ratio(num(row.completes), starts),
    unlocks: known ? rewarded + coins : null,
    rewardedUnlocks: rewarded,
    coinUnlocks: coins,
    unlockConversion: known ? ratio(num(row.unlockers), num(row.lockers)) : null,
    revenue: null,
  };
};

const emptyRow = (key: string, frame: Frame): PerfRow => ({
  key,
  starts: 0,
  valid_views: 0,
  free: 0,
  rewarded_ad: 0,
  coins: 0,
  plan: 0,
  granted: 0,
  suspicious_views: 0,
  viewers: 0,
  watch_seconds: 0,
  completes: 0,
  rewarded_unlocks: unlockSources(frame).ad ? 0 : null,
  coin_unlocks: unlockSources(frame).coins ? 0 : null,
  unlockers: 0,
  lockers: 0,
});

/** Start of the step with the steepest fall after the first one. */
export function steepestFall(
  dropOff: { atPercent: number; ratio: number }[],
  validViews: number,
): number | null {
  if (validViews < DROP_OFF_MIN_VIEWS || dropOff.length < 3) return null;
  let best: number | null = null;
  let fall = 0;
  for (let i = 2; i < dropOff.length; i++) {
    const delta = dropOff[i - 1]!.ratio - dropOff[i]!.ratio;
    if (delta > fall) {
      fall = delta;
      best = dropOff[i]!.atPercent;
    }
  }
  return best;
}
