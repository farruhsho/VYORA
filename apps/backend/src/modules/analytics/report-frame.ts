import { permissionScope, type AnalyticsFilter, type AnalyticsMeta } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { SettingsService } from '../../kernel/settings/settings.service';
import { MINUTE, dateInZone, iso } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { shiftDay } from './series-stats';

/** A report covers at most this many days (contract: AnalyticsFilter). */
export const MAX_REPORT_DAYS = 366;
/** Without dates a report shows the last seven days, today included. */
export const DEFAULT_REPORT_DAYS = 7;

/** The period of one report, its instants and who may see what in it. */
export interface Frame {
  from: string;
  to: string;
  zone: string;
  /** Today in `zone`. Days after it have no data yet. */
  today: string;
  /** First instant of `from` and the first instant after `to`. */
  startsAt: Date;
  endsAt: Date;
  includeTest: boolean;
  now: Date;
  filter: Partial<AnalyticsFilter>;
}

export type MoneyAccess = AnalyticsMeta['money'];

/** Days of the period that have started: `to` may lie in the future. */
export const elapsedDays = (frame: Frame): number => {
  const last = frame.to < frame.today ? frame.to : frame.today;
  return last < frame.from ? 0 : daysBetween(frame.from, last) + 1;
};

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The same number of days right before the period. */
export const previousPeriod = (frame: Frame): { from: string; to: string } => {
  const length = daysBetween(frame.from, frame.to) + 1;
  return { from: shiftDay(frame.from, -length), to: shiftDay(frame.from, -1) };
};

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/**
 * Period, time zone and test data of a report (BI-006, BI-007). Every report of this module starts here, so that the rules
 * for test rows and for money are the same everywhere.
 */
@Injectable()
export class ReportFrames {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async frame(actor: UserActor, filter: Partial<AnalyticsFilter>): Promise<Frame> {
    const includeTest = filter.includeTest === true;
    // Test rows are shown only to whoever may see them, and then with the banner of meta.includesTest.
    if (includeTest && permissionScope(actor.permissions, 'analytics.test_data.read') === null)
      throw new AppError('FORBIDDEN', { permission: 'analytics.test_data.read' });
    const zone = filter.timeZone ?? 'UTC';
    const now = this.clock.now();
    const today = dateInZone(now, zone);
    const to = filter.to ?? today;
    const from = filter.from ?? shiftDay(to, -(DEFAULT_REPORT_DAYS - 1));
    if (from > to) throw invalid('query.from', 'The first day is after the last day');
    if (daysBetween(from, to) + 1 > MAX_REPORT_DAYS)
      throw invalid('query.from', `A report covers at most ${MAX_REPORT_DAYS} days`);
    return { ...(await this.bounds(from, to, zone)), today, includeTest, now, filter, zone };
  }

  /** The same frame for other days, for example the period before. */
  async shifted(frame: Frame, from: string, to: string): Promise<Frame> {
    return { ...frame, ...(await this.bounds(from, to, frame.zone)) };
  }

  private async bounds(from: string, to: string, zone: string) {
    const [row] = await this.prisma.replica.$queryRaw<{ starts_at: Date; ends_at: Date }[]>`
      SELECT (${from}::date)::timestamp AT TIME ZONE ${zone} AS starts_at,
             (${to}::date + 1)::timestamp AT TIME ZONE ${zone} AS ends_at`;
    return { from, to, startsAt: row!.starts_at, endsAt: row!.ends_at };
  }

  /** Money is the owner's: `finance.report.read` and a recent confirmation of the password (G-REAUTH). */
  async money(actor: UserActor): Promise<MoneyAccess> {
    if (permissionScope(actor.permissions, 'finance.report.read') === null) return 'NOT_PERMITTED';
    const minutes = await this.settings.get('auth.reauth_report_max_age_min');
    const fresh = this.clock.now().getTime() - actor.authenticatedAt.getTime() <= minutes * MINUTE;
    return fresh ? 'SHOWN' : 'REAUTH_REQUIRED';
  }

  /**
   * BR-858: every look at the owner's money is evidence, here as in the financial reports (the same action). Called by a
   * report only when its answer holds money, so the reports without money stay free of the global lock of the chain.
   */
  async recordMoneyLook(report: string, frame: Frame): Promise<void> {
    const after = JSON.parse(
      JSON.stringify({
        report,
        from: frame.from,
        to: frame.to,
        timeZone: frame.zone,
        includeTest: frame.includeTest,
        filter: frame.filter,
      }),
    ) as Prisma.InputJsonObject;
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: 'finance.report.view',
        entityType: 'finance_report',
        entityId: null,
        after,
      });
    });
  }

  async meta(frame: Frame, money: MoneyAccess): Promise<AnalyticsMeta> {
    const [row] = await this.prisma.replica.$queryRaw<{ at: Date | null }[]>`
      SELECT max(occurred_at) AS at FROM analytics_events
       WHERE occurred_at <= ${frame.now} AND (${frame.includeTest} OR NOT is_test)`;
    return {
      from: frame.from,
      to: frame.to,
      timeZone: frame.zone,
      includesTest: frame.includeTest,
      generatedAt: iso(frame.now),
      dataUntil: row?.at ? iso(row.at) : null,
      money,
    };
  }
}

