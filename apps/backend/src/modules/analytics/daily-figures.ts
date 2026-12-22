import type { AnalyticsGranularity, MetricKey } from '@platform/contracts';
import { Prisma, type PrismaClient } from '@prisma/client';

type Db = Pick<PrismaClient, '$queryRaw'>;
import {
  filterSql,
  notTest,
  num,
  ratio,
  realAdView,
  unfilterable,
  utcBounds,
  utcToday,
  type Frame,
} from './report-frame';

/** Interval of a figure: a day, a week from Monday, a calendar month, or the whole period at once. */
export type Bucket = AnalyticsGranularity | 'PERIOD';

/**
 * The people and watching numbers that are counted per day (BI-002). The same SQL feeds the dashboard, the charts and
 * the `analytics_daily_metrics` rows of the rollup, so the three never disagree. Every number uses the days of the
 * frame's time zone, except `dau`: it counts UTC days whatever the zone (contract METRICS, PRD 1.1), so it is the same
 * number for every reader and in the rollup.
 */
export const DAILY_METRICS = [
  'dau',
  'new_accounts',
  'episode_starts',
  'watch_seconds',
  'average_watch_seconds',
  'valid_views',
  'suspicious_views',
  'unique_viewers',
  'guest_viewers',
  'completion_rate',
  'rewarded_unlocks',
  'coin_unlocks',
] as const satisfies readonly MetricKey[];
export type DailyMetric = (typeof DAILY_METRICS)[number];
export const isDailyMetric = (key: string): key is DailyMetric =>
  (DAILY_METRICS as readonly string[]).includes(key);

/** Where each one comes from, as the answer states it. Watching is read from playback sessions, not client events. */
export const DAILY_SOURCE: Record<DailyMetric, 'EVENTS' | 'DATABASE'> = {
  dau: 'EVENTS',
  new_accounts: 'EVENTS',
  episode_starts: 'DATABASE',
  watch_seconds: 'DATABASE',
  average_watch_seconds: 'DATABASE',
  valid_views: 'DATABASE',
  suspicious_views: 'DATABASE',
  unique_viewers: 'DATABASE',
  guest_viewers: 'DATABASE',
  completion_rate: 'DATABASE',
  rewarded_unlocks: 'DATABASE',
  coin_unlocks: 'DATABASE',
};

export interface BucketFigures {
  /** First day of the interval. */
  start: string;
  /** Days of the interval inside the period. */
  days: number;
  /** False: nothing at all was recorded in the interval, so every value is null ("no data", not zero). */
  hasData: boolean;
  values: Record<DailyMetric, number | null>;
}

interface Row {
  bk: string;
  days: number;
  has_data: boolean;
  dau: number | null;
  signups: number | null;
  starts: number | null;
  suspicious: number | null;
  valid: number | null;
  completes: number | null;
  watch_seconds: number | null;
  unique_viewers: number | null;
  guest_viewers: number | null;
  rewarded: number | null;
  coins: number | null;
}

/** Coin unlocks know the title only: a filter by platform, country or language hides them instead of ignoring it. */
const COIN_COLUMNS = { series: 'cu.series_id' };

