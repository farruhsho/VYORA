import { routes, type AiEstimate, type ShootBoard, type StartShootRequest } from '@platform/contracts';
import { SAME_PEOPLE, castLine } from '@platform/contracts/dist/cast-lines';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { seedAiRegistry } from '../../prisma/seed/ai-registry';
import { OutboxService } from '../../src/kernel/events/outbox.service';
import { SafeHttpClient } from '../../src/kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../src/kernel/integrations/integration-vault';
import { StorageService } from '../../src/kernel/storage/storage.service';
import {
  FAKE_FAL_KEY,
  FakeSellers,
  type SellerAnswering,
} from '../../src/modules/ai/adapters/happywan/fake-sellers.fixture-spec';
import { FAL_HAPPYWAN_KEY } from '../../src/modules/ai/adapters/happywan/fal.adapter';
import { AiAdapterRegistry } from '../../src/modules/ai/ai-adapter.registry';
import { Clips, ffmpeg } from '../../src/modules/media/clips.fixture-spec';
import { MediaAssetsService } from '../../src/modules/media/media-assets.service';
import { LastFrames } from '../../src/modules/studio/shoot/last-frame.service';
import { CONTINUES, CONTINUES_ELSEWHERE } from '../../src/modules/studio/shoot/shoot-plan';
import { TestApp, type SignedIn } from '../harness';
import { FilmEpisode } from '../studio-films/film-episode.fixture-spec';

const { studio: api, ai } = routes;
const QUEUES = [
  'ai.dispatch',
  'ai.poll',
  'ai.import',
  'ai.reconcile',
  'events.handle',
  'studio.stage',
] as const;
const DAY = 24 * 60 * 60_000;
const USD = 1_000_000;
/** 5 seconds at 480p while the sale lasts. */
const TAKE = 125_000;

