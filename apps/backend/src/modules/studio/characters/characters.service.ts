import {
  parseSort,
  type Character,
  type CharacterSummary,
  type Page,
  type RouteBody,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Character as CharacterRecord } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { PromptSafetyService } from '../../ai/prompt-safety.service';
import { latinSlug, shortId } from '../../catalog/slugs';
import { GatesService } from '../../studio-core/gates.service';
import { lockScene } from '../shots/shot-access';
import { sceneOutputRef } from '../story/story-artifacts';
import { CharacterAccess, lockCharacter } from './character-access';
import { ADULT_AGE, characterHash } from './character-rules';
import { CHARACTER_INCLUDE, CharacterViews } from './character-views';

type CreateBody = RouteBody<typeof routes.characters.createCharacter>;
type UpdateBody = RouteBody<typeof routes.characters.updateCharacter>;
type ListQuery = RouteQuery<typeof routes.characters.listCharacters>;

/** A series has a handful of characters; at most this many are read before paging in memory. */
const MAX_LISTED = 500;
/** Shots whose takes become outdated when a character in them changes. */
const MADE_STATUSES = ['GENERATED', 'SELECTED'] as const;
const TEXT_FIELDS = ['name', 'role', 'description', 'personality', 'history'] as const;

/** The people of a series («Актёры»): fictional adults with a name, a short look and pictures (brief 4). */
@Injectable()
export class CharactersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly gates: GatesService,
    private readonly safety: PromptSafetyService,
    private readonly access: CharacterAccess,
    private readonly views: CharacterViews,
  ) {}

  async list(actor: UserActor, projectId: string, query: ListQuery): Promise<Page<CharacterSummary>> {
    await this.access.project(actor, projectId, 'studio.project.read');
    const locked = { state: 'LOCKED' as const };
    const rows = await this.prisma.character.findMany({
      where: {
        projectId,
        deletedAt: null,
        ...(query.role ? { role: { in: query.role } } : {}),
        ...(query.status ? { status: { in: query.status } } : {}),
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' as const } } : {}),
        ...(query.locked === undefined
          ? {}
          : { identityVersions: query.locked ? { some: locked } : { none: locked } }),
      },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'asc' },
      take: MAX_LISTED,
    });
    const { field, direction } = parseSort(query.sort);
    const sign = direction === 'asc' ? 1 : -1;
    type Listed = (typeof rows)[number];
    const keyOf = (row: Listed): string => (field === 'name' ? row.name : row[field].toISOString());
    const compare = (a: readonly [string, string], b: readonly [string, string]): number =>
      sign * (a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const cursor = decodeCursor(query.cursor);
    const items = rows
      .sort((a, b) => compare([keyOf(a), a.id], [keyOf(b), b.id]))
      .filter((row) => !cursor || compare([keyOf(row), row.id], [String(cursor[0]), cursor[1]]) > 0);
    const page = toPage(
      items.slice(0, query.limit + 1),
      query.limit,
      (row) => [keyOf(row), row.id],
      ({ id }) => id,
    );
    const full = await this.prisma.character.findMany({
      where: { id: { in: page.items } },
      include: CHARACTER_INCLUDE,
    });
    const byId = new Map(full.map((row) => [row.id, row]));
    return {
      ...page,
      items: await Promise.all(
        page.items.flatMap((id) => {
          const row = byId.get(id);
          return row ? [this.views.summary(row)] : [];
        }),
      ),
    };
  }

  async get(actor: UserActor, characterId: string): Promise<Character> {
    await this.access.character(actor, characterId, 'studio.project.read');
    return this.views.character(characterId);
  }

  /**
   * A character with its first draft look, which holds the age. Only fictional adults: this build has no likeness
   * releases, so a real person is refused whatever the request says (BR-1331).
   */
  async create(actor: UserActor, projectId: string, body: CreateBody): Promise<Character> {
    await this.access.project(actor, projectId, 'studio.project.edit');
    if (body.isRealPerson || body.likenessReleaseId) throw new AppError('CONSENT_RECORD_REQUIRED');
    await this.requireAllowed(body);
    const id = this.crypto.newId();
    const texts = {
      name: body.name,
      role: body.role,
      description: body.description ?? null,
      personality: body.personality ?? null,
      history: body.history ?? null,
    };
    await this.prisma.inTransaction(async (tx) => {
      await this.requireFreeName(tx, projectId, body.name, null);
      const now = this.clock.now();
      const stamps = { createdAt: now, updatedAt: now };
      const slug = `${latinSlug(body.name) || 'character'}-${shortId(id)}`;
      await tx.character.create({
        data: { id, projectId, ...texts, slug, contentHash: characterHash(texts), ...stamps },
      });
      await tx.characterIdentityVersion.create({
        data: {
          id: this.crypto.newId(),
          characterId: id,
          version: 1,
          state: 'DRAFT',
          ageYears: body.ageYears,
          profile: { distinctiveDetails: [], mannerisms: [] },
          visualDescription: texts.description,
          createdById: actor.userId,
          ...stamps,
        },
      });
      this.audit.record(tx, {
        action: 'studio.character.create',
        entityType: 'character',
        entityId: id,
        after: { projectId, name: body.name, role: body.role, ageYears: body.ageYears },
      });
    });
    return this.views.character(id);
  }

  /**
   * Saves the texts and, while the first look is a draft, its age. A real change raises the version, voids an approval of
   * the character (G2) and marks the takes of its scenes STALE (BR-1003). Nothing regenerates.
   */
  async update(actor: UserActor, characterId: string, body: UpdateBody): Promise<Character> {
    await this.access.character(actor, characterId, 'studio.project.edit');
    await this.requireAllowed(body);
    await this.prisma.inTransaction(async (tx) => {
      const before = await lockCharacter(tx, characterId);
      const after = { ...textsOf(before), ...definedTexts(body) };
      const look = await tx.characterIdentityVersion.findFirst({
        where: { characterId },
        orderBy: { version: 'desc' },
        select: { id: true, state: true, ageYears: true },
      });
      const lookIsOpen = look?.state === 'DRAFT' || look?.state === 'CANDIDATE';
      const newAge =
        body.ageYears !== undefined && body.ageYears !== look?.ageYears ? body.ageYears : undefined;
      if (newAge !== undefined && !lookIsOpen) throw new AppError('IDENTITY_LOCKED');
      const hash = characterHash(after);
      const beforeHash = characterHash(textsOf(before));
      if (hash === beforeHash && newAge === undefined) return;
      if (after.name !== before.name)
        await this.requireFreeName(tx, before.projectId, after.name, characterId);
      const now = this.clock.now();
      await tx.character.update({
        where: { id: characterId },
        data: { ...after, status: 'DRAFT', version: before.version + 1, contentHash: hash, updatedAt: now },
      });
      if (look && lookIsOpen)
        await tx.characterIdentityVersion.update({
          where: { id: look.id },
          // An edit of a candidate moves it back to a draft (contract of updateIdentityVersion).
          data: {
            state: 'DRAFT',
            visualDescription: after.description,
            ...(newAge !== undefined ? { ageYears: newAge } : {}),
            updatedAt: now,
          },
        });
      await this.gates.artifactChanged(tx, {
        type: 'CHARACTER',
        id: characterId,
        hash: before.contentHash ?? beforeHash,
        projectId: before.projectId,
        episodeId: null,
        languageCode: null,
      });
      await this.markScenesStale(tx, characterId, now);
      this.audit.record(tx, {
        action: 'studio.character.update',
        entityType: 'character',
        entityId: characterId,
        before: { name: before.name, version: before.version, ageYears: look?.ageYears ?? null },
        after: {
          name: after.name,
          version: before.version + 1,
          ageYears: newAge ?? look?.ageYears ?? null,
        },
      });
    });
    return this.views.character(characterId);
  }

  /**
   * Takes a character out of the series. Its pictures stay in the media library. Refused while something shows it: a
   * scene, a spoken line, or a shot that has one of its pictures (that is how the clip form keeps its actors).
   */
  async delete(actor: UserActor, characterId: string): Promise<void> {
    await this.access.character(actor, characterId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      const character = await lockCharacter(tx, characterId);
      const scenes = await tx.sceneCharacter.count({ where: { characterId } });
      const lines = await tx.dialogueLine.count({ where: { characterId } });
      const shots = await tx.shotReference.count({
        where: {
          asset: { characterReferences: { some: { characterId } } },
          shot: { scene: { projectId: character.projectId } },
        },
      });
      if (scenes + lines + shots > 0) throw new AppError('INVALID_STATE', { currentState: 'IN_SCENES' });
      const now = this.clock.now();
      await tx.character.update({ where: { id: characterId }, data: { deletedAt: now, updatedAt: now } });
      this.audit.record(tx, {
        action: 'studio.character.delete',
        entityType: 'character',
        entityId: characterId,
        before: { projectId: character.projectId, name: character.name, version: character.version },
      });
    });
  }

  /** Adults only, and nothing that the safety rules of the gateway refuse: minors, real people, protected works. */
  private async requireAllowed(body: Partial<CreateBody> | UpdateBody): Promise<void> {
    if (body.ageYears !== undefined && body.ageYears < ADULT_AGE)
      throw new AppError('PROMPT_BLOCKED', { rule: 'MINORS' });
    const verdict = await this.safety.check(body.name, body.description, body.personality, body.history);
    if (!verdict.ok) throw new AppError('PROMPT_BLOCKED', { rule: verdict.rule, word: verdict.word });
  }

  /** Two people with one name in one series cannot be told apart in a prompt. */
  private async requireFreeName(
    tx: Tx,
    projectId: string,
    name: string,
    ownId: string | null,
  ): Promise<void> {
    // Of two tabs that save the same name at once, the second waits here.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`character-names:${projectId}`}, 0))`;
    const others = await tx.character.findMany({
      where: { projectId, deletedAt: null, ...(ownId ? { id: { not: ownId } } : {}) },
      select: { name: true },
    });
    // Compared here, not in SQL: whether the database folds Cyrillic letters depends on its locale.
    const same = (other: { name: string }) => other.name.toLowerCase() === name.toLowerCase();
    if (others.some(same)) throw new AppError('UNIQUE_CONSTRAINT');
  }

  private async markScenesStale(tx: Tx, characterId: string, now: Date): Promise<void> {
    const made = { status: { in: [...MADE_STATUSES] } };
    const scenes = await tx.scene.findMany({
      where: { characters: { some: { characterId } }, shots: { some: made } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of scenes) {
      await lockScene(tx, id);
      const output = (await sceneOutputRef(tx, id))!;
      await tx.shot.updateMany({
        where: { sceneId: id, ...made },
        data: { status: 'STALE', updatedAt: now },
      });
      await tx.scene.update({ where: { id }, data: { status: 'STALE', updatedAt: now } });
      await this.gates.artifactChanged(tx, output);
    }
  }
}

const textsOf = ({ name, role, description, personality, history }: CharacterRecord) => ({
  name,
  role,
  description,
  personality,
  history,
});

/** The texts that the body sets. The others stay as they are. */
const definedTexts = (body: UpdateBody): Partial<ReturnType<typeof textsOf>> =>
  Object.fromEntries(TEXT_FIELDS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