/**
 * DAU, WAU, MAU and retention count UTC days, whatever the time zone of the report (contract METRICS, PRD 1.1). The days
 * of the period are taken as UTC days for them, so the owner in Bishkek, a phone in another zone and the rollup agree.
 */
export const utcToday = (frame: Frame): string => dateInZone(frame.now, 'UTC');

/** First instant of the UTC day `from` and the first instant after the UTC day `to`. */
export const utcBounds = (from: string, to: string): { startsAt: Date; endsAt: Date } => ({
  startsAt: new Date(`${from}T00:00:00.000Z`),
  endsAt: new Date(`${shiftDay(to, 1)}T00:00:00.000Z`),
});

// ---- pieces of SQL ------------------------------------------------------------------------------

/** Rows of test accounts and rows marked as test stay out unless the report includes test data. */
export const notTest = (frame: Frame, row: string | null, user: string | null): Prisma.Sql => {
  const parts: Prisma.Sql[] = [];
  if (row) parts.push(Prisma.sql`NOT ${Prisma.raw(row)}`);
  if (user) parts.push(Prisma.sql`${Prisma.raw(user)} IS NOT TRUE`);
  if (parts.length === 0) return Prisma.sql`true`;
  return Prisma.sql`(${frame.includeTest} OR (${Prisma.join(parts, ' AND ')}))`;
};

/**
 * Condition on a `watch_history` row: a view opened by a rewarded ad counts only when a real unlock is behind it.
 * watch_history has no test flag of its own, and on a development stand the TEST ad (always `is_test`) opens episodes for
 * real people and guests too (grants.repository, BR-801). Without this, such views would count as real ones while their
 * unlocks are left out as test rows. In production a test unlock opens nothing for a real person, so nothing changes there.
 */
export const realAdView = (frame: Frame, alias = 'w'): Prisma.Sql => {
  if (frame.includeTest) return Prisma.sql`true`;
  const w = Prisma.raw(alias);
  return Prisma.sql`(${w}.access_source <> 'AD_UNLOCK' OR EXISTS (
      SELECT 1 FROM rewarded_unlocks ar
       WHERE ar.user_id = ${w}.user_id AND NOT ar.is_test AND ar.unlocked_at IS NOT NULL
         AND ((ar.scope = 'EPISODE' AND ar.episode_id = ${w}.episode_id)
           OR (ar.scope = 'FILM' AND ar.series_id = ${w}.series_id)
           OR (ar.scope = 'SEASON' AND ar.season_id = (SELECT ae.season_id FROM episodes ae WHERE ae.id = ${w}.episode_id))
           OR (ar.scope = 'BUNDLE' AND ${w}.series_id = ANY (ar.covered_series_ids)))
    ) OR EXISTS (
      SELECT 1 FROM guest_ad_unlocks ag
       WHERE NOT ag.is_test AND ag.unlocked_at IS NOT NULL
         AND (ag.guest_session_id = ${w}.guest_session_id
           OR ag.guest_session_id IN (SELECT gs.id FROM guest_sessions gs WHERE gs.merged_into_user_id = ${w}.user_id))
         AND ((ag.scope = 'EPISODE' AND ag.episode_id = ${w}.episode_id) OR (ag.scope = 'FILM' AND ag.series_id = ${w}.series_id))
    ))`;
};

/** Columns of a table that the filters of the contract apply to. A missing column means the filter does not apply. */
export interface FilterColumns {
  platform?: string;
  country?: string;
  language?: string;
  series?: string;
}

export const filterSql = (frame: Frame, columns: FilterColumns): Prisma.Sql => {
  const { platform, countryCode, languageCode, seriesId } = frame.filter;
  const parts: Prisma.Sql[] = [];
  if (columns.platform && platform?.length)
    parts.push(Prisma.sql`${Prisma.raw(columns.platform)}::text = ANY(${[...platform]}::text[])`);
  if (columns.country && countryCode?.length)
    parts.push(Prisma.sql`${Prisma.raw(columns.country)}::text = ANY(${[...countryCode]}::text[])`);
  if (columns.language && languageCode?.length)
    parts.push(Prisma.sql`${Prisma.raw(columns.language)}::text = ANY(${[...languageCode]}::text[])`);
  if (columns.series && seriesId) parts.push(Prisma.sql`${Prisma.raw(columns.series)} = ${seriesId}::uuid`);
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`true`;
};

/** True when a filter is set that this source cannot apply: its numbers would be for everything, so they are not shown. */
export const unfilterable = (frame: Frame, columns: FilterColumns): boolean => {
  const { platform, countryCode, languageCode, seriesId } = frame.filter;
  return (
    (!columns.platform && Boolean(platform?.length)) ||
    (!columns.country && Boolean(countryCode?.length)) ||
    (!columns.language && Boolean(languageCode?.length)) ||
    (!columns.series && Boolean(seriesId))
  );
};

/** Share with null for an empty base: "nothing to divide" is not zero. */
export const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export const num = (value: number | bigint | string | null | undefined): number =>
  value === null || value === undefined ? 0 : Number(value);
