import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Clock } from '../../kernel/clock/clock';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs, dateInZone } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';

/** Days that every run computes again: progress of a session keeps arriving after the day it started on. */
export const RECOMPUTED_DAYS = 3;
/** How far a run reaches back when the statistics are empty or were not computed for a while: what the ranking reads. */
export const BACKFILL_DAYS = 30;

/** Sums of the daily rows of one title (BR-903 signals, BI). Viewers are summed per day, not counted once. */
export interface SeriesStats {
  starts: number;
  completes: number;
  /** Episodes 1 to 3: the `qual` signal. */
  firstEpisodesStarts: number;
  firstEpisodesCompletes: number;
  distinctViewers: number;
  rewatchViewers: number;
  watchSeconds: number;
  unlocks: number;
  /** Titles added to "My list" on these days and still there (favourites of test accounts left out). */
  saves: number;
  /** The newest row among the summed ones. */
  computedAt: Date;
}

export interface SeriesStatsWindow {
  /** Default: now. */
  at?: Date;
  /** 1: the window ends yesterday instead of today. */
  endingDaysAgo?: number;
}

interface SumRow {
  series_id: string;
  starts: number;
  completes: number;
  first_episodes_starts: number;
  first_episodes_completes: number;
  distinct_viewers: number;
  rewatch_viewers: number;
  watch_seconds: number;
  unlocks: number;
  saves: number;
  computed_at: Date;
}

/** The days a run computed, in the time zone of the platform. */
export interface RollupResult {
  from: string;
  to: string;
  seriesRows: number;
  episodeRows: number;
}

/**
 * Daily statistics per title and per episode from `watch_history` and the unlock rows (S-7, `analytics.rollup`). Rows of
 * test accounts and staff previews are left out. Suspicious sessions count only as `suspicious_views` and `plays`, never
 * in a signal of the ranking (BR-765). Days are days of `platform.time_zone`.
 */
