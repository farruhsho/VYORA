import { routes, type Screenplay } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { ContextService } from '../../src/kernel/context/request-context';
import { StoryEpisodesService } from '../../src/modules/studio/story/story-episodes.service';
import { StudioStoryModule } from '../../src/modules/studio/story/studio-story.module';
import { TestApp, type SignedIn } from '../harness';

const api = routes.studio;

const SCREENPLAY: Screenplay = {
  title: 'Ранг: Пепел',
  scenes: [
    {
      id: 'sc-1',
      heading: { setting: 'INT', locationId: null, locationName: 'Склад', timeOfDay: 'НОЧЬ' },
      blocks: [
        { id: 'b-1', type: 'ACTION', text: 'Дождь стучит по крыше. Она входит, не оглядываясь.' },
        { id: 'b-2', type: 'DIALOGUE', characterId: null, speaker: 'АЙЛА', text: 'Ты опоздал на три года.' },
      ],
    },
  ],
};

/**
 * The story subset end to end over HTTP: a writer builds project, episode, script and scenes; a second person decides the
 * gates; a stranger with the same role sees nothing.
 */
describe('studio story (W4-2)', () => {
  let app: TestApp;
  let writer: SignedIn;
  let director: SignedIn;
  let stranger: SignedIn;
  let reviewer: SignedIn;
  let projectId: string;
  let episodeId: string;
  let versionId: string;
  let sceneId: string;

  beforeAll(async () => {
    app = await TestApp.start({ imports: [StudioStoryModule] });
    writer = await app.make.staff('creator');
    director = await app.make.staff('owner');
    stranger = await app.make.staff('creator');
    reviewer = await app.make.staff('owner');
  });
  afterAll(() => app.close());

  it('goes from project to episode, draft, version, G1 and the first scene', async () => {
    const project = await writer.client.call(api.createProject, {
      body: { title: 'Ранг: Пепел', originalLanguageCode: 'ru', targetEpisodeDurationSec: 120 },
    });
    projectId = project.id;
    expect(project).toMatchObject({
      owner: { id: writer.user.id },
      publishable: true,
      column: 'DEVELOPMENT',
      seriesId: null,
    });

    const episodes = await writer.client.call(api.createEpisodes, {
      params: { projectId },
      body: { episodes: [{ episodeNumber: 1, title: 'Пепел' }] },
    });
    const [episode] = episodes.items;
    episodeId = episode!.id;
    expect(episode).toMatchObject({ episodeNumber: 1, title: 'Пепел', currentStage: 'SCREENPLAY' });
    expect(episode!.gates[0]).toMatchObject({ gate: 'G1_SCRIPT', state: 'NOT_READY' });
    const series = await app.prisma.series.findUniqueOrThrow({ where: { id: episode!.seriesId } });
    expect(series).toMatchObject({ status: 'DRAFT', origin: 'AI_PRODUCED', ownerUserId: writer.user.id });
    // The same number twice is refused.
    expect(
      await writer.client.fail(api.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 1 }] },
      }),
    ).toMatchObject({ status: 409, code: 'UNIQUE_CONSTRAINT' });

    // No approved script: no scene.
    expect(
      await writer.client.fail(api.createScene, { params: { episodeId }, body: { heading: 'INT. СКЛАД' } }),
    ).toMatchObject({ status: 409, code: 'GATE_NOT_PASSED', details: { gate: 'G1_SCRIPT' } });

    const draft = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId },
      body: { content: SCREENPLAY, revision: 0 },
    });
    expect(draft.revision).toBeGreaterThan(0);
    expect(draft.runtimeEstimateSec).toBeGreaterThan(0);
    // The kind and what it names are enough for a screen to say it in its own language.
    expect(draft.checks).toEqual([
      expect.objectContaining({ kind: 'UNKNOWN_CHARACTER', blockId: 'b-2', params: { speaker: 'АЙЛА' } }),
      expect.objectContaining({
        kind: 'RUNTIME',
        params: { runtimeSec: draft.runtimeEstimateSec, targetSec: 120 },
      }),
    ]);
    // A save from an older screen is refused.
    expect(
      await writer.client.fail(api.saveScriptDraft, {
        params: { episodeId },
        body: { content: { scenes: [] }, revision: 0 },
      }),
    ).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', details: { currentVersion: draft.revision } });
    // A draft is not a version: nothing to decide yet.
    const script = await writer.client.call(api.getScript, { params: { episodeId } });
    expect(script).toMatchObject({
      current: null,
      approvedVersion: null,
      draft: { revision: draft.revision },
    });

    const version = await writer.client.call(api.createScriptVersion, {
      params: { episodeId },
      body: { revision: draft.revision, changeNote: 'Первая версия' },
    });
    versionId = version.id;
    expect(version).toMatchObject({ version: 1, status: 'IN_REVIEW', gate: { state: 'IN_REVIEW' } });
    expect(version.content).toEqual(SCREENPLAY);
    // Frozen: there is no draft any more.
    expect((await writer.client.call(api.getScript, { params: { episodeId } })).draft).toBeNull();

    // The writer may not approve his own script while self-approval is off.
    const decide = {
      gate: 'G1_SCRIPT' as const,
      artifactId: versionId,
      artifactVersion: 1,
      decision: 'APPROVED' as const,
    };
    expect(await writer.client.fail(api.decideGate, { body: decide })).toMatchObject({
      code: 'SELF_APPROVAL_FORBIDDEN',
    });
    expect(
      await director.client.fail(api.decideGate, { body: { ...decide, artifactVersion: 2 } }),
    ).toMatchObject({ code: 'APPROVAL_VOID' });
    const approval = await director.client.call(api.decideGate, { body: decide });
    expect(approval).toMatchObject({
      gate: 'G1_SCRIPT',
      artifactType: 'SCRIPT_VERSION',
      artifactId: versionId,
      decision: 'APPROVED',
      decidedBy: { id: director.user.id },
      invalidatedAt: null,
    });
    const audit = await app.prisma.auditLog.findMany({
      where: { action: 'studio.gate.decide', entityId: approval.id },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorUserId: director.user.id });

    const approved = await writer.client.call(api.getScript, { params: { episodeId } });
    expect(approved).toMatchObject({
      approvedVersion: 1,
      current: { id: versionId, status: 'APPROVED', gate: { state: 'APPROVED' } },
    });

    const scene = await writer.client.call(api.createScene, {
      params: { episodeId },
      body: { heading: 'INT. СКЛАД - НОЧЬ', mood: 'напряжение', durationTargetMs: 5000 },
    });
    sceneId = scene.id;
    expect(scene).toMatchObject({
      sceneNumber: 1,
      scriptVersionId: versionId,
      status: 'DRAFT',
      version: 1,
      shotCount: 0,
      shots: [],
      generationBlockers: [],
      gate: { gate: 'G4_SCENE_OUTPUT', state: 'NOT_READY', missing: ['NO_SHOTS'] },
    });
    // Scene numbers are unique per script version.
    expect(
      await writer.client.fail(api.createScene, { params: { episodeId }, body: { sceneNumber: 1 } }),
    ).toMatchObject({ status: 409, code: 'UNIQUE_CONSTRAINT' });
    const second = await writer.client.call(api.createScene, { params: { episodeId }, body: {} });
    expect(second.sceneNumber).toBe(2);
    const list = await writer.client.call(api.listScenes, { params: { episodeId } });
    expect(list.items.map(({ sceneNumber }) => sceneNumber)).toEqual([1, 2]);

    // Deleting a scene without takes is audited.
    await writer.client.call(api.deleteScene, { params: { sceneId: second.id } });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'studio.scene.delete', entityId: second.id } }),
    ).toBe(1);

    const pipeline = await writer.client.call(api.getPipeline, { params: { episodeId } });
    expect(pipeline.episode).toMatchObject({
      id: episodeId,
      currentStage: 'VIDEO_GENERATION',
      scriptVersion: 1,
    });
    expect(pipeline.gates.map(({ gate, state }) => [gate, state])).toEqual([
      ['G1_SCRIPT', 'APPROVED'],
      ['G4_SCENE_OUTPUT', 'NOT_READY'],
    ]);

    const projects = await writer.client.call(api.listProjects, {});
    expect(projects.items.find(({ id }) => id === projectId)).toMatchObject({
      column: 'PRE_PRODUCTION',
      currentEpisodeNumber: 1,
      nextGate: null,
    });
  });

  it('shows the project of another person to nobody but its people (404)', async () => {
    const notFound = { status: 404, code: 'NOT_FOUND' };
    const { client } = stranger;
    expect(await client.fail(api.getProject, { params: { projectId } })).toMatchObject(notFound);
    expect(await client.fail(api.listEpisodes, { params: { projectId } })).toMatchObject(notFound);
    expect(
      await client.fail(api.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 2 }] },
      }),
    ).toMatchObject(notFound);
    expect(await client.fail(api.getScript, { params: { episodeId } })).toMatchObject(notFound);
    expect(await client.fail(api.getPipeline, { params: { episodeId } })).toMatchObject(notFound);
    expect(await client.fail(api.listScenes, { params: { episodeId } })).toMatchObject(notFound);
    expect(await client.fail(api.getScene, { params: { sceneId } })).toMatchObject(notFound);
    expect(
      await client.fail(api.updateScene, { params: { sceneId }, body: { mood: 'чужое' } }),
    ).toMatchObject(notFound);
    expect(
      await client.fail(api.decideGate, {
        body: { gate: 'G1_SCRIPT', artifactId: versionId, artifactVersion: 1, decision: 'APPROVED' },
      }),
    ).toMatchObject(notFound);
    const own = await client.call(api.listProjects, {});
    expect(own.items.map(({ id }) => id)).not.toContain(projectId);
    // Someone with access to every project (the owner role) sees it.
    expect((await director.client.call(api.getProject, { params: { projectId } })).id).toBe(projectId);
  });

  it('records G4 with an audit row, marks shots stale on a scene edit and counts the pipeline', async () => {
    const takes = await makeTakes(app, { projectId, episodeId, sceneId, requestedById: writer.user.id });

    const counts = await pipelineCounts(app, writer);
    expect(counts).toEqual({
      scenes: 1,
      staleScenes: 0,
      shots: 3,
      shotsWithKey: 1,
      shotsWithTakes: 2,
      shotsSelected: 1,
    });

    let scene = await writer.client.call(api.getScene, { params: { sceneId } });
    // The only selected take is a test (dev-mock) take and two shots have none: nothing to approve yet.
    expect(scene.gate).toMatchObject({
      state: 'NOT_READY',
      missing: ['TEST_TAKE:1', 'NO_SELECTED_TAKE:2', 'NO_SELECTED_TAKE:3'],
    });
    expect(scene.shots.map(({ status }) => status)).toEqual(['SELECTED', 'GENERATED', 'DRAFT']);
    expect(scene.shots[0]!.selectedTake).toMatchObject({
      takeNo: 1,
      isSelected: true,
      prompt: 'Айла под дождём',
    });

    expect(
      await director.client.fail(api.decideGate, {
        body: { gate: 'G3_STORYBOARD', artifactId: sceneId, artifactVersion: 1, decision: 'APPROVED' },
      }),
    ).toMatchObject({ status: 409, code: 'GATE_NOT_PASSED', details: { gate: 'G3_STORYBOARD' } });

    const g4 = { gate: 'G4_SCENE_OUTPUT' as const, artifactId: sceneId, decision: 'APPROVED' as const };
    // Spec rule 2: a test take never passes a gate.
    expect(await director.client.fail(api.decideGate, { body: { ...g4, artifactVersion: 1 } })).toMatchObject(
      {
        code: 'INVALID_STATE',
        details: { currentState: 'TEST_TAKE' },
      },
    );
    expect(await app.prisma.gateApproval.count({ where: { artifactId: sceneId } })).toBe(0);
    // Sending a test take back stays possible.
    const back = await director.client.call(api.decideGate, {
      body: {
        ...g4,
        artifactVersion: 1,
        decision: 'CHANGES_REQUESTED',
        comment: 'Снимите дубль на настоящей модели',
      },
    });
    expect(back.decision).toBe('CHANGES_REQUESTED');

    // The same rows as real takes (a real provider made them), and a take selected on shot 2.
    await realTakes(app, takes);
    await selectTake(app, takes.shotIds[1]!, takes.results[1]!);
    scene = await writer.client.call(api.getScene, { params: { sceneId } });
    expect(scene.gate).toMatchObject({ state: 'NOT_READY', missing: ['NO_SELECTED_TAKE:3'] });
    // A shot without a selected take leaves a gap: the scene cannot be approved in part.
    expect(await director.client.fail(api.decideGate, { body: { ...g4, artifactVersion: 1 } })).toMatchObject(
      {
        code: 'INVALID_STATE',
        details: { currentState: 'NO_SELECTED_TAKE' },
      },
    );
    await app.prisma.shot.delete({ where: { id: takes.shotIds[2] } });
    scene = await writer.client.call(api.getScene, { params: { sceneId } });
    expect(scene.gate).toMatchObject({ state: 'READY', missing: [] });
    const ready = await writer.client.call(api.getPipeline, { params: { episodeId } });
    expect(ready.gates.find(({ artifactId }) => artifactId === sceneId)).toMatchObject({
      gate: 'G4_SCENE_OUTPUT',
      state: 'READY',
    });

    const approval = await director.client.call(api.decideGate, { body: { ...g4, artifactVersion: 1 } });
    expect(approval).toMatchObject({ gate: 'G4_SCENE_OUTPUT', artifactType: 'SCENE', decision: 'APPROVED' });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'studio.gate.decide', entityId: approval.id } }),
    ).toBe(1);
    scene = await writer.client.call(api.getScene, { params: { sceneId } });
    expect(scene.gate).toMatchObject({ state: 'APPROVED', latestDecision: { id: approval.id } });

    // A new shot without takes: the scene edit below must leave it as it is.
    const draftShot = await app.prisma.shot.create({
      data: { sceneId, shotNumber: 3, durationMs: 2500, prompt: 'Крупно: её глаза' },
    });

    // A scene edit: the made shots become STALE, the draft shot stays, G4 is voided. Nothing is generated.
    const jobsBefore = await app.prisma.generationJob.count();
    const edited = await writer.client.call(api.updateScene, {
      params: { sceneId },
      body: { mood: 'тревога' },
    });
    expect(edited).toMatchObject({
      status: 'STALE',
      version: 2,
      mood: 'тревога',
      gate: { state: 'INVALIDATED', missing: ['SCENE_STALE'] },
      staleReasons: ['SCENE_STALE'],
    });
    expect(edited.shots.map(({ status }) => status)).toEqual(['STALE', 'STALE', 'DRAFT']);
    expect(edited.generationBlockers).toContain('SCENE_STALE');
    expect(await app.prisma.generationJob.count()).toBe(jobsBefore);
    const voided = await app.prisma.gateApproval.findUniqueOrThrow({ where: { id: approval.id } });
    expect(voided.invalidatedAt).not.toBeNull();
    expect((await pipelineCounts(app, writer)).staleScenes).toBe(1);

    // The same values again change nothing.
    const again = await writer.client.call(api.updateScene, {
      params: { sceneId },
      body: { mood: 'тревога' },
    });
    expect(again.version).toBe(2);

    // A stale scene cannot be approved; keeping the takes needs a reason and is audited.
    expect(await director.client.fail(api.decideGate, { body: { ...g4, artifactVersion: 2 } })).toMatchObject(
      { code: 'INVALID_STATE', details: { currentState: 'STALE' } },
    );
    expect(
      await writer.client.fail(api.keepStaleScene, { params: { sceneId }, body: { reason: 'коротко' } }),
    ).toMatchObject({ status: 422 });
    const kept = await writer.client.call(api.keepStaleScene, {
      params: { sceneId },
      body: { reason: 'Дубли подходят: поменялось только настроение' },
    });
    expect(kept).toMatchObject({ status: 'GENERATED', gate: { state: 'INVALIDATED' } });
    expect(kept.shots.map(({ status }) => status)).toEqual(['SELECTED', 'SELECTED', 'DRAFT']);
    expect(
      await app.prisma.auditLog.count({ where: { action: 'studio.scene.keep_stale', entityId: sceneId } }),
    ).toBe(1);
    expect(
      await writer.client.fail(api.keepStaleScene, {
        params: { sceneId },
        body: { reason: 'Дубли подходят: поменялось только настроение' },
      }),
    ).toMatchObject({ code: 'INVALID_STATE' });

    // G4 again, about the new version, once the shot without a take is gone.
    await app.prisma.shot.delete({ where: { id: draftShot.id } });
    const second = await director.client.call(api.decideGate, { body: { ...g4, artifactVersion: 2 } });
    expect(second.invalidatedAt).toBeNull();

    // Fields without a column are refused, not dropped.
    expect(
      await writer.client.fail(api.updateScene, { params: { sceneId }, body: { lighting: 'контровой' } }),
    ).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });

    // While a take is still being made, the scene can be neither changed nor deleted: the late take would belong to
    // the old version of the scene without being stale.
    await app.prisma.generationJob.update({
      where: { id: takes.jobIds[0] },
      data: { status: 'RUNNING', finishedAt: null },
    });
    expect(
      await writer.client.fail(api.updateScene, { params: { sceneId }, body: { mood: 'ярость' } }),
    ).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'GENERATING' } });
    // Saving the same values is still fine: nothing changes.
    expect(
      (await writer.client.call(api.updateScene, { params: { sceneId }, body: { mood: 'тревога' } })).version,
    ).toBe(2);
    expect(await writer.client.fail(api.deleteScene, { params: { sceneId } })).toMatchObject({
      code: 'INVALID_STATE',
    });
    await app.prisma.generationJob.update({
      where: { id: takes.jobIds[0] },
      data: { status: 'SUCCEEDED', finishedAt: new Date() },
    });
  });

  it('counts everyone who wrote or froze a script version as its maker (four eyes of G1)', async () => {
    const [episode] = (
      await writer.client.call(api.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 2 }] },
      })
    ).items;
    // Without a title, the episode is named in the language of the project.
    expect(episode!.title).toBe('Эпизод 2');
    const draft = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId: episode!.id },
      body: { content: SCREENPLAY, revision: 0 },
    });
    // Autosaves of the same person add no audit rows.
    const resaved = await writer.client.call(api.saveScriptDraft, {
      params: { episodeId: episode!.id },
      body: { content: { ...SCREENPLAY, title: 'Ранг: Пепел. Эпизод 2' }, revision: draft.revision },
    });
    // The director freezes the writer's draft.
    const version = await director.client.call(api.createScriptVersion, {
      params: { episodeId: episode!.id },
      body: { revision: resaved.revision },
    });
    expect(version.createdBy).toMatchObject({ id: writer.user.id });
    const audit = await app.prisma.auditLog.findMany({
      where: { entityType: 'script_version', entityId: version.id },
      orderBy: { seq: 'asc' },
    });
    expect(audit.map(({ action, actorUserId }) => [action, actorUserId])).toEqual([
      ['studio.script.save', writer.user.id],
      ['studio.script.freeze', director.user.id],
    ]);

    const decide = {
      gate: 'G1_SCRIPT' as const,
      artifactId: version.id,
      artifactVersion: 1,
      decision: 'APPROVED' as const,
    };
    // Neither the writer nor the one who froze it may approve it.
    expect(await writer.client.fail(api.decideGate, { body: decide })).toMatchObject({
      code: 'SELF_APPROVAL_FORBIDDEN',
    });
    expect(await director.client.fail(api.decideGate, { body: decide })).toMatchObject({
      code: 'SELF_APPROVAL_FORBIDDEN',
    });
    expect((await reviewer.client.call(api.decideGate, { body: decide })).decision).toBe('APPROVED');
  });

  it('keeps one sandbox per person under the reserved title, never publishable and without a story', async () => {
    const title = `sandbox-${writer.user.id}`;
    const sandbox = await writer.client.call(api.createProject, {
      body: { title, originalLanguageCode: 'ru', publishable: false },
    });
    expect(sandbox).toMatchObject({ title, publishable: false });
    // Opening the generator again finds the same project, even without saying publishable.
    const again = await writer.client.call(api.createProject, {
      body: { title, originalLanguageCode: 'ru' },
    });
    expect(again.id).toBe(sandbox.id);
    // Another letter case of the same title finds the same sandbox, stored under the normalized title.
    const upper = await writer.client.call(api.createProject, {
      body: { title: `Sandbox-${writer.user.id.toUpperCase()}`, originalLanguageCode: 'ru' },
    });
    expect(upper).toMatchObject({ id: sandbox.id, title });
    expect(
      await app.prisma.productionProject.count({ where: { ownerId: writer.user.id, publishable: false } }),
    ).toBe(1);
    const found = await writer.client.call(api.listProjects, { query: { q: title } });
    expect(found.items.map(({ id }) => id)).toEqual([sandbox.id]);
    // The board does not list sandboxes, not even for someone who sees every project.
    expect((await writer.client.call(api.listProjects, {})).items.map(({ id }) => id)).not.toContain(
      sandbox.id,
    );
    expect((await director.client.call(api.listProjects, {})).items.map(({ id }) => id)).not.toContain(
      sandbox.id,
    );

    expect(
      await writer.client.fail(api.createProject, {
        body: { title: `sandbox-${stranger.user.id}`, originalLanguageCode: 'ru' },
      }),
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(
      await writer.client.fail(api.createProject, {
        body: { title, originalLanguageCode: 'ru', publishable: true },
      }),
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(
      await writer.client.fail(api.createEpisodes, {
        params: { projectId: sandbox.id },
        body: { episodes: [{ episodeNumber: 1 }] },
      }),
    ).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'SANDBOX' } });
  });

  it('answers a repeated create with the same project', async () => {
    const idempotencyKey = randomUUID();
    const body = { title: 'Второй сериал', originalLanguageCode: 'ru' };
    const first = await writer.client.call(api.createProject, { body, idempotencyKey });
    const repeat = await writer.client.call(api.createProject, { body, idempotencyKey });
    expect(repeat.id).toBe(first.id);
    expect(
      await writer.client.fail(api.createProject, { body: { ...body, title: 'Другой' }, idempotencyKey }),
    ).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });
});

