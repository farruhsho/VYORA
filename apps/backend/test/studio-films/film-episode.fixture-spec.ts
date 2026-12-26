import { routes, type RenderJob, type RouteBody, type Screenplay } from '@platform/contracts';
import {
  boardOfScript,
  boardSceneOf,
  boardShotOf,
  screenplayFromText,
  withShotsByRule,
} from '@platform/contracts/dist/script-text';
import { randomUUID } from 'node:crypto';
import { MediaAssetsService } from '../../src/modules/media/media-assets.service';
import type { SignedIn, TestApp } from '../harness';

const api = routes.studio;

/** One scene without written shots, so the scenes that a person makes himself may take its place. */
const SCREENPLAY: Screenplay = {
  title: 'Завтра тебя хоронят',
  scenes: [
    {
      id: 'sc-1',
      heading: { setting: 'INT', locationId: null, locationName: 'Машина', timeOfDay: 'НОЧЬ' },
      blocks: [{ id: 'b-1', type: 'ACTION', text: 'Дождь стучит по крыше.' }],
    },
  ],
};

/** An episode with an approved script, made over HTTP, and takes as the import of a model leaves them. */
export class FilmEpisode {
  private constructor(
    private readonly app: TestApp,
    readonly author: SignedIn,
    readonly projectId: string,
    readonly id: string,
  ) {}

  static async open(
    app: TestApp,
    author: SignedIn,
    director: SignedIn,
    { title = 'Завтра тебя хоронят', script }: { title?: string; script?: string } = {},
  ) {
    const { client } = author;
    const project = await client.call(api.createProject, {
      body: { title, originalLanguageCode: 'ru', targetEpisodeDurationSec: 120 },
    });
    const { items } = await client.call(api.createEpisodes, {
      params: { projectId: project.id },
      body: { episodes: [{ episodeNumber: 1, title: 'Пепел' }] },
    });
    const episode = new FilmEpisode(app, author, project.id, items[0]!.id);
    await episode.approveScript(director, script);
    return episode;
  }

  /** Every call approves another version, which replaces the one before. `script`: text, as the import reads it. */
  async approveScript(director: SignedIn, script?: string): Promise<void> {
    const { client } = this.author;
    const content = script === undefined ? SCREENPLAY : { title: SCREENPLAY.title, ...screenplayOf(script) };
    const params = { episodeId: this.id };
    const { draft } = await client.call(api.getScript, { params });
    const { revision } = await client.call(api.saveScriptDraft, {
      params,
      body: { content, revision: draft?.revision ?? 0 },
    });
    const version = await client.call(api.createScriptVersion, { params, body: { revision } });
    await director.client.call(api.decideGate, {
      body: {
        gate: 'G1_SCRIPT',
        artifactId: version.id,
        artifactVersion: version.version,
        decision: 'APPROVED',
      },
    });
  }

  /** What the button of the board does: adds the scenes and shots of the approved script that are not there yet. */
  async fill(): Promise<Map<string, string>> {
    const { client } = this.author;
    const { id: scriptVersionId, content } = await this.app.prisma.scriptVersion.findFirstOrThrow({
      where: { script: { episodeId: this.id }, status: 'APPROVED' },
    });
    for (const scene of boardOfScript(content as unknown as Screenplay).scenes) {
      const known = await this.app.prisma.scene.findFirst({
        where: { scriptVersionId, sceneNumber: scene.sceneNumber },
        include: { shots: true },
      });
      const sceneId =
        known?.id ??
        (
          await client.call(api.createScene, {
            params: { episodeId: this.id },
            body: boardSceneOf(scene),
          })
        ).id;
      for (const [index, shot] of scene.shots.entries()) {
        const shotNumber = index + 1;
        if (known?.shots.some((own) => own.shotNumber === shotNumber)) continue;
        await client.call(api.createShot, {
          params: { sceneId },
          body: { shotNumber, ...boardShotOf(shot) },
        });
      }
    }
    return this.shots();
  }

  /** «1.2» → id, for the scenes of the approved script. */
  async shots(): Promise<Map<string, string>> {
    const scenes = await this.app.prisma.scene.findMany({
      where: { episodeId: this.id, scriptVersion: { status: 'APPROVED' } },
      include: { shots: true },
    });
    return new Map(
      scenes.flatMap(({ sceneNumber, shots }) =>
        shots.map(({ id, shotNumber }) => [`${sceneNumber}.${shotNumber}`, id] as const),
      ),
    );
  }

  /** A scene that a person made himself. */
  async scene(shots: number): Promise<string[]> {
    const { client } = this.author;
    const scene = await client.call(api.createScene, {
      params: { episodeId: this.id },
      body: { heading: 'Ночь' },
    });
    const ids: string[] = [];
    for (let index = 0; index < shots; index++) {
      const shot = await client.call(api.createShot, {
        params: { sceneId: scene.id },
        body: { durationMs: 2000 },
      });
      ids.push(shot.id);
    }
    return ids;
  }

