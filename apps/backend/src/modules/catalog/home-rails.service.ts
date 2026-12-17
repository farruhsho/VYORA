import {
  AdminHomeRailSchema,
  type AdminHomeRail,
  type AdminHomeRails,
  type AdminSetHomeRailsRequest,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { ContextService } from '../../kernel/context/request-context';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CatalogService } from './catalog.service';
import type { SystemRailKey } from './catalog.types';

/** The rails have no table. They are one document in the settings table, with the version that the panel sends back. */
const KEY = 'catalog.home_rails';
const DEFAULT_KEYS: readonly SystemRailKey[] = [
  'CONTINUE_WATCHING',
  'TRENDING',
  'NEW_RELEASES',
  'FILMS',
  'AUDIO_LANGUAGE',
  'SUBTITLE_LANGUAGE',
  'PREMIUM',
];
/** Until somebody saves the rails for the first time (version 0). */
const DEFAULT_RAILS: AdminHomeRail[] = DEFAULT_KEYS.map((key) => ({
  source: 'SYSTEM',
  key,
  isEnabled: true,
  audience: 'ALL',
  countryCodes: [],
}));

@Injectable()
export class HomeRailsService {
  private readonly logger = new Logger(HomeRailsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
  ) {}

  async read(db: Tx = this.prisma): Promise<AdminHomeRails> {
    const row = await db.platformSetting.findUnique({ where: { key: KEY } });
    if (!row) return { version: 0, rails: DEFAULT_RAILS };
    const rails = AdminHomeRailSchema.array().safeParse(row.value);
    if (!rails.success) {
      this.logger.error(
        { issues: rails.error.issues },
        'The stored home rails are damaged, the default is used',
      );
      return { version: row.version, rails: DEFAULT_RAILS };
    }
    return { version: row.version, rails: rails.data };
  }

  async set({ expectedVersion, rails }: AdminSetHomeRailsRequest): Promise<AdminHomeRails> {
    const updatedById = this.context.user().userId;
    return this.prisma.inTransaction(async (tx) => {
      // There may be no row to lock yet.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`;
      const before = await this.read(tx);
      if (before.version !== expectedVersion)
        throw new AppError('VERSION_CONFLICT', { currentVersion: before.version });
      await this.requireTargets(tx, rails);
      const version = before.version + 1;
      await tx.platformSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value: rails, version, description: 'Rails of the home screen', updatedById },
        update: { value: rails, version, updatedById },
      });
      this.audit.record(tx, {
        action: 'content.home-rails.update',
        entityType: 'home_rails',
        entityId: KEY,
        before: { version: before.version, rails: before.rails },
        after: { version, rails },
      });
      this.catalog.forget(tx, null);
      return { version, rails };
    });
  }

  /** A deleted collection disappears from the home screen. */
  async removeCollection(tx: Tx, collectionId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`;
    const { version, rails } = await this.read(tx);
    const left = rails.filter((rail) => rail.source !== 'COLLECTION' || rail.collectionId !== collectionId);
    if (left.length === rails.length) return;
    await tx.platformSetting.update({ where: { key: KEY }, data: { value: left, version: version + 1 } });
  }

  private async requireTargets(tx: Tx, rails: readonly AdminHomeRail[]): Promise<void> {
    const targets = rails.map((rail) =>
      rail.source === 'SYSTEM' ? rail.key : rail.source === 'COLLECTION' ? rail.collectionId : rail.genreId,
    );
    const [collections, genres] = await Promise.all([
      tx.collection.findMany({ where: { id: { in: targets.filter(isId) } }, select: { id: true } }),
      tx.genre.findMany({ where: { id: { in: targets.filter(isId) } }, select: { id: true } }),
    ]);
    const known = {
      SYSTEM: null,
      COLLECTION: new Set(collections.map(({ id }) => id)),
      GENRE: new Set(genres.map(({ id }) => id)),
    };
    const issues = rails.flatMap(({ source }, index) => {
      const target = targets[index]!;
      const path = `body.rails.${index}`;
      if (targets.indexOf(target) !== index)
        return [{ path, code: 'custom', message: 'This rail is already in the list' }];
      return known[source] === null || known[source].has(target)
        ? []
        : [{ path, code: 'custom', message: 'This rail shows something that does not exist' }];
    });
    if (issues.length > 0) throw new AppError('VALIDATION_FAILED', issues);
  }
}

const isId = (value: string) => value.includes('-');
