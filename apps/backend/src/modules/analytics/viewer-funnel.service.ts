import {
  permissionScope,
  type AnalyticsViewerFunnel,
  type AnalyticsViewerFunnelQuery,
  type ViewerFunnelCounts,
  type ViewerFunnelGroup,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import type { UserActor } from '../../kernel/context/actor';
import { SettingsService } from '../../kernel/settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ReportFrames, notTest, type Frame } from './report-frame';
import { shiftDay } from './series-stats';

/** Rows of one answer (contract). Labels of links are free text, so somebody could make thousands of them. */
const MAX_ROWS = 100;
/** The bank confirmed the money once. A later refund does not undo that the person paid. */
const PAID = ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGEBACK_OPEN', 'CHARGEBACK_LOST'];
/** Crockford's base 32 of the short id at the end of a public address (catalog/slugs.ts). */
const BASE32 = '0123456789abcdefghjkmnpqrstvwxyz';

interface CountRow {
  visitors: number;
  started_first: number;
  finished_first: number;
  reached_locked: number;
  opened: number;
  opened_by_ad: number;
  opened_by_coins: number;
  opened_by_plan: number;
  signed_up: number;
  started_payment: number;
  paid: number;
}
type Filter = Pick<AnalyticsViewerFunnelQuery, 'seriesId' | 'source'>;

const NOBODY: CountRow = {
  visitors: 0,
  started_first: 0,
  finished_first: 0,
  reached_locked: 0,
  opened: 0,
  opened_by_ad: 0,
  opened_by_coins: 0,
  opened_by_plan: 0,
  signed_up: 0,
  started_payment: 0,
  paid: 0,
};

/**
 * The way of new people from the first visit to a payment, by day, title, source or campaign. Every person is counted
 * once, on the day of the first visit and under the first source. A guest and the account that is used in the same browser
 * are one person: the platform knows the device from the sign-in, so nobody is counted twice for want of a consent. The
 * link that led here is another matter: it is tied to a person only with consent, and the source is `unknown` without it.
 *
 * The steps come from the records of the platform: visits, playback, unlocks, orders and payments. Only "saw a closed
 * episode" needs an event of the app, which is stored with consent; opening one proves the same without it.
 */
@Injectable()
export class ViewerFunnelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly frames: ReportFrames,
    private readonly settings: SettingsService,
  ) {}

  async report(actor: UserActor, query: Partial<AnalyticsViewerFunnelQuery>): Promise<AnalyticsViewerFunnel> {
    const { groupBy = 'DAY', seriesId, source, ...period } = query;
    const frame = await this.frames.frame(actor, period);
    // Guest sessions without activity are deleted after this time. Older days would show only those who signed up.
    const kept = await this.settings.get('guest.session_ttl_days');
    if (frame.from < shiftDay(frame.today, -kept))
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'query.from',
          code: 'custom',
          message: `Visits of guests are kept for ${kept} days, so older days cannot be counted`,
        },
      ]);
    const filter = { seriesId, source };
    // Who paid is the business of the owner, also without the amounts.
    const money = permissionScope(actor.permissions, 'finance.report.read') !== null;
    // One after another: each of them reads the same tables, and a report must not take several connections.
    const [total] = await this.count(frame, filter, null);
    const rows = await this.count(frame, filter, groupBy);
    const titles = groupBy === 'SERIES' ? await this.titles(rows.map(({ key }) => key)) : null;
    return {
      meta: await this.frames.meta(frame, money ? 'SHOWN' : 'NOT_PERMITTED'),
      groupBy,
      total: counts(total ?? NOBODY, money),
      rows: rows.map((row) => ({
        key: row.key,
        label: (row.key && titles?.get(row.key)) || null,
        ...counts(row, money),
      })),
      unlinkedVisits: await this.unlinked(frame, filter),
    };
  }

  private count(
    frame: Frame,
    { seriesId, source }: Filter,
    group: ViewerFunnelGroup | null,
  ): Promise<(CountRow & { key: string | null })[]> {
    const key = {
      DAY: Prisma.sql`to_char(p.arrived AT TIME ZONE ${frame.zone}, 'YYYY-MM-DD')`,
      SERIES: Prisma.sql`f.series_id::text`,
      SOURCE: Prisma.sql`coalesce(c.source, 'unknown')`,
      CAMPAIGN: Prisma.sql`c.campaign`,
    };
    const oneTitle = seriesId ? Prisma.sql`f.series_id = ${seriesId}::uuid` : Prisma.sql`true`;
    const account = notTest(frame, null, 'u.is_test_account');
    return this.prisma.replica.$queryRaw<(CountRow & { key: string | null })[]>`
      WITH staff AS (
        SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE r.is_staff
      ),
      -- Browsers and phones of the team and of testers: their visits before the sign-in are not visitors either.
      own_devices AS (
        SELECT DISTINCT d.device_id FROM device_account_links d JOIN users u ON u.id = d.user_id
         WHERE d.user_id IN (SELECT user_id FROM staff) OR NOT ${account}
      ),
      -- The account that a guest session belongs to: merged, or made from it, or signed in on the same device. Of several
      -- accounts there, the one whose first sign-in is nearest to the visit.
      linked AS (
        SELECT DISTINCT ON (x.guest_id) x.guest_id, x.user_id
          FROM (
            SELECT g.id AS guest_id, g.merged_into_user_id AS user_id, 0 AS rank, extract(epoch FROM g.merged_at) AS n
              FROM guest_sessions g WHERE g.merged_into_user_id IS NOT NULL
            UNION ALL
            SELECT e.guest_session_id, e.user_id, 1, extract(epoch FROM e.occurred_at)
              FROM analytics_events e
             WHERE e.event_name = 'signup_completed' AND e.occurred_at >= ${frame.startsAt}
               AND e.guest_session_id IS NOT NULL AND e.user_id IS NOT NULL
            UNION ALL
            SELECT g.id, d.user_id, 2, abs(extract(epoch FROM d.first_linked_at - g.created_at))
              FROM guest_sessions g JOIN device_account_links d ON d.device_id = g.device_id
             WHERE g.device_id NOT IN (SELECT device_id FROM own_devices)
          ) x
         ORDER BY x.guest_id, x.rank, x.n, x.user_id
      ),
      arrivals AS (
        SELECT coalesce(l.user_id, g.id) AS person, least(g.created_at, u.created_at) AS at
          FROM guest_sessions g
          LEFT JOIN linked l ON l.guest_id = g.id
          LEFT JOIN users u ON u.id = l.user_id
         WHERE (g.created_at >= ${frame.startsAt} OR l.user_id IS NOT NULL)
           AND (l.user_id IS NOT NULL OR g.device_id IS NULL OR g.device_id NOT IN (SELECT device_id FROM own_devices))
        UNION ALL
        SELECT u.id, u.created_at FROM users u WHERE u.created_at >= ${frame.startsAt}
        UNION ALL
        -- A merged guest session is deleted after a month. Its first page stays and tells when the person came.
        SELECT l.user_id, t.occurred_at
          FROM linked l
          JOIN attribution_touches t ON t.guest_session_id = l.guest_id
           AND t.occurred_at >= ${frame.startsAt}::timestamptz - interval '90 days'
      ),
      persons AS (
        SELECT a.person, min(a.at) AS arrived, bool_or(u.id IS NOT NULL) AS signed_up
          FROM arrivals a
          LEFT JOIN users u ON u.id = a.person
         WHERE a.person NOT IN (SELECT user_id FROM staff) AND ${account}
         GROUP BY a.person
        HAVING min(a.at) >= ${frame.startsAt} AND min(a.at) < ${frame.endsAt}
      ),
      owners AS (
        SELECT p.person, p.arrived, p.person AS owner FROM persons p
        UNION
        SELECT p.person, p.arrived, l.guest_id FROM persons p JOIN linked l ON l.user_id = p.person
      ),
      touches AS (
        SELECT o.person, o.arrived, t.occurred_at, t.is_bot, t.landing_path,
               coalesce(t.utm_source, t.referrer_host, 'direct') AS source, t.utm_campaign AS campaign
          FROM owners o
          JOIN attribution_touches t ON coalesce(t.user_id, t.guest_session_id) = o.owner
         WHERE t.occurred_at >= ${frame.startsAt}
      ),
      -- The first page counts as the source only when it belongs to the arrival, not to a visit weeks later.
      came AS (
        SELECT DISTINCT ON (t.person) t.person, t.source, t.campaign
          FROM touches t WHERE t.occurred_at < t.arrived + interval '1 day'
         ORDER BY t.person, t.occurred_at
      ),
      watched AS (
        -- A plan needs no look for test rows: the database takes a test plan only for a test account.
        SELECT o.person, w.series_id, w.episode_id, w.completed,
               w.access_source <> 'STAFF_PREVIEW' AND w.suspicion_reason IS NULL AS real,
               w.access_source = 'PREMIUM' AS by_plan
          FROM owners o JOIN watch_history w ON w.user_id = o.owner
        UNION ALL
        SELECT o.person, w.series_id, w.episode_id, w.completed,
               w.access_source <> 'STAFF_PREVIEW' AND w.suspicion_reason IS NULL, false
          FROM owners o JOIN watch_history w ON w.guest_session_id = o.owner
      ),
      facts AS (
        SELECT t.person, s.id AS series_id, 'VISIT' AS step
          FROM touches t
          JOIN series s ON ${landingNumber('t.landing_path')} = ${SERIES_NUMBER}
        UNION ALL
        SELECT w.person, w.series_id, 'VISIT' FROM watched w
        UNION ALL
        SELECT w.person, w.series_id, step
          FROM watched w
          JOIN episodes e ON e.id = w.episode_id AND e.sequence_index = 1
         CROSS JOIN LATERAL (VALUES ('STARTED', true), ('FINISHED', w.completed)) v (step, is_true)
         WHERE w.real AND v.is_true
        UNION ALL
        SELECT w.person, w.series_id, 'PLAN' FROM watched w WHERE w.real AND w.by_plan
        UNION ALL
        SELECT o.person, e.series_id, CASE e.event_name WHEN 'series_view' THEN 'VISIT' ELSE 'LOCKED' END
          FROM owners o
          JOIN analytics_events e ON coalesce(e.user_id, e.guest_session_id) = o.owner
         WHERE e.event_name IN ('series_view', 'locked_episode_view') AND e.occurred_at >= ${frame.startsAt}
           AND ${notTest(frame, 'e.is_test', null)}
        UNION ALL
        SELECT o.person, coalesce(r.series_id, q.series_id), 'AD'
          FROM owners o
          JOIN rewarded_unlocks r ON r.user_id = o.owner
          LEFT JOIN episodes q ON q.id = r.requested_episode_id
         WHERE r.unlocked_at IS NOT NULL AND r.status <> 'REVERSED' AND ${notTest(frame, 'r.is_test', null)}
        UNION ALL
        SELECT o.person, g.series_id, 'AD'
          FROM owners o
          JOIN guest_ad_unlocks g ON g.guest_session_id = o.owner
         WHERE g.unlocked_at IS NOT NULL AND g.status <> 'REVERSED' AND ${notTest(frame, 'g.is_test', null)}
        UNION ALL
        SELECT o.person, c.series_id, 'COINS'
          FROM owners o
          JOIN episode_unlocks c ON c.user_id = o.owner
         WHERE c.source = 'COINS' AND c.revoked_at IS NULL AND ${notTest(frame, 'c.is_test', null)}
      ),
      money AS (
        SELECT o.person, false AS paid
          FROM owners o JOIN checkout_sessions c ON c.user_id = o.owner
         WHERE ${notTest(frame, 'c.is_test', null)}
        UNION ALL
        SELECT o.person, y.status::text = ANY(${PAID}::text[])
          FROM owners o JOIN payments y ON y.user_id = o.owner
         WHERE y.kind <> 'SUBSCRIPTION_RENEWAL'
           AND ${notTest(frame, 'y.is_test', null)} AND (${frame.includeTest} OR y.environment = 'PRODUCTION')
      ),
      paying AS (SELECT person, bool_or(paid) AS paid FROM money GROUP BY person),
      people AS (
        SELECT ${group ? key[group] : Prisma.sql`''`} AS key, p.person, p.signed_up,
               coalesce(bool_or(f.step = 'STARTED'), false) AS started,
               coalesce(bool_or(f.step = 'FINISHED'), false) AS finished,
               coalesce(bool_or(f.step IN ('LOCKED', 'AD', 'COINS', 'PLAN')), false) AS locked,
               coalesce(bool_or(f.step = 'AD'), false) AS ad,
               coalesce(bool_or(f.step = 'COINS'), false) AS coins,
               coalesce(bool_or(f.step = 'PLAN'), false) AS plan
          FROM persons p
          LEFT JOIN came c ON c.person = p.person
          LEFT JOIN facts f ON f.person = p.person AND ${oneTitle}
         WHERE NOT EXISTS (SELECT 1 FROM touches b WHERE b.person = p.person AND b.is_bot)
           AND ${seriesId ? Prisma.sql`f.person IS NOT NULL` : Prisma.sql`true`}
           AND ${source ? Prisma.sql`coalesce(c.source, 'unknown') = ${source}` : Prisma.sql`true`}
         GROUP BY 1, p.person, p.signed_up
      )
      SELECT n.key,
             count(*)::int AS visitors,
             count(*) FILTER (WHERE n.started)::int AS started_first,
             count(*) FILTER (WHERE n.finished)::int AS finished_first,
             count(*) FILTER (WHERE n.locked)::int AS reached_locked,
             count(*) FILTER (WHERE n.ad OR n.coins OR n.plan)::int AS opened,
             count(*) FILTER (WHERE n.ad)::int AS opened_by_ad,
             count(*) FILTER (WHERE n.coins)::int AS opened_by_coins,
             count(*) FILTER (WHERE n.plan)::int AS opened_by_plan,
             count(*) FILTER (WHERE n.signed_up)::int AS signed_up,
             count(m.person)::int AS started_payment,
             count(*) FILTER (WHERE m.paid)::int AS paid
        FROM people n
        LEFT JOIN paying m ON m.person = n.person
       GROUP BY n.key
       ORDER BY ${group === 'DAY' ? Prisma.sql`n.key DESC` : Prisma.sql`count(*) DESC, n.key NULLS LAST`}
       LIMIT ${MAX_ROWS}`;
  }

  /**
   * Visits without consent to statistics: the platform knows that they were and which link led here, not whose they were.
   * A visit whose person said yes later has a copy with the person (`linkedCopyId`) and is not one of them any more.
   */
  private async unlinked(frame: Frame, { seriesId, source }: Filter): Promise<number> {
    const [row] = await this.prisma.replica.$queryRaw<{ visits: number }[]>`
      SELECT count(*)::int AS visits
        FROM attribution_touches t
       WHERE t.visitor_key IS NULL AND t.user_id IS NULL AND t.guest_session_id IS NULL
         AND NOT t.is_bot AND ${notTest(frame, 't.is_test', null)}
         AND t.occurred_at >= ${frame.startsAt} AND t.occurred_at < ${frame.endsAt}
         AND NOT EXISTS (SELECT 1 FROM attribution_touches c WHERE c.id = md5('linked:' || t.id::text)::uuid)
         AND ${source ? Prisma.sql`coalesce(t.utm_source, t.referrer_host, 'direct') = ${source}` : Prisma.sql`true`}
         AND ${
           seriesId
             ? Prisma.sql`EXISTS (SELECT 1 FROM series s WHERE s.id = ${seriesId}::uuid
                                   AND ${landingNumber('t.landing_path')} = ${SERIES_NUMBER})`
             : Prisma.sql`true`
         }`;
    return row?.visits ?? 0;
  }

  private async titles(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const known = ids.filter((id) => id !== null);
    if (known.length === 0) return new Map();
    const rows = await this.prisma.replica.$queryRaw<{ id: string; title: string }[]>`
      SELECT DISTINCT ON (s.id) s.id::text AS id, t.title
        FROM series s JOIN series_translations t ON t.series_id = s.id
       WHERE s.id = ANY(${known}::uuid[])
       ORDER BY s.id, (t.language_code = s.original_language_code) DESC, t.language_code`;
    return new Map(rows.map(({ id, title }) => [id, title]));
  }
}

