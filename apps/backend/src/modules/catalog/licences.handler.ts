import type { EpisodeStatus } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { PortsService } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs, dateInZone, iso } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { MediaAssetsService } from '../media/media-assets.service';
import { ASSET_RIGHTS, type AssetRightsPort, type LicenceEnd } from '../media/media.types';
import { lockEpisode } from './catalog.locks';
import { CatalogService } from './catalog.service';

/** Days before the end of a licence on which the people who run the catalogue hear about it (BR-1325: 30 days ahead). */
export const WARNING_DAYS: readonly number[] = [30, 7, 1];
/**
 * How far back `rights.expire` looks for ends it has not handled yet. An older end was seen by an earlier run, and no
 * episode can go live with an ended licence since, because publication checks the licence. A record changed within the
 * window is read whatever its end, so an end corrected into the past is not missed.
 */
export const EXPIRY_LOOKBACK_MS = 7 * DAY;
/** Audit action of a warning sent. It remembers which threshold of which end was announced. */
export const LICENCE_WARNING = 'rights.licence.warn';

/**
 * The jobs `rights.expire` and `rights.warn` (BR-1325). `rights` knows the licences, but only the catalogue may change
 * the state of an episode (ARCHITECTURE 3.3), so both jobs run here and ask `rights` through its port.
 */
