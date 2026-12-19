import { createHash, randomUUID } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { PortsService } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, addMs } from '../../kernel/util/time';
import { MediaAssetsService } from '../media/media-assets.service';
import { ASSET_RIGHTS, type AssetRightsPort } from '../media/media.types';
import { EXPIRY_LOOKBACK_MS, LICENCE_WARNING } from './licences.handler';
import { publishTitle } from './published-title.fixture-spec';

let app: TestApp;
let alert: jest.SpyInstance;
beforeAll(async () => {
  app = await TestApp.start();
  app.clock.set(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
  alert = jest.spyOn(app.get(MetricsService), 'alert');
});
afterAll(() => app.close());
beforeEach(() => alert.mockClear());

interface Licensed {
  episodeId: string;
  assetId: string;
}

/** A public episode whose cut comes from a licensed file that ends at `endsAt`, or never. */
async function licensed(
  endsAt: Date | null,
  filename = `${randomUUID().slice(0, 8)}.mp4`,
): Promise<Licensed> {
  const { episodeIds } = await publishTitle(app, {
    titles: [['en-US', `Licensed ${filename}`]],
    episodes: 1,
  });
  const episodeId = episodeIds[0]!;
  const { currentVideoAsset } = await app.prisma.episode.findUniqueOrThrow({
    where: { id: episodeId },
    select: { currentVideoAsset: { select: { sourceAssetId: true } } },
  });
  const assetId = currentVideoAsset!.sourceAssetId;
  await app.prisma.mediaAsset.update({ where: { id: assetId }, data: { originalFilename: filename } });
  await setLicence(assetId, endsAt);
  return { episodeId, assetId };
}

const setLicence = (assetId: string, endsAt: Date | null) =>
  app.prisma.inTransaction((tx) =>
    app
      .get(PortsService)
      .require<AssetRightsPort>(ASSET_RIGHTS)
      .record(
        tx,
        assetId,
        {
          rightsType: 'LICENSED',
          licensor: 'North Pictures',
          licenseRef: 'NP-2026-4',
          territories: [],
          ...(endsAt ? { endsAt: endsAt.toISOString() } : {}),
        },
        null,
      ),
  );

const statusOf = async ({ episodeId }: Licensed) =>
  (await app.prisma.episode.findUniqueOrThrow({ where: { id: episodeId } })).status;
const alerts = (name: string) =>
  alert.mock.calls.filter(([raised]) => raised === name).map(([, facts]) => facts);

describe('licences that end (rights.expire, BR-1325)', () => {
  it('take a public episode offline at the end of the licence of its file, once', async () => {
    const ending = await licensed(addMs(app.clock.now(), 10 * MINUTE), 'score.mp4');
    const forever = await licensed(null);
    expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
    expect(await statusOf(ending)).toBe('PUBLISHED');

    app.clock.advance(10 * MINUTE);
    try {
      expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
      expect(await statusOf(ending)).toBe('UNPUBLISHED');
      expect(await statusOf(forever)).toBe('PUBLISHED');
      const [entry, ...more] = await app.prisma.auditLog.findMany({
        where: { action: 'content.episode.unpublish', entityId: ending.episodeId },
      });
      expect(more).toEqual([]);
      expect(entry).toMatchObject({ actorType: 'SYSTEM', reasonCode: 'LEGAL' });
      expect(entry!.reasonText).toContain('The licence of score.mp4 ended on');
      expect(alerts('rights.licence-ended')).toEqual([
        { episodeId: ending.episodeId, assetIds: [ending.assetId] },
      ]);
      const { publishedEpisodeCount } = await app.prisma.series.findFirstOrThrow({
        where: { episodes: { some: { id: ending.episodeId } } },
      });
      expect(publishedEpisodeCount).toBe(0);

      await app.jobs.runCron('rights.expire');
      expect(alerts('rights.licence-ended')).toHaveLength(1);
    } finally {
      app.clock.advance(-10 * MINUTE);
    }
  });

  it('leave an episode online whose licence was extended or whose file was replaced', async () => {
    const extended = await licensed(addMs(app.clock.now(), MINUTE));
    await setLicence(extended.assetId, addMs(app.clock.now(), 365 * DAY));
    const replaced = await licensed(addMs(app.clock.now(), MINUTE));
    await newCut(replaced.episodeId);

    app.clock.advance(2 * MINUTE);
    try {
      expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
      expect(await statusOf(extended)).toBe('PUBLISHED');
      expect(await statusOf(replaced)).toBe('PUBLISHED');
      expect(alerts('rights.licence-ended')).toEqual([]);
    } finally {
      app.clock.advance(-2 * MINUTE);
    }
  });

  it('take an episode offline at once when its licence is corrected to an end long past', async () => {
    const corrected = await licensed(addMs(app.clock.now(), 30 * DAY));
    await setLicence(corrected.assetId, addMs(app.clock.now(), -40 * DAY));
    expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
    expect(await statusOf(corrected)).toBe('UNPUBLISHED');
    expect(alerts('rights.licence-ended')).toEqual([
      { episodeId: corrected.episodeId, assetIds: [corrected.assetId] },
    ]);
  });

  it('read only the ends of the last days, not every licence that ever ended', async () => {
    const recent = await licensed(addMs(app.clock.now(), 10 * MINUTE));
    // A record that ended and was last written long ago: an earlier run handled it.
    const old = await licensed(addMs(app.clock.now(), 10 * MINUTE));
    const longAgo = addMs(app.clock.now(), -EXPIRY_LOOKBACK_MS - DAY);
    await app.prisma.$executeRaw`
      UPDATE copyright_records SET ends_at = ${longAgo}, updated_at = ${longAgo} WHERE media_asset_id = ${old.assetId}::uuid`;
    const read = jest.spyOn(app.get(MediaAssetsService), 'episodesWith');
    app.clock.advance(10 * MINUTE);
    try {
      expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
      const looked = read.mock.calls.flatMap(([assetIds]) => assetIds);
      expect(looked).toContain(recent.assetId);
      expect(looked).not.toContain(old.assetId);
      expect(await statusOf(recent)).toBe('UNPUBLISHED');
    } finally {
      read.mockRestore();
      app.clock.advance(-10 * MINUTE);
    }
  });

  it('name the day of the end in the calendar of the platform', async () => {
    const settings = app.get(SettingsService);
    const zone = (value: string) =>
      app.asSystem(() =>
        app.prisma.inTransaction((tx) =>
          settings.set(tx, 'platform.time_zone', value, { reasonCode: 'TEST', reasonText: 'Licence test' }),
        ),
      );
    const today = app.clock.now().toISOString().slice(0, 10);
    const tomorrow = addMs(new Date(`${today}T00:00:00Z`), DAY)
      .toISOString()
      .slice(0, 10);
    // 20:30 UTC is 02:30 of the next day in Bishkek (UTC+6).
    const night = await licensed(new Date(`${today}T20:30:00Z`), 'night.mp4');
    await zone('Asia/Bishkek');
    app.clock.set(`${today}T21:00:00Z`);
    try {
      expect((await app.jobs.runCron('rights.expire')).failed).toEqual([]);
      expect(await statusOf(night)).toBe('UNPUBLISHED');
      const entry = await app.prisma.auditLog.findFirstOrThrow({
        where: { action: 'content.episode.unpublish', entityId: night.episodeId },
      });
      expect(entry.reasonText).toContain(`The licence of night.mp4 ended on ${tomorrow}`);
    } finally {
      await zone('UTC');
      app.clock.set(`${today}T12:00:00Z`);
    }
  });
});

describe('licences that end soon (rights.warn, BR-1325)', () => {
  type Warned = {
    recordId: string;
    assetId: string;
    thresholdDays: number;
    daysLeft: number;
    episodeIds: string[];
  };
  const warn = async () => {
    alert.mockClear();
    expect((await app.jobs.runCron('rights.warn')).failed).toEqual([]);
    const warned = alerts('rights.licence-ending') as Warned[];
    const byAsset = new Map(warned.map((facts) => [facts.assetId, facts]));
    expect(byAsset.size).toBe(warned.length);
    return byAsset;
  };

  it('warn once per threshold of 30, 7 and 1 days, also when the threshold was passed unannounced', async () => {
    const now = app.clock.now();
    const in30 = await licensed(addMs(now, 30 * DAY));
    const in7 = await licensed(addMs(now, 7 * DAY));
    const in1 = await licensed(addMs(now, DAY + MINUTE));
    // Recorded 12 days before its end, after the night of the 30-day warning.
    const late = await licensed(addMs(now, 12 * DAY));
    await licensed(addMs(now, 40 * DAY));
    const scheduled = await licensed(addMs(now, 7 * DAY + MINUTE));
    await app.prisma.episode.update({
      where: { id: scheduled.episodeId },
      data: { status: 'SCHEDULED', publishAt: addMs(now, DAY), publishedAt: null },
    });
    const draft = await licensed(addMs(now, 7 * DAY));
    await app.prisma.episode.update({ where: { id: draft.episodeId }, data: { status: 'DRAFT' } });

    const first = await warn();
    expect([...first.keys()].sort()).toEqual(
      [in30.assetId, in7.assetId, in1.assetId, late.assetId, scheduled.assetId].sort(),
    );
    expect(first.get(in30.assetId)).toMatchObject({
      thresholdDays: 30,
      daysLeft: 30,
      episodeIds: [in30.episodeId],
    });
    expect(first.get(in7.assetId)).toMatchObject({ thresholdDays: 7, daysLeft: 7 });
    expect(first.get(in1.assetId)).toMatchObject({ thresholdDays: 1, daysLeft: 1 });
    expect(first.get(late.assetId)).toMatchObject({ thresholdDays: 30, daysLeft: 12 });
    expect(first.get(scheduled.assetId)).toMatchObject({
      thresholdDays: 7,
      episodeIds: [scheduled.episodeId],
    });
    // A warning changes nothing, and it is on record.
    expect(await statusOf(in1)).toBe('PUBLISHED');
    const [record, ...more] = await app.prisma.auditLog.findMany({
      where: { action: LICENCE_WARNING, entityId: first.get(late.assetId)!.recordId },
    });
    expect(more).toEqual([]);
    expect(record).toMatchObject({ actorType: 'SYSTEM', entityType: 'copyright_record' });

    // The next night: nothing new. Then the job misses the night on which the late licence has 7 days left; the run
    // after it still announces that threshold, beside the 1-day warnings of that night.
    app.clock.advance(DAY);
    try {
      expect((await warn()).size).toBe(0);
      app.clock.advance(5 * DAY);
      const later = await warn();
      expect([...later.keys()].sort()).toEqual([late.assetId, in7.assetId, scheduled.assetId].sort());
      expect(later.get(late.assetId)).toMatchObject({ thresholdDays: 7, daysLeft: 6 });
      expect(later.get(in7.assetId)).toMatchObject({ thresholdDays: 1, daysLeft: 1 });
      expect(later.get(scheduled.assetId)).toMatchObject({ thresholdDays: 1, daysLeft: 1 });
    } finally {
      app.clock.advance(-6 * DAY);
    }

    // An extended licence is a new end: its 30-day warning comes again.
    await setLicence(in7.assetId, addMs(now, 20 * DAY));
    const extended = await warn();
    expect([...extended.keys()]).toEqual([in7.assetId]);
    expect(extended.get(in7.assetId)).toMatchObject({ thresholdDays: 30, daysLeft: 20 });
  });
});

/** The episode gets another cut from another file, as a new upload does. */
async function newCut(episodeId: string): Promise<void> {
  const hash = createHash('sha256').update(randomUUID()).digest('hex');
  const file = await app.prisma.mediaAsset.create({
    data: {
      kind: 'VIDEO',
      status: 'READY',
      storageDriver: 'LOCAL',
      bucket: 'masters',
      objectKey: `test/${hash}.mp4`,
      contentSha256: hash,
      sizeBytes: 1000n,
      mimeType: 'video/mp4',
      scanStatus: 'SKIPPED',
      isTest: true,
    },
  });
  await setLicence(file.id, null);
  const video = await app.prisma.videoAsset.create({
    data: {
      episodeId,
      encodeVersion: 2,
      status: 'READY',
      streamDriver: 'LOCAL_HLS',
      sourceAssetId: file.id,
      storagePrefix: `e/${episodeId}/v/2`,
      durationMs: 60_000,
      contentHash: hash,
      readyAt: app.clock.now(),
    },
  });
  await app.prisma.episode.update({ where: { id: episodeId }, data: { currentVideoAssetId: video.id } });
}
