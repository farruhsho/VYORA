import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Clock } from '../../kernel/clock/clock';
import type { DomainEvents } from '../../kernel/events/domain-events';
import { OnDomainEvent } from '../../kernel/events/outbox.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import {
  APPROVAL_MISSING,
  EpisodeContentListeners,
  PublicationChecks,
  type EpisodeContentChange,
  type EpisodeContentListener,
  type PublicationBlocker,
  type PublicationCheck,
  type PublicationFacts,
} from '../catalog/catalog.types';
import { QcService } from '../media/qc.service';
import { RenderService } from '../media/render.service';
import { StreamService } from '../media/stream.service';
import { GatesService } from './gates.service';
import { RightsChecklistService } from './rights-checklist.service';
import { ArtifactSources, type ArtifactRef } from './studio-core.types';

/** The cut of an episode and its rights checklist: what the gates G5, G6 and G8 of an episode decide about. */
@Injectable()
export class EpisodeGates implements OnModuleInit, PublicationCheck, EpisodeContentListener {
  private readonly logger = new Logger(EpisodeGates.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly catalog: CatalogService,
    private readonly stream: StreamService,
    private readonly renders: RenderService,
    private readonly qc: QcService,
    private readonly gates: GatesService,
    private readonly checklists: RightsChecklistService,
    private readonly sources: ArtifactSources,
    private readonly checks: PublicationChecks,
    private readonly listeners: EpisodeContentListeners,
  ) {}

  /** The last G8 decision was voided and none came after it. Public episodes keep their row, so the queue finds them. */
  readonly approvalVoidedAt = Prisma.sql`(SELECT max(g.invalidated_at) FROM gate_approvals g
    WHERE g.episode_id = e.id AND g.gate = 'G8_PUBLICATION' AND g.decision = 'APPROVED'
    HAVING bool_and(g.invalidated_at IS NOT NULL))`;

  onModuleInit(): void {
    this.checks.register('gates', this);
    this.listeners.register('gates', this);
    this.sources.register('VIDEO_ASSET', {
      // Only the cut that viewers would get counts, so a report about an older one changes nothing.
      current: async (tx, { episodeId }) => {
        const facts = episodeId ? await this.catalog.publicationFacts(tx, episodeId) : null;
        return facts?.cutHash ? { hash: facts.cutHash, makerIds: facts.makerIds } : null;
      },
    });
    this.sources.register('RIGHTS_CHECKLIST', {
      current: async (tx, { id }) => {
        await tx.$queryRaw`SELECT id FROM rights_checklists WHERE id = ${id}::uuid FOR UPDATE`;
        const row = await tx.rightsChecklist.findUnique({ where: { id } });
        return (
          row && {
            hash: row.contentHash,
            version: row.version,
            makerIds: row.submittedById ? [row.submittedById] : [],
          }
        );
      },
    });
  }

  /** Null while the episode has no finished video. */
  async cutOf(facts: PublicationFacts): Promise<ArtifactRef | null> {
    const video = facts.videoAssetId ? await this.stream.video(facts.videoAssetId) : null;
    return (
      video && {
        type: 'VIDEO_ASSET',
        id: video.id,
        hash: video.contentHash,
        projectId: facts.projectId,
        episodeId: facts.episodeId,
        languageCode: null,
      }
    );
  }

  /** BR-1001 for an uploaded episode: quality, rights and the decision to publish, all about the current version. */
  async check(tx: Tx, episodeId: string, at?: Date): Promise<PublicationBlocker[]> {
    const facts = await this.catalog.publicationFacts(tx, episodeId, false);
    if (!facts) return [];
    const blockers: PublicationBlocker[] = [];
    const cut = await this.cutOf(facts);
    // A missing video, a missing report and a failed one are blockers of the media module already.
    const report = cut && (await this.qc.latestOfVideo(cut.id, tx));
    const hasPassed = report !== null && report.result !== 'FAIL';
    if (hasPassed && !(await this.gates.isApproved(tx, 'G5_AUTOMATED_QC', cut!))) {
      blockers.push({
        gate: 'G5_AUTOMATED_QC',
        code: 'QC_NOT_RECORDED',
        message: 'The result of the quality check is not recorded yet.',
        subjectId: cut!.id,
      });
    }

    const now = this.clock.now();
    const moment = at ?? (facts.publishAt && facts.publishAt > now ? facts.publishAt : now);
    // What the system checks by itself must still hold when the episode goes live, not only when somebody verified it.
    const problems = await this.checklists.problems(facts, moment);
    for (const [code, keys] of PROBLEMS) {
      const labels = problems.filter(({ key }) => keys.includes(key)).map(({ label }) => label);
      if (labels.length > 0)
        blockers.push({ gate: 'G6_RIGHTS', code, message: labels.join('; '), subjectId: null });
    }
    const checklist = await this.checklists.latest(tx, episodeId);
    const isVerified =
      checklist !== null &&
      (await this.gates.isApproved(tx, 'G6_RIGHTS', await this.checklists.refOf(tx, checklist, facts)));
    if (!isVerified) {
      const message =
        checklist?.status === 'SUBMITTED'
          ? 'The rights checklist waits for verification.'
          : checklist?.status === 'REJECTED'
            ? 'The rights checklist was rejected.'
            : 'The rights checklist is not submitted.';
      blockers.push({
        gate: 'G6_RIGHTS',
        code: APPROVAL_MISSING,
        message,
        subjectId: checklist?.id ?? null,
      });
    }

    if (!cut || !(await this.gates.isApproved(tx, 'G8_PUBLICATION', cut))) {
      blockers.push({
        gate: 'G8_PUBLICATION',
        code: APPROVAL_MISSING,
        message: 'Nobody has approved the publication of this version.',
        subjectId: cut?.id ?? null,
      });
    }
    return blockers;
  }

