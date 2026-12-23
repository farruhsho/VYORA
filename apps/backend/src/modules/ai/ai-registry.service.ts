import { Injectable } from '@nestjs/common';
import type { AiModelPrice, AiTaskType, RoutingMode } from '@prisma/client';
import { Clock } from '../../kernel/clock/clock';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AiAdapterRegistry } from './ai-adapter.registry';
import { billingOf, conditionsOf, inForce, isGranted } from './ai-prices';
import { isPaidSeller } from './adapters/adapter.types';
import { isPaid, type Candidate, type CandidateList, type ExclusionReason, type ModelRow } from './ai.types';

export interface CandidateQuery {
  projectId?: string | null;
  /** The output may be published: BR-1337 commercial-use filter. */
  publishable: boolean;
  /** Only this model (it is still filtered). */
  modelId?: string;
  /** The person who asks is the owner. Nobody else may start a paid model (D-045). */
  ownerAsks?: boolean;
}

/** D-045: a paid generation is started by the owner, not by a member of staff with the same permissions. */
export const isOwner = (actor: { roles: readonly string[] }): boolean => actor.roles.includes('owner');

/** Providers whose state in the database is not the truth: their adapter answers `configured()` at run time. */
export const RUNTIME_CONFIGURED: ReadonlySet<string> = new Set(['ACTIVE', 'AWAITING_CONFIGURATION']);

/**
 * Which models may take a task, and why the others may not (spec 9.4, BR-1241). The order of the reasons is fixed:
 * a disabled paid model shows «модель выключена» first, then the rest.
 */
@Injectable()
export class AiRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AiAdapterRegistry,
    private readonly clock: Clock,
  ) {}

  async candidates(taskType: AiTaskType, query: CandidateQuery, tx?: Tx): Promise<CandidateList> {
    const now = this.clock.now();
    const models = (await (tx ?? this.prisma).aiModel.findMany({
      where: {
        taskTypes: { has: taskType },
        lifecycle: { not: 'RETIRED' },
        ...(query.modelId ? { id: query.modelId } : {}),
      },
      include: {
        provider: true,
        prices: { where: inForce(now) },
      },
      orderBy: { key: 'asc' },
    })) as ModelRow[];
    const result: CandidateList = { eligible: [], excluded: [] };
    for (const model of models) {
      const reasons = await this.reasonsFor(model, taskType, query.publishable, query.ownerAsks ?? false);
      if (reasons.length === 0) {
        result.eligible.push(candidateOf(model));
      } else {
        result.excluded.push({ modelId: model.id, modelKey: model.key, reason: reasons[0]!, reasons });
      }
    }
    return result;
  }

  /** Every reason that applies, in the spec order. Empty = eligible. */
  async reasonsFor(
    model: ModelRow,
    taskType: AiTaskType,
    publishable: boolean,
    ownerAsks = false,
  ): Promise<ExclusionReason[]> {
    const reasons: ExclusionReason[] = [];
    const { provider } = model;
    const adapter = this.adapters.forTask(provider.adapterKey, taskType, model.key);
    const configured = adapter ? await this.adapters.configured(provider.adapterKey, model.key) : null;
    if (!model.isEnabled || model.lifecycle === 'DEPRECATED') reasons.push('MODEL_DISABLED');
    // With an adapter, its `configured()` is the truth: the row only records the state at seed time.
    const providerReady = adapter
      ? RUNTIME_CONFIGURED.has(provider.status) &&
        (configured?.ok !== false || mentionsFiles(configured.reason))
      : provider.status === 'ACTIVE';
    if (!providerReady) reasons.push('PROVIDER_NOT_CONFIGURED');
    if (!adapter) reasons.push('NO_ADAPTER');
    const prices = model.prices;
    if (prices.some((price) => price.amountMicrosUsd > 0n)) {
      if (!isGranted(model) || !isPaidSeller(adapter)) reasons.push('NO_OWNER_GRANT');
      else {
        if (!ownerAsks) reasons.push('OWNER_ONLY');
        // A connected account in a region without a listed price: unknown is never zero (BR-1202).
        const region = configured?.ok ? await adapter.priceRegion() : null;
        const priced = prices.some((price) => conditionsOf(price).region === region);
        if (!billingOf(model.capabilities) || (region !== null && !priced)) reasons.push('NO_PRICE');
      }
    } else if (prices.length === 0) reasons.push('NO_PRICE');
    if (publishable && !model.commercialUseAllowed) reasons.push('NO_COMMERCIAL_USE');
    if (configured?.ok === false && mentionsFiles(configured.reason)) reasons.push('NO_MODEL_FILES');
    return reasons;
  }

  /** The platform (or project) default of a task, when it is set. */
  async defaultModelId(taskType: AiTaskType, projectId: string | null, tx?: Tx): Promise<string | null> {
    return (await this.defaultRoute(taskType, projectId, tx)).modelId;
  }

  /** The default model of a task and the routing mode of the configuration it comes from (project first). */
  async defaultRoute(
    taskType: AiTaskType,
    projectId: string | null,
    tx?: Tx,
  ): Promise<{ modelId: string | null; routingMode: RoutingMode | null }> {
    const db = tx ?? this.prisma;
    const select = { defaultModelId: true, routingMode: true } as const;
    const project = projectId
      ? await db.aiConfiguration.findFirst({
          where: { taskType, scope: 'PROJECT', projectId, isActive: true },
          select,
        })
      : null;
    if (project?.defaultModelId) return { modelId: project.defaultModelId, routingMode: project.routingMode };
    const platform = await db.aiConfiguration.findFirst({
      where: { taskType, scope: 'PLATFORM', isActive: true },
      select,
    });
    return {
      modelId: platform?.defaultModelId ?? null,
      routingMode: project?.routingMode ?? platform?.routingMode ?? null,
    };
  }

  /**
   * Routing: the preferred model when it is eligible. Otherwise another eligible model only when routing allows it:
   * never under PINNED (the owner chose that model, so its absence is shown, not hidden), and never a test provider
   * (dev-mock) that nobody asked for, so a stopped ComfyUI is never answered with a test card. A paid model is taken only
   * when the person chose its row (`asked`): neither a default nor a fallback may spend money (D-045).
   */
  pick(
    list: CandidateList,
    preferredId: string | null,
    routingMode: RoutingMode | null = null,
    asked = false,
  ): Candidate | null {
    const preferred = preferredId ? list.eligible.find(({ model }) => model.id === preferredId) : undefined;
    if (preferred && (asked || !isPaid(preferred))) return preferred;
    if (preferredId && routingMode === 'PINNED') return null;
    return list.eligible.find((row) => !row.model.provider.isMock && !isPaid(row)) ?? null;
  }
}

const mentionsFiles = (reason: string): boolean => /file|файл/i.test(reason);

function candidateOf(model: ModelRow): Candidate {
  const prices: AiModelPrice[] = model.prices;
  const priceVersion = prices.length === 0 ? null : Math.max(...prices.map((price) => price.priceVersion));
  return { model, prices, priceVersion };
}
