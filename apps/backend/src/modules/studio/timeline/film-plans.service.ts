import type { Screenplay } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma, SafetyStatus } from '@prisma/client';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { COMFYUI_ADAPTER_KEY } from '../../ai/adapters/comfyui/comfyui.adapter';
import type { PlanBoard, PlanScene } from './film-plan';
import { isOfReplacedScript } from './replaced-script';
import { scriptBoardOf } from './script-board';

/** The screen asks for a film every two seconds while it is joined, so only what a plan needs is read. */
const TAKE = {
  id: true,
  createdAt: true,
  safetyStatus: true,
  asset: {
    select: {
      id: true,
      status: true,
      deletedAt: true,
      contentSha256: true,
      width: true,
      height: true,
      durationMs: true,
      rightsType: true,
    },
  },
  attempt: { select: { provider: { select: { adapterKey: true } } } },
} as const satisfies Prisma.GenerationResultSelect;

const isUsable = (take: {
  safetyStatus: SafetyStatus;
  asset: Pick<MediaAsset, 'status' | 'deletedAt'> | null;
}): boolean =>
  take.safetyStatus !== 'BLOCKED' && take.asset?.status === 'READY' && take.asset.deletedAt === null;

/** Reads what a film can be made of: the scenes of episodes with their shots and every video take, and their script. */
@Injectable()
export class FilmPlans {
  constructor(private readonly prisma: PrismaService) {}

  async board(episodeId: string, tx: Tx): Promise<PlanBoard> {
    return (await this.boardsOf([episodeId], tx)).get(episodeId)!;
  }

  async boardsOf(episodeIds: readonly string[], tx?: Tx): Promise<Map<string, PlanBoard>> {
    const db = tx ?? this.prisma;
    const where = { episodeId: { in: [...episodeIds] } };
    const [scripts, rows] = await Promise.all([
      db.script.findMany({
        where,
        select: {
          episodeId: true,
          approvedVersionNo: true,
          versions: {
            where: { status: 'APPROVED' },
            select: { version: true, content: true, removedFromBoard: true },
          },
        },
      }),
      db.scene.findMany({
        where,
        select: {
          id: true,
          episodeId: true,
          sceneNumber: true,
          heading: true,
          createdAt: true,
          scriptVersion: { select: { version: true, script: { select: { approvedVersionNo: true } } } },
          shots: {
            select: {
              id: true,
              shotNumber: true,
              selectedResultId: true,
              generationJobs: {
                where: { status: 'SUCCEEDED' },
                select: { results: { where: { kind: 'VIDEO' }, select: TAKE } },
              },
            },
          },
        },
      }),
    ]);
    return new Map(
      episodeIds.map((episodeId) => {
        const own = rows.filter((row) => row.episodeId === episodeId);
        const current = own.filter(({ scriptVersion }) => !isOfReplacedScript(scriptVersion));
        const script = scripts.find((row) => row.episodeId === episodeId);
        const approved = script?.versions.find(({ version }) => version === script.approvedVersionNo);
        // Without an approved script there is no scene that counts, and so no film.
        const content = (approved?.content ?? { scenes: [] }) as unknown as Pick<Screenplay, 'scenes'>;
        return [
          episodeId,
          { scenes: own.map(planScene), script: scriptBoardOf(content, current, approved?.removedFromBoard) },
        ];
      }),
    );

    function planScene({ scriptVersion, shots, ...scene }: (typeof rows)[number]): PlanScene {
      return {
        ...scene,
        isOfReplacedScript: isOfReplacedScript(scriptVersion),
        shots: shots.map(({ generationJobs, ...shot }) => ({
          ...shot,
          takes: generationJobs.flatMap(({ results }) =>
            results.map((take) => ({
              resultId: take.id,
              createdAt: take.createdAt,
              isUsable: isUsable(take),
              assetId: take.asset?.id ?? null,
              sha256: take.asset?.contentSha256 ?? null,
              width: take.asset?.width ?? null,
              height: take.asset?.height ?? null,
              durationMs: take.asset?.durationMs ?? null,
              rightsType: take.asset?.rightsType ?? null,
              isLocalModel: take.attempt.provider.adapterKey === COMFYUI_ADAPTER_KEY,
            })),
          ),
        })),
      };
    }
  }

  /** Which of these takes could still go into a film: not blocked, and with a file. */
  async usable(tx: Tx, resultIds: readonly string[]): Promise<Set<string>> {
    const rows = await tx.generationResult.findMany({
      where: { id: { in: [...resultIds] } },
      select: { id: true, safetyStatus: true, asset: { select: { status: true, deletedAt: true } } },
    });
    return new Set(rows.filter(isUsable).map(({ id }) => id));
  }
}