/** The pipeline counts, read from the service: the contract does not carry them yet (see the module README). */
async function pipelineCounts(app: TestApp, person: SignedIn) {
  const episodeId = (await app.prisma.scene.findFirstOrThrow({ select: { episodeId: true } })).episodeId;
  return app.asPerson(person, async () => {
    const actor = app.get(ContextService).user();
    return (await app.get(StoryEpisodesService).pipeline(actor, episodeId)).counts;
  });
}

/**
 * Three shots as the shots module and the AI gateway would leave them: one with a key image and a selected take, one with
 * a take, one untouched. Rows only; no provider is called.
 */
async function makeTakes(
  app: TestApp,
  ids: { projectId: string; episodeId: string; sceneId: string; requestedById: string },
) {
  const db = app.prisma;
  const suffix = randomUUID().slice(0, 8);
  const provider = await db.aiProvider.create({
    data: {
      key: `story-test-${suffix}`,
      displayName: 'Story test',
      adapterKey: 'dev-mock',
      authScheme: 'NONE',
      isMock: true,
    },
  });
  const model = await db.aiModel.create({
    data: {
      providerId: provider.id,
      key: `story-test.video-${suffix}`,
      modelFamily: 'test',
      providerModelId: 'test-video',
      version: '1',
      modality: 'VIDEO',
      costClass: 'CHEAP',
      capabilities: {},
    },
  });
  const [keyShot, takeShot, thirdShot] = await Promise.all(
    [1, 2, 3].map((shotNumber) =>
      db.shot.create({
        data: { sceneId: ids.sceneId, shotNumber, durationMs: 2500, prompt: 'Айла под дождём' },
      }),
    ),
  );
  const asset = await db.mediaAsset.create({
    data: {
      kind: 'IMAGE',
      storageDriver: 'LOCAL',
      bucket: 'private',
      objectKey: `test/${suffix}.png`,
      mimeType: 'image/png',
      projectId: ids.projectId,
      isTest: true,
    },
  });
  await db.shotReference.create({ data: { shotId: keyShot!.id, assetId: asset.id, kind: 'FIRST_FRAME' } });
  const jobIds: string[] = [];
  const results: string[] = [];
  for (const shot of [keyShot!, takeShot!]) {
    const jobId = randomUUID();
    await db.generationJob.create({
      data: {
        id: jobId,
        idempotencyKey: `story-test:${jobId}`,
        taskType: 'VIDEO_GENERATION',
        status: 'SUCCEEDED',
        projectId: ids.projectId,
        episodeId: ids.episodeId,
        sceneId: ids.sceneId,
        shotId: shot.id,
        routingMode: 'PINNED',
        selectedModelId: model.id,
        input: { prompt: 'Айла под дождём' },
        inputHash: 'a'.repeat(64),
        forPublication: false,
        qualityStage: 'DRAFT',
        attemptCount: 1,
        maxAttempts: 1,
        maxFallbacks: 0,
        requestedById: ids.requestedById,
        isTest: true,
        finishedAt: new Date(),
      },
    });
    const attempt = await db.generationAttempt.create({
      data: {
        jobId,
        attemptNo: 1,
        modelId: model.id,
        providerId: provider.id,
        status: 'SUCCEEDED',
        providerIdempotencyKey: `${jobId}:1`,
      },
    });
    const video = await db.mediaAsset.create({
      data: {
        kind: 'VIDEO',
        storageDriver: 'LOCAL',
        bucket: 'private',
        objectKey: `test/${jobId}.mp4`,
        mimeType: 'video/mp4',
        projectId: ids.projectId,
        isTest: true,
      },
    });
    const result = await db.generationResult.create({
      data: {
        jobId,
        attemptId: attempt.id,
        kind: 'VIDEO',
        assetId: video.id,
        durationMs: 3040,
        safetyStatus: 'PASSED',
      },
    });
    jobIds.push(jobId);
    results.push(result.id);
  }
  await db.generationResult.update({ where: { id: results[0] }, data: { isSelected: true } });
  await db.shot.update({
    where: { id: keyShot!.id },
    data: { status: 'SELECTED', selectedResultId: results[0] },
  });
  await db.shot.update({ where: { id: takeShot!.id }, data: { status: 'GENERATED' } });
  return { jobIds, results, shotIds: [keyShot!.id, takeShot!.id, thirdShot!.id] };
}

/** Turns the fixture takes into takes of a real provider: jobs and assets are no longer is_test. */
async function realTakes(app: TestApp, takes: { jobIds: string[]; results: string[] }) {
  await app.prisma.generationJob.updateMany({ where: { id: { in: takes.jobIds } }, data: { isTest: false } });
  const assets = await app.prisma.generationResult.findMany({
    where: { id: { in: takes.results } },
    select: { assetId: true },
  });
  await app.prisma.mediaAsset.updateMany({
    where: { id: { in: assets.flatMap(({ assetId }) => (assetId ? [assetId] : [])) } },
    data: { isTest: false },
  });
}

/** What selectTake of the shots module leaves behind. */
async function selectTake(app: TestApp, shotId: string, resultId: string) {
  await app.prisma.generationResult.update({ where: { id: resultId }, data: { isSelected: true } });
  await app.prisma.shot.update({
    where: { id: shotId },
    data: { status: 'SELECTED', selectedResultId: resultId },
  });
}
