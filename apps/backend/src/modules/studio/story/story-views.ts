import {
  GenerationSettingsSchema,
  type AiJobSummary,
  type AiResult,
  type AiStaffRef,
  type GateApproval,
  type GateStatus,
  type MediaAssetSummary,
  type ProductionGate,
  type Shot,
  type ShotTake,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type {
  AiModel,
  GateApproval as GateApprovalRow,
  GenerationJob,
  GenerationResult,
  MediaAsset,
  Prisma,
  ReferenceKind,
  Shot as ShotRow,
} from '@prisma/client';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { StorageService } from '../../../kernel/storage/storage.service';
import { iso } from '../../../kernel/util/time';
import { PrismaService } from '../../../prisma/prisma.service';
import { pictureObject } from '../../media/upload/intake.service';
import { readReport } from '../../media/upload/validation';

const THUMBNAIL_TTL_SECONDS = 3600;

/** Jobs that have not reached an end state. */
export const UNFINISHED_JOB_STATUSES = [
  'PENDING_APPROVAL',
  'BLOCKED_BUDGET',
  'QUEUED',
  'SUBMITTING',
  'RUNNING',
  'UNKNOWN_NEEDS_RECONCILE',
] as const satisfies readonly GenerationJob['status'][];

type StaffLookup = (id: string | null) => AiStaffRef | null;

/** What a gate chip needs about the artifact it is about. */
export interface GateSubject {
  id: string;
  version: number;
  hash: string;
  /** State while nobody decided: IN_REVIEW for a frozen script version, READY for a scene with takes. */
  undecided: 'IN_REVIEW' | 'READY' | 'NOT_READY';
  /** Shown while the gate cannot pass. */
  missing: string[];
}

/** Turns rows of the story subset into contract shapes, with names, signed thumbnails and gate chips. */
@Injectable()
export class StoryViews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ports: PortsService,
    private readonly storage: StorageService,
  ) {}

  /** Names of staff members. An unknown id still gets a ref, so a deleted account does not break a list. */
  async staff(ids: readonly (string | null | undefined)[]): Promise<StaffLookup> {
    const known = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
    const refs =
      known.length === 0
        ? new Map()
        : await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(known);
    return (id) => {
      if (id === null) return null;
      const ref = refs.get(id);
      return { id, displayName: ref?.displayName ?? '—' };
    };
  }

  async asset(asset: MediaAsset): Promise<MediaAssetSummary> {
    const pictures = readReport(asset.validationReport).facts.pictures ?? [];
    const thumbnail = asset.status === 'READY' ? pictures[0] : undefined;
    return {
      id: asset.id,
      kind: asset.kind,
      status: asset.status,
      mimeType: asset.mimeType,
      originalFilename: asset.originalFilename,
      sizeBytes: asset.sizeBytes === null ? null : Number(asset.sizeBytes),
      durationMs: asset.durationMs,
      width: asset.width,
      height: asset.height,
      projectId: asset.projectId,
      rightsType: asset.rightsType,
      scanStatus: asset.scanStatus,
      isTest: asset.isTest,
      thumbnailUrl: thumbnail
        ? await this.storage.presignDownload(pictureObject('private', asset.id, thumbnail.width), {
            ttlSeconds: THUMBNAIL_TTL_SECONDS,
          })
        : null,
      createdAt: iso(asset.createdAt),
    };
  }

  approval(row: GateApprovalRow, staff: StaffLookup): GateApproval {
    return {
      id: row.id,
      projectId: row.projectId,
      episodeId: row.episodeId,
      gate: row.gate,
      artifactType: row.artifactType,
      artifactId: row.artifactId,
      languageCode: row.languageCode,
      decision: row.decision,
      comment: row.comment,
      decidedBy: staff(row.decidedById)!,
      decidedAt: iso(row.decidedAt),
      invalidatedAt: row.invalidatedAt ? iso(row.invalidatedAt) : null,
      invalidReason: row.invalidReason,
    };
  }

  /** Newest decision per artifact id, for one gate. */
  async latestDecisions(
    gate: ProductionGate,
    artifactIds: readonly string[],
  ): Promise<Map<string, GateApprovalRow>> {
    if (artifactIds.length === 0) return new Map();
    const rows = await this.prisma.gateApproval.findMany({
      where: { gate, artifactId: { in: [...artifactIds] } },
      orderBy: [{ decidedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    const latest = new Map<string, GateApprovalRow>();
    for (const row of rows) if (!latest.has(row.artifactId)) latest.set(row.artifactId, row);
    return latest;
  }

  /**
   * The chip of one gate. Only a decision about the current hash counts; any later change voids it (BR-1003).
   * `subject` null: there is nothing to decide about yet.
   */
  gate(
    gate: ProductionGate,
    subject: GateSubject | null,
    latest: GateApprovalRow | null,
    staff: StaffLookup,
    missingWhenEmpty: string,
  ): GateStatus {
    const base = {
      gate,
      languageCode: null,
      artifactId: subject?.id ?? null,
      artifactVersion: subject?.version ?? null,
      latestDecision: latest ? this.approval(latest, staff) : null,
    };
    if (!subject) return { ...base, state: 'NOT_READY', missing: [missingWhenEmpty] };
    const isCurrent =
      latest !== null && latest.artifactHash === subject.hash && latest.invalidatedAt === null;
    if (isCurrent && latest.decision === 'APPROVED') return { ...base, state: 'APPROVED', missing: [] };
    if (isCurrent && latest.decision === 'REJECTED')
      return { ...base, state: 'REJECTED', missing: subject.missing };
    if (isCurrent && latest.decision === 'CHANGES_REQUESTED')
      return { ...base, state: 'CHANGES_REQUESTED', missing: subject.missing };
    if (latest !== null && latest.decision === 'APPROVED')
      return { ...base, state: 'INVALIDATED', missing: subject.missing };
    return { ...base, state: subject.undecided, missing: subject.missing };
  }

  job(job: GenerationJob & { selectedModel: Pick<AiModel, 'key'> | null }, staff: StaffLookup): AiJobSummary {
    return {
      id: job.id,
      taskType: job.taskType,
      status: job.status,
      priority: job.priority,
      label: job.taskType,
      projectId: job.projectId,
      episodeId: job.episodeId,
      sceneId: job.sceneId,
      shotId: job.shotId,
      characterId: job.characterId,
      campaignId: job.campaignId,
      localizationJobId: job.localizationJobId,
      selectedModelId: job.selectedModelId,
      modelKey: job.selectedModel?.key ?? null,
      qualityStage: job.qualityStage,
      attemptCount: job.attemptCount,
      maxAttempts: job.maxAttempts,
      progressPct: null,
      estimateMicrosUsd: job.estimateMicrosUsd === null ? null : Number(job.estimateMicrosUsd),
      reservedMicrosUsd: Number(job.reservedMicrosUsd),
      actualCostMicrosUsd: Number(job.actualCostMicrosUsd),
      safetyStatus: job.safetyStatus,
      errorClass: job.errorClass,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      requestedBy: staff(job.requestedById),
      isTest: job.isTest,
      queuedAt: iso(job.queuedAt),
      startedAt: job.startedAt ? iso(job.startedAt) : null,
      nextAttemptAt: job.nextAttemptAt ? iso(job.nextAttemptAt) : null,
      finishedAt: job.finishedAt ? iso(job.finishedAt) : null,
      cancelRequestedAt: job.cancelRequestedAt ? iso(job.cancelRequestedAt) : null,
    };
  }

  async result(result: GenerationResult & { asset: MediaAsset | null }): Promise<AiResult> {
    return {
      id: result.id,
      jobId: result.jobId,
      kind: result.kind,
      asset: result.asset ? await this.asset(result.asset) : null,
      text: result.text,
      json: (result.json ?? null) as AiResult['json'],
      durationMs: result.durationMs,
      width: result.width,
      height: result.height,
      seed: result.seed,
      safetyStatus: result.safetyStatus,
      isSelected: result.isSelected,
      qualityRating: result.qualityRating,
      createdAt: iso(result.createdAt),
    };
  }

  /** Every shot of the scenes, with references, the selected take and the newest unfinished job. */
  async shots(
    scene: { id: string; sceneNumber: number; locationId: string | null; characterIds: string[] },
    rows: readonly ShotRow[],
  ): Promise<Shot[]> {
    if (rows.length === 0) return [];
    const shotIds = rows.map(({ id }) => id);
    const [references, jobs, results] = await Promise.all([
      this.prisma.shotReference.findMany({
        where: { shotId: { in: shotIds } },
        include: { asset: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.generationJob.findMany({
        where: { shotId: { in: shotIds } },
        include: { selectedModel: { select: { key: true } } },
        orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.generationResult.findMany({
        where: { job: { shotId: { in: shotIds } }, kind: 'VIDEO' },
        include: { asset: true, job: { select: { shotId: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const staff = await this.staff(jobs.map(({ requestedById }) => requestedById));
    const jobById = new Map(jobs.map((job) => [job.id, job]));
    return Promise.all(
      rows.map(async (row): Promise<Shot> => {
        const ownResults = results.filter(({ job }) => job.shotId === row.id);
        const selectedIndex = ownResults.findIndex(({ id }) => id === row.selectedResultId);
        const selected = selectedIndex >= 0 ? ownResults[selectedIndex]! : null;
        const activeJob = jobs.find(
          (job) =>
            job.shotId === row.id && (UNFINISHED_JOB_STATUSES as readonly string[]).includes(job.status),
        );
        const settings = GenerationSettingsSchema.safeParse(row.settings);
        return {
          id: row.id,
          sceneId: scene.id,
          sceneNumber: scene.sceneNumber,
          shotNumber: row.shotNumber,
          description: row.description,
          cameraMovement: row.cameraMovement,
          framing: row.framing,
          durationMs: row.durationMs,
          prompt: row.prompt,
          negativePrompt: row.negativePrompt,
          promptState: row.prompt ? 'READY' : row.isPromptRefused ? 'BLOCKED' : 'MISSING',
          settings: settings.success ? settings.data : {},
          references: await Promise.all(
            references
              .filter(({ shotId }) => shotId === row.id)
              .map(async ({ kind, sortOrder, asset }) => ({
                kind: kind as ReferenceKind,
                sortOrder,
                asset: await this.asset(asset),
              })),
          ),
          characterIds: scene.characterIds,
          locationId: scene.locationId,
          status: row.status,
          selectedModelId: row.selectedModelId,
          selectedTake: selected
            ? await this.take(selected, selectedIndex + 1, jobById.get(selected.jobId) ?? null)
            : null,
          activeJob: activeJob ? this.job(activeJob, staff) : null,
          estimateMicrosUsd: null,
        };
      }),
    );
  }

  private async take(
    result: GenerationResult & { asset: MediaAsset | null },
    takeNo: number,
    job: (GenerationJob & { selectedModel: Pick<AiModel, 'key'> | null }) | null,
  ): Promise<ShotTake> {
    const input = (job?.input ?? {}) as Prisma.JsonObject;
    return {
      result: await this.result(result),
      takeNo,
      stage: job?.qualityStage ?? null,
      modelId: job?.selectedModelId ?? null,
      modelKey: job?.selectedModel?.key ?? null,
      actualCostMicrosUsd: job ? Number(job.actualCostMicrosUsd) : 0,
      prompt: typeof input.prompt === 'string' ? input.prompt : null,
      isSelected: result.isSelected,
    };
  }
}