/** The number at the end of the id of `series s`, which its public address names (catalog/slugs.ts). */
const SERIES_NUMBER = Prisma.sql`(('x' || right(s.id::text, 8))::bit(32)::bigint & 1073741823)`;

/** The same number out of `/ru/series/rank-ash-4bf3rz/ep/1`. Null for a page that belongs to no title. */
const landingNumber = (path: string): Prisma.Sql => Prisma.sql`(
  SELECT sum((strpos(${BASE32}, substr(code.id, n, 1)) - 1)::bigint << (5 * (6 - n)))::bigint
    FROM (SELECT substring(${Prisma.raw(path)} from '/series/(?:[^/]*-)?([0-9a-hjkmnp-tv-z]{6})(?:/|$)') AS id) code,
         generate_series(1, 6) n
   WHERE code.id IS NOT NULL)`;

const counts = (row: CountRow, money: boolean): ViewerFunnelCounts => ({
  visitors: row.visitors,
  startedFirst: row.started_first,
  finishedFirst: row.finished_first,
  reachedLocked: row.reached_locked,
  opened: row.opened,
  openedByAd: row.opened_by_ad,
  openedByCoins: row.opened_by_coins,
  openedByPlan: row.opened_by_plan,
  signedUp: row.signed_up,
  startedPayment: money ? row.started_payment : null,
  paid: money ? row.paid : null,
});
