import type { GateApproval, RouteBody, routes } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AppError, notFound } from '../../../common/errors/app-error';
import type { UserActor } from '../../../kernel/context/actor';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { GatesService } from '../../studio-core/gates.service';
import { ArtifactSources, type ArtifactRef } from '../../studio-core/studio-core.types';
import { refuseSandbox, StoryAccess } from './story-access';
import { StoryCarryOver } from './story-carry-over.service';
import { SCRIPT_MAKER_ACTIONS, SCRIPT_VERSION_ENTITY } from './story-scripts.service';
import {
  isTestTake,
  SELECTED_TAKE_TEST_SELECT,
  sceneOutputHash,
  sceneOutputRef,
  scriptVersionRef,
} from './story-artifacts';
import { StoryViews } from './story-views';

type DecideBody = RouteBody<typeof routes.studio.decideGate>;

/**
 * Gate decisions of this build: G1 (a frozen script version) and G4 (the selected takes of a scene). A person decides
 * on a staff route; nothing in the system, and no model, calls this. G3 is not built: GATE_NOT_PASSED(G3).
 */
@Injectable()
export class StoryGatesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly once: StaffOperationsService,
    private readonly gates: GatesService,
    private readonly sources: ArtifactSources,
    private readonly access: StoryAccess,
    private readonly views: StoryViews,
    private readonly carryOver: StoryCarryOver,
  ) {}

  onModuleInit(): void {
    this.sources.register('SCRIPT_VERSION', {
      // A draft is not a version yet: only frozen rows can be approved.
      current: async (tx, { id }) => {
        await tx.$queryRaw`SELECT id FROM script_versions WHERE id = ${id}::uuid FOR UPDATE`;
        const row = await tx.scriptVersion.findUnique({ where: { id }, include: { script: true } });
        if (!row || row.version > row.script.currentVersionNo) return null;
        // Everyone who saved or froze this version made it, not only the last one (four-eyes rule of G1).
        const contributors = await tx.auditLog.findMany({
          where: {
            entityType: SCRIPT_VERSION_ENTITY,
            entityId: id,
            action: { in: [...SCRIPT_MAKER_ACTIONS] },
          },
          select: { actorUserId: true },
        });
        const makers = [row.createdById, ...contributors.map(({ actorUserId }) => actorUserId)];
        return {
          hash: row.contentHash,
          version: row.version,
          makerIds: [...new Set(makers.filter((maker): maker is string => maker !== null))],
        };
      },
    });
    this.sources.register('SCENE', {
      // The makers of a scene's output are the people who started the jobs of its selected takes.
      current: async (tx, { id }) => {
        await tx.$queryRaw`SELECT id FROM scenes WHERE id = ${id}::uuid FOR UPDATE`;
        const scene = await tx.scene.findUnique({
          where: { id },
          select: {
            id: true,
            version: true,
            shots: {
              select: {
                id: true,
                selectedResultId: true,
                selectedResult: { select: { job: { select: { requestedById: true } } } },
              },
            },
          },
        });
        if (!scene) return null;
        const makers = scene.shots.flatMap(({ selectedResult }) =>
          selectedResult?.job.requestedById ? [selectedResult.job.requestedById] : [],
        );
        return { hash: sceneOutputHash(scene), version: scene.version, makerIds: [...new Set(makers)] };
      },
    });
  }

  async decide(actor: UserActor, body: DecideBody): Promise<GateApproval> {
    switch (body.gate) {
      case 'G1_SCRIPT':
        return this.decideScript(actor, body);
      case 'G4_SCENE_OUTPUT':
        return this.decideScene(actor, body);
      default:
        // The storyboard (G3) is not built in this build.
        throw new AppError('GATE_NOT_PASSED', { gate: body.gate });
    }
  }

  private async decideScript(actor: UserActor, body: DecideBody): Promise<GateApproval> {
    const found = await this.prisma.scriptVersion.findUnique({
      where: { id: body.artifactId },
      include: { script: true },
    });
    if (!found) throw notFound('artifact');
    const project = await this.access.project(actor, found.script.projectId, 'studio.gate.decide');
    refuseSandbox(project);
    return this.prisma.inTransaction((tx) =>
      this.once.once(tx, async () => {
        await tx.$queryRaw`SELECT id FROM scripts WHERE id = ${found.scriptId}::uuid FOR UPDATE`;
        const script = await tx.script.findUniqueOrThrow({ where: { id: found.scriptId } });
        const version = await tx.scriptVersion.findUniqueOrThrow({ where: { id: found.id } });
        if (version.version > script.currentVersionNo)
          throw new AppError('INVALID_STATE', { currentState: 'DRAFT' });
        if (body.artifactVersion !== version.version) throw new AppError('APPROVAL_VOID');
        // Somebody wrote a newer version meanwhile. Approving the old words would take its shots off the board.
        if (body.decision === 'APPROVED' && version.version < script.currentVersionNo)
          throw new AppError('VERSION_CONFLICT', { currentVersion: script.currentVersionNo });
        const ref = scriptVersionRef({
          ...version,
          projectId: script.projectId,
          episodeId: script.episodeId,
        });
        await this.gates.decide(tx, {
          gate: 'G1_SCRIPT',
          artifact: ref,
          decision: body.decision,
          comment: body.comment ?? null,
          actor,
        });
        if (body.decision === 'APPROVED') {
          // One approved version per script: the one before it stops counting, and so does what was made from it.
          const older = await tx.scriptVersion.findMany({
            where: { scriptId: script.id, status: 'APPROVED', id: { not: version.id } },
          });
          for (const row of older) {
            await tx.scriptVersion.update({ where: { id: row.id }, data: { status: 'SUPERSEDED' } });
            await this.gates.artifactChanged(
              tx,
              scriptVersionRef({ ...row, projectId: script.projectId, episodeId: script.episodeId }),
            );
          }
          await tx.scriptVersion.update({ where: { id: version.id }, data: { status: 'APPROVED' } });
          await tx.script.update({ where: { id: script.id }, data: { approvedVersionNo: version.version } });
          await this.carryOver.run(tx, version, script.episodeId);
        } else {
          await tx.scriptVersion.update({ where: { id: version.id }, data: { status: body.decision } });
          if (script.approvedVersionNo === version.version)
            await tx.script.update({ where: { id: script.id }, data: { approvedVersionNo: null } });
        }
        return this.latest(tx, ref);
      }),
    );
  }

  private async decideScene(actor: UserActor, body: DecideBody): Promise<GateApproval> {
    const { project } = await this.access.scene(actor, body.artifactId, 'studio.gate.decide');
    refuseSandbox(project);
    return this.prisma.inTransaction((tx) =>
      this.once.once(tx, async () => {
        await tx.$queryRaw`SELECT id FROM scenes WHERE id = ${body.artifactId}::uuid FOR UPDATE`;
        const scene = await tx.scene.findUniqueOrThrow({
          where: { id: body.artifactId },
          include: {
            shots: {
              select: {
                id: true,
                shotNumber: true,
                selectedResultId: true,
                selectedResult: SELECTED_TAKE_TEST_SELECT,
              },
            },
          },
        });
        if (body.artifactVersion !== scene.version) throw new AppError('APPROVAL_VOID');
        if (scene.status === 'STALE') throw new AppError('INVALID_STATE', { currentState: 'STALE' });
        if (body.decision === 'APPROVED') {
          // The whole scene is approved or nothing: every shot needs a selected take, and a test (dev-mock) take
          // never passes a gate. Rejecting or sending back stays possible.
          if (scene.shots.some(({ selectedResult }) => isTestTake(selectedResult)))
            throw new AppError('INVALID_STATE', { currentState: 'TEST_TAKE' });
          if (
            scene.shots.length === 0 ||
            scene.shots.some(({ selectedResultId }) => selectedResultId === null)
          )
            throw new AppError('INVALID_STATE', { currentState: 'NO_SELECTED_TAKE' });
        }
        const ref = (await sceneOutputRef(tx, scene.id))!;
        await this.gates.decide(tx, {
          gate: 'G4_SCENE_OUTPUT',
          artifact: ref,
          decision: body.decision,
          comment: body.comment ?? null,
          actor,
        });
        return this.latest(tx, ref);
      }),
    );
  }

  private async latest(tx: Tx, ref: ArtifactRef): Promise<GateApproval> {
    const row = await tx.gateApproval.findFirstOrThrow({
      where: { artifactType: ref.type, artifactId: ref.id, artifactHash: ref.hash },
      orderBy: [{ decidedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    const staff = await this.views.staff([row.decidedById]);
    return this.views.approval(row, staff);
  }
}