export async function dailyFigures(db: Db, frame: Frame, bucket: Bucket): Promise<BucketFigures[]> {
  const unit = bucket === 'PERIOD' ? 'period' : bucket.toLowerCase();
  const bk = (day: Prisma.Sql) =>
    Prisma.sql`(CASE WHEN ${unit} = 'period' THEN ${frame.from}::date ELSE date_trunc(${unit}, (${day})::timestamp)::date END)`;
  const local = (column: string) => Prisma.sql`(${Prisma.raw(column)} AT TIME ZONE ${frame.zone})::date`;
  const utc = utcBounds(frame.from, frame.to);
  // Each source is read once and grouped; nothing runs once per day, so a period of 366 days costs one pass.
  const rows = await db.$queryRaw<Row[]>`
    WITH days AS (
      SELECT d::date AS day FROM generate_series(${frame.from}::date, ${frame.to}::date, interval '1 day') d
    ),
    ev AS (
      SELECT ${local('e.occurred_at')} AS day, e.event_name, coalesce(e.user_id, e.guest_session_id) AS actor
        FROM analytics_events e
        LEFT JOIN users u ON u.id = e.user_id
       WHERE e.occurred_at >= ${frame.startsAt} AND e.occurred_at < ${frame.endsAt}
         AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code', language: 'e.language_code', series: 'e.series_id' })}
    ),
    ses AS (
      SELECT (e.occurred_at AT TIME ZONE 'UTC')::date AS day, count(DISTINCT coalesce(e.user_id, e.guest_session_id))::int AS dau
        FROM analytics_events e
        LEFT JOIN users u ON u.id = e.user_id
       WHERE e.event_name = 'session_start'
         AND e.occurred_at >= ${utc.startsAt} AND e.occurred_at < ${utc.endsAt}
         AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code', language: 'e.language_code', series: 'e.series_id' })}
       GROUP BY 1
    ),
    wh AS (
      SELECT ${local('w.started_at')} AS day, coalesce(w.user_id, w.guest_session_id) AS viewer, w.guest_session_id,
             w.valid_view_at IS NOT NULL AS valid, w.suspicion_reason IS NOT NULL AS suspicious, w.completed,
             w.watched_ms
        FROM watch_history w
        LEFT JOIN users u ON u.id = w.user_id
       WHERE w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
         AND w.access_source <> 'STAFF_PREVIEW'
         AND ${notTest(frame, null, 'u.is_test_account')} AND ${realAdView(frame)}
         AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code', series: 'w.series_id' })}
    ),
    ru AS (
      SELECT ${local('r.unlocked_at')} AS day
        FROM rewarded_unlocks r
        JOIN users u ON u.id = r.user_id
       WHERE r.unlocked_at >= ${frame.startsAt} AND r.unlocked_at < ${frame.endsAt} AND r.status <> 'REVERSED'
         AND ${notTest(frame, 'r.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code', series: 'r.series_id' })}
         AND ${!frame.filter.languageCode?.length}
      UNION ALL
      SELECT ${local('g.unlocked_at')}
        FROM guest_ad_unlocks g
       WHERE g.unlocked_at >= ${frame.startsAt} AND g.unlocked_at < ${frame.endsAt} AND g.status = 'UNLOCKED'
         AND ${notTest(frame, 'g.is_test', null)}
         AND ${filterSql(frame, { platform: 'g.platform', country: 'g.country_code', series: 'g.series_id' })}
         AND ${!frame.filter.languageCode?.length}
    ),
    cu AS (
      SELECT ${local('cu.created_at')} AS day
        FROM episode_unlocks cu
        JOIN users u ON u.id = cu.user_id
       WHERE cu.created_at >= ${frame.startsAt} AND cu.created_at < ${frame.endsAt}
         AND cu.source = 'COINS' AND cu.revoked_at IS NULL
         AND ${notTest(frame, 'cu.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, COIN_COLUMNS)}
    ),
    activity AS (
      SELECT day FROM ev UNION SELECT day FROM wh UNION SELECT day FROM ru UNION SELECT day FROM cu
      UNION SELECT day FROM ses
    ),
    daily AS (
      -- A UTC day that has not begun yet has no DAU (null), rather than 0.
      SELECT d.day, ${bk(Prisma.sql`d.day`)} AS bk, a.day IS NOT NULL AS has_data,
             CASE WHEN d.day <= ${utcToday(frame)}::date THEN coalesce(s.dau, 0) END AS dau
        FROM days d
        LEFT JOIN activity a ON a.day = d.day
        LEFT JOIN ses s ON s.day = d.day
    ),
    buckets AS (
      SELECT bk, count(*)::int AS days, bool_or(has_data) AS has_data,
             (avg(dau) FILTER (WHERE has_data))::float8 AS dau
        FROM daily GROUP BY bk
    ),
    ev_bk AS (
      SELECT ${bk(Prisma.sql`day`)} AS bk,
             count(DISTINCT actor) FILTER (WHERE event_name = 'signup_completed')::int AS signups
        FROM ev GROUP BY 1
    ),
    wh_bk AS (
      SELECT ${bk(Prisma.sql`day`)} AS bk,
             count(*) FILTER (WHERE NOT suspicious)::int AS starts,
             count(*) FILTER (WHERE suspicious)::int AS suspicious,
             count(*) FILTER (WHERE valid)::int AS valid,
             count(*) FILTER (WHERE completed AND NOT suspicious)::int AS completes,
             (coalesce(sum(watched_ms) FILTER (WHERE NOT suspicious), 0) / 1000)::float8 AS watch_seconds,
             count(DISTINCT viewer) FILTER (WHERE valid)::int AS unique_viewers,
             count(DISTINCT guest_session_id) FILTER (WHERE NOT suspicious)::int AS guest_viewers
        FROM wh GROUP BY 1
    ),
    ru_bk AS (SELECT ${bk(Prisma.sql`day`)} AS bk, count(*)::int AS rewarded FROM ru GROUP BY 1),
    cu_bk AS (SELECT ${bk(Prisma.sql`day`)} AS bk, count(*)::int AS coins FROM cu GROUP BY 1)
    SELECT to_char(b.bk, 'YYYY-MM-DD') AS bk, b.days, b.has_data, b.dau,
           e.signups, w.starts, w.suspicious, w.valid, w.completes, w.watch_seconds, w.unique_viewers,
           w.guest_viewers, r.rewarded, c.coins
      FROM buckets b
      LEFT JOIN ev_bk e ON e.bk = b.bk
      LEFT JOIN wh_bk w ON w.bk = b.bk
      LEFT JOIN ru_bk r ON r.bk = b.bk
      LEFT JOIN cu_bk c ON c.bk = b.bk
     ORDER BY b.bk`;
  const coinsHidden = unfilterable(frame, COIN_COLUMNS);
  return rows.map((row) => {
    const starts = num(row.starts);
    const watch = num(row.watch_seconds);
    const values: Record<DailyMetric, number | null> = {
      dau: row.dau === null ? null : Math.round(num(row.dau) * 100) / 100,
      new_accounts: num(row.signups),
      episode_starts: starts,
      watch_seconds: Math.round(watch),
      average_watch_seconds: ratio(watch, starts),
      valid_views: num(row.valid),
      suspicious_views: num(row.suspicious),
      unique_viewers: num(row.unique_viewers),
      guest_viewers: num(row.guest_viewers),
      completion_rate: ratio(num(row.completes), starts),
      rewarded_unlocks: frame.filter.languageCode?.length ? null : num(row.rewarded),
      coin_unlocks: coinsHidden ? null : num(row.coins),
    };
    if (!row.has_data) for (const key of DAILY_METRICS) values[key] = null;
    return { start: row.bk, days: row.days, hasData: row.has_data, values };
  });
}
