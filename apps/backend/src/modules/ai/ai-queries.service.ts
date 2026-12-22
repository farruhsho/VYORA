import {
  permissionScope,
  parseSort,
  type routes,
  type AiBudget,
  type AiModelOptions,
  type Page,
  type PermissionName,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiBudget as AiBudgetRow, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import type { UserActor } from '../../kernel/context/actor';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import type { RouteInput } from '../../kernel/http/route.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AiGatewayService, JOB_STARTERS } from './ai-gateway.service';
import { AiRegistryService } from './ai-registry.service';
import { EXCLUSIONS } from './ai.types';
import {
  JOB_DETAIL_INCLUDE,
  JOB_INCLUDE,
  contractCapabilities,
  isoDate,
  iso,
  jobDetailOf,
  jobSummaryOf,
  micros,
  type JobDetailRow,
  type JobRow,
} from './ai.views';

type Ai = typeof routes.ai;
const JOB_READERS: readonly PermissionName[] = [
  'ai.queue.manage',
  'studio.project.read',
  'brand.production.manage',
  'marketing.campaign.edit',
];

/** The read side of the gateway for the studio: model options, jobs with their attempts, budgets. */
@Injectable()
export class AiQueriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AiGatewayService,
    private readonly registry: AiRegistryService,
  ) {}

  /** Every model of a task with its eligibility and the reasons of the others (BR-1241). */
  async modelOptions(
    actor: UserActor,
    query: RouteInput<Ai['listModelOptions']>['query'],
  ): Promise<AiModelOptions> {
    let publishable = false;
    if (query.projectId) {
      const project = await this.prisma.productionProject.findUnique({
        where: { id: query.projectId },
        select: { publishable: true },
      });
      if (
        !project ||
        (!reachesAll(actor, JOB_STARTERS) && !(await this.gateway.isMember(actor.userId, query.projectId)))
      ) {
        throw notFound('project');
      }
      publishable = project.publishable;
    }
    const list = await this.registry.candidates(query.taskType, {
      projectId: query.projectId ?? null,
      publishable,
    });
    const route = await this.registry.defaultRoute(query.taskType, query.projectId ?? null);
    const recommended = this.registry.pick(list, route.modelId, route.routingMode);
    const config = await this.prisma.aiConfiguration.findFirst({
      where: {
        taskType: query.taskType,
        isActive: true,
        OR: [
          { scope: 'PROJECT', projectId: query.projectId ?? '00000000-0000-0000-0000-000000000000' },
          { scope: 'PLATFORM' },
        ],
      },
      orderBy: { scope: 'desc' },
      select: { routingMode: true },
    });
    const models = await this.prisma.aiModel.findMany({
      where: {
        id: {
          in: [...list.eligible.map(({ model }) => model.id), ...list.excluded.map(({ modelId }) => modelId)],
        },
      },
      include: { provider: { select: { displayName: true } }, circuit: { select: { state: true } } },
    });
    const byId = new Map(models.map((model) => [model.id, model]));
    const eligible = new Set(list.eligible.map(({ model }) => model.id));
    const reasons = new Map(list.excluded.map((row) => [row.modelId, row.reasons]));
    const items = [...byId.values()]
      .sort((a, b) => Number(eligible.has(b.id)) - Number(eligible.has(a.id)) || a.key.localeCompare(b.key))
      .map((model) => {
        const candidate = list.eligible.find((row) => row.model.id === model.id);
        const zero = candidate?.prices.every((price) => price.amountMicrosUsd === 0n) ?? false;
        return {
          modelId: model.id,
          key: model.key,
          providerName: model.provider.displayName,
          modelFamily: model.modelFamily,
          version: model.version,
          eligible: eligible.has(model.id),
          exclusionReasons: [
            ...new Set((reasons.get(model.id) ?? []).map((reason) => EXCLUSIONS[reason].code)),
          ],
          isRecommended: recommended?.model.id === model.id,
          routingScore: null,
          estimateMicrosUsd: zero ? 0 : null,
          qualityRatingAvg: model.qualityRatingAvg === null ? null : Number(model.qualityRatingAvg),
          qualityRatingCount: model.qualityRatingCount,
          p50LatencyMs: model.p50LatencyMs,
          errorRate24h: model.errorRate24h === null ? null : Number(model.errorRate24h),
          circuit: model.circuit?.state ?? 'CLOSED',
          capabilities: contractCapabilities(model.capabilities),
        };
      });
    return { routingMode: config?.routingMode ?? 'QUALITY', items };
  }

  async listJobs(
    actor: UserActor,
    query: RouteInput<Ai['listJobs']>['query'],
  ): Promise<Page<ReturnType<typeof jobSummaryOf>>> {
    const { field, direction } = parseSort(query.sort);
    const column = field === 'queuedAt' || field === 'finishedAt' ? field : 'queuedAt';
    const cursor = decodeDateCursor(query.cursor);
    const filters: Prisma.GenerationJobWhereInput = {
      ...(query.status ? { status: { in: query.status } } : {}),
      ...(query.taskType ? { taskType: { in: query.taskType } } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.episodeId ? { episodeId: query.episodeId } : {}),
      ...(query.sceneId ? { sceneId: query.sceneId } : {}),
      ...(query.shotId ? { shotId: query.shotId } : {}),
      ...(query.characterId ? { characterId: query.characterId } : {}),
      ...(query.campaignId ? { campaignId: query.campaignId } : {}),
      ...(query.modelId ? { selectedModelId: query.modelId } : {}),
      ...(query.providerId ? { selectedModel: { providerId: query.providerId } } : {}),
      ...(query.requestedById ? { requestedById: query.requestedById } : {}),
      ...(query.isTest !== undefined ? { isTest: query.isTest } : {}),
      ...(query.from || query.to
        ? {
            queuedAt: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to
                ? { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }
                : {}),
            },
          }
        : {}),
    };
    // AND, never a spread: the access filter and the keyset filter are both `OR`s and a spread would drop one.
    const where: Prisma.GenerationJobWhereInput = {
      AND: [
        filters,
        await this.visibleJobs(actor),
        keysetWhere(column, cursor, direction) as Prisma.GenerationJobWhereInput,
      ],
    };
    const rows = (await this.prisma.generationJob.findMany({
      where,
      include: JOB_INCLUDE,
      orderBy: [{ [column]: direction }, { id: direction }],
      take: query.limit + 1,
    })) as JobRow[];
    const people = await this.gateway.people(rows.map(({ requestedById }) => requestedById));
    return toPage(
      rows,
      query.limit,
      (row) => [((row[column as 'queuedAt'] as Date | null) ?? row.queuedAt).toISOString(), row.id],
      (row) => jobSummaryOf(row, people),
    );
  }

  async getJob(actor: UserActor, jobId: string) {
    const job = (await this.prisma.generationJob.findUnique({
      where: { id: jobId },
      include: JOB_DETAIL_INCLUDE,
    })) as JobDetailRow | null;
    if (!job) throw notFound('job');
    await this.gateway.requireJobAccess(actor, job, JOB_READERS);
    return jobDetailOf(job, await this.gateway.people([job.requestedById, job.budgetApprovalById]));
  }

  /** Budgets with what is reserved and spent. Own scope: the actor's own and his projects' budgets. */
  async listBudgets(
    actor: UserActor,
    query: RouteInput<Ai['listBudgets']>['query'],
  ): Promise<Page<AiBudget>> {
    const scope = permissionScope(actor.permissions, 'ai.budget.read');
    if (!scope) throw new AppError('FORBIDDEN', { permission: 'ai.budget.read' });
    const cursor = decodeDateCursor(query.cursor);
    const own: Prisma.AiBudgetWhereInput =
      scope === 'any'
        ? {}
        : {
            OR: [
              { userId: actor.userId },
              {
                project: { OR: [{ ownerId: actor.userId }, { members: { some: { userId: actor.userId } } }] },
              },
            ],
          };
    const rows = await this.prisma.aiBudget.findMany({
      where: {
        AND: [
          own,
          {
            ...(query.scope ? { scope: { in: query.scope } } : {}),
            ...(query.projectId ? { projectId: query.projectId } : {}),
            ...(query.episodeId ? { episodeId: query.episodeId } : {}),
            ...(query.providerId ? { providerId: query.providerId } : {}),
            ...(query.periodStart ? { periodStart: new Date(`${query.periodStart}T00:00:00.000Z`) } : {}),
          },
          keysetWhere('updatedAt', cursor, 'desc') as Prisma.AiBudgetWhereInput,
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => [row.updatedAt.toISOString(), row.id], budgetOf);
  }

  private async visibleJobs(actor: UserActor): Promise<Prisma.GenerationJobWhereInput> {
    if (reachesAll(actor, JOB_READERS)) return {};
    if (!JOB_READERS.some((name) => permissionScope(actor.permissions, name) === 'own')) {
      throw new AppError('FORBIDDEN');
    }
    return {
      OR: [
        { requestedById: actor.userId },
        { project: { OR: [{ ownerId: actor.userId }, { members: { some: { userId: actor.userId } } }] } },
      ],
    };
  }
}

const reachesAll = (actor: UserActor, names: readonly PermissionName[]): boolean =>
  names.some((name) => permissionScope(actor.permissions, name) === 'any');

export function budgetOf(row: AiBudgetRow): AiBudget {
  return {
    id: row.id,
    scope: row.scope,
    label: budgetLabel(row),
    providerId: row.providerId,
    projectId: row.projectId,
    episodeId: row.episodeId,
    userId: row.userId,
    periodStart: isoDate(row.periodStart),
    limitMicrosUsd: micros(row.limitMicrosUsd),
    reservedMicrosUsd: micros(row.reservedMicrosUsd),
    spentMicrosUsd: micros(row.spentMicrosUsd),
    maxJobs: row.maxJobs,
    jobCount: row.jobCount,
    alertsSent: row.alertsSent,
    version: row.version,
    updatedAt: iso(row.updatedAt),
  };
}

function budgetLabel(row: AiBudgetRow): string {
  switch (row.scope) {
    case 'USER_DAILY':
      return `Задания за день ${isoDate(row.periodStart) ?? ''}`.trim();
    case 'PROJECT':
      return 'Бюджет проекта';
    default:
      return row.scope;
  }
}
