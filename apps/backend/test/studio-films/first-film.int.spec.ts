import { routes, type AiRun } from '@platform/contracts';
import type { GenerationJobStatus } from '@prisma/client';
import { DEV_MOCK_VIDEO_KEY, seedAiRegistry } from '../../prisma/seed/ai-registry';
import { AppConfig } from '../../src/config/app-config.service';
import { OutboxService } from '../../src/kernel/events/outbox.service';
import type { DevMockAdapter } from '../../src/modules/ai/adapters/dev-mock/dev-mock.adapter';
import { AiAdapterRegistry } from '../../src/modules/ai/ai-adapter.registry';
import { Clips } from '../../src/modules/media/clips.fixture-spec';
import { FilmLimits } from '../../src/modules/studio/timeline/film-limits';
import { TestApp, type SignedIn } from '../harness';
import { FilmEpisode } from './film-episode.fixture-spec';

const { studio: api } = routes;
const AI_QUEUES = ['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle'] as const;
const FAST = { aspectRatio: '9:16', resolution: '480x832', durationSec: 0.5, fps: 24 } as const;

/** The first film starts by itself, once. The takes come from the free test model, over the same way as real ones. */
describe('the first film of an episode', () => {
  let app: TestApp;
  let clips: Clips;
  let author: SignedIn;
  let director: SignedIn;
  let mock: DevMockAdapter;
  let modelId: string;

  const settle = async () => {
    for (let round = 0; round < 6; round++) {
      expect((await app.jobs.drain([...AI_QUEUES])).failed).toEqual([]);
      app.clock.advance(16_000);
    }
  };
  /** Both steps of the spend rule. The price of the test model is 0. */
  const film = async (shotId: string) => {
    const { client } = author;
    const call = client.call.bind(client) as unknown as (route: unknown, input: unknown) => Promise<AiRun>;
    const request = { params: { shotId }, body: { takes: 1, modelId } };
    const priced = await call(api.generateShot, request);
    if (priced.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    expect(priced.estimate.totalMicrosUsd).toBe(0);
    const { estimateToken } = priced.estimate;
    const run = await call(api.generateShot, { ...request, body: { ...request.body, estimateToken } });
    expect(run.outcome).toBe('STARTED');
  };
  const rows = (episode: FilmEpisode) =>
    app.prisma.renderJob.findMany({ where: { episodeId: episode.id, kind: 'EPISODE_ASSEMBLY' } });
  const jobOf = async (resultId: string): Promise<string> =>
    (await app.prisma.generationResult.findUniqueOrThrow({ where: { id: resultId } })).jobId;
  /** What the gateway says when a job has ended. */
  const finished = async (generationJobId: string, status: 'SUCCEEDED' | 'REJECTED_SAFETY' = 'SUCCEEDED') => {
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(OutboxService).publish(tx, 'ai.job.finished', {
          generationJobId,
          status,
          stageRunId: null,
          localizationJobId: null,
        }),
      ),
    );
    expect((await app.jobs.drain(['events.handle'])).failed).toEqual([]);
  };

  beforeAll(async () => {
    jest.spyOn(AppConfig.prototype, 'devMocksEnabled', 'get').mockReturnValue(true);
    clips = await Clips.open();
    app = await TestApp.start();
    await seedAiRegistry(app.prisma, { devMock: true, comfyuiUrl: null });
    modelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: DEV_MOCK_VIDEO_KEY } })).id;
    mock = app.get(AiAdapterRegistry).get('dev-mock') as DevMockAdapter;
    jest.spyOn(app.get(FilmLimits), 'freeMemory').mockReturnValue(8_000_000_000);
    author = await app.make.staff('creator');
    director = await app.make.staff('owner');
  }, 180_000);
  afterAll(async () => {
    await mock?.dispose();
    await app?.close();
    await clips?.close();
    jest.restoreAllMocks();
  });

  it('starts when the last take arrives, and never a second time', async () => {
    const episode = await FilmEpisode.open(app, author, director);
    const [shotA, shotB] = await episode.scene(2);
    for (const shotId of [shotA!, shotB!]) {
      await author.client.call(api.setShotPrompt, {
        params: { shotId },
        body: { prompt: 'An adult woman looks at the rain on the window.', settings: FAST },
      });
    }
    await film(shotA!);
    await settle();
    expect(await rows(episode)).toEqual([]);

    await film(shotB!);
    await settle();
    expect(await rows(episode)).toMatchObject([{ status: 'QUEUED', requestedById: null }]);
    const joined = await episode.join();
    expect(joined).toMatchObject({
      status: 'SUCCEEDED',
      quality: 'PREVIEW',
      requestedBy: null,
      film: { takes: [{ shotId: shotA }, { shotId: shotB }], skippedShotIds: [], isOutdated: false },
    });
    await expect(
      app.prisma.auditLog.findFirst({ where: { entityId: joined.id, action: 'studio.render.create' } }),
    ).resolves.toMatchObject({ actorUserId: null });

    // The event comes again, and later a retake: the laptop stays quiet. The next film needs a press.
    await finished(await jobOf(joined.film!.takes[1]!.resultId));
    await film(shotB!);
    await settle();
    expect(await rows(episode)).toHaveLength(1);
  }, 120_000);

  it('waits for every open take, and leaves the decision to a person who cancelled', async () => {
    const episode = await FilmEpisode.open(app, author, director);
    const [shotA, shotB] = await episode.scene(2);
    const clip = await clips.video({ seconds: 1, width: 480, height: 854, rate: 24, kbps: 500 });
    await episode.take(shotA!, clip);
    const last = await episode.take(shotB!, clip);
    const jobId = await jobOf(last.resultId);

    // Both shots have a take, but another one of the first shot is still being filmed.
    const open = await episode.result(shotA!, last.assetId);
    await app.prisma.generationResult.delete({ where: { id: open.resultId } });
    const set = (status: GenerationJobStatus) =>
      app.prisma.generationJob.update({
        where: { id: open.jobId },
        data: { status, finishedAt: status === 'RUNNING' ? null : app.clock.now() },
      });
    await set('RUNNING');
    await finished(jobId);
    expect(await rows(episode)).toEqual([]);

    // The model refuses it. Every shot has its take all the same, and nothing else would start the film. The event may come
    // twice in one moment.
    await set('REJECTED_SAFETY');
    await Promise.all([finished(open.jobId, 'REJECTED_SAFETY'), finished(open.jobId, 'REJECTED_SAFETY')]);
    const [first] = await rows(episode);
    expect(await rows(episode)).toHaveLength(1);
    await author.client.call(api.cancelRender, { params: { renderId: first!.id } });
    await finished(jobId);
    expect(await rows(episode)).toMatchObject([{ status: 'CANCELLED' }]);
  }, 60_000);

  it('waits until every scene of the script is on the board and filmed', async () => {
    const script = `СЦЕНА 1. ИНТ. МАШИНА — НОЧЬ

Дождь стучит по крыше.

СЦЕНА 2. ИНТ. ДОМ — НОЧЬ

Она открывает дверь.`;
    const episode = await FilmEpisode.open(app, author, director, { script });
    const clip = await clips.video({ seconds: 1, width: 480, height: 854, rate: 24, kbps: 500 });
    const film = async (shotId: string) => finished(await jobOf((await episode.take(shotId, clip)).resultId));
    // A person builds the board by hand, scene by scene.
    const [first] = await episode.scene(1);
    await film(first!);
    expect(await rows(episode)).toEqual([]);
    const [second] = await episode.scene(1);
    await film(first!);
    expect(await rows(episode)).toEqual([]);
    await film(second!);
    expect(await rows(episode)).toMatchObject([{ status: 'QUEUED' }]);
  }, 60_000);
});
