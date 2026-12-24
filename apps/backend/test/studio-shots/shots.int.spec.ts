import { routes, type AiRun, type GenerationSettings, type Screenplay } from '@platform/contracts';
import { applyPreset, findPreset } from '@platform/contracts/dist/video-studio';
import { randomUUID } from 'node:crypto';
import { DEV_MOCK_VIDEO_KEY, seedAiRegistry } from '../../prisma/seed/ai-registry';
import { AppConfig } from '../../src/config/app-config.service';
import { IntegrationVault } from '../../src/kernel/integrations/integration-vault';
import { ProviderError, type AdapterJobInput } from '../../src/modules/ai/adapters/adapter.types';
import type { DevMockAdapter } from '../../src/modules/ai/adapters/dev-mock/dev-mock.adapter';
import { FAKE_FAL_KEY } from '../../src/modules/ai/adapters/happywan/fake-sellers.fixture-spec';
import { FAL_HAPPYWAN_KEY } from '../../src/modules/ai/adapters/happywan/fal.adapter';
import { AiAdapterRegistry } from '../../src/modules/ai/ai-adapter.registry';
import { StudioShotsModule } from '../../src/modules/studio/shots/studio-shots.module';
import { FILM_PROMPT, TestApp, filmInput, type SignedIn } from '../harness';

const api = routes.studio;
const AI_QUEUES = ['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle'] as const;
/** A prompt with this text makes the dev-mock refuse the job, so it ends failed. */
const FAIL_MARKER = 'refuse-this-take';
/** Small and short, so the dev-mock FFmpeg test card is quick. */
const FAST = { aspectRatio: '9:16', resolution: '480x832', durationSec: 0.5, fps: 24 } as const;

const SCREENPLAY: Screenplay = {
  title: 'Ранг: Пепел',
  scenes: [
    {
      id: 'sc-1',
      heading: { setting: 'INT', locationId: null, locationName: 'Склад', timeOfDay: 'НОЧЬ' },
      blocks: [{ id: 'b-1', type: 'ACTION', text: 'Дождь стучит по крыше.' }],
    },
  ],
};

type Started = Extract<AiRun, { outcome: 'STARTED' }>;

/**
 * The shots slice over HTTP with the dev-mock adapter (is_test): a writer makes shots, prompts and takes; a director
 * decides the gates; a stranger with the same role sees nothing.
 */
