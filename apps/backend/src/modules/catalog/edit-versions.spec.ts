import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { ContextService } from '../../kernel/context/request-context';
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
  it('see the version in the details and in the database', async () => {
    const { seriesId, episodeId } = await draft();
    const series = await manager.client.call(admin.getSeries, { params: { seriesId } });
    const episode = await manager.client.call(admin.getEpisode, { params: { episodeId } });
    expect([series.version, episode.version]).toEqual([0, 0]);
  });

  it('refuse a PATCH without the version the form read', async () => {
    const { seriesId, episodeId } = await draft();
    const series = await manager.client.send(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'AGE_16' } as never,
    });
    const episode = await manager.client.send(admin.updateEpisode, {
      params: { episodeId },
      body: { creditsStartMs: null } as never,
    });
    expect([series.status, episode.status]).toEqual([422, 422]);
    const row = await app.prisma.series.findUniqueOrThrow({ where: { id: seriesId } });
    expect(row).toMatchObject({ rating: 'AGE_13', version: 0 });
  });

  it('answer one of two parallel PATCH requests of a series with 200 and the other with 409', async () => {
    const { seriesId } = await draft();
    const save = (by: SignedIn, rating: 'AGE_16' | 'AGE_18') =>
      by.client.send(admin.updateSeries, { params: { seriesId }, body: { rating, expectedVersion: 0 } });
    const answers = await Promise.all([save(manager, 'AGE_16'), save(other, 'AGE_18')]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const won = answers.find(({ status }) => status === 200)!;
    const lost = answers.find(({ status }) => status === 409)!;
    const saved = admin.updateSeries.response.parse(won.body);
    expect(saved.version).toBe(1);
    expect(lost.body).toMatchObject({ error: { code: 'VERSION_CONFLICT', details: { currentVersion: 1 } } });
    const row = await app.prisma.series.findUniqueOrThrow({ where: { id: seriesId } });
    expect(row).toMatchObject({ rating: saved.rating, version: 1 });

    // Who reloads the form saves on top of it.
    const next = await other.client.call(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'AGE_18', expectedVersion: 1 },
    });
    expect(next).toMatchObject({ rating: 'AGE_18', version: 2 });
  });

  it('answer one of two parallel PATCH requests of an episode with 200 and the other with 409', async () => {
    const { episodeId } = await draft();
    const save = (by: SignedIn, ratingOverride: 'AGE_16' | 'AGE_18') =>
      by.client.send(admin.updateEpisode, {
        params: { episodeId },
        body: { ratingOverride, expectedVersion: 0 },
      });
    const answers = await Promise.all([save(manager, 'AGE_16'), save(other, 'AGE_18')]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const won = admin.updateEpisode.response.parse(answers.find(({ status }) => status === 200)!.body);
    expect(won).toMatchObject({ version: 1 });
    expect(answers.find(({ status }) => status === 409)!.body).toMatchObject({
      error: { code: 'VERSION_CONFLICT', details: { currentVersion: 1 } },
    });
    const row = await app.prisma.episode.findUniqueOrThrow({ where: { id: episodeId } });
    expect(row).toMatchObject({ ratingOverride: won.ratingOverride, version: 1 });
  });

  it('refuse the second of two editors in the services as well', async () => {
    const { seriesId, episodeId } = await draft();
    const series = await both((by) =>
      app.get(SeriesService).update(actor(), seriesId, {
        rating: by === manager ? 'AGE_16' : 'AGE_18',
        expectedVersion: 0,
      }),
    );
    const episodes = await both((by) =>
      app.get(EpisodesService).update(actor(), episodeId, {
        ratingOverride: by === manager ? 'AGE_16' : 'AGE_18',
        expectedVersion: 0,
      }),
    );
    for (const results of [series, episodes]) {
      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(
        (results.find(({ status }) => status === 'rejected') as PromiseRejectedResult).reason,
      ).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 1 },
      });
    }
  });

  it('raise the version only by a save of the form, not by a translation next to it', async () => {
    const { seriesId, episodeId } = await draft();
    // The form is open with version 0; its owner saves a translation on the same screen first.
    await manager.client.call(admin.putSeriesTranslation, {
      params: { seriesId, languageCode: 'en-US' },
      body: { title: 'Quiet harbour', synopsis: null, tagline: null, reviewState: 'APPROVED' },
    });
    await manager.client.call(admin.putEpisodeTranslation, {
      params: { episodeId, languageCode: 'en-US' },
      body: { title: 'Part 1', synopsis: null, reviewState: 'APPROVED' },
    });
    const series = await manager.client.call(admin.getSeries, { params: { seriesId } });
    const episode = await manager.client.call(admin.getEpisode, { params: { episodeId } });
    expect([series.version, episode.version]).toEqual([0, 0]);
    const saved = await manager.client.call(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'AGE_16', expectedVersion: 0 },
    });
    expect(saved).toMatchObject({ rating: 'AGE_16', version: 1 });
    // A second form still holding version 0 learns about the first save.
    const stale = await other.client.fail(admin.updateSeries, {
      params: { seriesId },
      body: { rating: 'ALL', expectedVersion: 0 },
    });
    expect(stale).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', details: { currentVersion: 1 } });
  });
});
