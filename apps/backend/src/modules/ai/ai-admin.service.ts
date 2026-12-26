import {
  AiPriceConditionsSchema,
  GenerationSettingsSchema,
  parseSort,
  type routes,
  type AiModel as AiModelView,
  type AiProvider as AiProviderView,
  type AiQueue,
  type AiRouting,
  type Page,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiModality, AiModelPrice, AiTaskType, CircuitState, Prisma } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import type { RouteInput } from '../../kernel/http/route.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AiAdapterRegistry } from './ai-adapter.registry';
import { isPaidSeller } from './adapters/adapter.types';
import { inForce } from './ai-prices';
import { AiRegistryService, RUNTIME_CONFIGURED } from './ai-registry.service';
import { EXCLUSIONS, type ModelRow } from './ai.types';
import { contractCapabilities, iso, isoDate, isoOrNull, micros } from './ai.views';

type Ai = typeof routes.ai;

const MODALITY_OF: Partial<Record<AiTaskType, AiModality>> = {
  VIDEO_GENERATION: 'VIDEO',
  IMAGE_GENERATION: 'IMAGE',
};
const ADAPTER_NAMES: Readonly<Record<string, string>> = {
  'dev-mock': 'Dev mock (FFmpeg test pattern)',
  'fal-ai': 'fal.ai (HappyWan)',
  alibaba: 'Alibaba Model Studio (HappyWan)',
};
const CIRCUIT_RANK: Record<CircuitState, number> = { CLOSED: 0, HALF_OPEN: 1, OPEN: 2 };

const modelInclude = (at: Date) =>
  ({
    provider: true,
    prices: { where: inForce(at) },
    circuit: true,
    defaultFor: { where: { scope: 'PLATFORM', isActive: true }, select: { taskType: true } },
    fallbackFor: { select: { position: true, configuration: { select: { taskType: true, scope: true } } } },
  }) satisfies Prisma.AiModelInclude;
type ModelAdminRow = Prisma.AiModelGetPayload<{ include: ReturnType<typeof modelInclude> }>;