/** An episode shot scene after scene (D-048), with a server on this machine in place of the seller. Nothing is bought. */
describe('an episode shot scene after scene', () => {
  let app: TestApp;
  let sellers: FakeSellers;
  let clips: Clips;
  let author: SignedIn;
  let director: SignedIn;
  let boss: SignedIn;
  let modelId: string;
  /** Every order gets another video, so a frame can be told from the next one. */
  const videos: Buffer[] = [];

  const works = (): SellerAnswering => {
    const orders: string[] = [];
    return ({ method, host, path }) => {
      if (host === 'v3b.fal.media')
        return { body: videos[Number(/(\d+)\.mp4/.exec(path)![1]) % videos.length]! };
      if (method === 'POST') {
        const id = randomUUID();
        orders.push(id);
        return { json: { request_id: id, status: 'IN_QUEUE' } };
      }
      const at = orders.indexOf(/requests\/([^/]+)/.exec(path)![1]!);
      if (at === -1) return { status: 404, json: { detail: 'Request not found' } };
      return path.endsWith('/status')
        ? { json: { status: 'COMPLETED' } }
        : { json: { video: { url: `https://v3b.fal.media/files/b/${at}.mp4` }, duration: 5 } };
    };
  };
  const drain = async () => (await app.jobs.drain([...QUEUES])).failed.map(({ message }) => message);
  const settle = async (rounds: number) => {
    const failed: string[] = [];
    for (let round = 0; round < rounds; round++) {
      failed.push(...(await drain()));
      app.clock.advance(31_000);
    }
    return failed;
  };
  const signIn = async () => {
    boss = await app.make.signIn(boss.user, {}, true);
  };
  const board = (episode: FilmEpisode): Promise<ShootBoard> =>
    boss.client.call(api.getShoot, { params: { episodeId: episode.id } });

  /** An approved script with one scene of the board for every number, each with so many shots. */
  const episodeOf = async (...scenes: number[]) => {
    const episode = await FilmEpisode.open(app, author, director);
    const shots: string[] = [];
    for (const count of scenes) shots.push(...(await episode.scene(count)));
    for (const [index, shotId] of shots.entries()) {
      await author.client.call(api.updateShot, { params: { shotId }, body: { durationMs: 5000 } });
      await author.client.call(api.setShotPrompt, {
        params: { shotId },
        body: { prompt: `An adult woman walks to door number ${index + 1}.` },
      });
    }
    return { episode, shots };
  };
  const bodyOf = (shots: readonly string[], first = false): StartShootRequest => ({
    modelId,
    resolution: '480p',
    sound: true,
    scenes: shots.map((shotId, index) => ({ shotId, continues: first || index > 0, pictures: [] })),
  });
  const price = async (episode: FilmEpisode, body: StartShootRequest, who = boss): Promise<AiEstimate> => {
    const run = await who.client.call(api.startShoot, { params: { episodeId: episode.id }, body });
    if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    return run.estimate;
  };
  const start = async (episode: FilmEpisode, body: StartShootRequest) => {
    const { estimateToken, blockers } = await price(episode, body);
    expect(blockers).toEqual([]);
    const confirmed = { ...body, estimateToken: estimateToken! };
    const request = { params: { episodeId: episode.id }, body: confirmed, idempotencyKey: randomUUID() };
    const run = await boss.client.call(api.startShoot, request);
    if (run.outcome !== 'STARTED') throw new Error('expected a start');
    return { request, board: run.result as ShootBoard };
  };
  const jobsOf = (shots: readonly string[]) =>
    app.prisma.generationJob.findMany({
      where: { shotId: { in: [...shots] } },
      orderBy: { queuedAt: 'asc' },
    });
  const sent = () => sellers.submissions().map(({ json }) => json as Record<string, unknown>);
  const setLimits = async (limitMicrosUsd: number) => {
    for (const scope of ['PLATFORM_DAILY', 'PLATFORM_MONTHLY'] as const) {
      const { items } = await boss.client.call(ai.listBudgets, { query: { scope: [scope] } });
      const { version } = items[0]!;
      const body = { scope, limitMicrosUsd, version, reasonCode: 'OTHER', reasonText: 'For a test' } as const;
      await boss.client.call(ai.setBudget, { body });
    }
  };

  beforeAll(async () => {
    sellers = await FakeSellers.open();
    clips = await Clips.open();
    for (const picture of ['testsrc2', 'smptehdbars', 'rgbtestsrc', 'mandelbrot'])
      videos.push(await clips.video({ seconds: 1, width: 480, height: 854, rate: 24, kbps: 400, picture }));
    app = await TestApp.start({
      override: (builder) => builder.overrideProvider(SafeHttpClient).useValue(sellers),
    });
    // The morning of a day, so no test runs over midnight by accident.
    app.clock.set(new Date(Math.ceil(app.clock.now().getTime() / DAY) * DAY + DAY / 3));
    await seedAiRegistry(app.prisma, { devMock: false, comfyuiUrl: null });
    modelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: FAL_HAPPYWAN_KEY } })).id;
    await saleEnds(new Date(app.clock.now().getTime() + 6 * DAY));
    const reason = { reasonCode: 'TEST', reasonText: 'A key made up for this test' } as const;
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(IntegrationVault).set(tx, 'fal-ai', { api_key: FAKE_FAL_KEY }, reason),
      ),
    );
    app.get(AiAdapterRegistry).forget();
    author = await app.make.staff('creator');
    director = await app.make.staff('owner');
    boss = await app.make.staff('owner');
    await setLimits(100 * USD);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await sellers?.close();
    await clips?.close();
  });
  beforeEach(async () => {
    sellers.reset();
    sellers.answer = works();
    // The clock moves in every test, and a session lives for minutes.
    author = await app.make.signIn(author.user, {}, true);
    director = await app.make.signIn(director.user, {}, true);
    await signIn();
  });

  async function saleEnds(at: Date): Promise<void> {
    await app.prisma.$transaction([
      app.prisma.aiModelPrice.updateMany({
        where: { modelId, priceVersion: 1 },
        data: { effectiveFrom: new Date(at.getTime() - 30 * DAY), effectiveTo: at },
      }),
      app.prisma.aiModelPrice.updateMany({
        where: { modelId, priceVersion: 2 },
        data: { effectiveFrom: at },
      }),
    ]);
  }

  it('hands the last frame of every take to the next scene, over the borders of a place too', async () => {
    const { episode, shots } = await episodeOf(2, 1);
    const empty = await board(episode);
    expect(empty).toMatchObject({ run: null, episodeId: episode.id });
    expect(
      empty.scenes.map(({ shotId, state, startsAtMs, durationMs }) => [
        shotId,
        state,
        startsAtMs,
        durationMs,
      ]),
    ).toEqual(shots.map((shotId, index) => [shotId, 'READY', index * 5000, 5000]));
    expect(empty.scenes[1]!.prompt).toBe('An adult woman walks to door number 2.');

    const estimate = await price(episode, bodyOf(shots));
    expect(estimate).toMatchObject({ totalMicrosUsd: 3 * TAKE, blockers: [] });
    expect(estimate.items.map(({ estimateMicrosUsd }) => estimateMicrosUsd)).toEqual([TAKE, TAKE, TAKE]);
    expect(await jobsOf(shots)).toEqual([]);

    const { request, board: started } = await start(episode, bodyOf(shots));
    expect(started.run).toMatchObject({
      state: 'RUNNING',
      done: 0,
      agreedMicrosUsd: 3 * TAKE,
      spentMicrosUsd: 0,
    });
    expect(started.scenes.map(({ state }) => state)).toEqual(['PREPARING', 'WAITING', 'WAITING']);
    // The same click again: the run it started, and no second one.
    const again = await boss.client.call(api.startShoot, request);
    expect(again).toMatchObject({ outcome: 'STARTED', result: { run: { id: started.run!.id } } });

    // One after the other: the second is not ordered while the first is made.
    expect(await drain()).toEqual([]);
    expect(sent()).toHaveLength(1);
    expect((await board(episode)).scenes.map(({ state }) => state)).toEqual([
      'SHOOTING',
      'WAITING',
      'WAITING',
    ]);

    expect(await settle(8)).toEqual([]);
    await signIn();
    const done = await board(episode);
    expect(done.run).toMatchObject({ state: 'FINISHED', done: 3, spentMicrosUsd: 3 * TAKE, fault: null });
    expect(done.scenes.map(({ state }) => state)).toEqual(['DONE', 'DONE', 'DONE']);
    expect(done.scenes.map(({ firstFrame }) => firstFrame !== null)).toEqual([false, true, true]);

    const [first, second, third, ...more] = sent();
    expect(more).toEqual([]);
    expect(first).toMatchObject({ duration: 5, resolution: '480p', aspect_ratio: '9:16', audio: true });
    expect(first).not.toHaveProperty('start_image_url');
    expect(first!.prompt).toBe('An adult woman walks to door number 1.');
    expect(second!.prompt).toBe(`${CONTINUES}\n\nAn adult woman walks to door number 2.`);
    // The third plays in another place, so it is not told to stay where it is.
    expect(third!.prompt).toBe(`${CONTINUES_ELSEWHERE}\n\nAn adult woman walks to door number 3.`);
    // What the seller got is the picture that was cut from the take before.
    for (const [index, request] of [second!, third!].entries()) {
      const bytes = Buffer.from(String(request.start_image_url).split(',')[1]!, 'base64');
      const frame = await app.prisma.mediaAsset.findUniqueOrThrow({
        where: { id: done.scenes[index + 1]!.firstFrame!.id },
      });
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(frame.contentSha256);
      expect(frame).toMatchObject({ kind: 'IMAGE', mimeType: 'image/jpeg', width: 480, height: 854 });
    }
    expect(second!.start_image_url).not.toBe(third!.start_image_url);

    const jobs = await jobsOf(shots);
    expect(jobs.map(({ stageRunId, requestedById }) => [stageRunId, requestedById])).toEqual(
      shots.map(() => [done.run!.id, boss.user.id]),
    );
    const actions = await app.prisma.auditLog.findMany({ where: { entityId: done.run!.id } });
    expect(actions.map(({ action }) => action).sort()).toEqual(['studio.shoot.end', 'studio.shoot.start']);
    // Every scene has its take, so the film of the episode starts by itself, as after single takes.
    expect(await app.prisma.renderJob.count({ where: { episodeId: episode.id } })).toBe(1);
  }, 180_000);

  it('begins a scene anew with the photos of the actors when it is told to', async () => {
    const { episode, shots } = await episodeOf(1, 1);
    const photo = await app.asSystem(async () =>
      app.get(MediaAssetsService).importGenerated(
        {
          id: randomUUID(),
          bytes: () => clips.picture({ width: 720, height: 1280 }),
          allowedHosts: [],
          kind: 'IMAGE',
          projectId: episode.projectId,
          isTest: true,
        },
        { isLastAttempt: true, signal: new AbortController().signal },
      ),
    );
    const castLines = `${castLine(1, 'Inga', true)} ${SAME_PEOPLE}`;
    const body = bodyOf(shots);
    const pictures = [{ assetId: photo.id, kind: 'FACE_FRONT' as const }];
    body.scenes = shots.map((shotId) => ({ shotId, continues: false, pictures, castLines }));
    await start(episode, body);
    expect(await settle(6)).toEqual([]);
    const [first, second] = sent();
    for (const request of [first!, second!]) {
      expect(request).not.toHaveProperty('start_image_url');
      expect(request.reference_image_urls).toHaveLength(1);
      expect(String(request.prompt)).toMatch(/^Image 1 is Inga, face\. Same people/);
    }
    await signIn();
    expect((await board(episode)).run).toMatchObject({ state: 'FINISHED' });
  }, 180_000);

  it('buys nothing twice when events and steps are repeated', async () => {
    const { episode, shots } = await episodeOf(2);
    const { board: started } = await start(episode, bodyOf(shots));
    const stageRunId = started.run!.id;
    for (let round = 0; round < 8; round++) {
      for (const job of await jobsOf(shots))
        await app.asSystem(() =>
          app.prisma.inTransaction((tx) =>
            app.get(OutboxService).publish(tx, 'ai.job.finished', {
              generationJobId: job.id,
              status: 'SUCCEEDED',
              stageRunId,
              localizationJobId: null,
            }),
          ),
        );
      expect(await settle(1)).toEqual([]);
    }
    expect(sent()).toHaveLength(2);
    expect(await jobsOf(shots)).toHaveLength(2);
    await signIn();
    expect((await board(episode)).run).toMatchObject({ state: 'FINISHED', spentMicrosUsd: 2 * TAKE });
  }, 180_000);

  it('stops after the take that is being made, and goes on later from its last frame', async () => {
    const { episode, shots } = await episodeOf(3);
    await start(episode, bodyOf(shots));
    expect(await drain()).toEqual([]);
    const refused = await boss.client.fail(api.startShoot, {
      params: { episodeId: episode.id },
      body: bodyOf(shots),
    });
    expect(refused.code).toBe('INVALID_STATE');
    const params = { episodeId: episode.id };
    const stopping = await boss.client.call(api.stopShoot, { params });
    expect(stopping.run).toMatchObject({ state: 'STOPPING' });
    expect(stopping.scenes.map(({ state }) => state)).toEqual(['SHOOTING', 'READY', 'READY']);
    expect(await settle(5)).toEqual([]);
    await signIn();
    const stopped = await board(episode);
    expect(stopped.run).toMatchObject({ state: 'STOPPED', done: 1, spentMicrosUsd: TAKE });
    expect(stopped.scenes.map(({ state }) => state)).toEqual(['DONE', 'READY', 'READY']);
    expect(sent()).toHaveLength(1);
    expect((await boss.client.fail(api.stopShoot, { params })).code).toBe('INVALID_STATE');

    await start(episode, bodyOf(shots.slice(1), true));
    expect(await settle(6)).toEqual([]);
    expect(sent()).toHaveLength(3);
    expect(sent()[1]).toHaveProperty('start_image_url');
    await signIn();
    expect((await board(episode)).run).toMatchObject({ state: 'FINISHED', done: 2 });
  }, 180_000);

  it('cancels a take that was not sent yet when it is stopped, and pays nothing', async () => {
    const { episode, shots } = await episodeOf(2);
    await start(episode, bodyOf(shots));
    // The step of the run has ordered the take, but the take still waits for a free place at the seller.
    expect((await app.jobs.drain(['studio.stage'])).failed).toEqual([]);
    expect((await jobsOf(shots)).map(({ status }) => status)).toEqual(['QUEUED']);
    const stopped = await boss.client.call(api.stopShoot, { params: { episodeId: episode.id } });
    expect(stopped.run).toMatchObject({ state: 'STOPPED', done: 0, spentMicrosUsd: 0, left: shots });
    expect(stopped.scenes.map(({ state }) => state)).toEqual(['READY', 'READY']);
    expect(await settle(4)).toEqual([]);
    expect(sent()).toEqual([]);
    expect((await jobsOf(shots)).map(({ status, reservedMicrosUsd }) => [status, reservedMicrosUsd])).toEqual(
      [['CANCELLED', 0n]],
    );
  }, 180_000);

  it('orders nothing more after a person cancelled a take, also when the seller was too late to stop it', async () => {
    const { episode, shots } = await episodeOf(3);
    const usual = works();
    sellers.answer = (request) => (request.method === 'PUT' ? { status: 202, json: {} } : usual(request));
    await start(episode, bodyOf(shots));
    expect(await drain()).toEqual([]);
    const [job] = await jobsOf(shots);
    await boss.client.call(ai.cancelJob, { params: { jobId: job!.id }, body: {} });
    expect(await settle(6)).toEqual([]);
    await signIn();
    const board1 = await board(episode);
    expect(board1.run).toMatchObject({
      state: 'STOPPED',
      done: 1,
      spentMicrosUsd: TAKE,
      left: shots.slice(1),
    });
    expect(board1.scenes.map(({ state }) => state)).toEqual(['DONE', 'READY', 'READY']);
    expect(sent()).toHaveLength(1);
  }, 180_000);

  it('ends when generation is switched off, and does not go on by itself when it is switched on', async () => {
    const { episode, shots } = await episodeOf(3);
    const turn = (enabled: boolean) =>
      app.prisma.featureFlag.update({ where: { key: 'ai_generation' }, data: { enabled } });
    await start(episode, bodyOf(shots));
    expect(await drain()).toEqual([]);
    await turn(false);
    app.clock.advance(120_000);
    expect(await settle(4)).toEqual([]);
    await turn(true);
    app.clock.advance(120_000);
    expect(await settle(4)).toEqual([]);
    await signIn();
    const { run } = await board(episode);
    expect(run).toMatchObject({
      state: 'FAILED',
      done: 1,
      fault: { code: 'MODEL_UNAVAILABLE', shotId: shots[1] },
    });
    expect(sent()).toHaveLength(1);
  }, 180_000);

  it('forgets why it stopped once the scene was shot on the board', async () => {
    const { episode, shots } = await episodeOf(2);
    const usual = works();
    sellers.answer = (request) =>
      request.method === 'POST' && sellers.submissions().length === 1
        ? { status: 422, json: { detail: [{ type: 'content_policy_violation', msg: 'No' }] } }
        : usual(request);
    await start(episode, bodyOf(shots));
    expect(await settle(4)).toEqual([]);
    await signIn();
    expect((await board(episode)).run).toMatchObject({ fault: { code: 'TAKE_FAILED' }, left: shots });
    const params = { shotId: shots[0]! };
    const body = { takes: 1, modelId };
    const settings = { aspectRatio: '9:16', resolution: '480p', durationSec: 5, nativeAudio: true };
    await app.prisma.shot.update({ where: { id: shots[0]! }, data: { settings } });
    const priced = await boss.client.call(api.generateShot, { params, body });
    if (priced.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    expect(priced.estimate.blockers).toEqual([]);
    const estimateToken = priced.estimate.estimateToken!;
    await boss.client.call(api.generateShot, { params, body: { ...body, estimateToken } });
    expect(await settle(4)).toEqual([]);
    await signIn();
    const after = await board(episode);
    expect(after.run).toMatchObject({ state: 'FAILED', fault: null, left: [shots[1]] });
    expect(after.scenes[0]).toMatchObject({ state: 'DONE', firstFrame: null });
  }, 180_000);

  it('ends at a take that failed, and orders nothing after it', async () => {
    const { episode, shots } = await episodeOf(3);
    const usual = works();
    sellers.answer = (request) =>
      request.method === 'POST' && sellers.submissions().length === 2
        ? { status: 422, json: { detail: [{ type: 'content_policy_violation', msg: 'No' }] } }
        : usual(request);
    await start(episode, bodyOf(shots));
    expect(await settle(8)).toEqual([]);
    await signIn();
    const failed = await board(episode);
    expect(failed.run).toMatchObject({
      state: 'FAILED',
      done: 1,
      fault: { code: 'TAKE_FAILED', shotId: shots[1] },
    });
    expect(failed.run!.fault!.message).toMatch(/Проверка содержимого/);
    expect(failed.scenes.map(({ state }) => state)).toEqual(['DONE', 'FAILED', 'READY']);
    expect(failed.scenes[1]!.error).toMatch(/Проверка содержимого/);
    expect(sent()).toHaveLength(2);
  }, 180_000);

  it('takes the words of the moment, and never pays more than was agreed', async () => {
    const { episode, shots } = await episodeOf(3);
    await start(episode, bodyOf(shots));
    expect(await drain()).toEqual([]);
    const say = (shotId: string, prompt: string) =>
      author.client.call(api.setShotPrompt, { params: { shotId }, body: { prompt } });
    await say(shots[1]!, 'An adult woman opens the window.');
    // The third scene became three times as long, and so more expensive than the person has seen.
    await author.client.call(api.updateShot, { params: { shotId: shots[2]! }, body: { durationMs: 15_000 } });
    expect(await settle(8)).toEqual([]);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.prompt).toBe(`${CONTINUES}\n\nAn adult woman opens the window.`);
    await signIn();
    expect((await board(episode)).run).toMatchObject({
      state: 'FAILED',
      done: 2,
      spentMicrosUsd: 2 * TAKE,
      fault: { code: 'PRICE_CHANGED', shotId: shots[2] },
    });
  }, 180_000);

  it('ends when the scene is gone, the limit is used up or the person may not buy any more', async () => {
    const orderFirst = async () => {
      const made = await episodeOf(2);
      await start(made.episode, bodyOf(made.shots));
      expect(await drain()).toEqual([]);
      return made;
    };
    const faultOf = async (episode: FilmEpisode) => {
      expect(await settle(5)).toEqual([]);
      await signIn();
      return (await board(episode)).run?.fault?.code;
    };
    const gone = await orderFirst();
    await author.client.call(api.deleteShot, { params: { shotId: gone.shots[1]! } });
    expect(await faultOf(gone.episode)).toBe('SCRIPT_CHANGED');

    const poor = await orderFirst();
    await setLimits(1);
    expect(await faultOf(poor.episode)).toBe('LIMIT_REACHED');
    await setLimits(100 * USD);

    const left = await orderFirst();
    await app.prisma.user.update({ where: { id: boss.user.id }, data: { status: 'SUSPENDED' } });
    expect(await settle(5)).toEqual([]);
    await app.prisma.user.update({ where: { id: boss.user.id }, data: { status: 'ACTIVE' } });
    await signIn();
    expect((await board(left.episode)).run?.fault?.code).toBe('NOT_ALLOWED');
    // Of each episode only the first take was ordered.
    expect(sent()).toHaveLength(3);
  }, 240_000);

  it('starts only for the owner, only within the limits and only with a frame to go on from', async () => {
    const { episode, shots } = await episodeOf(2);
    const params = { episodeId: episode.id };
    // A creator sees the screen, but no price of a paid model.
    await author.client.call(api.getShoot, { params });
    const denied = await author.client.call(api.startShoot, { params, body: bodyOf(shots) });
    expect(denied).toMatchObject({ outcome: 'ESTIMATE', estimate: { estimateToken: null } });
    const viewer = await app.make.signedIn();
    expect((await viewer.client.fail(api.getShoot, { params })).code).toBe('FORBIDDEN');

    const nothingBefore = { params, body: bodyOf(shots.slice(1), true) };
    expect((await boss.client.fail(api.startShoot, nothingBefore)).code).toBe('INVALID_STATE');
    const firstGoesOn = { params, body: bodyOf(shots, true) };
    expect((await boss.client.fail(api.startShoot, firstGoesOn)).code).toBe('VALIDATION_FAILED');
    const twice = { params, body: bodyOf([shots[0]!, shots[0]!]) };
    expect((await boss.client.fail(api.startShoot, twice)).code).toBe('VALIDATION_FAILED');
    const { shots: foreign } = await episodeOf(1);
    expect((await boss.client.fail(api.startShoot, { params, body: bodyOf(foreign) })).code).toBe(
      'NOT_FOUND',
    );

    // The limits hold for the whole list, before the first take.
    await setLimits(2 * TAKE - 1);
    const blocked = await price(episode, bodyOf(shots));
    expect(blocked.estimateToken).toBeNull();
    expect(blocked.blockers.map(({ code }) => code)).toContain('BUDGET_EXCEEDED');
    await setLimits(100 * USD);
    expect(sent()).toEqual([]);
  }, 180_000);

  it('uses a price once, and only for the list that was priced', async () => {
    const { episode, shots } = await episodeOf(2);
    const params = { episodeId: episode.id };
    const body = bodyOf(shots);
    const { estimateToken } = await price(episode, body);
    const other = { ...bodyOf(shots.slice(0, 1)), estimateToken: estimateToken! };
    expect((await boss.client.fail(api.startShoot, { params, body: other })).status).toBeGreaterThanOrEqual(
      400,
    );
    // Two clicks at the same moment with two keys: one run.
    const confirmed = { params, body: { ...body, estimateToken: estimateToken! } };
    const answers = await Promise.allSettled([
      boss.client.call(api.startShoot, confirmed),
      boss.client.call(api.startShoot, confirmed),
    ]);
    expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await settle(6)).toEqual([]);
    expect(sent()).toHaveLength(2);
    await signIn();
    expect((await boss.client.fail(api.startShoot, confirmed)).status).toBeGreaterThanOrEqual(400);
  }, 180_000);

  it('gives a scene that is shot again its new take, also when an older one was chosen', async () => {
    const { episode, shots } = await episodeOf(2);
    const old = await episode.take(shots[0]!, videos[0]!, { isChosen: true });
    await start(episode, bodyOf(shots));
    expect(await settle(6)).toEqual([]);
    await signIn();
    const { scenes, run } = await board(episode);
    expect(run).toMatchObject({ state: 'FINISHED' });
    expect(scenes[0]!.take!.resultId).not.toBe(old.resultId);
    const frame = await app.prisma.mediaAsset.findUniqueOrThrow({ where: { id: scenes[1]!.firstFrame!.id } });
    expect(frame.projectId).toBe(episode.projectId);
  }, 180_000);

  it('cuts the last frame that shows something', async () => {
    const { episode, shots } = await episodeOf(1);
    const film = await clips.save(videos[0]!, 'mp4');
    const dark = film.replace('.mp4', '-dark.mp4');
    // The last sixth of the second is black.
    await ffmpeg(
      '-v',
      'error',
      '-i',
      film,
      '-vf',
      "drawbox=t=fill:c=black:enable='gte(t,0.83)'",
      '-an',
      dark,
    );
    const { assetId } = await episode.take(shots[0]!, await readFile(dark));
    const stored = await app.get(LastFrames).cut(assetId, new AbortController().signal);
    const { body } = await app.get(StorageService).get(stored.ref);
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Buffer>) chunks.push(chunk);
    const picture = dark.replace('.mp4', '.jpg');
    await writeFile(picture, Buffer.concat(chunks));
    const grey = dark.replace('.mp4', '.gray');
    await ffmpeg(
      '-v',
      'error',
      '-i',
      picture,
      '-vf',
      'scale=1:1',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      grey,
    );
    expect((await readFile(grey))[0]).toBeGreaterThan(40);
    await app.get(MediaAssetsService).discard(stored);
  }, 120_000);
});
