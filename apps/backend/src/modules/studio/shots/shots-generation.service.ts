import type { AiJobItem, AiRun, RouteBody, routes } from '@platform/contracts';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { Injectable } from '@nestjs/common';
import type { ProductionProject, Scene, Shot as ShotRow } from '@prisma/client';
import { AppError, notFound } from '../../../common/errors/app-error';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { AiGatewayService } from '../../ai/ai-gateway.service';
import type { GatewayCommand } from '../../ai/ai.types';
import { GatesService } from '../../studio-core/gates.service';
import { sceneOutputRef, scriptVersionRef } from '../story/story-artifacts';
import { ShotAccess, lockScene, lockShot } from './shot-access';
import {
  UNFINISHED,
  gateNotPassed,
  requirePrompt,
  sceneTakesOf,
  shotItem,
  shotsToShoot,
  type ShotFacts,
} from './shot-rules';

type ShotBody = RouteBody<typeof routes.studio.generateShot>;
type SceneBody = RouteBody<typeof routes.studio.generateScene>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/**
 * Takes of shots through the AI gateway (spec 9.7). The gates are checked here, because the gateway (layer 3) cannot
 * know them: G1 needs the approved script version of the scene, G2 a locked identity for every character in it. Both
 * routes follow the two-step spend rule: without `estimateToken` the estimate, with it the jobs, one per take.
 */