@Injectable()
export class LicencedEpisodes {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assets: MediaAssetsService,
    private readonly ports: PortsService,
  ) {}

  get rights(): AssetRightsPort {
    return this.ports.require<AssetRightsPort>(ASSET_RIGHTS);
  }

  /** Episodes in one of these states that still use one of the files, with the licences of their own files. */
  async using(
    licences: readonly LicenceEnd[],
    states: readonly EpisodeStatus[],
  ): Promise<Map<string, LicenceEnd[]>> {
    const byAsset = new Map(licences.map((licence) => [licence.assetId, licence]));
    const candidates = await this.assets.episodesWith([...byAsset.keys()]);
    const episodes = await this.prisma.episode.findMany({
      where: { id: { in: candidates }, status: { in: [...states] }, deletedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const result = new Map<string, LicenceEnd[]>();
    for (const { id } of episodes) {
      // A replaced cut or track keeps its rows, but the episode no longer needs its file.
      const own = (await this.assets.ofEpisode(id)).flatMap((assetId) => byAsset.get(assetId) ?? []);
      if (own.length > 0) result.set(id, own);
    }
    return result;
  }

  /** The reason of an unpublication. The day of each end is the one of the platform's calendar, as in the warnings. */
  async describe(licences: readonly LicenceEnd[], zone: string): Promise<string> {
    const names = await this.assets.names(licences.map(({ assetId }) => assetId));
    return licences
      .map(
        ({ assetId, endsAt }) =>
          `The licence of ${names.get(assetId) ?? assetId} ended on ${dateInZone(endsAt, zone)}`,
      )
      .join('; ');
  }
}

/** Every 5 minutes: a public episode whose file lost its licence goes offline at once. */
@Injectable()
@JobHandler('rights.expire')
export class LicenceExpiryHandler implements JobHandlerOf<'rights.expire'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
    private readonly catalog: CatalogService,
    private readonly assets: MediaAssetsService,
    private readonly settings: SettingsService,
    private readonly episodes: LicencedEpisodes,
  ) {}

  async handle(_data: object, { signal, logger }: JobContext): Promise<void> {
    const now = this.clock.now();
    const since = addMs(now, -EXPIRY_LOOKBACK_MS);
    const ended = await this.episodes.rights.licencesEnding({
      after: since,
      until: now,
      changedAfter: since,
    });
    if (ended.length === 0) return;
    const affected = await this.episodes.using(ended, ['PUBLISHED']);
    const zone = await this.settings.get('platform.time_zone');
    const failures: unknown[] = [];
    for (const episodeId of affected.keys()) {
      if (signal.aborted) break;
      try {
        await this.takeOffline(episodeId, now, zone);
      } catch (error) {
        // One episode must not keep the others online. The retry of the job tries it again.
        logger.error({ err: error, episodeId }, 'An episode without a licence could not be taken offline');
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  private async takeOffline(episodeId: string, now: Date, zone: string): Promise<void> {
    const taken = await this.prisma.inTransaction(async (tx) => {
      const episode = await lockEpisode(tx, episodeId);
      if (episode?.status !== 'PUBLISHED') return null;
      // Asked again under the lock: somebody may have extended the licence or replaced the file meanwhile.
      const used = await this.assets.ofEpisode(episodeId);
      const ended = await this.episodes.rights.licencesEnding({ until: now, assetIds: used });
      if (ended.length === 0) return null;
      const reason = await this.episodes.describe(ended, zone);
      await this.catalog.transitionEpisode(tx, episodeId, 'UNPUBLISHED', { reason, reasonCode: 'LEGAL' });
      return ended;
    });
    if (taken) {
      this.metrics.alert('rights.licence-ended', {
        episodeId,
        assetIds: taken.map(({ assetId }) => assetId),
      });
    }
  }
}

interface Warning {
  licence: LicenceEnd;
  /** The threshold of WARNING_DAYS that the licence has reached. */
  thresholdDays: number;
  daysLeft: number;
  episodeIds: string[];
}

/**
 * Every night: a licence of a file that a public or scheduled episode needs has reached 30, 7 or 1 days before its end,
 * in the platform's calendar. Each threshold of an end is announced once, also when the night it was reached passed
 * without the job or the licence was recorded later: then the nearest threshold is announced at the next run. Until
 * notifications exist (U-06) the warning is an alert of the platform; the audit record remembers it.
 */
@Injectable()
@JobHandler('rights.warn')
export class LicenceWarningHandler implements JobHandlerOf<'rights.warn'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly metrics: MetricsService,
    private readonly settings: SettingsService,
    private readonly episodes: LicencedEpisodes,
  ) {}

  async handle(_data: object, { logger }: JobContext): Promise<void> {
    const now = this.clock.now();
    const zone = await this.settings.get('platform.time_zone');
    const today = Date.parse(dateInZone(now, zone));
    const daysLeft = (licence: LicenceEnd) => (Date.parse(dateInZone(licence.endsAt, zone)) - today) / DAY;
    const reached = (licence: LicenceEnd) =>
      Math.min(...WARNING_DAYS.filter((days) => daysLeft(licence) <= days));
    const ending = (
      await this.episodes.rights.licencesEnding({
        after: now,
        until: addMs(now, (Math.max(...WARNING_DAYS) + 1) * DAY),
      })
    ).filter((licence) => Number.isFinite(reached(licence)));
    if (ending.length === 0) return;
    const affected = await this.episodes.using(ending, ['PUBLISHED', 'SCHEDULED']);
    const due = ending.flatMap((licence): Warning[] => {
      const episodeIds = [...affected].flatMap(([episodeId, own]) =>
        own.some(({ recordId }) => recordId === licence.recordId) ? [episodeId] : [],
      );
      if (episodeIds.length === 0) return [];
      return [{ licence, thresholdDays: reached(licence), daysLeft: daysLeft(licence), episodeIds }];
    });
    if (due.length === 0) return;
    const sent = await this.prisma.inTransaction(async (tx) => {
      // Two runs at once would both find the threshold unannounced.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${LICENCE_WARNING}, 0))`;
      const earlier = await this.announced(
        tx,
        due.map(({ licence }) => licence.recordId),
      );
      const fresh = due.filter(
        ({ licence, thresholdDays }) =>
          !earlier.some(
            (before) =>
              before.recordId === licence.recordId &&
              before.endsAt === iso(licence.endsAt) &&
              before.thresholdDays <= thresholdDays,
          ),
      );
      for (const warning of fresh) {
        this.audit.record(tx, {
          action: LICENCE_WARNING,
          entityType: 'copyright_record',
          entityId: warning.licence.recordId,
          after: facts(warning),
        });
      }
      return fresh;
    });
    for (const warning of sent) {
      this.metrics.alert('rights.licence-ending', facts(warning));
      logger.warn(facts(warning), 'A licence ends soon; its episodes go offline at that moment');
    }
  }

  /** The thresholds already announced for these records, with the end they were announced for. */
  private async announced(
    tx: Tx,
    recordIds: readonly string[],
  ): Promise<{ recordId: string; endsAt: string; thresholdDays: number }[]> {
    const rows = await tx.auditLog.findMany({
      where: {
        action: LICENCE_WARNING,
        entityType: 'copyright_record',
        entityId: { in: [...new Set(recordIds)] },
        result: 'SUCCESS',
      },
      select: { entityId: true, after: true },
    });
    return rows.flatMap(({ entityId, after }) => {
      const { endsAt, thresholdDays } = (after ?? {}) as { endsAt?: unknown; thresholdDays?: unknown };
      return entityId && typeof endsAt === 'string' && typeof thresholdDays === 'number'
        ? [{ recordId: entityId, endsAt, thresholdDays }]
        : [];
    });
  }
}

const facts = ({ licence, thresholdDays, daysLeft, episodeIds }: Warning) => ({
  recordId: licence.recordId,
  assetId: licence.assetId,
  endsAt: iso(licence.endsAt),
  thresholdDays,
  daysLeft,
  episodeIds,
});