  /**
   * Another cut voids the quality check and the approval. Other details void only the approval (BR-1003). A cut that
   * comes back brings its quality report along: G5 is about the content, and nothing checks it a second time.
   */
  async changed(tx: Tx, { episodeId, kind, cutHash }: EpisodeContentChange): Promise<void> {
    if (kind === 'DETAILS') {
      await this.gates.invalidate(
        tx,
        { episodeId, gate: 'G8_PUBLICATION' },
        'The details of the episode changed',
      );
      return;
    }
    const replaced = await tx.gateApproval.findMany({
      where: {
        episodeId,
        artifactType: 'VIDEO_ASSET',
        decision: 'APPROVED',
        invalidatedAt: null,
        ...(cutHash ? { artifactHash: { not: cutHash } } : {}),
      },
      distinct: ['artifactHash'],
    });
    for (const { artifactId: id, artifactHash: hash, projectId } of replaced)
      await this.gates.artifactChanged(tx, {
        type: 'VIDEO_ASSET',
        id,
        hash,
        projectId,
        episodeId,
        languageCode: null,
      });
    const facts = await this.catalog.publicationFacts(tx, episodeId, false);
    const report = facts?.videoAssetId ? await this.qc.latestOfVideo(facts.videoAssetId, tx) : null;
    if (facts?.videoAssetId && facts.cutHash && report)
      await this.recordQuality(tx, facts, facts.videoAssetId, facts.cutHash, report);
  }

  /** Gate G5 is the decision of the quality check itself. */
  @OnDomainEvent('render.finished', { id: 'studio-core.quality-gate' })
  async onRenderFinished({ renderJobId, status }: DomainEvents['render.finished']): Promise<void> {
    if (status !== 'SUCCEEDED') return;
    const job = await this.renders.find(renderJobId);
    if (job?.kind !== 'QC_ANALYSIS' || !job.videoAssetId) return;
    const [video, report] = await Promise.all([
      this.stream.video(job.videoAssetId),
      this.qc.latestOfVideo(job.videoAssetId),
    ]);
    if (!video || !report) {
      this.logger.warn({ renderJobId }, 'A quality check ended without a video or a report');
      return;
    }
    await this.prisma.inTransaction(async (tx) => {
      const facts = await this.catalog.publicationFacts(tx, video.episodeId);
      if (facts) await this.recordQuality(tx, facts, video.id, video.contentHash, report);
    });
  }

  private recordQuality(
    tx: Tx,
    facts: PublicationFacts,
    videoAssetId: string,
    hash: string,
    report: { id: string; result: string },
  ): Promise<void> {
    return this.gates.recordSystem(tx, {
      gate: 'G5_AUTOMATED_QC',
      artifact: {
        type: 'VIDEO_ASSET',
        id: videoAssetId,
        hash,
        projectId: facts.projectId,
        episodeId: facts.episodeId,
        languageCode: null,
      },
      passed: report.result !== 'FAIL',
      evidenceId: report.id,
    });
  }
}

/** Blockers of gate G6 from the items of the checklist that the system checks by itself (BR-1015 a, f; BR-1336). */
const PROBLEMS: readonly [code: string, keys: readonly string[]][] = [
  ['RIGHTS_NOT_COVERED', ['assetRights', 'territories']],
  ['AI_DISCLOSURE_MISSING', ['aiDisclosure']],
];
