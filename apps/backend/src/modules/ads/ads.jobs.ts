import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { JobHandler, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { DAY, addMs, dateInZone } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { isAdmobSampleUnit } from './admob';
import { AdmobReporting } from './admob-reporting';

const BATCH = 500;
/** AdMob revises its estimates for a few days, so every run imports these days again. */
const REVENUE_DAYS = 3;

/**
 * Every 5 minutes: attempts and ad sessions whose time ran out without a proof (BR-502, TV-43). A proof that was signed
 * in time and arrives later still turns an EXPIRED attempt into an unlock (BR-507), so the job need not wait for it.
 */
@Injectable()
@JobHandler('ads.expire-attempts')
export class ExpireAttemptsHandler implements JobHandlerOf<'ads.expire-attempts'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async handle(): Promise<void> {
    const now = this.clock.now();
    await inBatches(
      () => this.prisma.$executeRaw`
        UPDATE rewarded_unlocks SET status = 'EXPIRED', failure_code = 'VERIFICATION_TIMEOUT', updated_at = now()
         WHERE id IN (SELECT id FROM rewarded_unlocks
                       WHERE status IN ('PENDING', 'AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING') AND expires_at <= ${now}
                       ORDER BY expires_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)`,
    );
    await inBatches(
      () => this.prisma.$executeRaw`
        UPDATE ad_sessions SET status = 'EXPIRED', updated_at = now()
         WHERE id IN (SELECT id FROM ad_sessions WHERE status = 'OPEN' AND expires_at <= ${now}
                       ORDER BY expires_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)`,
    );
  }
}

/** Runs `update` until a run changes less than a full batch. */
async function inBatches(update: () => Promise<number>): Promise<void> {
  let changed: number;
  do changed = await update();
  while (changed === BATCH);
}

/**
 * Daily: counters whose number differs from the slots that rows really hold (`app_reward_counter_breaks`). A break means
 * a bug or a manual change; it raises an alert. Finance stores the run in its reconciliation once it reads this module.
 */
@Injectable()
@JobHandler('ads.counter-check')
export class CounterCheckHandler implements JobHandlerOf<'ads.counter-check'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
  ) {}

  async handle(): Promise<void> {
    const from = addMs(this.clock.now(), -2 * DAY);
    const breaks = await this.prisma.$queryRaw<{ counterId: string; used: number; slotsFound: number }[]>`
      SELECT counter_id AS "counterId", used, slots_found AS "slotsFound"
        FROM app_reward_counter_breaks(${from}::date)`;
    if (breaks.length > 0) this.metrics.alert('ads.reward_counter_breaks', { count: breaks.length, breaks });
  }
}

/**
 * Daily: the estimated earnings of AdMob, one row per day, ad unit and country (`ad_revenue_daily`). A run replaces the
 * estimates of the last days and never touches a confirmed amount. Rows of test units are kept apart as `is_test`.
 * Without the credentials of the AdMob API it imports nothing and calls nobody.
 */
@Injectable()
@JobHandler('ads.revenue-import')
export class RevenueImportHandler implements JobHandlerOf<'ads.revenue-import'> {
  private readonly logger = new Logger(RevenueImportHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly reporting: AdmobReporting,
  ) {}

  async handle(): Promise<void> {
    const now = this.clock.now();
    const report = await this.reporting.report(
      dateInZone(addMs(now, -REVENUE_DAYS * DAY), 'UTC'),
      dateInZone(addMs(now, -DAY), 'UTC'),
    );
    if (report.status === 'AWAITING_CONFIGURATION') {
      this.logger.log('The AdMob report awaits configuration; nothing was imported');
      return;
    }
    const testUnits = await this.prisma.adPlacement.findMany({
      where: { network: 'ADMOB', isTestUnit: true },
      select: { adUnitId: true },
    });
    const isTestUnit = (adUnitId: string) =>
      isAdmobSampleUnit(adUnitId) || testUnits.some((unit) => unit.adUnitId === adUnitId);
    await this.prisma.inTransaction(
      async (tx) => {
        for (const row of report.rows) {
          const key = {
            date: new Date(`${row.date}T00:00:00Z`),
            network: 'ADMOB' as const,
            adUnitId: row.adUnitId,
            countryCode: row.countryCode,
          };
          const estimate = {
            platform: row.platform,
            format: row.format,
            requests: row.requests,
            impressions: row.impressions,
            clicks: row.clicks,
            estimatedEarningsMicros: row.estimatedEarningsMicros,
            currency: row.currency,
            isTest: isTestUnit(row.adUnitId),
            importedAt: now,
          };
          await tx.adRevenueDaily.upsert({
            where: { date_network_adUnitId_countryCode: key },
            create: { ...key, ...estimate },
            update: estimate,
          });
        }
      },
      { timeoutMs: 5 * 60_000 },
    );
    this.logger.log({ rows: report.rows.length, skipped: report.skipped }, 'AdMob estimates imported');
  }
}