@Injectable()
export class SeriesStatsStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
  ) {}

  async rollup(): Promise<RollupResult> {
    const now = this.clock.now();
    const zone = await this.settings.get('platform.time_zone');
    const today = dateInZone(now, zone);
    return this.prisma.inTransaction(
      async (tx) => {
        // Two runs at once would both insert the same new rows.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('analytics.rollup', 0))`;
        const from = await this.firstDay(tx, today);
        const window = { zone, from, to: today, now };
        const seriesRows = await this.writeSeries(tx, window);
        const episodeRows = await this.writeEpisodes(tx, window);
        return { from, to: today, seriesRows, episodeRows };
      },
      { timeoutMs: 10 * 60_000 },
    );
  }

  /** Sums over the `days` days that end today, or `endingDaysAgo` days earlier. Titles without rows are missing. */
  async seriesStats(
    seriesIds: readonly string[],
    days: number,
    { at, endingDaysAgo = 0 }: SeriesStatsWindow = {},
  ): Promise<Map<string, SeriesStats>> {
    if (seriesIds.length === 0 || days < 1) return new Map();
    const zone = await this.settings.get('platform.time_zone');
    const last = shiftDay(dateInZone(at ?? this.clock.now(), zone), -endingDaysAgo);
    const first = shiftDay(last, -(days - 1));
    const rows = await this.prisma.replica.$queryRaw<SumRow[]>`
      SELECT series_id,
             sum(starts)::int AS starts,
             sum(completes)::int AS completes,
             sum(first_episodes_starts)::int AS first_episodes_starts,
             sum(first_episodes_completes)::int AS first_episodes_completes,
             sum(distinct_viewers)::int AS distinct_viewers,
             sum(rewatch_viewers)::int AS rewatch_viewers,
             sum(watch_seconds)::float8 AS watch_seconds,
             sum(unlocks)::int AS unlocks,
             sum(saves)::int AS saves,
             max(computed_at) AS computed_at
        FROM series_stats_daily
       WHERE series_id = ANY(${[...seriesIds]}::uuid[])
         AND date BETWEEN ${first}::date AND ${last}::date
       GROUP BY series_id`;
    return new Map(
      rows.map((row) => [
        row.series_id,
        {
          starts: row.starts,
          completes: row.completes,
          firstEpisodesStarts: row.first_episodes_starts,
          firstEpisodesCompletes: row.first_episodes_completes,
          distinctViewers: row.distinct_viewers,
          rewatchViewers: row.rewatch_viewers,
          watchSeconds: row.watch_seconds,
          unlocks: row.unlocks,
          saves: row.saves,
          computedAt: row.computed_at,
        },
      ]),
    );
  }

  /** The last days, and every day since the newest row when the job did not run for a while, at most 30 days back. */
  private async firstDay(tx: Tx, today: string): Promise<string> {
    const [row] = await tx.$queryRaw<{ day: string | null }[]>`
      SELECT to_char(max(date), 'YYYY-MM-DD') AS day FROM series_stats_daily WHERE date <= ${today}::date`;
    const earliest = shiftDay(today, -(BACKFILL_DAYS - 1));
    const recent = shiftDay(today, -(RECOMPUTED_DAYS - 1));
    if (!row?.day) return earliest;
    const since = row.day < recent ? row.day : recent;
    return since < earliest ? earliest : since;
  }

  /**
   * One statement: the rows of the days are written again, and rows of these days that nothing produces any more (an
   * erased account, a session that became suspicious) are removed.
   */
  private async writeSeries(tx: Tx, { zone, from, to, now }: Window): Promise<number> {
    const [row] = await tx.$queryRaw<{ written: number }[]>`
      WITH bounds AS (
        SELECT (${from}::date)::timestamp AT TIME ZONE ${zone} AS starts_at,
               (${to}::date + 1)::timestamp AT TIME ZONE ${zone} AS ends_at
      ),
      sessions AS (
        SELECT wh.episode_id, e.series_id, e.sequence_index, e.duration_ms, wh.user_id, wh.guest_session_id,
               coalesce(wh.user_id, wh.guest_session_id) AS viewer,
               (wh.started_at AT TIME ZONE ${zone})::date AS day,
               wh.started_at, wh.watched_ms, wh.completed
          FROM watch_history wh
          JOIN episodes e ON e.id = wh.episode_id
          LEFT JOIN users u ON u.id = wh.user_id
          CROSS JOIN bounds b
         WHERE wh.started_at >= b.starts_at AND wh.started_at < b.ends_at
           AND wh.access_source <> 'STAFF_PREVIEW'
           AND wh.suspicion_reason IS NULL
           AND e.kind = 'EPISODE'
           AND u.is_test_account IS NOT TRUE
      ),
      watched AS (
        SELECT s.series_id, s.day,
               count(DISTINCT (s.viewer, s.episode_id))::int AS starts,
               count(DISTINCT (s.viewer, s.episode_id)) FILTER (WHERE s.completed)::int AS completes,
               count(DISTINCT (s.viewer, s.episode_id)) FILTER (WHERE s.sequence_index <= 3)::int AS first_starts,
               count(DISTINCT (s.viewer, s.episode_id))
                 FILTER (WHERE s.sequence_index <= 3 AND s.completed)::int AS first_completes,
               count(DISTINCT s.viewer)::int AS viewers,
               -- BR-903 rewatch: half of an episode or more, which the same viewer had already watched that far before.
               count(DISTINCT s.viewer) FILTER (
                 WHERE s.duration_ms > 0 AND s.watched_ms::bigint * 2 >= s.duration_ms AND EXISTS (
                   SELECT 1 FROM watch_history p
                    WHERE p.episode_id = s.episode_id
                      AND (p.user_id = s.user_id OR p.guest_session_id = s.guest_session_id)
                      AND p.started_at < s.started_at
                      AND p.suspicion_reason IS NULL
                      AND p.access_source <> 'STAFF_PREVIEW'
                      AND p.watched_ms::bigint * 2 >= s.duration_ms))::int AS rewatchers,
               (coalesce(sum(s.watched_ms), 0) / 1000)::bigint AS watch_seconds
          FROM sessions s
         GROUP BY s.series_id, s.day
      ),
      unlocked AS (
        SELECT e.series_id, u.day, count(*)::int AS unlocks
          FROM (${unlockFacts(zone)}) u
          JOIN episodes e ON e.id = u.episode_id
         GROUP BY e.series_id, u.day
      ),
      -- "My list" (favourites) added that day. Removing a favourite deletes its row, so a day counts the saves that
      -- are still there when it is computed again.
      saved AS (
        SELECT f.series_id, (f.created_at AT TIME ZONE ${zone})::date AS day, count(*)::int AS saves
          FROM favorites f
          LEFT JOIN users u ON u.id = f.user_id
          CROSS JOIN bounds b
         WHERE f.created_at >= b.starts_at AND f.created_at < b.ends_at
           AND u.is_test_account IS NOT TRUE
         GROUP BY f.series_id, day
      ),
      fresh AS (
        SELECT coalesce(w.series_id, n.series_id, v.series_id) AS series_id,
               coalesce(w.day, n.day, v.day) AS day,
               coalesce(w.starts, 0) AS starts, coalesce(w.completes, 0) AS completes,
               coalesce(w.first_starts, 0) AS first_starts, coalesce(w.first_completes, 0) AS first_completes,
               coalesce(w.viewers, 0) AS viewers, coalesce(w.rewatchers, 0) AS rewatchers,
               coalesce(w.watch_seconds, 0) AS watch_seconds, coalesce(n.unlocks, 0) AS unlocks,
               coalesce(v.saves, 0) AS saves
          FROM watched w
          FULL JOIN unlocked n ON n.series_id = w.series_id AND n.day = w.day
          FULL JOIN saved v ON v.series_id = coalesce(w.series_id, n.series_id) AND v.day = coalesce(w.day, n.day)
      ),
      written AS (
        INSERT INTO series_stats_daily AS t (id, series_id, date, starts, completes, first_episodes_starts,
                                             first_episodes_completes, distinct_viewers, rewatch_viewers,
                                             watch_seconds, unlocks, saves, computed_at)
        SELECT gen_random_uuid(), series_id, day, starts, completes, first_starts, first_completes, viewers,
               rewatchers, watch_seconds, unlocks, saves, ${now}
          FROM fresh
        ON CONFLICT (series_id, date) DO UPDATE SET
          starts = excluded.starts, completes = excluded.completes,
          first_episodes_starts = excluded.first_episodes_starts,
          first_episodes_completes = excluded.first_episodes_completes,
          distinct_viewers = excluded.distinct_viewers, rewatch_viewers = excluded.rewatch_viewers,
          watch_seconds = excluded.watch_seconds, unlocks = excluded.unlocks, saves = excluded.saves,
          computed_at = excluded.computed_at
        RETURNING t.series_id, t.date
      ),
      removed AS (
        DELETE FROM series_stats_daily t
         WHERE t.date BETWEEN ${from}::date AND ${to}::date
           AND NOT EXISTS (SELECT 1 FROM written w WHERE w.series_id = t.series_id AND w.date = t.date)
        RETURNING 1
      )
      SELECT (SELECT count(*) FROM written)::int AS written, (SELECT count(*) FROM removed)::int AS removed`;
    return row!.written;
  }

  private async writeEpisodes(tx: Tx, { zone, from, to, now }: Window): Promise<number> {
    const [row] = await tx.$queryRaw<{ written: number }[]>`
      WITH bounds AS (
        SELECT (${from}::date)::timestamp AT TIME ZONE ${zone} AS starts_at,
               (${to}::date + 1)::timestamp AT TIME ZONE ${zone} AS ends_at
      ),
      sessions AS (
        SELECT wh.episode_id, e.series_id, e.duration_ms, wh.access_source, wh.completed, wh.watched_ms,
               coalesce(wh.user_id, wh.guest_session_id) AS viewer,
               (wh.started_at AT TIME ZONE ${zone})::date AS day,
               wh.valid_view_at IS NOT NULL AS is_valid,
               wh.suspicion_reason IS NOT NULL AS is_suspicious,
               -- Where the session got to: the last reported position, or the end when it was completed.
               greatest(coalesce(wh.end_position_ms, 0), CASE WHEN wh.completed THEN e.duration_ms ELSE 0 END) AS reach_ms
          FROM watch_history wh
          JOIN episodes e ON e.id = wh.episode_id
          LEFT JOIN users u ON u.id = wh.user_id
          CROSS JOIN bounds b
         WHERE wh.started_at >= b.starts_at AND wh.started_at < b.ends_at
           AND wh.access_source <> 'STAFF_PREVIEW'
           AND u.is_test_account IS NOT TRUE
      ),
      watched AS (
        SELECT s.episode_id, s.series_id, s.day,
               count(*)::int AS plays,
               count(*) FILTER (WHERE s.is_valid)::int AS valid_views,
               count(*) FILTER (WHERE s.is_suspicious)::int AS suspicious_views,
               count(DISTINCT s.viewer) FILTER (WHERE NOT s.is_suspicious)::int AS viewers,
               count(DISTINCT s.viewer) FILTER (WHERE s.completed AND NOT s.is_suspicious)::int AS completes,
               (coalesce(sum(s.watched_ms) FILTER (WHERE NOT s.is_suspicious), 0) / 1000)::bigint AS watch_seconds,
               count(*) FILTER (WHERE s.is_valid AND s.access_source IN ('FREE', 'TRAILER'))::int AS free_views,
               count(*) FILTER (WHERE s.is_valid AND s.access_source = 'AD_UNLOCK')::int AS ad_views,
               count(*) FILTER (WHERE s.is_valid AND s.access_source = 'COIN_UNLOCK')::int AS coin_views,
               count(*) FILTER (WHERE s.is_valid AND s.access_source = 'PREMIUM')::int AS plan_views,
               -- Everything else that opened the episode without money: grants, promotions, granted unlocks.
               count(*) FILTER (WHERE s.is_valid AND s.access_source NOT IN
                 ('FREE', 'TRAILER', 'AD_UNLOCK', 'COIN_UNLOCK', 'PREMIUM'))::int AS grant_views
          FROM sessions s
         GROUP BY s.episode_id, s.series_id, s.day
      ),
      reached AS (
        SELECT k.episode_id, k.day, array_agg(k.sessions ORDER BY k.step) AS buckets
          FROM (SELECT d.episode_id, d.day, step.n AS step,
                       count(*) FILTER (
                         WHERE s.reach_ms::bigint * 20 >= step.n::bigint * s.duration_ms)::int AS sessions
                  FROM (SELECT DISTINCT episode_id, day FROM sessions WHERE is_valid AND duration_ms > 0) d
                  CROSS JOIN generate_series(0, 19) AS step(n)
                  JOIN sessions s ON s.episode_id = d.episode_id AND s.day = d.day AND s.is_valid
                 GROUP BY d.episode_id, d.day, step.n) k
         GROUP BY k.episode_id, k.day
      ),
      unlocked AS (
        SELECT u.episode_id, e.series_id, u.day,
               count(*) FILTER (WHERE u.kind = 'AD')::int AS ad_unlocks,
               count(*) FILTER (WHERE u.kind = 'COINS')::int AS coin_unlocks,
               coalesce(sum(u.coins), 0)::int AS coins_spent
          FROM (${unlockFacts(zone)}) u
          JOIN episodes e ON e.id = u.episode_id
         GROUP BY u.episode_id, e.series_id, u.day
      ),
      fresh AS (
        SELECT coalesce(w.episode_id, n.episode_id) AS episode_id, coalesce(w.series_id, n.series_id) AS series_id,
               coalesce(w.day, n.day) AS day,
               coalesce(w.plays, 0) AS plays, coalesce(w.valid_views, 0) AS valid_views,
               coalesce(w.suspicious_views, 0) AS suspicious_views, coalesce(w.viewers, 0) AS viewers,
               coalesce(w.completes, 0) AS completes, coalesce(w.watch_seconds, 0) AS watch_seconds,
               coalesce(w.free_views, 0) AS free_views, coalesce(w.ad_views, 0) AS ad_views,
               coalesce(w.coin_views, 0) AS coin_views, coalesce(w.plan_views, 0) AS plan_views,
               coalesce(w.grant_views, 0) AS grant_views,
               coalesce(n.ad_unlocks, 0) AS ad_unlocks, coalesce(n.coin_unlocks, 0) AS coin_unlocks,
               coalesce(n.coins_spent, 0) AS coins_spent,
               coalesce(r.buckets, '{}'::int[]) AS buckets
          FROM watched w
          FULL JOIN unlocked n ON n.episode_id = w.episode_id AND n.day = w.day
          LEFT JOIN reached r ON r.episode_id = coalesce(w.episode_id, n.episode_id) AND r.day = coalesce(w.day, n.day)
      ),
      written AS (
        INSERT INTO episode_stats_daily AS t (id, episode_id, series_id, date, plays, valid_views, suspicious_views,
                                              distinct_viewers, completes, watch_seconds, free_views, ad_unlock_views,
                                              coin_unlock_views, plan_views, grant_views, ad_unlocks, coin_unlocks,
                                              coins_spent, reached_buckets, computed_at)
        SELECT gen_random_uuid(), episode_id, series_id, day, plays, valid_views, suspicious_views, viewers, completes,
               watch_seconds, free_views, ad_views, coin_views, plan_views, grant_views, ad_unlocks, coin_unlocks,
               coins_spent, buckets, ${now}
          FROM fresh
        ON CONFLICT (episode_id, date) DO UPDATE SET
          series_id = excluded.series_id, plays = excluded.plays, valid_views = excluded.valid_views,
          suspicious_views = excluded.suspicious_views, distinct_viewers = excluded.distinct_viewers,
          completes = excluded.completes, watch_seconds = excluded.watch_seconds, free_views = excluded.free_views,
          ad_unlock_views = excluded.ad_unlock_views, coin_unlock_views = excluded.coin_unlock_views,
          plan_views = excluded.plan_views, grant_views = excluded.grant_views, ad_unlocks = excluded.ad_unlocks,
          coin_unlocks = excluded.coin_unlocks, coins_spent = excluded.coins_spent,
          reached_buckets = excluded.reached_buckets, computed_at = excluded.computed_at
        RETURNING t.episode_id, t.date
      ),
      removed AS (
        DELETE FROM episode_stats_daily t
         WHERE t.date BETWEEN ${from}::date AND ${to}::date
           AND NOT EXISTS (SELECT 1 FROM written w WHERE w.episode_id = t.episode_id AND w.date = t.date)
        RETURNING 1
      )
      SELECT (SELECT count(*) FROM written)::int AS written, (SELECT count(*) FROM removed)::int AS removed`;
    return row!.written;
  }
}

