import type { ProductionGate } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import {
  ArtifactDependants,
  ArtifactSources,
  type ArtifactRef,
  type GateCommand,
  type GateState,
  type SystemGateCommand,
} from './studio-core.types';

/** `decided_by_id` of a decision that the system made. There is no account with this id. */
export const SYSTEM_DECIDER_ID = '00000000-0000-0000-0000-000000000000';

/** What an approval means: one decision about one exact version of one artifact (ARCHITECTURE 13.3). */
@Injectable()
export class GatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly sources: ArtifactSources,
    private readonly dependants: ArtifactDependants,
  ) {}

  /** VERSION_CONFLICT when the artifact is no longer what the reviewer saw. */
  async decide(tx: Tx, { gate, artifact, decision, comment, actor }: GateCommand): Promise<void> {
    const current = await this.current(tx, artifact);
    if (!current) throw notFound('artifact');
    if (current.hash !== artifact.hash)
      throw new AppError('VERSION_CONFLICT', { currentVersion: current.version ?? 0 });
    let flagged = false;
    // Sending back or refusing the own work harms nobody.
    if (decision === 'APPROVED' && current.makerIds.includes(actor.userId)) {
      if (!(await this.settings.getInTx(tx, 'studio.allow_self_approval')))
        throw new AppError('SELF_APPROVAL_FORBIDDEN');
      flagged = true;
    }
    await this.store(tx, gate, artifact, decision, comment, actor.userId, flagged);
  }

  /** Decides gate G5 from a quality report. The same report twice changes nothing. */
  async recordSystem(tx: Tx, { gate, artifact, passed, evidenceId }: SystemGateCommand): Promise<void> {
    const current = await this.current(tx, artifact);
    // Replaced while the check was running: the report is about something that no longer counts.
    if (current?.hash !== artifact.hash) return;
    const comment = `Quality report ${evidenceId}`;
    const latest = await this.latest(tx, gate, artifact);
    if (latest?.comment === comment && latest.invalidatedAt === null) return;
    await this.store(tx, gate, artifact, passed ? 'APPROVED' : 'REJECTED', comment, SYSTEM_DECIDER_ID, false);
  }

  /**
   * True when a valid approval is bound to the hash of `artifact`. Any later decision and any change invalidate the
   * approval before it, so a valid one is always the newest.
   */
  async isApproved(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<boolean> {
    const found = await (tx ?? this.prisma).gateApproval.findFirst({
      where: {
        gate,
        ...sameArtifact(artifact),
        artifactHash: artifact.hash,
        decision: 'APPROVED',
        invalidatedAt: null,
      },
      select: { id: true },
    });
    return found !== null;
  }

  async require(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<void> {
    if (!(await this.isApproved(tx, gate, artifact))) throw new AppError('GATE_NOT_PASSED', { gate });
  }

  /**
   * To call in the transaction of every edit. `artifact` is the version that stopped being current, with its old hash.
   * Voids its approvals, marks the work that was made from it as stale and goes on with what depends on that.
   */
  async artifactChanged(tx: Tx, artifact: ArtifactRef): Promise<void> {
    const seen = new Set<string>();
    const queue = [artifact];
    for (let changed = queue.shift(); changed; changed = queue.shift()) {
      const key = `${changed.type}:${changed.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await this.invalidate(tx, sameVersion(changed), 'The content changed');
      await tx.$executeRaw`
        UPDATE production_stage_runs SET state = 'STALE', stale_at = ${this.clock.now()}, updated_at = ${this.clock.now()}
        WHERE state = 'SUCCEEDED' AND project_id = ${changed.projectId}::uuid
          AND EXISTS (SELECT 1 FROM jsonb_each_text(input_hashes) input WHERE input.value = ${changed.hash})`;
      for (const dependant of this.dependants.values())
        queue.push(...(await dependant.markStale(tx, changed)));
    }
  }

  /** Voids the valid approvals that match and tells everybody who relied on them. */
  async invalidate(tx: Tx, where: Prisma.GateApprovalWhereInput, reason: string): Promise<void> {
    for (const { gate, artifactType: type, artifactId: id, artifactHash: hash } of await this.void(
      tx,
      where,
      reason,
    ))
      await this.outbox.publish(tx, 'artifact.stale', { gate, artifact: { type, id, hash } });
  }

  /** For screens. `about` null: nothing to decide about yet, only older decisions of the episode can exist. */
  async stateOf(gate: ProductionGate, episodeId: string, about: ArtifactRef | null): Promise<GateState> {
    const latest =
      (about && (await this.latest(this.prisma, gate, about))) ??
      (await this.prisma.gateApproval.findFirst({ where: { gate, episodeId }, orderBy: NEWEST }));
    if (!latest) return { state: 'MISSING', decidedById: null, decidedAt: null, comment: null };
    const isCurrent = about !== null && latest.artifactHash === about.hash && latest.invalidatedAt === null;
    return {
      state: !isCurrent ? 'STALE' : latest.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
      decidedById: latest.decidedById === SYSTEM_DECIDER_ID ? null : latest.decidedById,
      decidedAt: latest.decidedAt,
      comment: latest.comment,
    };
  }

  private async void(tx: Tx, where: Prisma.GateApprovalWhereInput, invalidReason: string) {
    const valid = await tx.gateApproval.findMany({
      where: { ...where, decision: 'APPROVED', invalidatedAt: null },
    });
    await tx.gateApproval.updateMany({
      where: { id: { in: valid.map(({ id }) => id) } },
      data: { invalidatedAt: this.clock.now(), invalidReason },
    });
    return valid;
  }

  private current(tx: Tx, artifact: ArtifactRef) {
    const source = this.sources.get(artifact.type);
    if (!source) throw new Error(`Nobody registered the artifact type ${artifact.type}`);
    return source.current(tx, artifact);
  }

  private latest(db: Tx, gate: ProductionGate, artifact: ArtifactRef) {
    return db.gateApproval.findFirst({
      where: { gate, ...sameArtifact(artifact), artifactHash: artifact.hash },
      orderBy: NEWEST,
    });
  }

  private async store(
    tx: Tx,
    gate: ProductionGate,
    artifact: ArtifactRef,
    decision: GateCommand['decision'],
    comment: string | null,
    decidedById: string,
    flagged: boolean,
  ): Promise<void> {
    const { type, id: artifactId, hash, projectId, episodeId, languageCode } = artifact;
    await this.void(tx, { gate, ...sameArtifact(artifact) }, 'Decided again');
    const id = this.crypto.newId();
    const now = this.clock.now();
    await tx.gateApproval.create({
      data: {
        id,
        projectId,
        episodeId,
        gate,
        artifactType: type,
        artifactId,
        artifactHash: hash,
        languageCode,
        decision,
        comment,
        decidedById,
        decidedAt: now,
      },
    });
    this.audit.record(tx, {
      action: 'studio.gate.decide',
      entityType: 'gate_approval',
      entityId: id,
      after: { gate, artifactType: type, artifactId, hash, episodeId, languageCode, decision },
      ...(comment ? { reasonText: comment.slice(0, 1000) } : {}),
      flagged,
    });
    await this.outbox.publish(tx, 'gate.decided', {
      gate,
      artifact: { type, id: artifactId, hash },
      decision,
    });
  }
}

/** Two decisions of one moment keep their order, because the ids are sorted by time too. */
const NEWEST = [
  { decidedAt: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.GateApprovalOrderByWithRelationInput[];

/**
 * A cut is its hash: packaging the same cut again makes another row with the same content, and its approvals stay. Every
 * other artifact is the row.
 */
const sameArtifact = ({ type, id, episodeId, languageCode }: ArtifactRef): Prisma.GateApprovalWhereInput => ({
  artifactType: type,
  languageCode,
  ...(type === 'VIDEO_ASSET' ? { episodeId } : { artifactId: id }),
});
/** The version that stopped counting. Of a cut only its content, so the decisions about the cut that came back stay. */
const sameVersion = (artifact: ArtifactRef): Prisma.GateApprovalWhereInput => ({
  ...sameArtifact(artifact),
  ...(artifact.type === 'VIDEO_ASSET' ? { artifactHash: artifact.hash } : {}),
});
