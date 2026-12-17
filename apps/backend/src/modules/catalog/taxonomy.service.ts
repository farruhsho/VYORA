import type {
  AdminCollection,
  AdminCollectionDetail,
  AdminCreateCollectionRequest,
  AdminCreateGenreRequest,
  AdminGenre,
  AdminUpdateCollectionRequest,
  AdminUpdateGenreRequest,
  Page,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import { isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/sqlstate';
import { AdminViews, titleOf } from './admin-views';
import { CatalogService } from './catalog.service';
import { HomeRailsService } from './home-rails.service';
import { issue, requireLanguage } from './series.service';

const GENRE = {
  translations: { orderBy: { languageCode: 'asc' } },
  _count: { select: { series: { where: { series: { deletedAt: null } } } } },
} satisfies Prisma.GenreInclude;
const COLLECTION = {
  translations: { orderBy: { languageCode: 'asc' } },
  _count: { select: { items: true } },
} satisfies Prisma.CollectionInclude;

type GenreRow = Prisma.GenreGetPayload<{ include: typeof GENRE }>;
type CollectionRow = Prisma.CollectionGetPayload<{ include: typeof COLLECTION }>;

/** Genres and collections: what puts titles next to each other. */
@Injectable()
export class TaxonomyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly rails: HomeRailsService,
    private readonly views: AdminViews,
  ) {}

  // ---- genres ----

  async genres(db: Tx = this.prisma): Promise<{ items: AdminGenre[] }> {
    const rows = await db.genre.findMany({
      include: GENRE,
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
    });
    return { items: rows.map(toGenre) };
  }

  async createGenre({ slug, names, isActive }: AdminCreateGenreRequest): Promise<AdminGenre> {
    const id = this.crypto.newId();
    await this.saveUnique(async (tx) => {
      await this.requireLanguages(tx, 'body.names', names);
      const { _max } = await tx.genre.aggregate({ _max: { sortOrder: true } });
      await tx.genre.create({
        data: { id, slug, isActive, sortOrder: (_max.sortOrder ?? -1) + 1, translations: { create: names } },
      });
      this.audit.record(tx, {
        action: 'content.genre.create',
        entityType: 'genre',
        entityId: id,
        after: { slug, names, isActive },
      });
      this.catalog.forget(tx, null);
    });
    return this.genre(id);
  }

  async updateGenre(genreId: string, { names, isActive }: AdminUpdateGenreRequest): Promise<AdminGenre> {
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.genre(genreId, tx);
      if (names) {
        await this.requireLanguages(tx, 'body.names', names);
        await tx.genreTranslation.deleteMany({ where: { genreId } });
        await tx.genreTranslation.createMany({ data: names.map((name) => ({ genreId, ...name })) });
      }
      if (isActive !== undefined) await tx.genre.update({ where: { id: genreId }, data: { isActive } });
      this.audit.record(tx, {
        action: 'content.genre.update',
        entityType: 'genre',
        entityId: genreId,
        before: { names: before.names, isActive: before.isActive },
        after: { ...(names ? { names } : {}), ...(isActive === undefined ? {} : { isActive }) },
      });
      await this.forgetSeriesOf(tx, genreId);
    });
    return this.genre(genreId);
  }

  async deleteGenre(genreId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM genres WHERE id = ${genreId}::uuid FOR UPDATE`;
      const { slug } = await this.genre(genreId, tx);
      const used = await tx.genre.count({
        where: {
          id: genreId,
          OR: [{ series: { some: { series: { deletedAt: null } } } }, { planItems: { some: {} } }],
        },
      });
      if (used > 0) throw new AppError('INVALID_STATE', { currentState: 'IN_USE' });
      // Deleted drafts still point at it.
      await tx.seriesGenre.deleteMany({ where: { genreId } });
      await tx.genre.delete({ where: { id: genreId } });
      this.audit.record(tx, {
        action: 'content.genre.delete',
        entityType: 'genre',
        entityId: genreId,
        before: { slug },
      });
      this.catalog.forget(tx, null);
    });
  }

  async reorderGenres(ids: readonly string[]): Promise<{ items: AdminGenre[] }> {
    return this.prisma.inTransaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM genres ORDER BY sort_order, slug FOR UPDATE`;
      const known = new Set(rows.map(({ id }) => id));
      // Somebody added or deleted a genre since this list was opened.
      if (ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((id) => known.has(id)))
        throw new AppError('CONFLICT');
      for (const [sortOrder, id] of ids.entries())
        await tx.genre.update({ where: { id }, data: { sortOrder } });
      this.audit.record(tx, {
        action: 'content.genre.reorder',
        entityType: 'genre',
        entityId: null,
        before: { ids: rows.map(({ id }) => id) },
        after: { ids: [...ids] },
      });
      this.catalog.forget(tx, null);
      return this.genres(tx);
    });
  }

  // ---- collections ----

  async collections(query: RouteQuery<typeof routes.admin.listCollections>): Promise<Page<AdminCollection>> {
    const { kind, isActive, cursor, limit } = query;
    const position = decodeCursor(cursor);
    const after = position && { sortOrder: Number(position[0]), id: position[1] };
    const rows = await this.prisma.collection.findMany({
      where: {
        ...(kind ? { kind } : {}),
        ...(isActive === undefined ? {} : { isActive }),
        ...(after
          ? {
              OR: [
                { sortOrder: { gt: after.sortOrder } },
                { sortOrder: after.sortOrder, id: { gt: after.id } },
              ],
            }
          : {}),
      },
      include: COLLECTION,
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return toPage(rows, limit, ({ sortOrder, id }) => [sortOrder, id], toCollection);
  }

  async collection(collectionId: string): Promise<AdminCollectionDetail> {
    const row = await this.prisma.collection.findUnique({
      where: { id: collectionId },
      include: {
        ...COLLECTION,
        items: { include: { series: { include: { translations: true } } }, orderBy: { position: 'asc' } },
      },
    });
    if (!row) throw notFound('collection');
    const preview = await this.views.previews(row.items.map(({ series }) => series.posterAssetId));
    return {
      ...toCollection(row),
      series: row.items.map(({ series }) => ({
        id: series.id,
        title: titleOf(series.translations, series.originalLanguageCode),
        poster: preview(series.posterAssetId),
        status: series.status,
      })),
    };
  }

  async createCollection(request: AdminCreateCollectionRequest): Promise<AdminCollectionDetail> {
    const { translations, startsAt, endsAt, ...fields } = request;
    const id = this.crypto.newId();
    await this.saveUnique(async (tx) => {
      await this.requireLanguages(tx, 'body.translations', translations);
      const { _max } = await tx.collection.aggregate({ _max: { sortOrder: true } });
      await tx.collection.create({
        data: {
          id,
          ...fields,
          startsAt: startsAt === null ? null : new Date(startsAt),
          endsAt: endsAt === null ? null : new Date(endsAt),
          sortOrder: (_max.sortOrder ?? -1) + 1,
          createdById: this.context.user().userId,
          translations: { create: translations.map(toText) },
        },
      });
      this.audit.record(tx, {
        action: 'content.collection.create',
        entityType: 'collection',
        entityId: id,
        after: request,
      });
      this.catalog.forget(tx, null);
    });
    return this.collection(id);
  }

  async updateCollection(
    collectionId: string,
    request: AdminUpdateCollectionRequest,
  ): Promise<AdminCollectionDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.lockCollection(tx, collectionId);
      const { translations, startsAt, endsAt, isActive, countryCodes } = request;
      const window = {
        startsAt: startsAt === undefined ? before.startsAt : startsAt === null ? null : new Date(startsAt),
        endsAt: endsAt === undefined ? before.endsAt : endsAt === null ? null : new Date(endsAt),
      };
      // The contract sees only the dates of this request, not the one that stays.
      if (window.startsAt && window.endsAt && window.endsAt <= window.startsAt)
        throw issue('body.endsAt', 'The end must be after the start');
      await tx.collection.update({
        where: { id: collectionId },
        data: {
          ...window,
          ...(isActive === undefined ? {} : { isActive }),
          ...(countryCodes === undefined ? {} : { countryCodes }),
        },
      });
      if (translations) {
        await this.requireLanguages(tx, 'body.translations', translations);
        await tx.collectionTranslation.deleteMany({ where: { collectionId } });
        await tx.collectionTranslation.createMany({
          data: translations.map((text) => ({ collectionId, ...toText(text) })),
        });
      }
      this.audit.record(tx, {
        action: 'content.collection.update',
        entityType: 'collection',
        entityId: collectionId,
        before: {
          isActive: before.isActive,
          startsAt: isoOrNull(before.startsAt),
          endsAt: isoOrNull(before.endsAt),
          countryCodes: before.countryCodes,
        },
        after: request as Prisma.InputJsonObject,
      });
      this.catalog.forget(tx, null);
    });
    return this.collection(collectionId);
  }

  async setCollectionSeries(
    collectionId: string,
    seriesIds: readonly string[],
  ): Promise<AdminCollectionDetail> {
    await this.prisma.inTransaction(async (tx) => {
      await this.lockCollection(tx, collectionId);
      const known = await tx.series.count({
        where: { id: { in: [...seriesIds] }, deletedAt: null, status: { not: 'REMOVED' } },
      });
      if (known !== seriesIds.length) throw issue('body.seriesIds', 'One of these titles does not exist');
      const before = await tx.collectionItem.findMany({
        where: { collectionId },
        select: { seriesId: true },
        orderBy: { position: 'asc' },
      });
      await tx.collectionItem.deleteMany({ where: { collectionId } });
      await tx.collectionItem.createMany({
        data: seriesIds.map((seriesId, position) => ({ collectionId, seriesId, position })),
      });
      this.audit.record(tx, {
        action: 'content.collection.set-series',
        entityType: 'collection',
        entityId: collectionId,
        before: { seriesIds: before.map(({ seriesId }) => seriesId) },
        after: { seriesIds: [...seriesIds] },
      });
      this.catalog.forget(tx, null);
    });
    return this.collection(collectionId);
  }

  async deleteCollection(collectionId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const { slug, kind } = await this.lockCollection(tx, collectionId);
      // A plan that sells this collection would silently sell something else.
      if ((await tx.collection.count({ where: { id: collectionId, planItems: { some: {} } } })) > 0)
        throw new AppError('INVALID_STATE', { currentState: 'IN_USE' });
      await this.rails.removeCollection(tx, collectionId);
      await tx.collection.delete({ where: { id: collectionId } });
      this.audit.record(tx, {
        action: 'content.collection.delete',
        entityType: 'collection',
        entityId: collectionId,
        before: { slug, kind },
      });
      this.catalog.forget(tx, null);
    });
  }

  private async genre(genreId: string, db: Tx = this.prisma): Promise<AdminGenre> {
    const row = await db.genre.findUnique({ where: { id: genreId }, include: GENRE });
    if (!row) throw notFound('genre');
    return toGenre(row);
  }

  private async lockCollection(tx: Tx, collectionId: string) {
    await tx.$queryRaw`SELECT id FROM collections WHERE id = ${collectionId}::uuid FOR UPDATE`;
    const row = await tx.collection.findUnique({ where: { id: collectionId } });
    if (!row) throw notFound('collection');
    return row;
  }

  /** The name of a genre is part of the cached copy of every series that has it. */
  private async forgetSeriesOf(tx: Tx, genreId: string): Promise<void> {
    this.catalog.forget(tx, null);
    const series = await tx.seriesGenre.findMany({ where: { genreId }, select: { seriesId: true } });
    for (const { seriesId } of series) this.catalog.forget(tx, seriesId);
  }

  private async requireLanguages(
    tx: Tx,
    path: string,
    texts: readonly { languageCode: string }[],
  ): Promise<void> {
    const codes = new Set(texts.map(({ languageCode }) => languageCode));
    if (codes.size !== texts.length) throw issue(path, 'A language can appear only once');
    for (const code of codes) await requireLanguage(tx, code);
  }

  private async saveUnique(save: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await this.prisma.inTransaction(save);
    } catch (error) {
      throw isUniqueViolation(error, 'slug') ? new AppError('UNIQUE_CONSTRAINT') : error;
    }
  }
}

const toText = <T extends { subtitle: string | null }>(text: T): T => ({
  ...text,
  subtitle: text.subtitle || null,
});

const toGenre = ({ id, slug, sortOrder, isActive, translations, _count }: GenreRow): AdminGenre => ({
  id,
  slug,
  sortOrder,
  isActive,
  names: translations.map(({ languageCode, name }) => ({ languageCode, name })),
  seriesCount: _count.series,
});

const toCollection = (row: CollectionRow): AdminCollection => ({
  id: row.id,
  slug: row.slug,
  kind: row.kind,
  isActive: row.isActive,
  sortOrder: row.sortOrder,
  startsAt: isoOrNull(row.startsAt),
  endsAt: isoOrNull(row.endsAt),
  countryCodes: row.countryCodes,
  translations: row.translations.map(({ languageCode, title, subtitle }) => ({
    languageCode,
    title,
    subtitle,
  })),
  seriesCount: row._count.items,
});