interface Window {
  zone: string;
  from: string;
  to: string;
  now: Date;
}

/**
 * Unlocks that viewers made with coins or with a verified ad, per episode and day. A rewarded unlock of a season counts
 * on the episode the viewer was about to play. Ad unlocks reversed and coin unlocks revoked by staff (fraud, refund
 * abuse: BR-253), test rows and test accounts are left out. A day that is no longer recomputed keeps what it counted.
 */
const unlockFacts = (zone: string) => Prisma.sql`
  SELECT eu.episode_id, (eu.created_at AT TIME ZONE ${zone})::date AS day, 'COINS' AS kind, eu.coins_spent AS coins
    FROM episode_unlocks eu
    JOIN users uu ON uu.id = eu.user_id
    CROSS JOIN bounds b
   WHERE eu.source = 'COINS' AND eu.revoked_at IS NULL AND NOT eu.is_test AND NOT uu.is_test_account
     AND eu.created_at >= b.starts_at AND eu.created_at < b.ends_at
  UNION ALL
  SELECT coalesce(ru.episode_id, ru.requested_episode_id), (ru.unlocked_at AT TIME ZONE ${zone})::date, 'AD', 0
    FROM rewarded_unlocks ru
    JOIN users uu ON uu.id = ru.user_id
    CROSS JOIN bounds b
   WHERE ru.unlocked_at >= b.starts_at AND ru.unlocked_at < b.ends_at
     AND ru.status <> 'REVERSED' AND NOT ru.is_test AND NOT uu.is_test_account
     AND coalesce(ru.episode_id, ru.requested_episode_id) IS NOT NULL`;

/** `YYYY-MM-DD` plus whole days, without a time zone. */
export const shiftDay = (day: string, days: number): string =>
  addMs(new Date(`${day}T00:00:00Z`), days * DAY)
    .toISOString()
    .slice(0, 10);