describe('studio shots (W4-4, dev-mock)', () => {
  let app: TestApp;
  let writer: SignedIn;
  let director: SignedIn;
  let stranger: SignedIn;
  let mock: DevMockAdapter;
  let videoModelId: string;
  let projectId: string;
  let episodeId: string;
  let versionId: string;
  let sceneA: string;
  let sceneB: string;
  let shotA: string;
  let keyAssetId: string;
  const submitted: AdapterJobInput[] = [];

  /** A READY picture of the project, as an upload of the writer would leave it. */
  const picture = async () =>
    (
      await app.prisma.mediaAsset.create({
        data: {
          kind: 'IMAGE',
          status: 'READY',
          storageDriver: 'LOCAL',
          bucket: 'private',
          objectKey: `test/${randomUUID()}.png`,
          mimeType: 'image/png',
          contentSha256: 'b'.repeat(64),
          sizeBytes: 1024,
          scanStatus: 'CLEAN',
          width: 1088,
          height: 1920,
          projectId,
          uploadedById: writer.user.id,
          isTest: true,
        },
      })
    ).id;

  const settle = async () => {
    const failed: { queue: string; message: string }[] = [];
    for (let round = 0; round < 6; round++) {
      failed.push(...(await app.jobs.drain([...AI_QUEUES])).failed);
      app.clock.advance(16_000);
    }
    return failed;
  };

  /** Both steps of the spend rule: the estimate, then the start with its token and a NEW key. */
  const twoStep = async <R extends typeof api.generateShot | typeof api.generateScene>(
    route: R,
    params: R extends typeof api.generateShot ? { shotId: string } : { sceneId: string },
    body: Record<string, unknown>,
    key = randomUUID(),
  ) => {
    const call = writer.client.call.bind(writer.client) as unknown as (
      route: R,
      input: { params: unknown; body: unknown; idempotencyKey?: string },
    ) => Promise<AiRun>;
    const first = await call(route, { params, body });
    if (first.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    expect(first.estimate.estimateToken).not.toBeNull();
    const second = await call(route, {
      params,
      body: { ...body, estimateToken: first.estimate.estimateToken },
      idempotencyKey: key,
    });
    return { estimate: first.estimate, run: second as Started, key };
  };

  beforeAll(async () => {
    jest.spyOn(AppConfig.prototype, 'devMocksEnabled', 'get').mockReturnValue(true);
    app = await TestApp.start({ imports: [StudioShotsModule] });
    await seedAiRegistry(app.prisma, { devMock: true, comfyuiUrl: null });
    videoModelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: DEV_MOCK_VIDEO_KEY } })).id;
    mock = app.get(AiAdapterRegistry).get('dev-mock') as DevMockAdapter;
    const submit = mock.submit.bind(mock);
    jest.spyOn(mock, 'submit').mockImplementation(async (input, ctx) => {
      submitted.push(input);
      if (input.prompt.includes(FAIL_MARKER)) throw new ProviderError('INVALID_INPUT', 'refused by the test');
      return submit(input, ctx);
    });
    writer = await app.make.staff('creator');
    director = await app.make.staff('owner');
    stranger = await app.make.staff('creator');

    projectId = (
      await writer.client.call(api.createProject, {
        body: { title: 'Ранг: Пепел', originalLanguageCode: 'ru', targetEpisodeDurationSec: 120 },
      })
    ).id;
    episodeId = (
      await writer.client.call(api.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 1, title: 'Пепел' }] },
      })
    ).items[0]!.id;
    const draft = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId },
      body: { content: SCREENPLAY, revision: 0 },
    });
    const version = await writer.client.call(api.createScriptVersion, {
      params: { episodeId },
      body: { revision: draft.revision },
    });
    versionId = version.id;
    await director.client.call(api.decideGate, {
      body: { gate: 'G1_SCRIPT', artifactId: versionId, artifactVersion: 1, decision: 'APPROVED' },
    });
    sceneA = (
      await writer.client.call(api.createScene, { params: { episodeId }, body: { heading: 'Склад' } })
    ).id;
    sceneB = (
      await writer.client.call(api.createScene, { params: { episodeId }, body: { heading: 'Крыша' } })
    ).id;
    keyAssetId = await picture();
  }, 180_000);

  afterAll(async () => {
    await mock?.dispose();
    await app?.close();
    jest.restoreAllMocks();
  });

  it('adds, lists, edits and refuses an ineligible model', async () => {
    const shot = await writer.client.call(api.createShot, {
      params: { sceneId: sceneA },
      body: { durationMs: 2500, description: 'Крупно: её глаза' },
    });
    shotA = shot.id;
    expect(shot).toMatchObject({
      sceneId: sceneA,
      sceneNumber: 1,
      shotNumber: 1,
      status: 'DRAFT',
      promptState: 'MISSING',
      settings: { aspectRatio: '9:16', resolution: '704x1280', durationSec: 3.04, fps: 24 },
      selectedTake: null,
      activeJob: null,
    });
    const second = await writer.client.call(api.createShot, {
      params: { sceneId: sceneB },
      body: { durationMs: 2500 },
    });
    expect(second.shotNumber).toBe(1);
    expect(
      await writer.client.fail(api.createShot, {
        params: { sceneId: sceneB },
        body: { durationMs: 2500, shotNumber: 1 },
      }),
    ).toMatchObject({ status: 409, code: 'UNIQUE_CONSTRAINT' });

    const list = await writer.client.call(api.listShots, { params: { episodeId } });
    expect(list.items.map(({ sceneNumber, shotNumber }) => [sceneNumber, shotNumber])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    const onlyB = await writer.client.call(api.listShots, {
      params: { episodeId },
      query: { sceneId: sceneB },
    });
    expect(onlyB.items.map(({ id }) => id)).toEqual([second.id]);

    const edited = await writer.client.call(api.updateShot, {
      params: { shotId: shotA },
      body: { framing: 'CU', selectedModelId: videoModelId },
    });
    expect(edited).toMatchObject({ framing: 'CU', selectedModelId: videoModelId });

    const paid = await app.prisma.aiModel.findFirstOrThrow({
      where: { taskTypes: { has: 'VIDEO_GENERATION' }, provider: { key: 'kling' } },
    });
    expect(
      await writer.client.fail(api.updateShot, {
        params: { shotId: shotA },
        body: { selectedModelId: paid.id },
      }),
    ).toMatchObject({ status: 409, code: 'MODEL_NOT_ELIGIBLE' });
  });

  it('saves the prompt with its key frame and camera preset, and blocks an unsafe prompt', async () => {
    expect(
      await writer.client.fail(api.setShotPrompt, {
        params: { shotId: shotA },
        body: { prompt: 'A 15-year-old girl in the rain' },
      }),
    ).toMatchObject({ status: 422, code: 'PROMPT_BLOCKED' });
    // The board must not offer the same words again, also after a reload.
    expect(await writer.client.call(api.getShot, { params: { shotId: shotA } })).toMatchObject({
      prompt: null,
      promptState: 'BLOCKED',
    });

    const prompt = applyPreset(
      'An adult woman looks up at the light, rain on her face.',
      findPreset('camera.pushIn')!,
    );
    const saved = await writer.client.call(api.setShotPrompt, {
      params: { shotId: shotA },
      body: { prompt, settings: FAST, references: [{ assetId: keyAssetId, kind: 'FIRST_FRAME' }] },
    });
    expect(saved).toMatchObject({
      prompt,
      status: 'READY',
      promptState: 'READY',
      cameraMovement: 'Медленный наезд',
      settings: FAST,
      references: [{ kind: 'FIRST_FRAME', asset: { id: keyAssetId } }],
    });
    // Refused words change nothing in a shot that has its own.
    await writer.client.fail(api.setShotPrompt, {
      params: { shotId: shotA },
      body: { prompt: 'A 15-year-old girl in the rain' },
    });
    expect(await writer.client.call(api.getShot, { params: { shotId: shotA } })).toMatchObject({
      prompt,
      promptState: 'READY',
    });
    // Two first frames are refused.
    expect(
      await writer.client.fail(api.setShotPrompt, {
        params: { shotId: shotA },
        body: {
          prompt,
          references: [
            { assetId: keyAssetId, kind: 'FIRST_FRAME' },
            { assetId: await picture(), kind: 'FIRST_FRAME' },
          ],
        },
      }),
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('prices first, starts one job per take with the FIRST_FRAME, and the shot becomes GENERATED', async () => {
    const { estimate, run, key } = await twoStep(
      api.generateShot,
      { shotId: shotA },
      { takes: 2, modelId: videoModelId },
    );
    expect(estimate).toMatchObject({ totalMicrosUsd: 0, blockers: [] });
    expect(run.outcome).toBe('STARTED');
    expect(run.jobs).toHaveLength(2);
    expect(run.jobs.every((job) => job.shotId === shotA && job.qualityStage === 'DRAFT' && job.isTest)).toBe(
      true,
    );
    const rows = await app.prisma.generationJob.findMany({
      where: { id: { in: run.jobs.map(({ id }) => id) } },
      orderBy: { idempotencyKey: 'asc' },
    });
    expect(rows.map(({ idempotencyKey }) => idempotencyKey)).toEqual([`${key}:0`, `${key}:1`]);
    expect(rows.every(({ forPublication }) => forPublication)).toBe(true);
    expect(rows[0]!.input).toMatchObject({ references: [{ assetId: keyAssetId, kind: 'FIRST_FRAME' }] });
    expect(rows.map(({ episodeId: e, sceneId: s }) => [e, s])).toEqual([
      [episodeId, sceneA],
      [episodeId, sceneA],
    ]);
    expect((await writer.client.call(api.getShot, { params: { shotId: shotA } })).status).toBe('GENERATING');

    // The same key again answers with the same jobs and starts nothing.
    const again = await writer.client.call(api.generateShot, {
      params: { shotId: shotA },
      body: { takes: 2, modelId: videoModelId, estimateToken: 'x'.repeat(32) },
      idempotencyKey: key,
    });
    expect((again as Started).jobs.map(({ id }) => id)).toEqual(run.jobs.map(({ id }) => id));
    // The same key with another body is a conflict, not a replay: more takes, or another instruction.
    for (const body of [
      { takes: 3, modelId: videoModelId },
      { takes: 2, modelId: videoModelId, instruction: 'Ближе к лицу.' },
    ])
      expect(
        await writer.client.fail(api.generateShot, {
          params: { shotId: shotA },
          body: { ...body, estimateToken: 'x'.repeat(32) },
          idempotencyKey: key,
        }),
      ).toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
    // A token that is not ours under a NEW key starts nothing.
    const jobsBefore = await app.prisma.generationJob.count();
    expect(
      await writer.client.fail(api.generateShot, {
        params: { shotId: shotA },
        body: { takes: 2, modelId: videoModelId, estimateToken: 'x'.repeat(32) },
        idempotencyKey: randomUUID(),
      }),
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await app.prisma.generationJob.count()).toBe(jobsBefore);
    // While jobs run, the takes list shows them as pending.
    const pending = await writer.client.call(api.listTakes, { params: { shotId: shotA } });
    expect(pending.items.map(({ result }) => [result.asset, result.safetyStatus])).toEqual([
      [null, 'PENDING'],
      [null, 'PENDING'],
    ]);

    expect(await settle()).toEqual([]);
    const sent = submitted.filter(({ prompt }) => prompt.includes('An adult woman'));
    expect(sent).toHaveLength(2);
    expect(sent.every(({ startImage }) => startImage?.assetId === keyAssetId)).toBe(true);

    const shot = await writer.client.call(api.getShot, { params: { shotId: shotA } });
    expect(shot).toMatchObject({ status: 'GENERATED', activeJob: null, selectedTake: null });
    const takes = await writer.client.call(api.listTakes, { params: { shotId: shotA } });
    expect(takes.items).toHaveLength(2);
    expect(takes.items.map(({ takeNo }) => takeNo)).toEqual([2, 1]);
    for (const take of takes.items) {
      expect(take.result.asset).toMatchObject({ kind: 'VIDEO', status: 'READY', isTest: true });
      expect(take).toMatchObject({ stage: 'DRAFT', modelKey: DEV_MOCK_VIDEO_KEY, actualCostMicrosUsd: 0 });
    }
  }, 180_000);

  describe('one prompt that became the shots of one clip', () => {
    const film = filmInput();
    const settings = { ...FAST, onePrompt: film.settings.onePrompt };
    const CHILD = `${FILM_PROMPT} A boy waves from the pavement.`;
    const blocked = { status: 422, code: 'PROMPT_BLOCKED', details: { rule: 'MINORS' } };
    let sceneId: string;
    let shotId: string;

    const save = (body: { prompt: string; settings?: GenerationSettings }) => ({ params: { shotId }, body });
    const storeText = (text: string) =>
      app.prisma.$executeRaw`
        UPDATE shots SET settings = jsonb_set(settings, '{onePrompt,text}', to_jsonb(${text}::text))
        WHERE id = ${shotId}::uuid`;

    beforeAll(async () => {
      sceneId = (
        await writer.client.call(api.createScene, { params: { episodeId }, body: { heading: 'Дорога' } })
      ).id;
      shotId = (
        await writer.client.call(api.createShot, { params: { sceneId }, body: { durationMs: 11_000 } })
      ).id;
    });

    it('is kept with the shot, and only as long as its prompt is', async () => {
      const saved = await writer.client.call(api.setShotPrompt, save({ prompt: film.prompt, settings }));
      expect(saved.settings).toEqual(settings);
      const read = await writer.client.call(api.getShot, { params: { shotId } });
      expect(read.settings).toEqual(settings);
      const { items } = await writer.client.call(api.listShots, { params: { episodeId } });
      expect(items.find(({ id }) => id === shotId)?.settings).toEqual(settings);

      const same = await writer.client.call(api.setShotPrompt, save({ prompt: film.prompt }));
      expect(same.settings).toEqual(settings);
      const other = await writer.client.call(api.setShotPrompt, save({ prompt: 'An empty road at night.' }));
      expect(other.settings).toEqual(FAST);
      const audit = await app.prisma.auditLog.findMany({ where: { entityId: shotId } });
      expect(
        JSON.stringify(audit, (_key, part: unknown) => (typeof part === 'bigint' ? String(part) : part)),
      ).not.toContain('Alex Morgan');
    });

    it('is not saved with a child in his text, and a replaced likeness is', async () => {
      const of = (text: string) => ({ ...settings, onePrompt: { ...settings.onePrompt, text } });
      const refused = await writer.client.fail(
        api.setShotPrompt,
        save({ prompt: film.prompt, settings: of(CHILD) }),
      );
      expect(refused).toMatchObject(blocked);
      expect((await writer.client.call(api.getShot, { params: { shotId } })).settings).toEqual(FAST);
      const text = FILM_PROMPT.replace('Alex Morgan', 'Elon Musk');
      const saved = await writer.client.call(
        api.setShotPrompt,
        save({ prompt: film.prompt, settings: of(text) }),
      );
      expect(saved.settings.onePrompt?.text).toBe(text);
    });

    it('that no longer fits is dropped alone: the size and the length of the shot stay', async () => {
      await writer.client.call(api.setShotPrompt, save({ prompt: film.prompt, settings }));
      await app.prisma.$executeRaw`
        UPDATE shots SET settings = jsonb_set(settings, '{onePrompt,plan,v}', '99') WHERE id = ${shotId}::uuid`;
      const read = await writer.client.call(api.getShot, { params: { shotId } });
      expect(read.settings).toEqual(FAST);
    });

    it('goes along with a take of the shot and of the scene, and a stored child stops both', async () => {
      await writer.client.call(api.setShotPrompt, save({ prompt: film.prompt, settings }));
      const { run } = await twoStep(api.generateShot, { shotId }, { takes: 1, modelId: videoModelId });
      expect(await settle()).toEqual([]);
      const jobId = run.jobs[0]!.id;
      const job = await writer.client.call(routes.ai.getJob, { params: { jobId } });
      expect(job).toMatchObject({
        status: 'SUCCEEDED',
        input: { settings: { onePrompt: settings.onePrompt } },
      });
      const takes = await writer.client.call(api.listTakes, { params: { shotId } });
      expect(takes.items.map(({ result }) => result.jobId)).toEqual([jobId]);
      expect(JSON.stringify(takes)).not.toContain('onePrompt');
      const sent = submitted.filter(({ prompt }) => prompt === film.prompt);
      expect(sent).toHaveLength(1);
      expect(JSON.stringify(sent)).not.toMatch(/onePrompt|Alex Morgan/);

      // A shot from the time before this rule.
      await storeText(CHILD);
      for (const again of [
        await writer.client.call(api.generateShot, {
          params: { shotId },
          body: { takes: 1, modelId: videoModelId },
        }),
        await writer.client.call(api.generateScene, {
          params: { sceneId },
          body: { modelId: videoModelId, shotIds: [shotId] },
        }),
      ]) {
        if (again.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
        expect(again.estimate.estimateToken).toBeNull();
        expect(again.estimate.blockers).toEqual([expect.objectContaining({ code: 'PROMPT_BLOCKED' })]);
      }
    }, 180_000);
  });

  it('selects a take atomically: the selection, the G4 void and an audit row', async () => {
    const takes = (await writer.client.call(api.listTakes, { params: { shotId: shotA } })).items;
    const [second, first] = takes.map(({ result }) => result.id);
    // Real takes (a real provider made them), so G4 can pass.
    const jobIds = takes.map(({ result }) => result.jobId);
    await app.prisma.generationJob.updateMany({ where: { id: { in: jobIds } }, data: { isTest: false } });
    await app.prisma.mediaAsset.updateMany({
      where: { id: { in: takes.map(({ result }) => result.asset!.id) } },
      data: { isTest: false },
    });

    const selected = await writer.client.call(api.selectTake, {
      params: { shotId: shotA, resultId: first! },
    });
    expect(selected).toMatchObject({
      status: 'SELECTED',
      selectedTake: { result: { id: first }, isSelected: true },
    });
    const scene = await writer.client.call(api.getScene, { params: { sceneId: sceneA } });
    const approval = await director.client.call(api.decideGate, {
      body: {
        gate: 'G4_SCENE_OUTPUT',
        artifactId: sceneA,
        artifactVersion: scene.version,
        decision: 'APPROVED',
      },
    });
    expect(approval.invalidatedAt).toBeNull();

    const reselected = await writer.client.call(api.selectTake, {
      params: { shotId: shotA, resultId: second! },
    });
    expect(reselected.selectedTake?.result.id).toBe(second);
    const results = await app.prisma.generationResult.findMany({ where: { id: { in: [first!, second!] } } });
    expect(Object.fromEntries(results.map(({ id, isSelected }) => [id, isSelected]))).toEqual({
      [first!]: false,
      [second!]: true,
    });
    const voided = await app.prisma.gateApproval.findUniqueOrThrow({ where: { id: approval.id } });
    expect(voided.invalidatedAt).not.toBeNull();
    const audit = await app.prisma.auditLog.findMany({
      where: { action: 'studio.shot.select_take', entityId: shotA },
      orderBy: { seq: 'asc' },
    });
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({ actorUserId: writer.user.id });

    // A take of another shot is not a take of this one.
    const other = await app.prisma.shot.findFirstOrThrow({ where: { sceneId: sceneB } });
    expect(
      await writer.client.fail(api.selectTake, { params: { shotId: other.id, resultId: first! } }),
    ).toMatchObject({ status: 404 });
  });

  it('re-shoots a STALE scene: old takes cannot be chosen, the new takes end GENERATED', async () => {
    const before = await app.prisma.shot.findUniqueOrThrow({ where: { id: shotA } });
    expect(before).toMatchObject({ status: 'SELECTED' });
    const oldTake = before.selectedResultId!;
    await writer.client.call(api.updateScene, { params: { sceneId: sceneA }, body: { mood: 'Тревога' } });
    expect(await app.prisma.shot.findUniqueOrThrow({ where: { id: shotA } })).toMatchObject({
      status: 'STALE',
      selectedResultId: oldTake,
    });
    expect((await app.prisma.scene.findUniqueOrThrow({ where: { id: sceneA } })).status).toBe('STALE');
    // An old take is not chosen on a stale shot: «Оставить» keeps them, a re-shoot replaces them.
    expect(
      await writer.client.fail(api.selectTake, { params: { shotId: shotA, resultId: oldTake } }),
    ).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'STALE' } });

    // «Переснять» with no list covers the STALE shot.
    const { estimate, run } = await twoStep(
      api.generateScene,
      { sceneId: sceneA },
      { modelId: videoModelId },
    );
    expect(estimate.items.map(({ shotId }) => shotId)).toEqual([shotA]);
    expect(run.jobs.every(({ shotId }) => shotId === shotA)).toBe(true);
    expect(await app.prisma.shot.findUniqueOrThrow({ where: { id: shotA } })).toMatchObject({
      status: 'GENERATING',
      selectedResultId: null,
    });
    expect(
      await app.prisma.generationResult.count({ where: { job: { shotId: shotA }, isSelected: true } }),
    ).toBe(0);

    expect(await settle()).toEqual([]);
    const after = await writer.client.call(api.getShot, { params: { shotId: shotA } });
    expect(after).toMatchObject({ status: 'GENERATED', selectedTake: null });
    expect((await app.prisma.scene.findUniqueOrThrow({ where: { id: sceneA } })).status).toBe('GENERATED');
  }, 180_000);

  it('refuses G2 while a character of the scene has no locked identity, naming him', async () => {
    const [b1] = await app.prisma.shot.findMany({ where: { sceneId: sceneB } });
    await writer.client.call(api.setShotPrompt, {
      params: { shotId: b1!.id },
      body: { prompt: 'Wide shot of a rooftop at night, rain.', settings: FAST },
    });
    const character = await app.prisma.character.create({
      data: { projectId, name: 'Айла', slug: `ayla-${randomUUID().slice(0, 6)}` },
    });
    await app.prisma.sceneCharacter.create({
      data: { sceneId: sceneB, characterId: character.id, characterVersion: 1 },
    });
    const refused = await writer.client.fail(api.generateShot, {
      params: { shotId: b1!.id },
      body: { takes: 1, modelId: videoModelId },
    });
    expect(refused).toMatchObject({
      status: 409,
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G2_CHARACTER', character: 'Айла', characterId: character.id },
    });
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: sceneB },
        body: { modelId: videoModelId },
      }),
    ).toMatchObject({ code: 'GATE_NOT_PASSED', details: { gate: 'G2_CHARACTER' } });
    expect(await app.prisma.generationJob.count({ where: { sceneId: sceneB } })).toBe(0);
    await app.prisma.sceneCharacter.deleteMany({ where: { sceneId: sceneB } });
  });

  it('shoots a scene: only shots without a usable take, under one key with derived keys', async () => {
    const [b1] = await app.prisma.shot.findMany({ where: { sceneId: sceneB } });
    const made = await twoStep(api.generateShot, { shotId: b1!.id }, { takes: 1, modelId: videoModelId });
    expect(made.run.jobs).toHaveLength(1);
    expect(await settle()).toEqual([]);
    expect((await writer.client.call(api.getShot, { params: { shotId: b1!.id } })).status).toBe('GENERATED');

    const b2 = await writer.client.call(api.createShot, {
      params: { sceneId: sceneB },
      body: { durationMs: 2500 },
    });
    const b3 = await writer.client.call(api.createShot, {
      params: { sceneId: sceneB },
      body: { durationMs: 2500 },
    });
    for (const shot of [b2, b3])
      await writer.client.call(api.setShotPrompt, {
        params: { shotId: shot.id },
        body: { prompt: `Shot ${shot.shotNumber}: an adult man walks away in the rain.`, settings: FAST },
      });

    // A shot without a prompt is left out of the scene, and named when it is asked for.
    const b4 = await writer.client.call(api.createShot, {
      params: { sceneId: sceneB },
      body: { durationMs: 2500 },
    });
    const noPrompt = {
      code: 'INVALID_STATE',
      details: { currentState: 'NO_PROMPT', shotId: b4.id, shotNumber: 4 },
    };
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: sceneB },
        body: { modelId: videoModelId, shotIds: [b2.id, b4.id] },
      }),
    ).toMatchObject(noPrompt);
    expect(
      await writer.client.fail(api.generateShot, {
        params: { shotId: b4.id },
        body: { takes: 1, modelId: videoModelId },
      }),
    ).toMatchObject(noPrompt);

    const { estimate, run, key } = await twoStep(
      api.generateScene,
      { sceneId: sceneB },
      { modelId: videoModelId },
    );
    expect(estimate.items.map(({ shotId }) => shotId)).toEqual([b2.id, b3.id]);
    expect(run.jobs.map(({ shotId }) => shotId)).toEqual([b2.id, b2.id, b3.id, b3.id]);
    const keys = await app.prisma.generationJob.findMany({
      where: { id: { in: run.jobs.map(({ id }) => id) } },
      select: { idempotencyKey: true },
    });
    expect(keys.map(({ idempotencyKey }) => idempotencyKey).sort()).toEqual(
      [0, 1, 2, 3].map((n) => `${key}:${n}`).sort(),
    );
    const generating = await writer.client.call(api.listShots, {
      params: { episodeId },
      query: { sceneId: sceneB },
    });
    expect(generating.items.map(({ status }) => status)).toEqual([
      'GENERATED',
      'GENERATING',
      'GENERATING',
      'DRAFT',
    ]);

    // The same key answers with the same jobs; the same key for other shots is a conflict.
    const again = await writer.client.call(api.generateScene, {
      params: { sceneId: sceneB },
      body: { modelId: videoModelId, estimateToken: 'x'.repeat(32) },
      idempotencyKey: key,
    });
    expect((again as Started).jobs.map(({ id }) => id)).toEqual(run.jobs.map(({ id }) => id));
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: sceneB },
        body: { modelId: videoModelId, shotIds: [b2.id], estimateToken: 'x'.repeat(32) },
        idempotencyKey: key,
      }),
    ).toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });

    // Only the prompt-less shot is left while they run: the error names it.
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: sceneB },
        body: { modelId: videoModelId },
      }),
    ).toMatchObject(noPrompt);
    await writer.client.call(api.deleteShot, { params: { shotId: b4.id } });

    // Nothing is left to shoot while they run.
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: sceneB },
        body: { modelId: videoModelId },
      }),
    ).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'NOTHING_TO_GENERATE' } });
    // A shot with a running job cannot be deleted.
    expect(await writer.client.fail(api.deleteShot, { params: { shotId: b3.id } })).toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'GENERATING' },
    });

    expect(await settle()).toEqual([]);
    const done = await writer.client.call(api.listShots, {
      params: { episodeId },
      query: { sceneId: sceneB },
    });
    expect(done.items.map(({ status }) => status)).toEqual(['GENERATED', 'GENERATED', 'GENERATED']);

    await writer.client.call(api.deleteShot, { params: { shotId: b3.id } });
    expect(await app.prisma.shot.count({ where: { id: b3.id } })).toBe(0);
    expect(
      await app.prisma.auditLog.count({ where: { action: 'studio.shot.delete', entityId: b3.id } }),
    ).toBe(1);
  }, 180_000);

  it('a failed take makes the shot FAILED', async () => {
    const shot = await writer.client.call(api.createShot, {
      params: { sceneId: sceneB },
      body: { durationMs: 2500 },
    });
    await writer.client.call(api.setShotPrompt, {
      params: { shotId: shot.id },
      body: { prompt: `An adult man at the door, ${FAIL_MARKER}.`, settings: FAST },
    });
    const { run } = await twoStep(api.generateShot, { shotId: shot.id }, { takes: 1, modelId: videoModelId });
    expect(run.jobs).toHaveLength(1);
    expect(await settle()).toEqual([]);
    const job = await app.prisma.generationJob.findUniqueOrThrow({ where: { id: run.jobs[0]!.id } });
    expect(job.status).toBe('FAILED_NEEDS_REVIEW');
    expect((await writer.client.call(api.getShot, { params: { shotId: shot.id } })).status).toBe('FAILED');
    await writer.client.call(api.deleteShot, { params: { shotId: shot.id } });
  }, 180_000);

  it('refuses G1 for a scene whose script version was never approved', async () => {
    const episode = (
      await writer.client.call(api.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 2, title: 'Дым' }] },
      })
    ).items[0]!.id;
    const draft = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId: episode },
      body: { content: SCREENPLAY, revision: 0 },
    });
    const version = await writer.client.call(api.createScriptVersion, {
      params: { episodeId: episode },
      body: { revision: draft.revision },
    });
    // createScene itself needs G1, so the scene of the version that was never approved is written directly.
    const scene = (
      await app.prisma.scene.create({
        data: { projectId, episodeId: episode, scriptVersionId: version.id, sceneNumber: 1, heading: 'Двор' },
      })
    ).id;
    const shot = await writer.client.call(api.createShot, {
      params: { sceneId: scene },
      body: { durationMs: 2500 },
    });
    await writer.client.call(api.setShotPrompt, {
      params: { shotId: shot.id },
      body: { prompt: 'Wide shot of a yard at dawn.', settings: FAST },
    });
    const g1 = { status: 409, code: 'GATE_NOT_PASSED', details: { gate: 'G1_SCRIPT' } };
    expect(
      await writer.client.fail(api.generateShot, {
        params: { shotId: shot.id },
        body: { takes: 1, modelId: videoModelId },
      }),
    ).toMatchObject(g1);
    expect(
      await writer.client.fail(api.generateScene, {
        params: { sceneId: scene },
        body: { modelId: videoModelId },
      }),
    ).toMatchObject(g1);
    expect(await app.prisma.generationJob.count({ where: { sceneId: scene } })).toBe(0);
  });

  it('shows no shot of another person (404)', async () => {
    const notFound = { status: 404, code: 'NOT_FOUND' };
    const { client } = stranger;
    const take = (await writer.client.call(api.listTakes, { params: { shotId: shotA } })).items[0]!;
    expect(await client.fail(api.listShots, { params: { episodeId } })).toMatchObject(notFound);
    expect(await client.fail(api.getShot, { params: { shotId: shotA } })).toMatchObject(notFound);
    expect(await client.fail(api.listTakes, { params: { shotId: shotA } })).toMatchObject(notFound);
    expect(
      await client.fail(api.updateShot, { params: { shotId: shotA }, body: { description: 'чужое' } }),
    ).toMatchObject(notFound);
    expect(
      await client.fail(api.setShotPrompt, { params: { shotId: shotA }, body: { prompt: 'чужое' } }),
    ).toMatchObject(notFound);
    expect(
      await client.fail(api.createShot, { params: { sceneId: sceneA }, body: { durationMs: 2500 } }),
    ).toMatchObject(notFound);
    expect(
      await client.fail(api.generateShot, { params: { shotId: shotA }, body: { takes: 1 } }),
    ).toMatchObject(notFound);
    expect(await client.fail(api.generateScene, { params: { sceneId: sceneA }, body: {} })).toMatchObject(
      notFound,
    );
    expect(
      await client.fail(api.selectTake, { params: { shotId: shotA, resultId: take.result.id } }),
    ).toMatchObject(notFound);
    expect(await client.fail(api.deleteShot, { params: { shotId: shotA } })).toMatchObject(notFound);
  });

  it('[D-045] prices a HappyWan shot of 45 seconds with sound for the owner, and for nobody else', async () => {
    const { id: paidId } = await app.prisma.aiModel.findUniqueOrThrow({ where: { key: FAL_HAPPYWAN_KEY } });
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(IntegrationVault).set(
          tx,
          'fal-ai',
          { api_key: FAKE_FAL_KEY },
          {
            reasonCode: 'TEST',
            reasonText: 'A key made up for this test',
          },
        ),
      ),
    );
    app.get(AiAdapterRegistry).forget();
    const owner = await app.make.signIn(director.user, {}, true);
    const face = { assetId: await picture(), kind: 'FACE_FRONT' } as const;
    const shot = await writer.client.call(api.createShot, {
      params: { sceneId: sceneA },
      body: { durationMs: 45_000 },
    });
    const params = { shotId: shot.id };
    const write = (references: { assetId: string; kind: 'FACE_FRONT' | 'FIRST_FRAME' }[]) =>
      writer.client.call(api.setShotPrompt, {
        params,
        body: {
          prompt: 'An adult woman crosses a hall and says goodbye.',
          settings: { aspectRatio: '9:16', resolution: '480p', durationSec: 45, nativeAudio: true },
          references,
        },
      });
    await write([face]);
    const choice = { params, body: { selectedModelId: paidId } };
    expect(await writer.client.fail(api.updateShot, choice)).toMatchObject({ code: 'MODEL_NOT_ELIGIBLE' });
    await owner.client.call(api.updateShot, choice);

    const priced = async (who: SignedIn) => {
      const run = await who.client.call(api.generateShot, { params, body: { takes: 1 } });
      if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
      return run.estimate;
    };
    const forWriter = await priced(writer);
    expect(forWriter.estimateToken).toBeNull();
    expect(forWriter.blockers.map(({ code }) => code)).toEqual(['MODEL_NOT_ELIGIBLE']);
    const forOwner = await priced(owner);
    // Only the limits of the owner are missing: the length, the sound and the picture are fine for this model.
    expect(forOwner.blockers.map(({ code }) => code)).toEqual(['BUDGET_NOT_SET', 'BUDGET_NOT_SET']);
    const { pricing } = forOwner.items[0]!;
    expect(pricing).toMatchObject({ seller: 'fal.ai', seconds: 45, resolution: '480p' });
    expect(forOwner.totalMicrosUsd).toBe(45 * pricing!.perSecondMicrosUsd);
    // The other pictures of the shot reach this model: it says that they do not go with a first frame.
    await write([face, { assetId: keyAssetId, kind: 'FIRST_FRAME' }]);
    const mixed = await priced(owner);
    // The limits are still missing, so all three reasons are named, and the picture problem comes first.
    expect(mixed.blockers.map(({ code }) => code)).toEqual([
      'MODEL_NOT_ELIGIBLE',
      'BUDGET_NOT_SET',
      'BUDGET_NOT_SET',
    ]);
    expect(mixed.blockers[0]!.message).toContain('нельзя смешивать');
    expect(await app.prisma.generationJob.count({ where: { shotId: shot.id } })).toBe(0);
  });

  it('refuses G1 once the script version of the scene is no longer the approved one', async () => {
    const draft = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId },
      body: { content: { ...SCREENPLAY, title: 'Ранг: Пепел (v2)' }, revision: 0 },
    });
    const v2 = await writer.client.call(api.createScriptVersion, {
      params: { episodeId },
      body: { revision: draft.revision },
    });
    await director.client.call(api.decideGate, {
      body: { gate: 'G1_SCRIPT', artifactId: v2.id, artifactVersion: 2, decision: 'APPROVED' },
    });
    const shoot = { params: { shotId: shotA }, body: { takes: 1, modelId: videoModelId } };
    // A scene that a person made goes along with the script; one whose words are gone from it stays behind (carry-over).
    expect((await writer.client.call(api.generateShot, shoot)).outcome).toBe('ESTIMATE');
    await app.prisma.scene.update({ where: { id: sceneA }, data: { scriptVersionId: versionId } });
    const refused = await writer.client.fail(api.generateShot, shoot);
    expect(refused).toMatchObject({ status: 409, code: 'GATE_NOT_PASSED', details: { gate: 'G1_SCRIPT' } });
  });
});