/** Super Admin read views of the registry (A09, A10, A12, A14) and the free connection test. */
@Injectable()
export class AiAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly adapters: AiAdapterRegistry,
    private readonly registry: AiRegistryService,
  ) {}

  /** Adapters that exist in this build. A provider row without one is «нет адаптера». */
  listAdapters() {
    return {
      items: this.adapters.list().map((adapter) => ({
        key: adapter.key,
        displayName: ADAPTER_NAMES[adapter.key] ?? adapter.key,
        modalities: [
          ...new Set(adapter.taskTypes.map((task) => MODALITY_OF[task]).filter((m): m is AiModality => !!m)),
        ],
        authSchemes: [],
        allowedHosts: [],
        defaultBaseUrl: null,
        documentationUrl: null,
        isMock: adapter.key === 'dev-mock',
      })),
    };
  }

  async listProviders(query: RouteInput<Ai['listProviders']>['query']): Promise<Page<AiProviderView>> {
    const cursor = decodeCursor(query.cursor);
    const rows = await this.prisma.aiProvider.findMany({
      where: cursor ? { key: { gt: String(cursor[0]) } } : {},
      orderBy: { key: 'asc' },
      take: query.limit + 1,
    });
    const views = await this.providerViews(rows.map(({ id }) => id));
    return toPage(
      rows,
      query.limit,
      (row) => [row.key, row.id],
      (row) => views.get(row.id)!,
    );
  }

  async getProvider(providerId: string): Promise<AiProviderView> {
    const view = (await this.providerViews([providerId])).get(providerId);
    if (!view) throw notFound('provider');
    return view;
  }

  /**
   * Free connection test (AIE-013): the adapter's `test()` reads the server state and never generates. The result is
   * stored on the provider and audited.
   */
  async testProvider(providerId: string) {
    const provider = await this.prisma.aiProvider.findUnique({ where: { id: providerId } });
    if (!provider) throw notFound('provider');
    const adapter = this.adapters.get(provider.adapterKey);
    const checkedAt = this.clock.now();
    let result: {
      ok: boolean;
      latencyMs: number | null;
      message: string | null;
      errorClass: 'AUTH_OR_QUOTA' | 'TRANSIENT' | null;
    };
    if (!adapter) {
      result = {
        ok: false,
        latencyMs: null,
        message: EXCLUSIONS.NO_ADAPTER.label,
        errorClass: 'AUTH_OR_QUOTA',
      };
    } else {
      try {
        const tested = await adapter.test();
        const missing = tested.details.missingFiles;
        result = {
          ok: tested.ok,
          latencyMs: tested.latencyMs === null ? null : Math.round(tested.latencyMs),
          message:
            [
              tested.message,
              missing.length > 0 ? `${EXCLUSIONS.NO_MODEL_FILES.label}: ${missing.join(', ')}` : null,
            ]
              .filter(Boolean)
              .join('; ') || null,
          errorClass: tested.ok ? null : 'TRANSIENT',
        };
      } catch (error) {
        result = {
          ok: false,
          latencyMs: null,
          message: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          errorClass: 'TRANSIENT',
        };
      }
    }
    this.adapters.forget();
    await this.prisma.inTransaction(async (tx) => {
      await tx.aiProvider.update({
        where: { id: providerId },
        data: { lastHealthCheckAt: checkedAt, lastHealthStatus: result.ok ? 'OK' : 'FAILED' },
      });
      this.audit.record(tx, {
        action: 'ai.provider.test',
        entityType: 'ai_provider',
        entityId: providerId,
        after: { ok: result.ok, latencyMs: result.latencyMs },
      });
    });
    return { ...result, checkedAt: iso(checkedAt) };
  }

  async listModels(query: RouteInput<Ai['listModels']>['query']): Promise<Page<AiModelView>> {
    const { field, direction } = parseSort(query.sort);
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.AiModelWhereInput = {
      ...(query.taskType ? { taskTypes: { has: query.taskType } } : {}),
      ...(query.modality ? { modality: { in: query.modality } } : {}),
      ...(query.lifecycle ? { lifecycle: { in: query.lifecycle } } : {}),
      ...(query.providerId ? { providerId: query.providerId } : {}),
      ...(query.isEnabled !== undefined ? { isEnabled: query.isEnabled } : {}),
      ...(query.verified !== undefined ? { verifiedAt: query.verified ? { not: null } : null } : {}),
      ...(query.q
        ? {
            OR: [
              { key: { contains: query.q, mode: 'insensitive' } },
              { modelFamily: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    // Sorted by key only: the registry is small (under 100 rows), other sorts are done on the page.
    const offset = cursor && typeof cursor[0] === 'number' ? cursor[0] : 0;
    const rows = await this.prisma.aiModel.findMany({
      where,
      include: modelInclude(this.clock.now()),
      orderBy: field === 'createdAt' ? [{ createdAt: direction }, { id: direction }] : [{ key: direction }],
      skip: offset,
      take: query.limit + 1,
    });
    const views = await Promise.all(rows.map((row) => this.modelView(row)));
    return toPage(
      views,
      query.limit,
      (view) => [offset + query.limit, view.id],
      (view) => view,
    );
  }

  async getModel(modelId: string): Promise<AiModelView> {
    const row = await this.prisma.aiModel.findUnique({
      where: { id: modelId },
      include: modelInclude(this.clock.now()),
    });
    if (!row) throw notFound('model');
    return this.modelView(row);
  }

  async listModelPrices(modelId: string) {
    const found = await this.prisma.aiModel.count({ where: { id: modelId } });
    if (found === 0) throw notFound('model');
    const rows = await this.prisma.aiModelPrice.findMany({
      where: { modelId },
      orderBy: [{ effectiveFrom: 'desc' }, { priceVersion: 'desc' }],
    });
    return { items: rows.map(priceOf) };
  }

  async listRouting(query: RouteInput<Ai['listRouting']>['query']): Promise<{ items: AiRouting[] }> {
    const rows = await this.prisma.aiConfiguration.findMany({
      where: {
        isActive: true,
        OR: [
          { scope: 'PLATFORM' },
          ...(query.projectId ? [{ scope: 'PROJECT' as const, projectId: query.projectId }] : []),
        ],
      },
      include: { fallbacks: { orderBy: { position: 'asc' } } },
      orderBy: [{ taskType: 'asc' }, { scope: 'desc' }],
    });
    // A project row wins over the platform row of its task.
    const byTask = new Map<AiTaskType, (typeof rows)[number]>();
    for (const row of rows) if (!byTask.has(row.taskType)) byTask.set(row.taskType, row);
    const people = await this.people([...byTask.values()].map(({ updatedById }) => updatedById));
    return {
      items: [...byTask.values()].map((row) => ({
        taskType: row.taskType,
        scope: row.scope,
        projectId: row.projectId,
        defaultModelId: row.defaultModelId,
        routingMode: row.routingMode,
        fallbackEnabled: row.fallbackEnabled,
        fallbackModelIds: row.fallbacks.map(({ modelId }) => modelId),
        maxAttempts: row.maxAttempts,
        settings: GenerationSettingsSchema.safeParse(row.settings).data ?? {},
        jobCostCapMicrosUsd: row.jobCostCapMicrosUsd === null ? null : micros(row.jobCostCapMicrosUsd),
        version: row.version,
        updatedBy: row.updatedById
          ? { id: row.updatedById, displayName: people.get(row.updatedById) ?? '' }
          : null,
        updatedAt: isoOrNull(row.updatedAt),
      })),
    };
  }

  /** Queue depth by status and per provider (A14). Pausing the queue is not built yet: never paused. */
  async queue(): Promise<AiQueue> {
    const now = this.clock.now();
    const counts = await this.prisma.generationJob.groupBy({ by: ['status'], _count: { _all: true } });
    const oldest = await this.prisma.generationJob.findFirst({
      where: { status: 'QUEUED' },
      orderBy: { queuedAt: 'asc' },
      select: { queuedAt: true },
    });
    const dead = await this.prisma.generationJob.count({ where: { deadLetteredAt: { not: null } } });
    const providers = await this.prisma.aiProvider.findMany({
      orderBy: { key: 'asc' },
      include: { models: { select: { id: true, circuit: { select: { state: true } } } } },
    });
    const since = new Date(now.getTime() - 86_400_000);
    const items = [];
    for (const provider of providers) {
      const modelIds = provider.models.map(({ id }) => id);
      if (modelIds.length === 0) continue;
      const [running, queued, finished, failed] = await Promise.all([
        this.prisma.generationJob.count({
          where: {
            selectedModelId: { in: modelIds },
            status: { in: ['SUBMITTING', 'RUNNING', 'UNKNOWN_NEEDS_RECONCILE'] },
          },
        }),
        this.prisma.generationJob.count({ where: { selectedModelId: { in: modelIds }, status: 'QUEUED' } }),
        this.prisma.generationJob.count({
          where: { selectedModelId: { in: modelIds }, finishedAt: { gte: since } },
        }),
        this.prisma.generationJob.count({
          where: {
            selectedModelId: { in: modelIds },
            finishedAt: { gte: since },
            status: 'FAILED_NEEDS_REVIEW',
          },
        }),
      ]);
      items.push({
        providerId: provider.id,
        providerName: provider.displayName,
        running,
        queued,
        failureRate24h: finished === 0 ? null : failed / finished,
        circuit: worstCircuit(provider.models.map((model) => model.circuit?.state ?? 'CLOSED')),
      });
    }
    return {
      paused: false,
      pausedProviderIds: [],
      counts: counts.map((row) => ({ status: row.status, count: row._count._all })),
      oldestQueuedAt: oldest ? iso(oldest.queuedAt) : null,
      deadLetterCount: dead,
      history: [],
      providers: items,
    };
  }

  private async providerViews(ids: readonly string[]): Promise<Map<string, AiProviderView>> {
    const rows = await this.prisma.aiProvider.findMany({
      where: { id: { in: [...ids] } },
      include: {
        models: {
          select: {
            modality: true,
            circuit: { select: { state: true } },
            p50LatencyMs: true,
            errorRate24h: true,
          },
        },
        credentials: { where: { status: 'ACTIVE' }, select: { id: true } },
      },
    });
    const sellers = new Map<string, boolean>();
    for (const { id, adapterKey } of rows) {
      if (isPaidSeller(this.adapters.get(adapterKey)))
        sellers.set(id, (await this.adapters.configured(adapterKey)).ok);
    }
    /** The key of a paid seller is on the integration page (D-045): neither the row nor its credentials know of it. */
    const statusOf = ({ id, status }: (typeof rows)[number]) =>
      sellers.has(id) && RUNTIME_CONFIGURED.has(status)
        ? sellers.get(id)
          ? 'ACTIVE'
          : 'AWAITING_CONFIGURATION'
        : status;
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          key: row.key,
          displayName: row.displayName,
          adapterKey: row.adapterKey,
          status: statusOf(row),
          baseUrl: row.baseUrl,
          authScheme: row.authScheme,
          modalities: [...new Set(row.models.map(({ modality }) => modality))],
          apiRegions: row.apiRegions,
          termsUrl: row.termsUrl,
          termsCheckedAt: isoOrNull(row.termsCheckedAt),
          commercialUseAllowed: row.commercialUseAllowed,
          trainsOnCustomerData: row.trainsOnCustomerData,
          attributionRequired: row.attributionRequired,
          dataRetentionNotes: row.dataRetentionNotes,
          isMock: row.isMock,
          activeKeyCount: row.credentials.length + (sellers.get(row.id) ? 1 : 0),
          modelCount: row.models.length,
          circuit: worstCircuit(row.models.map((model) => model.circuit?.state ?? 'CLOSED')),
          errorRate24h: null,
          p50LatencyMs: null,
          lastHealthCheckAt: isoOrNull(row.lastHealthCheckAt),
          lastHealthStatus: row.lastHealthStatus,
          createdAt: iso(row.createdAt),
          updatedAt: iso(row.updatedAt),
        },
      ]),
    );
  }

  private async modelView(row: ModelAdminRow): Promise<AiModelView> {
    const blockers = await this.registry.reasonsFor(
      row as unknown as ModelRow,
      row.taskTypes[0] ?? 'VIDEO_GENERATION',
      true,
      // The question here is whether the model can be used at all, not who asks.
      true,
    );
    return {
      id: row.id,
      providerId: row.providerId,
      providerName: row.provider.displayName,
      key: row.key,
      modelFamily: row.modelFamily,
      providerModelId: row.providerModelId,
      version: row.version,
      modality: row.modality,
      taskTypes: row.taskTypes,
      lifecycle: row.lifecycle,
      isEnabled: row.isEnabled,
      costClass: row.costClass,
      capabilities: contractCapabilities(row.capabilities),
      supportedLanguages: row.supportedLanguages,
      commercialUseAllowed: row.commercialUseAllowed,
      termsCheckedAt: isoOrNull(row.termsCheckedAt),
      maxConcurrency: row.maxConcurrency,
      rpm: row.rpm,
      wallTimeoutSec: row.wallTimeoutSec,
      releaseDate: isoDate(row.releaseDate),
      retirementDate: isoDate(row.retirementDate),
      sourceUrls: row.sourceUrls,
      verifiedAt: isoOrNull(row.verifiedAt),
      qualityRatingAvg: row.qualityRatingAvg === null ? null : Number(row.qualityRatingAvg),
      qualityRatingCount: row.qualityRatingCount,
      p50LatencyMs: row.p50LatencyMs,
      errorRate24h: row.errorRate24h === null ? null : Number(row.errorRate24h),
      adminNotes: row.adminNotes,
      circuit: {
        state: row.circuit?.state ?? 'CLOSED',
        openedAt: isoOrNull(row.circuit?.openedAt),
        halfOpenAt: isoOrNull(row.circuit?.halfOpenAt),
        lastErrorClass: row.circuit?.lastErrorClass ?? null,
      },
      routing: [
        ...row.defaultFor.map(({ taskType }) => ({ taskType, role: 'DEFAULT' as const, position: null })),
        ...row.fallbackFor
          .filter(({ configuration }) => configuration.scope === 'PLATFORM')
          .map(({ position, configuration }) => ({
            taskType: configuration.taskType,
            role: 'FALLBACK' as const,
            position,
          })),
      ],
      publicationBlockers: [...new Set(blockers.map((reason) => EXCLUSIONS[reason].code))],
      currentPrices: row.prices.map(priceOf),
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private async people(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.profile.findMany({
      where: { userId: { in: wanted } },
      select: { userId: true, displayName: true },
    });
    return new Map(rows.map(({ userId, displayName }) => [userId, displayName]));
  }
}

function priceOf(row: AiModelPrice) {
  return {
    priceVersion: row.priceVersion,
    unit: row.unit,
    amountMicrosUsd: micros(row.amountMicrosUsd),
    conditions: AiPriceConditionsSchema.safeParse(row.conditions).data ?? {},
    effectiveFrom: iso(row.effectiveFrom),
    effectiveTo: isoOrNull(row.effectiveTo),
    sourceUrl: row.sourceUrl,
    verifiedAt: isoOrNull(row.verifiedAt),
  };
}

const worstCircuit = (states: readonly CircuitState[]): CircuitState =>
  states.reduce<CircuitState>(
    (worst, state) => (CIRCUIT_RANK[state] > CIRCUIT_RANK[worst] ? state : worst),
    'CLOSED',
  );
