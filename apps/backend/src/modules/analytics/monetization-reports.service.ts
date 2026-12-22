import type {
  AnalyticsAdsReport,
  AnalyticsFilter,
  AnalyticsRewardedUnlockReport,
  AnalyticsSubscriptionsReport,
  MetricStatus,
  MetricUsdEstimate,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { UserActor } from '../../kernel/context/actor';
import { PrismaService } from '../../prisma/prisma.service';
import { ReportFrames, elapsedDays, filterSql, notTest, num, ratio, type Frame } from './report-frame';

type NetworkRow = NonNullable<AnalyticsAdsReport['earnings']>['networks'][number];

/** Refused for risk, a wrong user, a late or an invalidated proof (brief 6 "suspicious"). */
const SUSPICIOUS_CODES = ['RISK_REJECTED', 'SESSION_MISMATCH', 'LATE_CALLBACK', 'PROVIDER_INVALIDATED'];
const REWARDED_FORMATS = ['REWARDED', 'REWARDED_INTERSTITIAL'];
const MICROS = 1_000_000;

interface AdMoney {
  confirmed: number;
  estimatedOpen: number;
  estimatedFinalized: number;
  rows: number;
  openRows: number;
  otherCurrencyRows: number;
  importedAt: Date | null;
}

/**
 * Rewarded unlocks, ads and plans (brief 6, A20, A21). Counts come from the server's own rows (rewarded_unlocks,
 * guest_ad_unlocks, ad_sessions, advertising_events, subscriptions, entitlements), never from what an app says.
 * Ad income is three separate figures: what the networks confirmed, what they estimate, and the impressions behind them;
 * they are never added up (BR-890). Amounts in a currency other than USD are not converted here and are left out with a
 * PARTIAL status.
 */
@Injectable()
export class MonetizationReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly frames: ReportFrames,
  ) {}

  async rewardedUnlocks(
    actor: UserActor,
    filter: Partial<AnalyticsFilter>,
  ): Promise<AnalyticsRewardedUnlockReport> {
    const frame = await this.frames.frame(actor, filter);
    const money = await this.frames.money(actor);
    const meta = await this.frames.meta(frame, money);
    const attempts = this.attempts(frame);
    const [[totals], failures, daily, countries, platforms, scopes, titles, episodes, [limits]] =
      await Promise.all([
        this.prisma.replica.$queryRaw<
          {
            requests: number;
            impressions: number;
            verified: number;
            unlocked: number;
            suspicious: number;
            reversed: number;
            users: number;
          }[]
        >`
        WITH a AS (${attempts})
        SELECT count(*)::int AS requests,
               count(*) FILTER (WHERE shown)::int AS impressions,
               count(*) FILTER (WHERE verified)::int AS verified,
               count(*) FILTER (WHERE unlocked)::int AS unlocked,
               count(*) FILTER (WHERE status = 'REJECTED' OR failure_code = ANY(${SUSPICIOUS_CODES}::text[]))::int AS suspicious,
               count(*) FILTER (WHERE status = 'REVERSED')::int AS reversed,
               count(DISTINCT actor) FILTER (WHERE unlocked)::int AS users
          FROM a`,
        this.prisma.replica.$queryRaw<AnalyticsRewardedUnlockReport['failures']>`
        WITH a AS (${attempts})
        SELECT failure_code AS code, count(*)::int AS count FROM a WHERE failure_code IS NOT NULL
         GROUP BY 1 ORDER BY 2 DESC, 1`,
        this.prisma.replica.$queryRaw<{ date: string; unlocked: number; users: number }[]>`
        WITH a AS (${attempts})
        SELECT to_char(unlocked_day, 'YYYY-MM-DD') AS date, count(*)::int AS unlocked,
               count(DISTINCT actor)::int AS users
          FROM a WHERE unlocked GROUP BY 1 ORDER BY 1`,
        this.prisma.replica.$queryRaw<AnalyticsRewardedUnlockReport['countries']>`
        WITH a AS (${attempts})
        SELECT country_code AS "countryCode", count(*)::int AS unlocked FROM a
         WHERE unlocked AND country_code IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1`,
        this.prisma.replica.$queryRaw<AnalyticsRewardedUnlockReport['platforms']>`
        WITH a AS (${attempts})
        SELECT platform, count(*)::int AS unlocked FROM a WHERE unlocked GROUP BY 1 ORDER BY 2 DESC, 1`,
        this.prisma.replica.$queryRaw<AnalyticsRewardedUnlockReport['scopes']>`
        WITH a AS (${attempts})
        SELECT scope, count(*)::int AS unlocked FROM a WHERE unlocked GROUP BY 1 ORDER BY 2 DESC, 1`,
        this.prisma.replica.$queryRaw<AnalyticsRewardedUnlockReport['titles']>`
        WITH a AS (${attempts})
        SELECT s.id::text AS "seriesId", s.content_type AS "contentType", count(*)::int AS unlocked,
               coalesce((SELECT t.title FROM series_translations t WHERE t.series_id = s.id
                 ORDER BY (t.language_code = s.original_language_code) DESC, t.language_code LIMIT 1), '') AS title
          FROM a JOIN series s ON s.id = a.series_id
         WHERE a.unlocked GROUP BY s.id ORDER BY 3 DESC, 1 LIMIT 100`,
        this.prisma.replica.$queryRaw<
          {
            id: string;
            series_id: string;
            series_title: string;
            season_number: number;
            episode_number: number;
            title: string;
            unlocked: number;
          }[]
        >`
        WITH a AS (${attempts})
        SELECT ep.id::text AS id, ep.series_id::text AS series_id, ep.season_number, ep.episode_number,
               count(*)::int AS unlocked,
               coalesce((SELECT t.title FROM series_translations t WHERE t.series_id = s.id
                 ORDER BY (t.language_code = s.original_language_code) DESC, t.language_code LIMIT 1), '') AS series_title,
               coalesce((SELECT t.title FROM episode_translations t WHERE t.episode_id = ep.id
                 ORDER BY (t.language_code = ep.original_language_code) DESC, t.language_code LIMIT 1), '') AS title
          FROM a JOIN episodes ep ON ep.id = a.episode_id JOIN series s ON s.id = ep.series_id
         WHERE a.unlocked GROUP BY ep.id, s.id ORDER BY 5 DESC, 1 LIMIT 100`,
        this.prisma.replica.$queryRaw<{ reached: number; per_day: { date: string; reached: number }[] }[]>`
        WITH c AS (
          SELECT c.reward_day, c.used >= c.daily_limit AS reached
            FROM daily_reward_counters c JOIN users u ON u.id = c.user_id
           WHERE c.reward_day BETWEEN ${frame.from}::date AND ${frame.to}::date
             AND ${notTest(frame, null, 'u.is_test_account')}
             AND ${filterSql(frame, { country: 'u.reward_country_code' })}
        )
        SELECT count(*) FILTER (WHERE reached)::int AS reached,
               coalesce((SELECT json_agg(json_build_object('date', to_char(reward_day, 'YYYY-MM-DD'), 'reached', n) ORDER BY reward_day)
                  FROM (SELECT reward_day, count(*) FILTER (WHERE reached)::int AS n FROM c GROUP BY reward_day) d), '[]') AS per_day
          FROM c`,
      ]);
    const t = totals ?? {
      requests: 0,
      impressions: 0,
      verified: 0,
      unlocked: 0,
      suspicious: 0,
      reversed: 0,
      users: 0,
    };
    const reachedByDay = new Map((limits?.per_day ?? []).map((row) => [row.date, row.reached]));
    const days = [...new Set([...daily.map((row) => row.date), ...reachedByDay.keys()])].sort();
    const elapsed = elapsedDays(frame);
    return {
      meta,
      requests: t.requests,
      impressions: t.impressions,
      verified: t.verified,
      unlocked: t.unlocked,
      failures,
      suspicious: t.suspicious,
      reversed: t.reversed,
      reachedDailyLimit: limits?.reached ?? 0,
      users: t.users,
      averagePerUser: ratio(t.unlocked, t.users),
      averagePerDay: ratio(t.unlocked, elapsed),
      daily: days.map((date) => {
        const row = daily.find((d) => d.date === date);
        return {
          date,
          unlocked: row?.unlocked ?? 0,
          users: row?.users ?? 0,
          reachedLimit: reachedByDay.get(date) ?? 0,
        };
      }),
      countries: countries.map((row) => ({ ...row, countryCode: row.countryCode.trim() })),
      platforms,
      scopes,
      titles,
      episodes: episodes.map((row) => ({
        episode: {
          id: row.id,
          seriesId: row.series_id,
          seriesTitle: row.series_title,
          seasonNumber: row.season_number,
          episodeNumber: row.episode_number,
          title: row.title,
        },
        unlocked: row.unlocked,
      })),
      revenue:
        money === 'SHOWN'
          ? await this.withLook('analytics.rewarded_unlocks', frame, () =>
              this.rewardedRevenue(frame, t.impressions),
            )
          : null,
    };
  }

  async ads(actor: UserActor, filter: Partial<AnalyticsFilter>): Promise<AnalyticsAdsReport> {
    const frame = await this.frames.frame(actor, filter);
    const money = await this.frames.money(actor);
    const meta = await this.frames.meta(frame, money);
    const [[events], rejections] = await Promise.all([
      this.prisma.replica.$queryRaw<
        {
          requests: number;
          loaded: number;
          impressions: number;
          completions: number;
          verified: number;
          credited: number;
        }[]
      >`
        SELECT count(*) FILTER (WHERE a.event_type = 'AD_REQUESTED')::int AS requests,
               count(*) FILTER (WHERE a.event_type = 'AD_LOADED')::int AS loaded,
               count(*) FILTER (WHERE a.event_type = 'AD_IMPRESSION')::int AS impressions,
               count(*) FILTER (WHERE a.event_type = 'AD_COMPLETE')::int AS completions,
               count(*) FILTER (WHERE a.event_type = 'REWARD_VERIFIED')::int AS verified,
               count(*) FILTER (WHERE a.event_type = 'REWARD_CREDITED')::int AS credited
          FROM advertising_events a
          LEFT JOIN users u ON u.id = a.user_id
         WHERE a.occurred_at >= ${frame.startsAt} AND a.occurred_at < ${frame.endsAt}
           AND ${notTest(frame, 'a.is_test', 'u.is_test_account')}
           AND ${filterSql(frame, { platform: 'a.platform', country: 'a.country_code', series: 'a.series_id' })}`,
      this.prisma.replica.$queryRaw<{ reason: string; count: number }[]>`
        SELECT coalesce(s.reject_reason, 'UNKNOWN') AS reason, count(*)::int AS count
          FROM ad_sessions s JOIN users u ON u.id = s.user_id
         WHERE s.status = 'REJECTED' AND s.created_at >= ${frame.startsAt} AND s.created_at < ${frame.endsAt}
           AND ${notTest(frame, 's.is_test', 'u.is_test_account')}
           AND ${filterSql(frame, { platform: 's.platform', country: 's.country_code', series: 's.series_id' })}
         GROUP BY 1 ORDER BY 2 DESC, 1`,
    ]);
    const e = events ?? { requests: 0, loaded: 0, impressions: 0, completions: 0, verified: 0, credited: 0 };
    return {
      meta,
      measured: {
        requests: e.requests,
        impressions: e.impressions,
        fillRatio: ratio(e.loaded, e.requests),
        completions: e.completions,
        verifiedRewards: e.verified,
        creditedRewards: e.credited,
        rejections,
      },
      // The income of the networks is the owner's money, as everywhere else (meta.money says why it is null).
      earnings:
        money === 'SHOWN' ? await this.withLook('analytics.ads', frame, () => this.adEarnings(frame)) : null,
    };
  }

  /** What the networks reported per network and platform: confirmed and estimated apart, never added up (BR-890). */
  private async adEarnings(frame: Frame): Promise<NonNullable<AnalyticsAdsReport['earnings']>> {
    const [networks, configured] = await Promise.all([
      this.prisma.replica.$queryRaw<
        {
          network: string;
          platform: string;
          confirmed: bigint | null;
          estimated_open: bigint | null;
          open_rows: number;
          rows: number;
          other: number;
          imported_at: Date | null;
        }[]
      >`
        SELECT r.network::text AS network, r.platform::text AS platform,
               sum(r.confirmed_earnings_micros) FILTER (WHERE r.currency = 'USD' AND r.confirmed_earnings_micros IS NOT NULL) AS confirmed,
               sum(r.estimated_earnings_micros) FILTER (WHERE r.currency = 'USD' AND r.confirmed_earnings_micros IS NULL) AS estimated_open,
               count(*) FILTER (WHERE r.confirmed_earnings_micros IS NULL)::int AS open_rows,
               count(*)::int AS rows,
               count(*) FILTER (WHERE r.currency <> 'USD')::int AS other,
               max(r.imported_at) AS imported_at
          FROM ad_revenue_daily r
         WHERE r.date BETWEEN ${frame.from}::date AND ${frame.to}::date
           AND ${notTest(frame, 'r.is_test', null)}
           AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code' })}
         GROUP BY 1, 2 ORDER BY 1, 2`,
      this.adNetworksConfigured(),
    ]);
    const rows = networks.reduce((sum, row) => sum + row.rows, 0);
    const open = networks.some((row) => row.open_rows > 0 || row.other > 0);
    const status: MetricStatus =
      rows === 0
        ? configured
          ? 'NO_DATA'
          : 'AWAITING_CONFIGURATION'
        : open || frame.to >= frame.today
          ? 'PARTIAL'
          : 'OK';
    const importedAt = networks.reduce<Date | null>(
      (latest, row) => (row.imported_at && (!latest || row.imported_at > latest) ? row.imported_at : latest),
      null,
    );
    return {
      status,
      asOf: importedAt?.toISOString() ?? null,
      networks: networks.map((row) => ({
        network: row.network as NetworkRow['network'],
        platform: row.platform as NetworkRow['platform'],
        confirmedMicrosUsd: row.confirmed === null ? null : Number(row.confirmed),
        estimate:
          row.estimated_open === null
            ? null
            : estimate(
                Number(row.estimated_open),
                'Earnings the network reported for days it has not finalized',
              ),
      })),
    };
  }

  /** Computes the money of a report and records the look (BR-858). */
  private async withLook<T>(report: string, frame: Frame, compute: () => Promise<T>): Promise<T> {
    const result = await compute();
    await this.frames.recordMoneyLook(report, frame);
    return result;
  }

  async subscriptions(
    actor: UserActor,
    filter: Partial<AnalyticsFilter>,
  ): Promise<AnalyticsSubscriptionsReport> {
    const frame = await this.frames.frame(actor, filter);
    const meta = await this.frames.meta(frame, await this.frames.money(actor));
    const plan = Prisma.sql`en.source IN ('SUBSCRIPTION', 'PREMIUM_PASS')`;
    const people = Prisma.sql`${notTest(frame, 'en.is_test', 'u.is_test_account')} AND ${filterSql(frame, { country: 'u.country_code' })}`;
    const [states, [row]] = await Promise.all([
      this.prisma.replica.$queryRaw<AnalyticsSubscriptionsReport['states']>`
        SELECT en.state, count(*)::int AS count
          FROM entitlements en JOIN users u ON u.id = en.user_id
         WHERE ${plan} AND ${people} AND en.state NOT IN ('PENDING')
         GROUP BY 1 ORDER BY 1`,
      this.prisma.replica.$queryRaw<
        {
          started: number;
          trials: number;
          converted: number;
          ended: number;
          at_start: number;
          recovered: number;
        }[]
      >`
        SELECT
          (SELECT count(*) FROM subscriptions sb JOIN users u ON u.id = sb.user_id
            WHERE sb.created_at >= ${frame.startsAt} AND sb.created_at < ${frame.endsAt} AND sb.status <> 'PENDING'
              AND ${notTest(frame, 'sb.is_test', 'u.is_test_account')}
              AND ${filterSql(frame, { country: 'u.country_code' })})::int AS started,
          (SELECT count(*) FROM subscriptions sb JOIN users u ON u.id = sb.user_id
            WHERE sb.created_at >= ${frame.startsAt} AND sb.created_at < ${frame.endsAt} AND sb.is_trial
              AND ${notTest(frame, 'sb.is_test', 'u.is_test_account')}
              AND ${filterSql(frame, { country: 'u.country_code' })})::int AS trials,
          -- A trial that was paid for: a renewal of a subscription that started as a trial.
          (SELECT count(DISTINCT en.subscription_id) FROM entitlement_events ev
             JOIN entitlements en ON en.id = ev.entitlement_id JOIN users u ON u.id = en.user_id
             JOIN subscriptions sb ON sb.id = en.subscription_id
            WHERE ev.event = 'RENEWED' AND sb.trial_ends_at IS NOT NULL
              AND ev.occurred_at >= ${frame.startsAt} AND ev.occurred_at < ${frame.endsAt} AND ${people})::int AS converted,
          (SELECT count(DISTINCT ev.entitlement_id) FROM entitlement_events ev
             JOIN entitlements en ON en.id = ev.entitlement_id JOIN users u ON u.id = en.user_id
            WHERE ${plan} AND ev.to_state IN ('EXPIRED', 'REVOKED', 'REFUNDED')
              AND ev.occurred_at >= ${frame.startsAt} AND ev.occurred_at < ${frame.endsAt} AND ${people})::int AS ended,
          (SELECT count(*) FROM entitlements en JOIN users u ON u.id = en.user_id
            WHERE ${plan} AND ${people} AND en.state <> 'PENDING'
              AND en.starts_at < ${frame.startsAt}
              AND coalesce(en.access_until, en.grace_ends_at, en.period_end) > ${frame.startsAt})::int AS at_start,
          (SELECT count(DISTINCT ev.entitlement_id) FROM entitlement_events ev
             JOIN entitlements en ON en.id = ev.entitlement_id JOIN users u ON u.id = en.user_id
            WHERE ${plan} AND ev.from_state IN ('GRACE', 'ON_HOLD') AND ev.to_state = 'ACTIVE'
              AND ev.occurred_at >= ${frame.startsAt} AND ev.occurred_at < ${frame.endsAt} AND ${people})::int AS recovered`,
    ]);
    const r = row ?? { started: 0, trials: 0, converted: 0, ended: 0, at_start: 0, recovered: 0 };
    return {
      meta,
      states,
      started: r.started,
      trialsStarted: r.trials,
      trialsConverted: r.converted,
      ended: r.ended,
      churnRatio: ratio(r.ended, r.at_start),
      recovered: r.recovered,
      // Needs the plan prices in USD at the rate of each day (BR-415); the owner's financial reports compute it.
      monthlyRecurringRevenue: null,
    };
  }

  // ---- pieces -----------------------------------------------------------------------------------

  /** Attempts of people and guests that started in the period, as one row shape. */
  private attempts(frame: Frame): Prisma.Sql {
    return Prisma.sql`
      SELECT r.user_id AS actor, r.status::text AS status, r.failure_code::text AS failure_code, r.scope::text AS scope,
             r.platform::text AS platform, r.country_code, r.series_id,
             coalesce(r.episode_id, r.requested_episode_id) AS episode_id,
             r.ad_shown_at IS NOT NULL AS shown, r.verified_at IS NOT NULL AS verified,
             r.unlocked_at IS NOT NULL AND r.status <> 'REVERSED' AS unlocked,
             (r.unlocked_at AT TIME ZONE ${frame.zone})::date AS unlocked_day
        FROM rewarded_unlocks r JOIN users u ON u.id = r.user_id
       WHERE r.created_at >= ${frame.startsAt} AND r.created_at < ${frame.endsAt}
         AND ${notTest(frame, 'r.is_test', 'u.is_test_account')}
         AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code', series: 'r.series_id' })}
      UNION ALL
      SELECT g.guest_session_id, g.status::text, g.failure_code::text, g.scope::text, g.platform::text, g.country_code,
             g.series_id, coalesce(g.episode_id, g.requested_episode_id),
             g.ad_shown_at IS NOT NULL,
             g.status IN ('VERIFIED', 'UNLOCKED', 'REVERSED') OR g.unlocked_at IS NOT NULL,
             g.unlocked_at IS NOT NULL AND g.status = 'UNLOCKED',
             (g.unlocked_at AT TIME ZONE ${frame.zone})::date
        FROM guest_ad_unlocks g
       WHERE g.created_at >= ${frame.startsAt} AND g.created_at < ${frame.endsAt}
         AND ${notTest(frame, 'g.is_test', null)}
         AND ${filterSql(frame, { platform: 'g.platform', country: 'g.country_code', series: 'g.series_id' })}`;
  }

  private async rewardedRevenue(
    frame: Frame,
    impressions: number,
  ): Promise<NonNullable<AnalyticsRewardedUnlockReport['revenue']>> {
    const [row] = await this.prisma.replica.$queryRaw<
      {
        confirmed: bigint | null;
        open: bigint | null;
        finalized: bigint | null;
        rows: number;
        open_rows: number;
        other: number;
        impressions: number;
      }[]
    >`
      SELECT sum(r.confirmed_earnings_micros) FILTER (WHERE r.currency = 'USD') AS confirmed,
             sum(r.estimated_earnings_micros) FILTER (WHERE r.currency = 'USD' AND r.confirmed_earnings_micros IS NULL) AS open,
             sum(r.estimated_earnings_micros) FILTER (WHERE r.currency = 'USD' AND r.confirmed_earnings_micros IS NOT NULL) AS finalized,
             count(*)::int AS rows,
             count(*) FILTER (WHERE r.confirmed_earnings_micros IS NULL)::int AS open_rows,
             count(*) FILTER (WHERE r.currency <> 'USD')::int AS other,
             coalesce(sum(r.impressions), 0)::int AS impressions
        FROM ad_revenue_daily r
       WHERE r.date BETWEEN ${frame.from}::date AND ${frame.to}::date AND r.format::text = ANY(${REWARDED_FORMATS}::text[])
         AND ${notTest(frame, 'r.is_test', null)}
         AND ${filterSql(frame, { platform: 'r.platform', country: 'r.country_code' })}`;
    const money: AdMoney = {
      confirmed: num(row?.confirmed),
      estimatedOpen: num(row?.open),
      estimatedFinalized: num(row?.finalized),
      rows: row?.rows ?? 0,
      openRows: row?.open_rows ?? 0,
      otherCurrencyRows: row?.other ?? 0,
      importedAt: null,
    };
    if (money.rows === 0) {
      const configured = await this.adNetworksConfigured();
      return {
        status: configured ? 'NO_DATA' : 'AWAITING_CONFIGURATION',
        confirmedMicrosUsd: null,
        estimated: null,
        finalizedDaysFirstReportedMicrosUsd: null,
        ecpm: null,
      };
    }
    const reported = money.estimatedOpen + money.estimatedFinalized;
    const networkImpressions = row?.impressions ?? 0;
    return {
      status: money.openRows > 0 || money.otherCurrencyRows > 0 || frame.to >= frame.today ? 'PARTIAL' : 'OK',
      confirmedMicrosUsd: money.rows > money.openRows ? money.confirmed : null,
      estimated:
        money.openRows > 0
          ? estimate(
              money.estimatedOpen,
              'Earnings the networks reported for the days they have not finalized',
            )
          : null,
      finalizedDaysFirstReportedMicrosUsd: money.rows > money.openRows ? money.estimatedFinalized : null,
      ecpm:
        networkImpressions > 0
          ? estimate(
              Math.round((reported / networkImpressions) * 1000),
              `Reported rewarded earnings / ${networkImpressions} impressions of the network reports x 1000 (server count: ${impressions})`,
            )
          : null,
    };
  }

  /** A network that is set up but has not reported yet is "no data"; none set up is "awaiting configuration" (D-007). */
  private async adNetworksConfigured(): Promise<boolean> {
    const count = await this.prisma.adProvider.count({ where: { status: { in: ['ACTIVE', 'SANDBOX'] } } });
    return count > 0;
  }
}

const estimate = (amountMicrosUsd: number, method: string): MetricUsdEstimate => ({
  amountMicrosUsd: Math.round(amountMicrosUsd),
  basis: 'ESTIMATED',
  method,
});

export const microsToUsd = (micros: number): number => micros / MICROS;
