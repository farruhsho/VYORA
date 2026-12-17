import type {
  AdminPublicationReview,
  AdminPublishEpisodeRequest,
  AdminPublishingItem,
  AdminRequestChangesRequest,
  AdminScheduleEpisodeRequest,
  AdminVerifyRightsRequest,
  EpisodeStatus,
  MediaEpisode,
  Page,
  PermissionName,
  ProductionGate,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../../kernel/ports/ports';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { contentHash } from '../../../kernel/util/canonical-json';
import { isoOrNull } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { CatalogService } from '../../catalog/catalog.service';
import type { PublicationBlocker, PublicationFacts } from '../../catalog/catalog.types';
import { EpisodesService } from '../../catalog/episodes.service';
import { PublishingQueueService } from '../../catalog/publishing-queue.service';
import { EpisodeMediaService } from '../../media/episode-media.service';
import type { TrackRef } from '../../media/media.types';
import { QcService } from '../../media/qc.service';
import { TracksService } from '../../media/tracks.service';
import { EpisodeGates } from '../../studio-core/episode-gates';
import { GatesService } from '../../studio-core/gates.service';
import { RightsChecklistService } from '../../studio-core/rights-checklist.service';
import type { ArtifactRef } from '../../studio-core/studio-core.types';

type GateRow = AdminPublicationReview['gates'][number];
type Staff = (id: string | null) => AdminPublicationReview['producer'];

/** States in which the reviewer can still say no. */
const UNDECIDED: ReadonlySet<EpisodeStatus> = new Set([
  'READY_FOR_REVIEW',
  'APPROVED',
  'SCHEDULED',
  'SCHEDULE_FAILED',
]);
const REVIEW = ['content.publish', 'studio.rights.verify'] as const satisfies readonly PermissionName[];
const PRODUCTION_GATES: readonly ProductionGate[] = [
  'G1_SCRIPT',
  'G2_CHARACTER',
  'G3_STORYBOARD',
  'G4_SCENE_OUTPUT',
];

/** Gate G8: the last decision before viewers see an episode (A34). */
@Injectable()
export class PublicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly ports: PortsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly episodes: EpisodesService,
    private readonly waiting: PublishingQueueService,
    private readonly qc: QcService,
    private readonly tracks: TracksService,
    private readonly gates: GatesService,
    private readonly episodeGates: EpisodeGates,
    private readonly checklists: RightsChecklistService,
    private readonly modules: ModuleRef,
  ) {}

  async queue(
    query: RouteQuery<typeof routes.admin.listPublishingQueue>,
  ): Promise<Page<AdminPublishingItem>> {
    const { items, nextCursor } = await this.waiting.list(query);
    const staff = await this.staff(items.map((row) => row.submittedById ?? row.ownerUserId));
    const rows: AdminPublishingItem[] = [];
    for (const { submittedById, ownerUserId, submittedAt, publishAt, ...row } of items) {
      // The approval itself is what the queue waits for, so it does not count as missing.
      const blockers =
        row.kind === 'EPISODE'
          ? (await this.catalog.publicationBlockers(this.prisma, row.episode.id)).filter(isNotTheDecision)
          : [];
      rows.push({
        ...row,
        producer: staff(submittedById ?? ownerUserId),
        submittedAt: isoOrNull(submittedAt),
        publishAt: isoOrNull(publishAt),
        blockers: blockers.length,
      });
    }
    return { items: rows, nextCursor };
  }

  async review(actor: UserActor, episodeId: string): Promise<AdminPublicationReview> {
    const facts = await this.catalog.publicationFacts(this.prisma, episodeId, false);
    if (!facts) throw notFound('episode');
    const [episode, media, cut, checklist, blockers, allowsSelf] = await Promise.all([
      this.episodes.get(actor, episodeId),
      this.mediaOf(actor, episodeId),
      this.episodeGates.cutOf(facts),
      this.checklists.latest(this.prisma, episodeId),
      this.catalog.publicationBlockers(this.prisma, episodeId),
      this.settings.get('studio.allow_self_approval'),
    ]);
    const items = checklist && (await this.checklists.itemsOf(checklist, facts));
    const rightsRef = checklist && (await this.checklists.refOf(this.prisma, checklist, facts));
    const [quality, rights, publication] = await Promise.all([
      this.gates.stateOf('G5_AUTOMATED_QC', episodeId, cut),
      this.gates.stateOf('G6_RIGHTS', episodeId, rightsRef),
      this.gates.stateOf('G8_PUBLICATION', episodeId, cut),
    ]);
    const producerId = facts.submittedById ?? facts.makerIds[0] ?? null;
    const staff = await this.staff([
      producerId,
      rights.decidedById,
      publication.decidedById,
      checklist?.submittedById ?? null,
    ]);
    const row = (gate: ProductionGate, { state, decidedById, decidedAt }: typeof quality): GateRow => ({
      gate,
      state,
      languageCode: null,
      decidedBy: staff(decidedById),
      decidedAt: isoOrNull(decidedAt),
    });
    return {
      episode,
      media,
      producer: staff(producerId),
      contentHash: versionOf(facts, cut),
      gates: [
        ...PRODUCTION_GATES.map((gate): GateRow => ({
          gate,
          state: facts.projectId === null ? 'NOT_REQUIRED' : 'MISSING',
          languageCode: null,
          decidedBy: null,
          decidedAt: null,
        })),
        row('G5_AUTOMATED_QC', quality),
        row('G6_RIGHTS', rights),
        ...languageGates(media, facts.originalLanguageCode),
        row('G8_PUBLICATION', publication),
      ],
      rightsChecklist: checklist &&
        items && {
          id: checklist.id,
          version: checklist.version,
          status: checklist.status,
          items: items.map(({ key, confirmed, note, automatic }) => ({
            key,
            isOk: confirmed && automatic.result !== 'FAIL',
            detail:
              [...automatic.problems.map(({ label }) => label), ...(note ? [note] : [])].join('\n') || null,
          })),
          submittedBy: staff(checklist.submittedById),
          submittedAt: isoOrNull(checklist.submittedAt),
        },
      // Only what the studio makes has a cost, and the studio cannot add it up yet.
      cost: null,
      blockers: blockers.filter(isNotTheDecision).map(({ gate, message }) => ({ gate, message })),
      selfApproval: !facts.makerIds.includes(actor.userId) ? 'NO' : allowsSelf ? 'FLAGGED' : 'FORBIDDEN',
    };
  }

  async verifyRights(
    actor: UserActor,
    episodeId: string,
    request: AdminVerifyRightsRequest,
  ): Promise<AdminPublicationReview> {
    await this.prisma.inTransaction((tx) => this.checklists.verify(tx, actor, episodeId, request));
    return this.review(actor, episodeId);
  }

  /** Publishes the episode, or new languages of an episode that is already public. */
  async publish(
    actor: UserActor,
    episodeId: string,
    { contentHash: version, trackIds, comment }: AdminPublishEpisodeRequest,
  ): Promise<AdminPublicationReview> {
    await this.prisma.inTransaction(async (tx) => {
      const { facts, cut } = await this.lockVersion(tx, episodeId, version);
      // Now, also for an episode that was scheduled for later: its licence may start in between.
      const at = this.clock.now();
      const isChanged = await this.approve(tx, actor, facts, cut, { version, trackIds, comment, at });
      if (facts.status !== 'PUBLISHED') {
        await this.catalog.transitionEpisode(tx, episodeId, 'PUBLISHED', reasonOf(comment));
      } else if (isChanged) {
        this.catalog.forget(tx, facts.seriesId);
      } else {
        throw new AppError('INVALID_STATE', { currentState: facts.status });
      }
    });
    return this.review(actor, episodeId);
  }

  /** All conditions are checked again at the moment itself by `catalog.publish-due` (BR-1009). */
  async schedule(
    actor: UserActor,
    episodeId: string,
    { contentHash: version, trackIds, comment, publishAt }: AdminScheduleEpisodeRequest,
  ): Promise<AdminPublicationReview> {
    await this.prisma.inTransaction(async (tx) => {
      const { facts, cut } = await this.lockVersion(tx, episodeId, version);
      const at = new Date(publishAt);
      await this.approve(tx, actor, facts, cut, { version, trackIds, comment, at });
      await this.catalog.transitionEpisode(tx, episodeId, 'SCHEDULED', {
        publishAt: at,
        ...reasonOf(comment),
      });
    });
    return this.review(actor, episodeId);
  }

  /** The approval stays, so the episode can be published or scheduled again without another decision (BR-1016). */
  async unschedule(actor: UserActor, episodeId: string): Promise<AdminPublicationReview> {
    await this.prisma.inTransaction(async (tx) => {
      const facts = await this.catalog.publicationFacts(tx, episodeId);
      if (!facts) throw notFound('episode');
      if (facts.status !== 'SCHEDULED') throw new AppError('INVALID_STATE', { currentState: facts.status });
      const blockers = await this.catalog.publicationBlockers(tx, episodeId);
      const to =
        blockers.length === 0 ? 'APPROVED' : blockers.every(isApproval) ? 'READY_FOR_REVIEW' : 'DRAFT';
      await this.catalog.transitionEpisode(tx, episodeId, to, {
        reason: 'The schedule was cancelled',
        action: 'unschedule',
      });
    });
    return this.review(actor, episodeId);
  }

  async requestChanges(
    actor: UserActor,
    episodeId: string,
    { contentHash: version, comment }: AdminRequestChangesRequest,
  ): Promise<AdminPublicationReview> {
    await this.prisma.inTransaction(async (tx) => {
      const { facts, cut } = await this.lockVersion(tx, episodeId, version);
      if (!UNDECIDED.has(facts.status)) throw new AppError('INVALID_STATE', { currentState: facts.status });
      // Without a cut there is nothing that a decision could bind to. The comment is still in the audit log.
      if (cut) {
        await this.gates.decide(tx, {
          gate: 'G8_PUBLICATION',
          artifact: cut,
          decision: 'CHANGES_REQUESTED',
          comment,
          actor,
        });
      }
      await this.catalog.transitionEpisode(tx, episodeId, 'DRAFT', { reason: comment });
    });
    return this.review(actor, episodeId);
  }

  /** APPROVAL_VOID when the episode is no longer what the reviewer saw. */
  private async lockVersion(tx: Tx, episodeId: string, version: string) {
    const facts = await this.catalog.publicationFacts(tx, episodeId);
    if (!facts) throw notFound('episode');
    const cut = await this.episodeGates.cutOf(facts);
    if (versionOf(facts, cut) !== version) throw new AppError('APPROVAL_VOID');
    return { facts, cut };
  }

  /**
   * G8, after every other condition (BR-1001). An approval that is still valid counts again (BR-1016). False when there
   * was nothing left to approve.
   */
  private async approve(
    tx: Tx,
    actor: UserActor,
    facts: PublicationFacts,
    cut: ArtifactRef | null,
    request: { version: string; trackIds: readonly string[]; comment: string | undefined; at?: Date },
  ): Promise<boolean> {
    const { episodeId, status, originalLanguageCode: original } = facts;
    if (status === 'DRAFT') throw new AppError('INVALID_STATE', { currentState: status });
    const blockers = await this.catalog.publicationBlockers(tx, episodeId, request.at);
    const blocker = blockers.find(isNotTheDecision);
    // A blocker without a gate is a fact of the file, which the quality gate covers.
    if (blocker || !cut) throw new AppError('GATE_NOT_PASSED', { gate: blocker?.gate ?? 'G5_AUTOMATED_QC' });
    const isApproved = await this.gates.isApproved(tx, 'G8_PUBLICATION', cut);
    if (!isApproved) {
      await this.gates.decide(tx, {
        gate: 'G8_PUBLICATION',
        artifact: cut,
        decision: 'APPROVED',
        comment: request.comment || null,
        actor,
      });
    }
    const languages = await this.publishTracks(tx, actor, facts, request.trackIds);
    const [report, checklist] = await Promise.all([
      this.qc.latestOfVideo(cut.id, tx),
      this.checklists.latest(tx, episodeId),
    ]);
    // What exactly was approved, for later questions (BR-1008). The decision itself is in `gate_approvals`.
    this.audit.record(tx, {
      action: 'studio.publication.approve',
      entityType: 'episode',
      entityId: episodeId,
      after: {
        contentHash: request.version,
        videoAssetId: cut.id,
        languages: status === 'PUBLISHED' ? languages : [original, ...languages],
        qcReportId: report?.id ?? null,
        rightsChecklistId: checklist?.id ?? null,
        cost: null,
      },
      ...(request.comment ? { reasonText: request.comment } : {}),
    });
    return !isApproved || languages.length > 0;
  }

  /**
   * Makes approved tracks public and returns their languages. Nobody reaches the tracks of an episode before the episode
   * itself is public, so those of a scheduled episode need no moment of their own. The original language comes first
   * (BR-1104).
   */
  private async publishTracks(
    tx: Tx,
    actor: UserActor,
    { episodeId, status, originalLanguageCode }: PublicationFacts,
    trackIds: readonly string[],
  ): Promise<string[]> {
    if (trackIds.length === 0) return [];
    const { audioTracks, subtitleTracks } = await this.mediaOf(actor, episodeId);
    const languages = new Set<string>();
    if (status !== 'PUBLISHED') await this.tracks.publishOriginal(tx, episodeId, actor.userId);
    for (const id of new Set(trackIds)) {
      const audio = audioTracks.find((track) => track.id === id);
      const track = audio ?? subtitleTracks.find((subtitles) => subtitles.id === id);
      if (!track) {
        throw new AppError('VALIDATION_FAILED', [
          {
            path: 'body.trackIds',
            code: 'custom',
            message: 'One of these tracks does not belong to the episode',
          },
        ]);
      }
      const { languageCode, state } = track;
      if (state === 'PUBLISHED' || (status !== 'PUBLISHED' && languageCode === originalLanguageCode))
        continue;
      if (state !== 'APPROVED') throw new AppError('INVALID_STATE', { currentState: state });
      // Reads the track again under a lock, so a state that changed meanwhile is not a problem.
      const ref: TrackRef = { type: audio ? 'AUDIO' : 'SUBTITLE', id };
      await this.tracks.transition(tx, ref, 'PUBLISHED', { userId: actor.userId });
      languages.add(languageCode);
    }
    return [...languages].sort();
  }

  /** `MediaModule` does not export this service yet, so it cannot be a constructor parameter. */
  private mediaOf(actor: UserActor, episodeId: string): Promise<MediaEpisode> {
    return this.modules.get(EpisodeMediaService, { strict: false }).get(actor, episodeId, REVIEW);
  }

  private async staff(ids: readonly (string | null)[]): Promise<Staff> {
    const known = ids.filter((id): id is string => id !== null);
    const refs = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(known);
    return (id) => {
      const ref = id === null ? undefined : refs.get(id);
      return ref ? { id: ref.id, displayName: ref.displayName } : null;
    };
  }
}

