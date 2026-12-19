import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { ContextService } from '../../kernel/context/request-context';
import { readVersion } from './edit-versions';
import { EpisodesService } from './episodes.service';
import { SeriesService } from './series.service';

const { admin } = routes;

let app: TestApp;
let manager: SignedIn;
let other: SignedIn;
beforeAll(async () => {
  app = await TestApp.start();
  [manager, other] = await Promise.all([
    app.make.staff('content_manager'),
    app.make.staff('content_manager'),
  ]);
});
afterAll(() => app.close());

async function draft(): Promise<{ seriesId: string; episodeId: string }> {
  const series = await manager.client.call(admin.createSeries, {
    body: { originalLanguageCode: 'ru', title: 'Тихая гавань', rating: 'AGE_13', isAiGenerated: false },
  });
  const episode = await manager.client.call(admin.createEpisode, {
    body: {
      seriesId: series.id,
      kind: 'EPISODE',
      seasonNumber: 1,
      episodeNumber: 1,
      title: 'Part 1',
      isAiGenerated: false,
    },
  });
  return { seriesId: series.id, episodeId: episode.id };
}

/** Two editors who opened the same form save at the same moment. */
const both = <T>(save: (by: SignedIn) => Promise<T>) =>
  Promise.allSettled([manager, other].map((by) => app.asPerson(by, () => save(by))));
const actor = () => app.get(ContextService).user();

describe('two editors of one series or episode (VERSION_CONFLICT, K-011)', () => {
  it('let saves without a version both pass and raise the version each time', async () => {
    const { seriesId, episodeId } = await draft();
    const saved = await Promise.all([
      manager.client.call(admin.updateSeries, { params: { seriesId }, body: { rating: 'AGE_16' } }),
      other.client.call(admin.updateSeries, { params: { seriesId }, body: { rating: 'AGE_18' } }),
      manager.client.call(admin.updateEpisode, { params: { episodeId }, body: { creditsStartMs: null } }),
    ]);
    expect(saved).toHaveLength(3);
    await expect(app.prisma.inTransaction((tx) => readVersion(tx, 'series', seriesId))).resolves.toBe(2);
    const detail = await manager.client.call(admin.getSeries, { params: { seriesId } });
    expect(detail.version).toBe(2);
  });

  it('refuse a PATCH from an older version with VERSION_CONFLICT', async () => {
    const { seriesId } = await draft();
    const { version } = await manager.client.call(admin.getSeries, { params: { seriesId } });
    await manager.client.call(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'AGE_16', expectedVersion: version },
    });
    const refused = await other.client.fail(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'AGE_18', expectedVersion: version },
    });
    expect(refused).toMatchObject({
      status: 409,
      code: 'VERSION_CONFLICT',
      details: { currentVersion: version + 1 },
    });
  });

  describe('in parallel', () => {
    it('refuse the second of two series editors who started from the same version', async () => {
      const { seriesId } = await draft();
      const series = app.get(SeriesService);
      const results = await both((by) =>
        series.update(actor(), seriesId, {
          rating: by === manager ? 'AGE_16' : 'AGE_18',
          expectedVersion: 0,
        }),
      );
      const refused = results.filter((result) => result.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 1 },
      });
      const saved = results.find((result) => result.status === 'fulfilled')!.value;
      expect(saved).toMatchObject({ version: 1 });
      const { rating } = await app.prisma.series.findUniqueOrThrow({ where: { id: seriesId } });
      expect(rating).toBe(saved.rating);

      // Who reloads the form saves on top of it.
      const next = await app.asPerson(other, () =>
        series.update(actor(), seriesId, { rating: 'AGE_18', expectedVersion: 1 }),
      );
      expect(next).toMatchObject({ rating: 'AGE_18', version: 2 });
    });

    it('refuse the second of two episode editors who started from the same version', async () => {
      const { episodeId } = await draft();
      const episodes = app.get(EpisodesService);
      const results = await both((by) =>
        episodes.update(actor(), episodeId, {
          ratingOverride: by === manager ? 'AGE_16' : 'AGE_18',
          expectedVersion: 0,
        }),
      );
      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(
        (results.find(({ status }) => status === 'rejected') as PromiseRejectedResult).reason,
      ).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 1 },
      });
    });

    it('raise the version once for each of two parallel PATCH requests', async () => {
      const { seriesId, episodeId } = await draft();
      const series = (by: SignedIn, rating: 'AGE_16' | 'AGE_18') =>
        by.client.call(admin.updateSeries, { params: { seriesId }, body: { rating } });
      const episode = (by: SignedIn, creditsStartMs: number | null) =>
        by.client.call(admin.updateEpisode, { params: { episodeId }, body: { creditsStartMs } });
      await Promise.all([series(manager, 'AGE_16'), series(other, 'AGE_18')]);
      await Promise.all([episode(manager, null), episode(other, null)]);
      const versions = await app.prisma.inTransaction(async (tx) => [
        await readVersion(tx, 'series', seriesId),
        await readVersion(tx, 'episodes', episodeId),
      ]);
      expect(versions).toEqual([2, 2]);
    });
  });
});
