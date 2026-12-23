import type { CharacterReference, Page, RouteBody, RouteQuery, routes } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { MediaAssetsService } from '../../media/media-assets.service';
import { CharacterAccess, lockCharacter, requireOpenLook } from './character-access';
import { settleMain } from './character-rules';
import { CharacterViews, REFERENCE_INCLUDE } from './character-views';

type AddBody = RouteBody<typeof routes.characters.addReference>;
type UpdateBody = RouteBody<typeof routes.characters.updateReference>;
type ListQuery = RouteQuery<typeof routes.characters.listReferences>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/**
 * Pictures of a character: files of the media library that were uploaded or made in the studio. Each kind has one main
 * picture as long as it has a picture at all; the main face is the portrait.
 */
@Injectable()
export class CharacterReferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly assets: MediaAssetsService,
    private readonly access: CharacterAccess,
    private readonly views: CharacterViews,
  ) {}

  async list(actor: UserActor, characterId: string, query: ListQuery): Promise<Page<CharacterReference>> {
    await this.access.character(actor, characterId, 'studio.project.read');
    const cursor = decodeCursor(query.cursor);
    const after = cursor && { sortOrder: Number(cursor[0]), id: cursor[1] };
    const rows = await this.prisma.characterReference.findMany({
      where: {
        characterId,
        ...(query.kind ? { kind: { in: query.kind } } : {}),
        ...(query.identityVersionId ? { identityVersionId: query.identityVersionId } : {}),
        ...(query.outfitId ? { outfitId: query.outfitId } : {}),
        ...(query.includeRejected ? {} : { rejectedAt: null }),
        ...(after
          ? {
              OR: [
                { sortOrder: { gt: after.sortOrder } },
                { sortOrder: after.sortOrder, id: { gt: after.id } },
              ],
            }
          : {}),
      },
      include: REFERENCE_INCLUDE,
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
    });
    const page = toPage(
      rows,
      query.limit,
      (row) => [row.sortOrder, row.id],
      (row) => row,
    );
    return { ...page, items: await Promise.all(page.items.map((row) => this.views.reference(row))) };
  }

  /** Adds a READY picture of the project. The first picture of a kind becomes its main one by itself. */
  async add(actor: UserActor, characterId: string, body: AddBody): Promise<CharacterReference> {
    const { project } = await this.access.character(actor, characterId, 'studio.project.edit');
    requirePictureKind(body.kind);
    const asset = await this.assets.requireAccess(actor, body.assetId, ['studio.project.edit']);
    if (asset.projectId !== null && asset.projectId !== project.id) throw notFound('asset');
    if (asset.kind !== 'IMAGE') throw invalid('body.assetId', 'A reference is a picture');
    if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
    const versionId = body.identityVersionId ?? null;
    const id = await this.prisma.inTransaction(async (tx) => {
      await lockCharacter(tx, characterId);
      await requireOpenLook(tx, characterId, versionId);
      if (body.outfitId) {
        const found = await tx.characterOutfit.count({
          where: { id: body.outfitId, characterId, deletedAt: null },
        });
        if (found === 0) throw notFound('outfit');
      }
      const own = { characterId, identityVersionId: versionId };
      if ((await tx.characterReference.count({ where: { ...own, assetId: asset.id } })) > 0)
        throw new AppError('UNIQUE_CONSTRAINT');
      const made = await tx.generationResult.findFirst({
        where: { assetId: asset.id },
        select: { id: true, safetyStatus: true },
      });
      if (made?.safetyStatus === 'BLOCKED') throw new AppError('INVALID_STATE', { currentState: 'BLOCKED' });
      const last = await tx.characterReference.aggregate({ where: own, _max: { sortOrder: true } });
      const now = this.clock.now();
      const created = await tx.characterReference.create({
        data: {
          id: this.crypto.newId(),
          ...own,
          assetId: asset.id,
          outfitId: body.outfitId ?? null,
          kind: body.kind,
          label: body.label ?? null,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
          isPrimary: false,
          generationResultId: made?.id ?? null,
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.settle(tx, own, now, body.isPrimary ? { wanted: created.id } : {});
      await touch(tx, characterId, now);
      this.audit.record(tx, {
        action: 'studio.character_reference.create',
        entityType: 'character_reference',
        entityId: created.id,
        after: { characterId, assetId: asset.id, kind: body.kind },
      });
      return created.id;
    });
    return this.view(id);
  }

  async update(actor: UserActor, referenceId: string, body: UpdateBody): Promise<CharacterReference> {
    const { character } = await this.access.reference(actor, referenceId, 'studio.project.edit');
    if (body.kind) requirePictureKind(body.kind);
    if (body.isPrimary && body.rejected)
      throw invalid('body.isPrimary', 'A rejected picture cannot be the main one');
    await this.prisma.inTransaction(async (tx) => {
      await lockCharacter(tx, character.id);
      const row = await lockReference(tx, referenceId);
      const isRejected = body.rejected ?? row.rejectedAt !== null;
      if (body.isPrimary && isRejected) throw new AppError('INVALID_STATE', { currentState: 'REJECTED' });
      const now = this.clock.now();
      const movesKind = body.kind !== undefined && body.kind !== row.kind;
      await tx.characterReference.update({
        where: { id: referenceId },
        data: {
          ...(body.kind !== undefined ? { kind: body.kind } : {}),
          ...(body.label !== undefined ? { label: body.label } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...(body.rejected !== undefined
            ? { rejectedAt: body.rejected ? (row.rejectedAt ?? now) : null }
            : {}),
          // The main picture of the old kind is not the main one of the new kind by itself.
          ...(movesKind ? { isPrimary: false } : {}),
          updatedAt: now,
        },
      });
      await this.settle(
        tx,
        { characterId: character.id, identityVersionId: row.identityVersionId },
        now,
        body.isPrimary === undefined
          ? {}
          : body.isPrimary
            ? { wanted: referenceId }
            : { unwanted: referenceId },
      );
      await touch(tx, character.id, now);
      // The main picture is the face that the video model gets, so a change of it leaves a trace like the others.
      this.audit.record(tx, {
        action: 'studio.character_reference.update',
        entityType: 'character_reference',
        entityId: referenceId,
        before: { kind: row.kind, isPrimary: row.isPrimary, rejected: row.rejectedAt !== null },
        after: { ...body },
      });
    });
    return this.view(referenceId);
  }

  /** Takes the picture away from the character. The file stays in the media library. */
  async delete(actor: UserActor, referenceId: string): Promise<void> {
    const { character } = await this.access.reference(actor, referenceId, 'studio.project.edit');
    await this.prisma.inTransaction(async (tx) => {
      await lockCharacter(tx, character.id);
      const row = await lockReference(tx, referenceId);
      await tx.characterReference.delete({ where: { id: referenceId } });
      const now = this.clock.now();
      await this.settle(tx, { characterId: character.id, identityVersionId: row.identityVersionId }, now, {});
      await touch(tx, character.id, now);
      this.audit.record(tx, {
        action: 'studio.character_reference.delete',
        entityType: 'character_reference',
        entityId: referenceId,
        before: { characterId: character.id, assetId: row.assetId, kind: row.kind },
      });
    });
  }

  private async view(referenceId: string): Promise<CharacterReference> {
    return this.views.reference(
      await this.prisma.characterReference.findUniqueOrThrow({
        where: { id: referenceId },
        include: REFERENCE_INCLUDE,
      }),
    );
  }

  /** Keeps one main picture per kind, inside one set: the pictures of the character, or those of one look. */
  private async settle(
    tx: Tx,
    own: { characterId: string; identityVersionId: string | null },
    now: Date,
    choice: { wanted?: string; unwanted?: string },
  ): Promise<void> {
    const { on, off } = settleMain(await tx.characterReference.findMany({ where: own }), choice);
    if (off.length > 0)
      await tx.characterReference.updateMany({
        where: { id: { in: off } },
        data: { isPrimary: false, updatedAt: now },
      });
    if (on.length > 0)
      await tx.characterReference.updateMany({
        where: { id: { in: on } },
        data: { isPrimary: true, updatedAt: now },
      });
  }
}

/** Under the lock of the character. A picture of an approved look cannot be changed. */
async function lockReference(tx: Tx, referenceId: string) {
  const row = await tx.characterReference.findUnique({ where: { id: referenceId } });
  if (!row) throw notFound('reference');
  await requireOpenLook(tx, row.characterId, row.identityVersionId);
  return row;
}

const touch = (tx: Tx, characterId: string, now: Date) =>
  tx.character.update({ where: { id: characterId }, data: { updatedAt: now } });

function requirePictureKind(kind: AddBody['kind']): void {
  if (kind === 'VOICE_SAMPLE') throw invalid('body.kind', 'Voice samples are not part of this build');
}
