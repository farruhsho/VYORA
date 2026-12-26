import { routes, type Screenplay } from '@platform/contracts';
import {
  boardOfScript,
  boardSceneOf,
  boardShotOf,
  screenplayFromText,
  withShotsByRule,
} from '@platform/contracts/dist/script-text';
import { randomUUID } from 'node:crypto';
import { StudioShotsModule } from '../../src/modules/studio/shots/studio-shots.module';
import { TestApp, type SignedIn } from '../harness';

const api = routes.studio;

const SCRIPT = [
  'ИНТ. ЛИФТ — НОЧЬ',
  'Инга входит в лифт.',
  '',
  'Дверь закрывается.',
  '',
  'ИНТ. КОРИДОР — НОЧЬ',
  'Денис поднимает голову.',
  'ДЕНИС: Вам какой?',
  '',
  'Свет гаснет.',
  '',
  'НАТ. КРЫША — НОЧЬ',
  'Инга стоит у края.',
].join('\n');
/** One line corrected, and one paragraph between the two of the lift. */
const CORRECTED = SCRIPT.replace('Вам какой?', 'Вам на какой этаж?').replace(
  'Дверь закрывается.',
  'Лампа мигает.\n\nДверь закрывается.',
);

const contentOf = (text: string) =>
  withShotsByRule(screenplayFromText(text, (n) => `Сцена ${n}`)) as Pick<Screenplay, 'scenes'>;

/**
 * A corrected script must not cost the takes that are paid for: the board of the new version is the old one with the new
 * line in it, not every shot a second time.
 */
