import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { contentHash } from '../util/canonical-json';
import { reportError } from '../telemetry/telemetry';

/** Every metric of the backend. Add a name here before using it; a typo would otherwise create a silent new series. */
export const METRICS = [
  'http.requests',
  'http.errors',
  'http.duration_ms',
  'http.rate_limited',
  'contract.response_mismatch',
  'audit.missing_entry',
  'alerts.raised',
  'auth.sign_in',
  'jobs.completed',
  'jobs.failed',
  'jobs.dead_lettered',
  'jobs.duration_ms',
  'mail.sent',
  'mail.failed',
  'webhooks.received',
  'webhooks.duplicate',
  'webhooks.rejected',
  'webhooks.dead',
  'analytics.accepted',
  'analytics.rejected',
  'storage.errors',
  'outbound.blocked',
  'playback.token_ms',
  'ai.attempts',
  'ai.cost_micros_usd',
  'payments.errors',
] as const;
export type MetricName = (typeof METRICS)[number];
export type MetricLabels = Record<string, string>;

interface Series {
  metric: MetricName;
  labels: MetricLabels;
  count: number;
  sum: number;
  max: number;
}

const FLUSH_INTERVAL_MS = 60_000;

/**
 * Counters and timings, added up in memory and written once a minute to `metric_samples`, where the system health screen
 * reads them. Labels have few values: route id, queue, provider, code. Never an id of a user or an episode.
 */
@Injectable()
export class MetricsService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Metrics');
  private series = new Map<string, Series>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.isTest) return;
    this.timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    this.timer.unref();
  }

  async close(): Promise<void> {
    if (!this.timer) return;
    clearInterval(this.timer);
    await this.flush();
  }

  count(metric: MetricName, labels: MetricLabels = {}, by = 1): void {
    const series = this.seriesOf(metric, labels);
    series.count += by;
    series.sum += by;
  }

  observe(metric: MetricName, value: number, labels: MetricLabels = {}): void {
    const series = this.seriesOf(metric, labels);
    series.count += 1;
    series.sum += value;
    series.max = Math.max(series.max, value);
  }

  /** Something a person must look at now. */
  alert(name: string, info: Record<string, unknown> = {}): void {
    this.logger.error({ alert: name, ...info }, `ALERT ${name}`);
    this.count('alerts.raised', { name });
    reportError(new Error(`ALERT ${name}`), { alert: name });
  }

  error(error: unknown, tags: Record<string, string> = {}): void {
    reportError(error, tags);
  }

  /** Sum of a counter in memory, for tests and health checks. */
  total(metric: MetricName, labels: MetricLabels = {}): number {
    let total = 0;
    for (const series of this.series.values()) {
      if (series.metric !== metric) continue;
      if (Object.entries(labels).every(([key, value]) => series.labels[key] === value)) total += series.sum;
    }
    return total;
  }

  async flush(now: Date = new Date()): Promise<void> {
    const batch = [...this.series.values()];
    this.series = new Map();
    if (batch.length === 0) return;
    const sampledAt = new Date(Math.floor(now.getTime() / FLUSH_INTERVAL_MS) * FLUSH_INTERVAL_MS);
    const isTest = !this.config.isProduction;
    const rows = batch.flatMap((series) => {
      const dimensions = { ...series.labels, process: `${this.config.processRole}-${process.pid}` };
      const row = (metric: string, value: number) => ({
        sampledAt,
        metric,
        dimensionsKey: contentHash(dimensions),
        dimensions,
        value: value.toFixed(4),
        isTest,
      });
      return series.metric.endsWith('_ms')
        ? [
            row(`${series.metric}.count`, series.count),
            row(`${series.metric}.avg`, series.sum / series.count),
            row(`${series.metric}.max`, series.max),
          ]
        : [row(series.metric, series.sum)];
    });
    try {
      await this.prisma.metricSample.createMany({ data: rows, skipDuplicates: true });
    } catch (error) {
      this.logger.warn({ err: error }, 'Metric samples were not stored');
    }
  }

  private seriesOf(metric: MetricName, labels: MetricLabels): Series {
    const key = `${metric}|${Object.keys(labels)
      .sort()
      .map((name) => `${name}=${labels[name]}`)
      .join('|')}`;
    let series = this.series.get(key);
    if (!series) {
      series = { metric, labels, count: 0, sum: 0, max: 0 };
      this.series.set(key, series);
    }
    return series;
  }
}
