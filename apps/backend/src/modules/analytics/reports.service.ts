import {
  METRICS,
  permissionScope,
  type AnalyticsFilter,
  type AnalyticsFunnel,
  type AnalyticsGranularity,
  type AnalyticsOverview,
  type AnalyticsRetention,
  type AnalyticsTimeseries,
  type MetricKey,
  type MetricMeasured,
  type MetricStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { UserActor } from '../../kernel/context/actor';
import { PrismaService } from '../../prisma/prisma.service';
import { DAILY_METRICS, DAILY_SOURCE, dailyFigures, isDailyMetric, type Bucket } from './daily-figures';
import {
  ReportFrames,
  filterSql,
  notTest,
  num,
  previousPeriod,
  ratio,
  realAdView,
  unfilterable,
  utcBounds,
  utcToday,
  type Frame,
} from './report-frame';
import { shiftDay } from './series-stats';

/** Days after the first session that the retention table shows. */
export const RETENTION_DAYS = [1, 7, 14, 30] as const;

type FunnelKey = 'UNLOCK' | 'GUEST_SIGN_UP';

interface CohortRow {
  start: string;
  size: number;
  day: number;
  eligible: number;
  returned: number;
}

/**
 * The dashboard (A01) without money, the charts, retention and the funnels (BI-002, BI-006). Every number is counted
 * from the tables of record: sessions and events, playback sessions, unlock rows. A day on which nothing was recorded is
 * "no data", never zero. Today is marked partial. DAU, WAU, MAU and retention count UTC days whatever the time zone of
 * the report (contract METRICS, PRD 1.1); everything else uses the days of the report's zone.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly frames: ReportFrames,
  ) {}

  async overview(actor: UserActor, filter: Partial<AnalyticsFilter>): Promise<AnalyticsOverview> {
    const frame = await this.frames.frame(actor, filter);
    const money = await this.frames.money(actor);
    const meta = await this.frames.meta(frame, money);
    // Money cards belong to the owner's financial dashboard (P3); this answer holds the people and watching cards.
    if (permissionScope(actor.permissions, 'analytics.platform.read') === null)
      return { meta, measured: [], estimated: [], aiBudget: null };
    const before = previousPeriod(frame);
    const [[now], [then], snapshot, active, retention, retentionBefore] = await Promise.all([
      dailyFigures(this.prisma.replica, frame, 'PERIOD'),
      this.frames
        .shifted(frame, before.from, before.to)
        .then((f) => dailyFigures(this.prisma.replica, f, 'PERIOD')),
      this.snapshot(frame),
      this.activeActors(frame),
      this.cohorts(frame, 'PERIOD'),
      this.frames.shifted(frame, before.from, before.to).then((f) => this.cohorts(f, 'PERIOD')),
    ]);
    const partial = frame.to >= frame.today;
    const asOf = meta.dataUntil;
    const measured: MetricMeasured[] = [];
    const push = (
      key: MetricKey,
      value: number | null,
      previous: number | null,
      source = METRICS[key].source,
      status?: MetricStatus,
    ) =>
      measured.push({
        key,
        unit: METRICS[key].unit,
        basis: 'MEASURED',
        value,
        previousValue: previous,
        source,
        status: status ?? (value === null ? 'NO_DATA' : partial ? 'PARTIAL' : 'OK'),
        asOf,
      });
    for (const key of DAILY_METRICS)
      push(key, now?.values[key] ?? null, then?.values[key] ?? null, DAILY_SOURCE[key]);
    if (active) {
      push('wau', active.wau, null);
      push('mau', active.mau, null);
    }
    for (const [key, day] of [
      ['retention_d1', 1],
      ['retention_d7', 7],
    ] as const) {
      push(key, retentionRatio(retention, day), retentionRatio(retentionBefore, day), 'EVENTS');
    }
    if (snapshot) {
      // Counted now, whatever the period: these are states, not events of the period.
      for (const [key, value] of Object.entries(snapshot) as [MetricKey, number][])
        push(key, value, null, 'DATABASE', 'OK');
    }
    return { meta, measured, estimated: [], aiBudget: null };
  }

  async timeseries(
    actor: UserActor,
    query: Partial<AnalyticsFilter> & { metrics: readonly MetricKey[]; granularity?: AnalyticsGranularity },
  ): Promise<AnalyticsTimeseries> {
    const unsupported = query.metrics.filter((key) => !isDailyMetric(key));
    if (unsupported.length > 0)
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'query.metrics',
          code: 'custom',
          message: `No daily series is kept for ${unsupported.join(', ')}. Available: ${DAILY_METRICS.join(', ')}`,
        },
      ]);
    if (permissionScope(actor.permissions, 'analytics.platform.read') === null)
      throw new AppError('FORBIDDEN', { permission: 'analytics.platform.read' });
    const frame = await this.frames.frame(actor, query);
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const granularity = query.granularity ?? 'DAY';
    const buckets = await dailyFigures(this.prisma.replica, frame, granularity);
    const measured = query.metrics.filter(isDailyMetric).map((key) => {
      const points = buckets.map((bucket) => ({
        date: bucket.start,
        value: bucket.values[key],
        isPartial: isPartialBucket(frame, bucket.start, granularity),
      }));
      const any = points.some((point) => point.value !== null);
      const status: MetricStatus = !any ? 'NO_DATA' : points.some((p) => p.isPartial) ? 'PARTIAL' : 'OK';
      return { key, unit: METRICS[key].unit, status, points };
    });
    return { meta, measured, estimated: [] };
  }

  async retention(
    actor: UserActor,
    query: Partial<AnalyticsFilter> & { granularity?: AnalyticsGranularity },
  ): Promise<AnalyticsRetention> {
    const frame = await this.frames.frame(actor, query);
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const rows = (await this.cohorts(frame, query.granularity ?? 'WEEK')) ?? [];
    const starts = [...new Set(rows.map((row) => row.start))].sort();
    return {
      meta,
      cohorts: starts.map((start) => {
        const own = rows.filter((row) => row.start === start);
        return {
          start,
          size: own[0]?.size ?? 0,
          days: RETENTION_DAYS.map((day) => {
            const row = own.find((r) => r.day === day);
            return { day, ratio: row ? ratio(row.returned, row.eligible) : null };
          }),
        };
      }),
    };
  }

  async funnel(actor: UserActor, key: FunnelKey, filter: Partial<AnalyticsFilter>): Promise<AnalyticsFunnel> {
    const frame = await this.frames.frame(actor, filter);
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const steps = key === 'UNLOCK' ? await this.unlockFunnel(frame) : await this.guestFunnel(frame);
    const first = steps[0]?.actors ?? 0;
    return { meta, steps: steps.map((step) => ({ ...step, ratio: ratio(step.actors, first) })) };
  }

  // ---- pieces -----------------------------------------------------------------------------------

  /** States counted now. Null when a filter is set that these rows cannot answer. */
  private async snapshot(frame: Frame): Promise<Partial<Record<MetricKey, number>> | null> {
    if (unfilterable(frame, { country: 'u.country_code' })) return null;
    const [row] = await this.prisma.replica.$queryRaw<
      { users: number; subscribers: number; films: number; episodes: number }[]
    >`
      WITH people AS (
        SELECT u.id FROM users u
         WHERE u.deleted_at IS NULL AND u.status <> 'DELETED'
           AND ${notTest(frame, null, 'u.is_test_account')}
           AND ${filterSql(frame, { country: 'u.country_code' })}
      )
      SELECT (SELECT count(*) FROM people)::int AS users,
             (SELECT count(DISTINCT en.user_id) FROM entitlements en JOIN people p ON p.id = en.user_id
               WHERE en.source IN ('SUBSCRIPTION', 'PREMIUM_PASS') AND en.state IN ('ACTIVE', 'GRACE')
                 AND coalesce(en.access_until, en.grace_ends_at, en.period_end) > ${frame.now}
                 AND ${notTest(frame, 'en.is_test', null)})::int AS subscribers,
             (SELECT count(*) FROM series s
               WHERE s.content_type = 'FILM' AND s.status = 'PUBLISHED' AND s.deleted_at IS NULL)::int AS films,
             (SELECT count(*) FROM episodes e JOIN series s ON s.id = e.series_id
               WHERE s.content_type = 'SERIES' AND s.status = 'PUBLISHED' AND s.deleted_at IS NULL
                 AND e.kind = 'EPISODE' AND e.status = 'PUBLISHED' AND e.deleted_at IS NULL)::int AS episodes`;
    if (!row) return null;
    return {
      total_users: row.users,
      plan_subscribers: row.subscribers,
      free_users: row.users - row.subscribers,
      published_films: row.films,
      published_episodes: row.episodes,
    };
  }

  /**
   * People and guests with a session in the 7 and 30 UTC days that end with the period (or today in UTC, when it ends
   * later).
   */
  private async activeActors(frame: Frame): Promise<{ wau: number; mau: number } | null> {
    const today = utcToday(frame);
    const last = frame.to < today ? frame.to : today;
    const wide = utcBounds(shiftDay(last, -29), last);
    const week = utcBounds(shiftDay(last, -6), last);
    const [row] = await this.prisma.replica.$queryRaw<{ wau: number; mau: number; events: number }[]>`
      SELECT count(DISTINCT coalesce(e.user_id, e.guest_session_id))
               FILTER (WHERE e.occurred_at >= ${week.startsAt})::int AS wau,
             count(DISTINCT coalesce(e.user_id, e.guest_session_id))::int AS mau,
             count(*)::int AS events
        FROM analytics_events e
        LEFT JOIN users u ON u.id = e.user_id
       WHERE e.event_name = 'session_start'
         AND e.occurred_at >= ${wide.startsAt} AND e.occurred_at < ${wide.endsAt}
         AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code' })}`;
    if (!row || unfilterable(frame, { platform: 'p', country: 'c' })) return null;
    return { wau: row.wau, mau: row.mau };
  }

  /**
   * First-session cohorts that started in the period, in UTC days. A day after the first one counts only when it is
   * over, so a cohort of yesterday has no day-7 value yet (null), instead of a low one.
   */
  private async cohorts(frame: Frame, bucket: Bucket): Promise<CohortRow[] | null> {
    if (unfilterable(frame, { platform: 'p', country: 'c' })) return null;
    const unit = bucket === 'PERIOD' ? 'period' : bucket.toLowerCase();
    const today = utcToday(frame);
    const rows = await this.prisma.replica.$queryRaw<CohortRow[]>`
      WITH s AS (
        SELECT DISTINCT coalesce(e.user_id, e.guest_session_id) AS actor,
               (e.occurred_at AT TIME ZONE 'UTC')::date AS day
          FROM analytics_events e
          LEFT JOIN users u ON u.id = e.user_id
         WHERE e.event_name = 'session_start' AND e.occurred_at < ${frame.now}
           AND coalesce(e.user_id, e.guest_session_id) IS NOT NULL
           AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
           AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code' })}
      ),
      firsts AS (SELECT actor, min(day) AS first_day FROM s GROUP BY actor),
      cohort AS (
        SELECT actor, first_day,
               (CASE WHEN ${unit} = 'period' THEN ${frame.from}::date
                     ELSE date_trunc(${unit}, first_day::timestamp)::date END) AS start
          FROM firsts WHERE first_day BETWEEN ${frame.from}::date AND ${frame.to}::date
      ),
      sizes AS (SELECT start, count(*)::int AS size FROM cohort GROUP BY start),
      n AS (SELECT unnest(${[...RETENTION_DAYS]}::int[]) AS day)
      SELECT to_char(c.start, 'YYYY-MM-DD') AS start, z.size, n.day,
             count(*) FILTER (WHERE c.first_day + n.day < ${today}::date)::int AS eligible,
             count(*) FILTER (WHERE c.first_day + n.day < ${today}::date AND EXISTS (
               SELECT 1 FROM s WHERE s.actor = c.actor AND s.day = c.first_day + n.day))::int AS returned
        FROM cohort c
        JOIN sizes z ON z.start = c.start
        CROSS JOIN n
       GROUP BY c.start, z.size, n.day
       ORDER BY c.start, n.day`;
    return rows;
  }

  /** Locked episode seen, offer tapped, unlocked. Later steps count only people of the first step. */
  private async unlockFunnel(frame: Frame) {
    const [row] = await this.prisma.replica.$queryRaw<
      { locked: number; tapped: number; unlocked: number; ad: number; coins: number }[]
    >`
      WITH ev AS (
        SELECT e.event_name, coalesce(e.user_id, e.guest_session_id) AS actor
          FROM analytics_events e
          LEFT JOIN users u ON u.id = e.user_id
         WHERE e.event_name IN ('locked_episode_view', 'unlock_offer_tap')
           AND e.occurred_at >= ${frame.startsAt} AND e.occurred_at < ${frame.endsAt}
           AND ${notTest(frame, 'e.is_test', 'u.is_test_account')}
           AND ${filterSql(frame, { platform: 'e.platform', country: 'e.country_code', language: 'e.language_code', series: 'e.series_id' })}
      ),
      locked AS (SELECT DISTINCT actor FROM ev WHERE event_name = 'locked_episode_view' AND actor IS NOT NULL),
      unlocks AS (
        SELECT r.user_id AS actor, 'REWARDED_AD' AS kind FROM rewarded_unlocks r
         WHERE r.unlocked_at >= ${frame.startsAt} AND r.unlocked_at < ${frame.endsAt} AND r.status <> 'REVERSED'
           AND ${notTest(frame, 'r.is_test', null)} AND ${filterSql(frame, { series: 'r.series_id' })}
        UNION ALL
        SELECT g.guest_session_id, 'REWARDED_AD' FROM guest_ad_unlocks g
         WHERE g.unlocked_at >= ${frame.startsAt} AND g.unlocked_at < ${frame.endsAt} AND g.status = 'UNLOCKED'
           AND ${notTest(frame, 'g.is_test', null)} AND ${filterSql(frame, { series: 'g.series_id' })}
        UNION ALL
        SELECT c.user_id, 'COINS' FROM episode_unlocks c
         WHERE c.created_at >= ${frame.startsAt} AND c.created_at < ${frame.endsAt}
           AND c.source = 'COINS' AND c.revoked_at IS NULL
           AND ${notTest(frame, 'c.is_test', null)} AND ${filterSql(frame, { series: 'c.series_id' })}
      )
      SELECT (SELECT count(*) FROM locked)::int AS locked,
             (SELECT count(DISTINCT ev.actor) FROM ev JOIN locked l ON l.actor = ev.actor
               WHERE ev.event_name = 'unlock_offer_tap')::int AS tapped,
             (SELECT count(DISTINCT n.actor) FROM unlocks n JOIN locked l ON l.actor = n.actor)::int AS unlocked,
             (SELECT count(DISTINCT n.actor) FROM unlocks n JOIN locked l ON l.actor = n.actor
               WHERE n.kind = 'REWARDED_AD')::int AS ad,
             (SELECT count(DISTINCT n.actor) FROM unlocks n JOIN locked l ON l.actor = n.actor
               WHERE n.kind = 'COINS')::int AS coins`;
    const r = row ?? { locked: 0, tapped: 0, unlocked: 0, ad: 0, coins: 0 };
    return [
      { key: 'locked_episode_view', label: 'Saw a locked episode', actors: r.locked, parts: [] },
      { key: 'unlock_offer_tap', label: 'Tapped an unlock offer', actors: r.tapped, parts: [] },
      {
        key: 'unlocked',
        label: 'Unlocked an episode',
        actors: r.unlocked,
        parts: [
          { key: 'REWARDED_AD', actors: r.ad },
          { key: 'COINS', actors: r.coins },
        ],
      },
    ];
  }

  /** Guests that started to watch in the period: ten episodes, a locked episode, an account. */
  private async guestFunnel(frame: Frame) {
    const [row] = await this.prisma.replica.$queryRaw<
      { played: number; ten: number; locked: number; signed_up: number }[]
    >`
      WITH played AS (
        SELECT w.guest_session_id AS guest, count(DISTINCT w.episode_id) AS episodes
          FROM watch_history w
         WHERE w.guest_session_id IS NOT NULL
           AND w.started_at >= ${frame.startsAt} AND w.started_at < ${frame.endsAt}
           AND w.access_source <> 'STAFF_PREVIEW' AND w.suspicion_reason IS NULL AND ${realAdView(frame)}
           AND ${filterSql(frame, { platform: 'w.platform', country: 'w.country_code', language: 'w.audio_language_code', series: 'w.series_id' })}
         GROUP BY w.guest_session_id
      )
      SELECT (SELECT count(*) FROM played)::int AS played,
             (SELECT count(*) FROM played WHERE episodes >= 10)::int AS ten,
             (SELECT count(DISTINCT p.guest) FROM played p JOIN analytics_events e ON e.guest_session_id = p.guest
               WHERE e.event_name = 'locked_episode_view'
                 AND e.occurred_at >= ${frame.startsAt} AND e.occurred_at < ${frame.endsAt}
                 AND ${notTest(frame, 'e.is_test', null)})::int AS locked,
             (SELECT count(*) FROM played p JOIN guest_sessions g ON g.id = p.guest
               WHERE g.merged_into_user_id IS NOT NULL AND g.merged_at >= ${frame.startsAt}
                 AND g.merged_at < ${frame.endsAt})::int AS signed_up`;
    const r = row ?? { played: 0, ten: 0, locked: 0, signed_up: 0 };
    return [
      { key: 'first_play', label: 'Guest started an episode', actors: r.played, parts: [] },
      { key: 'tenth_episode', label: 'Watched ten episodes', actors: r.ten, parts: [] },
      { key: 'locked_episode_view', label: 'Saw a locked episode', actors: r.locked, parts: [] },
      { key: 'sign_up', label: 'Created an account', actors: r.signed_up, parts: [] },
    ];
  }
}

/** Returned / eligible over every cohort of the period. Null while no cohort has reached that day. */
function retentionRatio(rows: CohortRow[] | null, day: number): number | null {
  if (!rows) return null;
  const own = rows.filter((row) => row.day === day);
  return ratio(
    own.reduce((sum, row) => sum + num(row.returned), 0),
    own.reduce((sum, row) => sum + num(row.eligible), 0),
  );
}

/** The interval is not over, or reaches outside the period. Shown hatched. */
export function isPartialBucket(frame: Frame, start: string, granularity: AnalyticsGranularity): boolean {
  const end =
    granularity === 'DAY'
      ? start
      : granularity === 'WEEK'
        ? shiftDay(start, 6)
        : `${start.slice(0, 8)}${String(lastDayOfMonth(start)).padStart(2, '0')}`;
  return end >= frame.today || start < frame.from || end > frame.to;
}

const lastDayOfMonth = (day: string): number => {
  const [year, month] = day.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
};