const isNotTheDecision = ({ gate }: PublicationBlocker): boolean => gate !== 'G8_PUBLICATION';
const isApproval = ({ code }: PublicationBlocker): boolean => code === 'APPROVAL_MISSING';
const reasonOf = (comment: string | undefined) => (comment ? { reason: comment } : {});

/** What the reviewer looks at: the cut and everything that viewers read about it. */
const versionOf = ({ detailsHash }: PublicationFacts, cut: ArtifactRef | null): string =>
  contentHash({ cut: cut?.hash ?? null, details: detailsHash });

/**
 * Gate G7 of every other language. A track becomes APPROVED only through it, so the state of the newest version of each
 * track tells where the language stands.
 */
function languageGates({ audioTracks, subtitleTracks }: MediaEpisode, original: string): GateRow[] {
  const languages = new Map<string, Map<string, MediaEpisode['audioTracks' | 'subtitleTracks'][number]>>();
  for (const track of [...audioTracks, ...subtitleTracks]) {
    const { languageCode, kind, version, state } = track;
    if (languageCode === original || state === 'UNPUBLISHED') continue;
    const newest = languages.get(languageCode) ?? new Map();
    if ((newest.get(kind)?.version ?? 0) < version) newest.set(kind, track);
    languages.set(languageCode, newest);
  }
  return [...languages].map(([languageCode, newest]) => {
    const tracks = [...newest.values()];
    const isDone = tracks.every(({ state }) => state === 'APPROVED' || state === 'PUBLISHED');
    const isRefused = tracks.some(({ state }) => state === 'CHANGES_REQUESTED');
    const moments = tracks.flatMap(({ approvedAt }) => approvedAt ?? []).sort();
    return {
      gate: 'G7_LANGUAGE_VERSION',
      state: isDone ? 'APPROVED' : isRefused ? 'REJECTED' : 'MISSING',
      languageCode,
      decidedBy: null,
      decidedAt: (isDone && moments.at(-1)) || null,
    };
  });
}