describe('a corrected script and the board (carry-over)', () => {
  let app: TestApp;
  let writer: SignedIn;
  let director: SignedIn;
  let projectId: string;
  let episodeId: string;
  let modelId: string;
  let providerId: string;

  beforeAll(async () => {
    app = await TestApp.start({ imports: [StudioShotsModule] });
    writer = await app.make.staff('creator');
    director = await app.make.staff('owner');
    projectId = (
      await writer.client.call(api.createProject, {
        body: { title: 'Чужой лифт', originalLanguageCode: 'ru' },
      })
    ).id;
    await newEpisode(1);
    const provider = await app.prisma.aiProvider.create({
      data: {
        key: 'carry-test',
        displayName: 'Carry test',
        adapterKey: 'dev-mock',
        authScheme: 'NONE',
        isMock: true,
      },
    });
    providerId = provider.id;
    modelId = (
      await app.prisma.aiModel.create({
        data: {
          providerId,
          key: 'carry-test.video',
          modelFamily: 'test',
          providerModelId: 'test-video',
          version: '1',
          modality: 'VIDEO',
          costClass: 'CHEAP',
          capabilities: {},
        },
      })
    ).id;
  });
  afterAll(() => app.close());

  const newEpisode = async (episodeNumber: number) => {
    const { items } = await writer.client.call(api.createEpisodes, {
      params: { projectId },
      body: { episodes: [{ episodeNumber }] },
    });
    episodeId = items[0]!.id;
  };
  /** The writer saves and freezes, the director approves. */
  const approve = async (text: string) => {
    const { draft } = await writer.client.call(api.getScript, { params: { episodeId } });
    const { revision } = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId },
      body: { content: contentOf(text), revision: draft?.revision ?? 0 },
    });
    const version = await writer.client.call(api.createScriptVersion, {
      params: { episodeId },
      body: { revision },
    });
    await director.client.call(api.decideGate, {
      body: {
        gate: 'G1_SCRIPT',
        artifactId: version.id,
        artifactVersion: version.version,
        decision: 'APPROVED',
      },
    });
    return version.id;
  };
  /** What the board of the web makes of a script without any scene yet. */
  const fill = async (text: string) => {
    for (const plan of boardOfScript(contentOf(text)).scenes) {
      const scene = await writer.client.call(api.createScene, {
        params: { episodeId },
        body: boardSceneOf(plan),
      });
      for (const [index, shot] of plan.shots.entries())
        await app.prisma.shot.create({
          data: { sceneId: scene.id, shotNumber: index + 1, prompt: shot.prompt, ...boardShotOf(shot) },
        });
    }
  };
  /** A finished take of a real seller, and optionally the choice of it. */
  const shoot = async (shotId: string, isChosen: boolean) => {
    const { sceneId } = await app.prisma.shot.findUniqueOrThrow({ where: { id: shotId } });
    const job = await app.prisma.generationJob.create({
      data: {
        idempotencyKey: `carry:${randomUUID()}`,
        taskType: 'VIDEO_GENERATION',
        status: 'SUCCEEDED',
        projectId,
        episodeId,
        sceneId,
        shotId,
        routingMode: 'PINNED',
        selectedModelId: modelId,
        input: { prompt: 'x' },
        inputHash: 'a'.repeat(64),
        forPublication: false,
        qualityStage: 'DRAFT',
        attemptCount: 1,
        maxAttempts: 1,
        maxFallbacks: 0,
        requestedById: writer.user.id,
        finishedAt: new Date(),
      },
    });
    const attempt = await app.prisma.generationAttempt.create({
      data: {
        jobId: job.id,
        attemptNo: 1,
        modelId,
        providerId,
        status: 'SUCCEEDED',
        providerIdempotencyKey: `${job.id}:1`,
      },
    });
    const { id: assetId } = await app.prisma.mediaAsset.create({
      data: {
        kind: 'VIDEO',
        storageDriver: 'LOCAL',
        bucket: 'private',
        objectKey: `test/${job.id}.mp4`,
        mimeType: 'video/mp4',
        projectId,
      },
    });
    const result = await app.prisma.generationResult.create({
      data: {
        jobId: job.id,
        attemptId: attempt.id,
        kind: 'VIDEO',
        assetId,
        durationMs: 5000,
        safetyStatus: 'PASSED',
      },
    });
    await app.prisma.shot.update({
      where: { id: shotId },
      data: isChosen ? { status: 'SELECTED', selectedResultId: result.id } : { status: 'GENERATED' },
    });
    return job.id;
  };
  const board = async () => {
    const rows = await app.prisma.scene.findMany({
      where: { episodeId },
      include: { shots: { orderBy: { shotNumber: 'asc' } }, scriptVersion: { select: { version: true } } },
      orderBy: [{ scriptVersion: { version: 'desc' } }, { sceneNumber: 'asc' }],
    });
    return rows.map(({ id, sceneNumber, heading, shots, scriptVersion }) => ({
      id,
      at: `v${scriptVersion.version} ${sceneNumber} ${heading}`,
      shots: shots.map(({ id: shotId, shotNumber }) => [shotNumber, shotId] as const),
    }));
  };

  it('keeps every unchanged shot with its takes, and only a paid take of the old words stays behind', async () => {
    await approve(SCRIPT);
    await fill(SCRIPT);
    const [lift, hall, roof] = await board();
    const [enters, closes] = lift!.shots.map(([, id]) => id);
    const [asks, dark] = hall!.shots.map(([, id]) => id);
    const [edge] = roof!.shots.map(([, id]) => id);
    // Paid takes on three shots, one of them with an actor in its text; a shot and a scene that a person added.
    const enterJob = await shoot(enters!, true);
    const askJob = await shoot(asks!, true);
    await shoot(edge!, true);
    await app.prisma.shot.update({
      where: { id: enters! },
      data: { prompt: 'Инга is the woman in Image 1.' },
    });
    const added = await app.prisma.shot.create({
      data: { sceneId: lift!.id, shotNumber: 3, durationMs: 5000, description: 'Кнопка' },
    });
    const own = await writer.client.call(api.createScene, {
      params: { episodeId },
      body: { heading: 'ДВОР' },
    });
    const g4 = await director.client.call(api.decideGate, {
      body: { gate: 'G4_SCENE_OUTPUT', artifactId: roof!.id, artifactVersion: 1, decision: 'APPROVED' },
    });

    await approve(CORRECTED);
    const after = await board();
    const archive = after.at(-1)!;
    expect(after).toEqual([
      {
        id: lift!.id,
        at: 'v2 1 ЛИФТ — НОЧЬ',
        // «Лампа мигает.» is the second shot now; the board adds it, and the added shot stands behind it.
        shots: [
          [1, enters],
          [3, closes],
          [4, added.id],
        ],
      },
      { id: hall!.id, at: 'v2 2 КОРИДОР — НОЧЬ', shots: [[2, dark]] },
      { id: roof!.id, at: 'v2 3 КРЫША — НОЧЬ', shots: [[1, edge]] },
      { id: own.id, at: 'v2 4 ДВОР', shots: [] },
      { id: archive.id, at: 'v1 2 КОРИДОР — НОЧЬ', shots: [[1, asks]] },
    ]);

    const shots = await app.prisma.shot.findMany({ where: { id: { in: [enters!, closes!, asks!] } } });
    const shotOf = (id: string) => shots.find((shot) => shot.id === id)!;
    expect(shotOf(enters!)).toMatchObject({ status: 'SELECTED', prompt: 'Инга is the woman in Image 1.' });
    expect(shotOf(enters!).selectedResultId).not.toBeNull();
    // Its number in the script is new, its words are not.
    expect(shotOf(closes!).description).toBe('03 · Дверь закрывается\nДверь закрывается.');
    expect(shotOf(asks!)).toMatchObject({ status: 'SELECTED' });
    const jobs = await app.prisma.generationJob.findMany({ where: { id: { in: [enterJob, askJob] } } });
    expect(new Map(jobs.map(({ id, sceneId }) => [id, sceneId]))).toEqual(
      new Map([
        [enterJob, lift!.id],
        [askJob, archive.id],
      ]),
    );
    // The board says which scene is history, and a scene whose takes are the same stays approved.
    const { items } = await writer.client.call(api.listScenes, { params: { episodeId } });
    expect(items.filter(({ staleReasons }) => staleReasons.length > 0).map(({ id }) => id)).toEqual([
      archive.id,
    ]);
    expect(items.find(({ id }) => id === roof!.id)!.gate).toMatchObject({
      state: 'APPROVED',
      latestDecision: { id: g4.id },
    });
    // Saving the same words of a scene on the board changes nothing in it.
    const same = await writer.client.call(api.updateScene, {
      params: { sceneId: lift!.id },
      body: { heading: 'ЛИФТ — НОЧЬ' },
    });
    expect(same).toMatchObject({ version: 1, status: 'DRAFT' });
    expect(await app.prisma.auditLog.count({ where: { action: 'studio.script.carry_over' } })).toBe(1);

    // The old words come back, and with them the take that was paid for them.
    await approve(SCRIPT);
    expect((await board()).map(({ at, shots: own }) => [at, own.map(([, id]) => id)])).toEqual([
      ['v3 1 ЛИФТ — НОЧЬ', [enters, closes, added.id]],
      ['v3 2 КОРИДОР — НОЧЬ', [asks, dark]],
      ['v3 3 КРЫША — НОЧЬ', [edge]],
      ['v3 4 ДВОР', []],
    ]);
  });

  /** What the board does not ask for, as the screens get it. */
  const removed = async () =>
    (await writer.client.call(api.getScript, { params: { episodeId } })).current!.removedFromBoard;

  it('does not ask again for a shot or a scene that a person took off the board', async () => {
    await newEpisode(2);
    await approve(SCRIPT);
    await fill(SCRIPT);
    expect(await removed()).toEqual([]);
    const [lift, hall, roof] = await board();
    await writer.client.call(api.deleteShot, { params: { shotId: lift!.shots[1]![1] } });
    await writer.client.call(api.deleteShot, { params: { shotId: hall!.shots[0]![1] } });
    await writer.client.call(api.deleteScene, { params: { sceneId: roof!.id } });
    expect(await removed()).toEqual(['1.2', '2.1', '3']);

    // The corrected script has the closing door as its third shot, other words for the question and the same roof.
    await approve(CORRECTED);
    expect(await removed()).toEqual(['1.3', '3']);
    expect((await board()).map(({ at, shots }) => [at, shots.map(([shotNumber]) => shotNumber)])).toEqual([
      ['v2 1 ЛИФТ — НОЧЬ', [1]],
      ['v2 2 КОРИДОР — НОЧЬ', [2]],
    ]);

    // Whoever makes them again wants them again.
    await writer.client.call(api.createShot, {
      params: { sceneId: lift!.id },
      body: { shotNumber: 3, durationMs: 5000 },
    });
    expect(await removed()).toEqual(['3']);
    await writer.client.call(api.createScene, {
      params: { episodeId },
      body: { sceneNumber: 3, heading: 'КРЫША — НОЧЬ' },
    });
    expect(await removed()).toEqual([]);
  });

  it('keeps to the choice also when nothing is left on the board', async () => {
    await newEpisode(3);
    await approve(SCRIPT);
    await fill(SCRIPT);
    for (const { id } of await board())
      await writer.client.call(api.deleteScene, { params: { sceneId: id } });
    await approve(`${SCRIPT}\n\nНАТ. ДВОР — НОЧЬ\nСнег.`);
    expect(await removed()).toEqual(['1', '2', '3']);
  });

  it('refuses to approve an older version, and the board stays as it is', async () => {
    await newEpisode(4);
    const first = await approve(SCRIPT);
    const second = await approve(CORRECTED);
    await fill(CORRECTED);
    const before = await board();
    expect(
      await director.client.fail(api.decideGate, {
        body: { gate: 'G1_SCRIPT', artifactId: first, artifactVersion: 1, decision: 'APPROVED' },
      }),
    ).toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect(await board()).toEqual(before);
    const { current, approvedVersion } = await writer.client.call(api.getScript, { params: { episodeId } });
    expect([current!.id, current!.status, approvedVersion]).toEqual([second, 'APPROVED', 2]);
  });
});
