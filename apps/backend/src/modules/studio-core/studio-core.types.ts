import type {
  ContentType,
  GateArtifactType,
  GateDecision,
  ProductionGate,
  ProjectStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service';
import type { UserActor } from '../../kernel/context/actor';
import { Registry } from '../../kernel/registry/registry';

/** One exact version of something a person approves. `hash` is `contentHash` of its meaningful fields. */
export interface ArtifactRef {
  type: GateArtifactType;
  id: string;
  hash: string;
  projectId: string | null;
  episodeId: string | null;
  languageCode: string | null;
}

export interface GateCommand {
  gate: ProductionGate;
  artifact: ArtifactRef;
  decision: GateDecision;
  comment: string | null;
  actor: UserActor;
}
export interface SystemGateCommand {
  gate: 'G5_AUTOMATED_QC';
  artifact: ArtifactRef;
  passed: boolean;
  /** The QC report. */
  evidenceId: string;
}

/** Where an artifact stands at one gate. STALE: there was a decision, about a version that is gone. */
export interface GateState {
  state: 'APPROVED' | 'MISSING' | 'REJECTED' | 'STALE';
  /** Null for a decision of the system. */
  decidedById: string | null;
  decidedAt: Date | null;
  comment: string | null;
}

/**
 * Knows one kind of artifact: its content now, and who made it. The gate service asks it inside the transaction, so an
 * approval never binds to something that changed while the reviewer was reading.
 */
export interface ArtifactSource {
  /** Locks the artifact and returns its current hash and its makers. Null when it does not exist. */
  current(tx: Tx, artifact: ArtifactRef): Promise<CurrentArtifact | null>;
}
export interface CurrentArtifact {
  hash: string;
  makerIds: readonly string[];
  /** The number people see, when the artifact has one. */
  version?: number;
}
@Injectable()
export class ArtifactSources extends Registry<ArtifactSource> {
  constructor() {
    super('ArtifactSources');
  }
}

/** Rows of other modules that were made from an artifact. They mark their own rows and return them, so it spreads. */
export interface ArtifactDependant {
  markStale(tx: Tx, changed: ArtifactRef): Promise<ArtifactRef[]>;
}
@Injectable()
export class ArtifactDependants extends Registry<ArtifactDependant> {
  constructor() {
    super('ArtifactDependants');
  }
}

export interface ProjectView {
  id: string;
  seriesId: string | null;
  title: string;
  contentType: ContentType;
  status: ProjectStatus;
  ownerId: string;
  originalLanguageCode: string;
}