  /** A finished take of a shot. `isLocal`: made by ComfyUI. */
  async take(
    shotId: string,
    clip: Buffer,
    { isLocal = false, isChosen = false }: { isLocal?: boolean; isChosen?: boolean } = {},
  ): Promise<{ resultId: string; assetId: string }> {
    const { app, projectId } = this;
    app.clock.advance(1000);
    const asset = await app.asSystem(() =>
      app.get(MediaAssetsService).importGenerated(
        {
          id: randomUUID(),
          bytes: () => Promise.resolve(clip),
          allowedHosts: [],
          kind: 'VIDEO',
          projectId,
          isTest: true,
        },
        { isLastAttempt: true, signal: new AbortController().signal },
      ),
    );
    const { resultId } = await this.result(shotId, asset.id, isLocal);
    if (isChosen) await this.choose(shotId, resultId);
    return { resultId, assetId: asset.id };
  }

  /** The rows of a job that succeeded. */
  async result(
    shotId: string,
    assetId: string,
    isLocal = false,
  ): Promise<{ resultId: string; jobId: string }> {
    const { prisma, clock } = this.app;
    const { sceneId } = await prisma.shot.findUniqueOrThrow({ where: { id: shotId } });
    const adapterKey = isLocal ? 'comfyui' : 'test-cloud';
    const provider = await prisma.aiProvider.upsert({
      where: { key: `films-${adapterKey}` },
      create: {
        key: `films-${adapterKey}`,
        displayName: adapterKey,
        adapterKey,
        status: 'DISABLED',
        authScheme: 'NONE',
      },
      update: {},
    });
    const model = await prisma.aiModel.upsert({
      where: { key: `films-${adapterKey}` },
      create: {
        key: `films-${adapterKey}`,
        providerId: provider.id,
        modelFamily: 'test',
        providerModelId: adapterKey,
        version: '1',
        modality: 'VIDEO',
        costClass: 'CHEAP',
        capabilities: {},
      },
      update: {},
    });
    const jobId = randomUUID();
    await prisma.generationJob.create({
      data: {
        id: jobId,
        idempotencyKey: `films-test:${jobId}`,
        taskType: 'VIDEO_GENERATION',
        status: 'SUCCEEDED',
        projectId: this.projectId,
        episodeId: this.id,
        sceneId,
        shotId,
        routingMode: 'PINNED',
        selectedModelId: model.id,
        input: { prompt: 'Дождь' },
        inputHash: 'a'.repeat(64),
        forPublication: false,
        qualityStage: 'DRAFT',
        attemptCount: 1,
        maxAttempts: 1,
        maxFallbacks: 0,
        requestedById: this.author.user.id,
        isTest: true,
        finishedAt: clock.now(),
      },
    });
    const attempt = await prisma.generationAttempt.create({
      data: {
        jobId,
        attemptNo: 1,
        modelId: model.id,
        providerId: provider.id,
        status: 'SUCCEEDED',
        providerIdempotencyKey: `${jobId}:1`,
      },
    });
    const { id } = await prisma.generationResult.create({
      data: {
        jobId,
        attemptId: attempt.id,
        kind: 'VIDEO',
        assetId,
        safetyStatus: 'PASSED',
        createdAt: clock.now(),
      },
    });
    return { resultId: id, jobId };
  }

  async choose(shotId: string, resultId: string): Promise<void> {
    await this.author.client.call(api.selectTake, { params: { shotId, resultId } });
  }

  ask(patch: object = {}, idempotencyKey: string = randomUUID()): Promise<RenderJob> {
    return this.author.client.call(api.createRender, this.request(patch, idempotencyKey));
  }

  /** The answer says why the film was refused. */
  async refused(patch: object = {}): Promise<string> {
    const error = await this.author.client.fail(api.createRender, this.request(patch));
    expect(error).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    return (error.details as { currentState: string }).currentState;
  }

  get(renderId: string): Promise<RenderJob> {
    return this.author.client.call(api.getRender, { params: { renderId } });
  }

  /** What the card «Фильм» asks for. */
  async newest(): Promise<RenderJob | undefined> {
    const query = { episodeId: this.id, kind: 'EPISODE_ASSEMBLY', limit: 1 } as never;
    return (await this.author.client.call(api.listRenders, { query })).items[0];
  }

  /** Runs the waiting film to its end, whatever that is. */
  async join(): Promise<RenderJob> {
    await this.app.jobs.drain(['media.render']);
    this.app.clock.advance(1000);
    return (await this.newest())!;
  }

  /** Files of films that are stored for this episode. */
  films() {
    return this.app.prisma.mediaAsset.findMany({
      where: { projectId: this.projectId, originalFilename: { not: null }, deletedAt: null },
    });
  }

  private request(patch: object, idempotencyKey: string = randomUUID()) {
    const body = { kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW', ...patch } as RouteBody<
      typeof api.createRender
    >;
    return { params: { episodeId: this.id }, body, idempotencyKey };
  }
}

const screenplayOf = (script: string) =>
  withShotsByRule(screenplayFromText(script, (n) => `Сцена ${n}`)) as Pick<Screenplay, 'scenes'>;