@Injectable()
export class ShotsGenerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly gateway: AiGatewayService,
    private readonly gates: GatesService,
    private readonly access: ShotAccess,
  ) {}

  async generateShot(actor: UserActor, shotId: string, body: ShotBody, requestKey: string): Promise<AiRun> {
    if (body.reviewId) throw invalid('body.reviewId', 'Reviews are not part of this build');
    const { project, scene } = await this.access.shot(actor, shotId, 'studio.generate');
    const commandOf = async (db: Tx | PrismaService, at: Scene, shot: ShotRow): Promise<GatewayCommand> => {
      requirePrompt(shot);
      return {
        items: [
          shotItem(targetOf(at), await this.facts(db, shot, body.modelId), {
            takes: body.takes,
            instruction: body.instruction,
            modelId: body.modelId,
          }),
        ],
        forPublication: project.publishable,
        action: `studio.generateShot:${shotId}`,
        estimateToken: body.estimateToken,
        costCapMicrosUsd: body.costCapMicrosUsd,
        targetChecked: true,
      };
    };

    if (!body.estimateToken) {
      await this.requireGates(null, project, scene);
      const shot = await this.prisma.shot.findUniqueOrThrow({ where: { id: shotId } });
      return {
        outcome: 'ESTIMATE',
        estimate: await this.gateway.estimate(actor, await commandOf(this.prisma, scene, shot)),
      };
    }
    return this.prisma.inTransaction(
      async (tx) => {
        const earlier = await this.earlierJobs(tx, actor, requestKey, { shotIds: [shotId] });
        if (earlier) {
          // The gateway compares the whole request (takes, instruction, model) and answers with the jobs it started.
          const current = await tx.shot.findUniqueOrThrow({ where: { id: shotId } });
          const at = await tx.scene.findUniqueOrThrow({ where: { id: current.sceneId } });
          return this.gateway.submit(tx, actor, await commandOf(tx, at, current), requestKey);
        }
        const locked = await lockScene(tx, scene.id);
        const shot = await lockShot(tx, shotId);
        if (shot.sceneId !== locked.id) throw notFound('shot');
        await this.requireGates(tx, project, locked);
        const run = await this.gateway.submit(tx, actor, await commandOf(tx, locked, shot), requestKey);
        await this.markGenerating(tx, locked.id, [shotId]);
        return run;
      },
      { timeoutMs: 30_000 },
    );
  }

  /**
   * Every shot of the scene without a usable take (or the shots asked for), one set of jobs per shot, under one request
   * key: the gateway derives the key of each job (`<key>:<n>`). Other scenes are never touched (BR-1007).
   */
  async generateScene(
    actor: UserActor,
    sceneId: string,
    body: SceneBody,
    requestKey: string,
  ): Promise<AiRun> {
    const { project, scene } = await this.access.scene(actor, sceneId, 'studio.generate');
    const commandOf = async (
      db: Tx | PrismaService,
      at: Scene,
      shots: readonly ShotRow[],
    ): Promise<{ cmd: GatewayCommand; shotIds: string[] }> => {
      const items: AiJobItem[] = [];
      for (const shot of shots) {
        requirePrompt(shot);
        items.push(
          shotItem(targetOf(at), await this.facts(db, shot, body.modelId), {
            takes: sceneTakesOf(shot.settings),
            modelId: body.modelId,
          }),
        );
      }
      return {
        cmd: {
          items,
          forPublication: project.publishable,
          action: `studio.generateScene:${sceneId}`,
          estimateToken: body.estimateToken,
          costCapMicrosUsd: body.costCapMicrosUsd,
          targetChecked: true,
        },
        shotIds: shots.map(({ id }) => id),
      };
    };

    if (!body.estimateToken) {
      await this.requireGates(null, project, scene);
      const { cmd } = await commandOf(
        this.prisma,
        scene,
        await this.chooseShots(this.prisma, sceneId, body.shotIds),
      );
      return { outcome: 'ESTIMATE', estimate: await this.gateway.estimate(actor, cmd) };
    }
    return this.prisma.inTransaction(
      async (tx) => {
        const earlier = await this.earlierJobs(tx, actor, requestKey, { sceneId });
        if (earlier) {
          // The shots of the first call, in its order: the set of shots without takes is different now (they run).
          const ids = [...new Set(earlier.map(({ shotId }) => shotId!))];
          if (body.shotIds && !sameSet(ids, body.shotIds)) throw new AppError('IDEMPOTENCY_CONFLICT');
          const rows = await tx.shot.findMany({ where: { id: { in: ids } } });
          const byId = new Map(rows.map((row) => [row.id, row]));
          if (rows.length !== ids.length) throw new AppError('IDEMPOTENCY_CONFLICT');
          const at = await tx.scene.findUniqueOrThrow({ where: { id: sceneId } });
          const { cmd } = await commandOf(
            tx,
            at,
            ids.map((id) => byId.get(id)!),
          );
          return this.gateway.submit(tx, actor, cmd, requestKey);
        }
        const locked = await lockScene(tx, sceneId);
        await this.requireGates(tx, project, locked);
        const { cmd, shotIds } = await commandOf(
          tx,
          locked,
          await this.chooseShots(tx, sceneId, body.shotIds),
        );
        const run = await this.gateway.submit(tx, actor, cmd, requestKey);
        await this.markGenerating(tx, locked.id, shotIds);
        return run;
      },
      { timeoutMs: 60_000 },
    );
  }

  /**
   * G1: the script version of the scene has a valid approval. G2: every character of the scene uses a LOCKED identity
   * version (a scene without characters passes). GATE_NOT_PASSED names the gate and, for G2, the character.
   */
  async requireGates(tx: Tx | null, project: ProductionProject, scene: Scene): Promise<void> {
    const db = tx ?? this.prisma;
    const version = await db.scriptVersion.findUnique({
      where: { id: scene.scriptVersionId },
      select: { id: true, contentHash: true },
    });
    const approved =
      version !== null &&
      (await this.gates.isApproved(
        tx,
        'G1_SCRIPT',
        scriptVersionRef({ ...version, projectId: project.id, episodeId: scene.episodeId }),
      ));
    if (!approved) throw gateNotPassed('G1_SCRIPT');
    const cast = await db.sceneCharacter.findMany({
      where: { sceneId: scene.id },
      include: {
        character: { select: { id: true, name: true } },
        identityVersion: { select: { state: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const unlocked = cast.find(
      ({ identityVersionId, identityVersion }) =>
        identityVersionId === null || identityVersion?.state !== 'LOCKED',
    );
    if (unlocked) throw gateNotPassed('G2_CHARACTER', unlocked.character);
  }

  /**
   * The shots of one scene action. Asked shots must be of this scene and have a prompt. Without a list: every shot not
   * made for the current scene version (a STALE shot is shot again), with a prompt and no running job (spec 4.1).
   */
  private async chooseShots(
    db: Tx | PrismaService,
    sceneId: string,
    shotIds: readonly string[] | undefined,
  ): Promise<ShotRow[]> {
    const shots = await db.shot.findMany({ where: { sceneId }, orderBy: { shotNumber: 'asc' } });
    if (shotIds) {
      const wanted = new Set(shotIds);
      const chosen = shots.filter(({ id }) => wanted.has(id));
      if (chosen.length !== wanted.size) throw notFound('shot');
      chosen.forEach(requirePrompt);
      return chosen;
    }
    const running = await db.generationJob.findMany({
      where: { shotId: { in: shots.map(({ id }) => id) }, status: { in: [...UNFINISHED] } },
      select: { shotId: true },
    });
    const { chosen, skippedNoPrompt } = shotsToShoot(shots, new Set(running.map(({ shotId }) => shotId!)));
    if (chosen.length > 0) return chosen;
    if (skippedNoPrompt) requirePrompt(skippedNoPrompt);
    throw new AppError('INVALID_STATE', { currentState: 'NOTHING_TO_GENERATE' });
  }

  /** `modelId`: asked for this action. Without it the model of the shot decides which pictures go along. */
  private async facts(
    db: Tx | PrismaService,
    shot: ShotRow,
    modelId: string | undefined,
  ): Promise<ShotFacts> {
    const references = await db.shotReference.findMany({
      where: { shotId: shot.id, kind: { not: 'VOICE_SAMPLE' } },
      select: { assetId: true, kind: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    const isFrame = ({ kind }: { kind: string }) => kind === 'FIRST_FRAME' || kind === 'LAST_FRAME';
    const pictures = references.filter((reference) => !isFrame(reference));
    const chosen = modelId ?? shot.selectedModelId;
    const model =
      chosen && pictures.length > 0
        ? await db.aiModel.findUnique({ where: { id: chosen }, select: { modelFamily: true } })
        : null;
    return {
      id: shot.id,
      prompt: shot.prompt,
      negativePrompt: shot.negativePrompt,
      settings: shot.settings,
      selectedModelId: shot.selectedModelId,
      frames: references.filter(isFrame),
      // The local video model takes a first frame only, so other pictures are not sent to it.
      ...(model?.modelFamily === HAPPYWAN.family ? { pictures } : {}),
    };
  }

  /**
   * The shots are GENERATING. A STALE shot is shot again for the new scene version: its old selection goes (the G4
   * approval of it was voided by the edit; it is voided again here, as the selection is part of the scene output), so
   * the new takes end GENERATED and a person chooses again. «Оставить» (keepStaleScene) is the way to keep old takes.
   */
  private async markGenerating(tx: Tx, sceneId: string, shotIds: readonly string[]): Promise<void> {
    const now = this.clock.now();
    const stale = await tx.shot.findMany({
      where: { id: { in: [...shotIds] }, status: 'STALE' },
      select: { id: true, selectedResultId: true },
    });
    const selected = stale.filter(({ selectedResultId }) => selectedResultId !== null).map(({ id }) => id);
    if (selected.length > 0) {
      await this.gates.artifactChanged(tx, (await sceneOutputRef(tx, sceneId))!);
      await tx.generationResult.updateMany({
        where: { job: { shotId: { in: selected } }, isSelected: true },
        data: { isSelected: false, updatedAt: now },
      });
    }
    if (stale.length > 0)
      await tx.shot.updateMany({
        where: { id: { in: stale.map(({ id }) => id) } },
        data: { selectedResultId: null },
      });
    await tx.shot.updateMany({
      where: { id: { in: [...shotIds] } },
      data: { status: 'GENERATING', updatedAt: now },
    });
  }

  /**
   * Jobs an earlier call started under this key, or null. Jobs of another person or another target: IDEMPOTENCY_CONFLICT.
   * The caller then rebuilds the command of that call and hands it to the gateway, which compares the whole request
   * (BR-1227) and answers with the same jobs, or IDEMPOTENCY_CONFLICT when the body differs. A replay changes no shot.
   */
  private async earlierJobs(
    tx: Tx,
    actor: UserActor,
    requestKey: string,
    target: { shotIds?: readonly string[]; sceneId?: string },
  ): Promise<{ shotId: string | null }[] | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-request:${requestKey}`}, 0))`;
    const existing = await tx.generationJob.findMany({
      where: { idempotencyKey: { startsWith: `${requestKey}:` } },
      select: { idempotencyKey: true, requestedById: true, sceneId: true, shotId: true },
    });
    if (existing.length === 0) return null;
    const same = existing.every(
      (job) =>
        job.requestedById === actor.userId &&
        job.shotId !== null &&
        (target.sceneId === undefined || job.sceneId === target.sceneId) &&
        (target.shotIds === undefined || target.shotIds.includes(job.shotId)),
    );
    if (!same) throw new AppError('IDEMPOTENCY_CONFLICT');
    return existing.sort((a, b) => keyIndex(a.idempotencyKey) - keyIndex(b.idempotencyKey));
  }
}

const targetOf = (scene: Scene) => ({
  projectId: scene.projectId,
  episodeId: scene.episodeId,
  sceneId: scene.id,
});

const keyIndex = (key: string): number => Number(key.slice(key.lastIndexOf(':') + 1));

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const set = new Set(b);
  return a.length === set.size && a.every((id) => set.has(id));
};
