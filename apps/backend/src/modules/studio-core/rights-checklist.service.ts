import {
  RightsChecklistItemKeySchema,
  type PermissionName,
  type RightsChecklist,
  type RouteBody,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, RightsChecklist as ChecklistRow } from '@prisma/client';
import { z } from 'zod';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';
import { contentHash } from '../../kernel/util/canonical-json';
import { isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import type { GeoRule, PublicationFacts } from '../catalog/catalog.types';
import { ContentScope, holdsAll } from '../catalog/content-scope';
import type { RightsCoverage } from '../rights/rights.types';
import { RightsService } from '../rights/rights.service';
import { GatesService } from './gates.service';
import type { ArtifactRef } from './studio-core.types';

type ItemKey = RightsChecklist['items'][number]['key'];
type Automatic = RightsChecklist['items'][number]['automatic'];

const KEYS = RightsChecklistItemKeySchema.options;
const StoredItemsSchema = z.partialRecord(
  RightsChecklistItemKeySchema,
  z.object({ confirmed: z.boolean(), note: z.string().nullable() }),
);
type StoredItems = z.infer<typeof StoredItemsSchema>;

const PASS: Automatic = { result: 'PASS', problems: [] };
const unchecked = (label: string): Automatic => ({ result: 'WARN', problems: [{ label, entityId: null }] });
const failed = (labels: readonly string[]): Automatic => ({
  result: 'FAIL',
  problems: labels.map((label) => ({ label, entityId: null })),
});

/** Gate G6: what must be true about rights before an episode is published, confirmed by the producer (BR-1015). */
@Injectable()
export class RightsChecklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly ports: PortsService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly scope: ContentScope,
    private readonly rights: RightsService,
    private readonly gates: GatesService,
  ) {}

  async get(actor: UserActor, episodeId: string): Promise<RightsChecklist> {
    if (!holdsAll(actor, ['studio.rights.verify']))
      await this.requireAccess(this.prisma, actor, episodeId, 'studio.project.read');
    return this.view(episodeId);
  }

  async set(
    actor: UserActor,
    episodeId: string,
    { items }: RouteBody<typeof routes.studio.setRightsChecklist>,
  ): Promise<RightsChecklist> {
    await this.prisma.inTransaction(async (tx) => {
      await this.facts(tx, episodeId, true);
      await this.requireAccess(tx, actor, episodeId, 'studio.project.edit');
      const latest = await this.latest(tx, episodeId);
      const stored = latest ? itemsOf(latest) : {};
      for (const { key, confirmed, note } of items) {
        const before = stored[key];
        stored[key] = { confirmed, note: note === undefined ? (before?.note ?? null) : note };
      }
      const data = { items: stored, contentHash: contentHash(stored) };
      if (latest?.status === 'DRAFT') {
        await tx.rightsChecklist.update({ where: { id: latest.id }, data });
        return;
      }
      // What somebody submitted or verified stays as it was. The change starts the next version, without an approval.
      const version = (latest?.version ?? 0) + 1;
      await tx.rightsChecklist.create({
        data: { id: this.idOf(episodeId, version), episodeId, version, ...data },
      });
      if (latest) await this.gates.artifactChanged(tx, await this.refOf(tx, latest));
    });
    return this.view(episodeId);
  }

  /** Needs every item confirmed, and nothing that the system knows to be wrong. */
  async submit(actor: UserActor, episodeId: string): Promise<RightsChecklist> {
    await this.prisma.inTransaction(async (tx) => {
      const facts = await this.facts(tx, episodeId, true);
      await this.requireAccess(tx, actor, episodeId, 'studio.project.edit');
      const latest = await this.latest(tx, episodeId);
      if (latest?.status !== 'DRAFT')
        throw new AppError('INVALID_STATE', { currentState: latest?.status ?? 'EMPTY' });
      const stored = itemsOf(latest);
      const automatic = await this.automatic(facts);
      const open = KEYS.flatMap((key) => [
        ...(stored[key]?.confirmed ? [] : [{ path: key, message: 'This item is not confirmed' }]),
        ...(automatic[key].result === 'FAIL'
          ? automatic[key].problems.map(({ label }) => ({ path: key, message: label }))
          : []),
      ]);
      if (open.length > 0)
        throw new AppError(
          'VALIDATION_FAILED',
          open.map(({ path, message }) => ({ path: `items.${path}`, code: 'custom', message })),
        );
      const now = this.clock.now();
      await tx.rightsChecklist.update({
        where: { id: latest.id },
        data: { status: 'SUBMITTED', submittedById: actor.userId, submittedAt: now },
      });
      this.audit.record(tx, {
        action: 'studio.rights-checklist.submit',
        entityType: 'rights_checklist',
        entityId: latest.id,
        after: { episodeId, version: latest.version, contentHash: latest.contentHash },
      });
    });
    return this.view(episodeId);
  }

  /** The decision about gate G6. APPROVAL_VOID when the producer changed the checklist since the reviewer opened it. */
  async verify(
    tx: Tx,
    actor: UserActor,
    episodeId: string,
    request: RouteBody<typeof routes.admin.verifyRightsChecklist>,
  ): Promise<void> {
    const facts = await this.facts(tx, episodeId, true);
    const latest = await this.latest(tx, episodeId);
    if (latest?.id !== request.checklistId) throw new AppError('APPROVAL_VOID');
    if (latest.status !== 'SUBMITTED') throw new AppError('INVALID_STATE', { currentState: latest.status });
    const isVerified = request.decision === 'VERIFY';
    if (isVerified) {
      const automatic = await this.automatic(facts);
      // A licence can end while the checklist waits.
      if (KEYS.some((key) => automatic[key].result === 'FAIL'))
        throw new AppError('INVALID_STATE', { currentState: 'PROBLEMS_FOUND' });
    }
    await this.gates.decide(tx, {
      gate: 'G6_RIGHTS',
      artifact: await this.refOf(tx, latest, facts),
      decision: isVerified ? 'APPROVED' : 'REJECTED',
      comment: request.comment || null,
      actor,
    });
    await tx.rightsChecklist.update({
      where: { id: latest.id },
      data: {
        status: isVerified ? 'VERIFIED' : 'REJECTED',
        verifiedById: actor.userId,
        verifiedAt: this.clock.now(),
      },
    });
  }

  latest(db: Tx, episodeId: string): Promise<ChecklistRow | null> {
    return db.rightsChecklist.findFirst({ where: { episodeId }, orderBy: { version: 'desc' } });
  }

  async refOf(
    db: Tx,
    checklist: ChecklistRow,
    facts?: Pick<PublicationFacts, 'projectId'>,
  ): Promise<ArtifactRef> {
    const { id, episodeId, contentHash: hash } = checklist;
    const { projectId } = facts ?? (await this.facts(db, episodeId, false));
    return { type: 'RIGHTS_CHECKLIST', id, hash, projectId, episodeId, languageCode: null };
  }

  /** What the system finds wrong at `at`, for the checks at the moment of publication (BR-1009). */
  async problems(facts: PublicationFacts, at: Date): Promise<{ key: ItemKey; label: string }[]> {
    const automatic = await this.automatic(facts, at);
    return KEYS.flatMap((key) =>
      automatic[key].result === 'FAIL' ? automatic[key].problems.map(({ label }) => ({ key, label })) : [],
    );
  }

  /** Every item with what the producer said and what the system found. */
  async itemsOf(checklist: ChecklistRow | null, facts: PublicationFacts): Promise<RightsChecklist['items']> {
    const stored = checklist ? itemsOf(checklist) : {};
    const automatic = await this.automatic(facts);
    return KEYS.map((key) => ({
      key,
      confirmed: stored[key]?.confirmed ?? false,
      note: stored[key]?.note ?? null,
      automatic: automatic[key],
    }));
  }

  private async view(episodeId: string): Promise<RightsChecklist> {
    const facts = await this.facts(this.prisma, episodeId, false);
    const row = await this.latest(this.prisma, episodeId);
    const items = await this.itemsOf(row, facts);
    // Nobody has written anything yet: the empty first version, with the id that it will get.
    if (!row)
      return {
        id: this.idOf(episodeId, 1),
        episodeId,
        version: 1,
        status: 'DRAFT',
        items,
        submittedBy: null,
        submittedAt: null,
        verifiedBy: null,
        verifiedAt: null,
        comment: null,
      };
    const people = [row.submittedById, row.verifiedById].filter((id): id is string => id !== null);
    const refs = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(people);
    const person = (id: string | null) => {
      const ref = id === null ? undefined : refs.get(id);
      return ref ? { id: ref.id, displayName: ref.displayName } : null;
    };
    const decision = row.verifiedAt
      ? await this.gates.stateOf('G6_RIGHTS', episodeId, await this.refOf(this.prisma, row, facts))
      : null;
    return {
      id: row.id,
      episodeId,
      version: row.version,
      status: row.status,
      items,
      submittedBy: person(row.submittedById),
      submittedAt: isoOrNull(row.submittedAt),
      verifiedBy: person(row.verifiedById),
      verifiedAt: isoOrNull(row.verifiedAt),
      comment: decision?.comment ?? null,
    };
  }

  /**
   * What the system can find out by itself. It knows the licences of the files and the flags of the title. Consents and
   * models belong to productions; the studio adds them with its own publication check.
   */
  private async automatic(
    facts: PublicationFacts,
    at: Date = facts.publishAt ?? this.clock.now(),
  ): Promise<Record<ItemKey, Automatic>> {
    const coverage = await this.rights.coverage({ type: 'EPISODE', episodeId: facts.episodeId }, at);
    const outside = uncovered(facts.geo, coverage.territories);
    const isMade = facts.isAiGenerated;
    const disclosure = facts.aiDisclosure;
    return {
      assetRights: coverage.ok ? PASS : failed(coverage.problems),
      territories: outside === null ? PASS : failed([outside]),
      noUnlicensedMusic: unchecked('The system cannot hear whose music it is'),
      voiceConsents: isMade ? unchecked('No record shows which voices were used') : PASS,
      likenessReleases: unchecked('The system cannot see whether a real person is shown'),
      aiModelsCommercial: isMade ? unchecked('No record shows which models were used') : PASS,
      aiDisclosure:
        isMade && !(disclosure?.video || disclosure?.audio)
          ? failed(['The episode is marked as made with AI, but the title has no AI disclosure'])
          : PASS,
      trademarkCheck: unchecked('The system cannot check names and brands'),
    };
  }

  private async requireAccess(
    db: Tx,
    actor: UserActor,
    episodeId: string,
    permission: PermissionName,
  ): Promise<void> {
    const episode = await this.catalog.ownership(db, episodeId);
    if (!episode) throw notFound('episode');
    // Whoever manages the title may fill in its checklist, in the studio or in the panel.
    await this.scope.requireEdit(actor, episode, 'episode', [permission, 'content.edit']);
  }

  private async facts(db: Tx, episodeId: string, lock: boolean): Promise<PublicationFacts> {
    const facts = await this.catalog.publicationFacts(db, episodeId, lock);
    if (!facts) throw notFound('episode');
    return facts;
  }

  private idOf(episodeId: string, version: number): string {
    return this.crypto.derivedId(`rights-checklist:${episodeId}:${version}`);
  }
}

/** A row is written only by this service, so a damaged one is a fault that must not pass as "confirmed". */
const itemsOf = (row: { items: Prisma.JsonValue }): StoredItems => StoredItemsSchema.parse(row.items);

/** Why the licences do not cover every country where the episode will be shown, or null. */
export function uncovered(geo: GeoRule, territories: RightsCoverage['territories']): string | null {
  if (territories === 'WORLDWIDE') return null;
  const licensed = new Set(territories);
  if (geo.mode !== 'ALLOW_LIST')
    return `The files are licensed for ${territories.join(', ') || 'no country'} only. Limit the countries of the episode to them`;
  const outside = geo.countries.filter((country) => !licensed.has(country));
  return outside.length === 0 ? null : `The files are not licensed for ${outside.join(', ')}`;
}
