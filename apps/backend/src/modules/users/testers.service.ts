import type { AdminAddTesterRequest, AdminTester } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { TesterAllowlistEntry } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { DirectoryService } from './directory.service';

/** People whose sandbox purchases a production server accepts, always as test data (BR-802). */
@Injectable()
export class TestersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly directory: DirectoryService,
  ) {}

  async list({ cursor, limit }: { cursor?: string | undefined; limit: number }) {
    const rows = await this.prisma.testerAllowlistEntry.findMany({
      where: { removedAt: null, AND: [keysetWhere('createdAt', decodeDateCursor(cursor), 'desc')] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const views = new Map((await this.views(rows)).map((view) => [view.id, view]));
    return toPage(
      rows,
      limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => views.get(row.id)!,
    );
  }

  async add(
    actor: UserActor,
    { userId, email, store = null, note }: AdminAddTesterRequest,
  ): Promise<AdminTester> {
    const row = await this.prisma.inTransaction(async (tx) => {
      // No unique index covers the optional columns, so concurrent additions wait here.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('tester-allowlist', 0))`;
      if (userId && (await tx.user.count({ where: { id: userId, status: { not: 'DELETED' } } })) === 0) {
        throw notFound('user');
      }
      const person = userId ? { userId } : { email: email! };
      const known = await tx.testerAllowlistEntry.count({ where: { ...person, store, removedAt: null } });
      if (known > 0) throw new AppError('UNIQUE_CONSTRAINT');
      const created = await tx.testerAllowlistEntry.create({
        data: { ...person, store, note: note || null, addedById: actor.userId, createdAt: this.clock.now() },
      });
      this.audit.record(tx, {
        action: 'testing.tester.add',
        entityType: 'tester',
        entityId: created.id,
        after: { userId: userId ?? null, store },
      });
      return created;
    });
    return (await this.views([row]))[0]!;
  }

  async remove(id: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.testerAllowlistEntry.updateMany({
        where: { id, removedAt: null },
        data: { removedAt: this.clock.now() },
      });
      if (count === 0) throw notFound('tester');
      this.audit.record(tx, { action: 'testing.tester.remove', entityType: 'tester', entityId: id });
    });
  }

  /** For `billing`: may this account buy in the sandbox of a store. */
  async isAllowed(userId: string, store: TesterAllowlistEntry['store']): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerifiedAt: true },
    });
    const count = await this.prisma.testerAllowlistEntry.count({
      where: {
        removedAt: null,
        AND: [
          { OR: [{ store: null }, { store }] },
          // An address counts only after its owner has confirmed it.
          { OR: [{ userId }, ...(user?.email && user.emailVerifiedAt ? [{ email: user.email }] : [])] },
        ],
      },
    });
    return count > 0;
  }

  private async views(rows: readonly TesterAllowlistEntry[]): Promise<AdminTester[]> {
    const people = await this.directory.refs(
      rows.flatMap((row) => [row.userId, row.addedById]).filter((id) => id !== null),
    );
    return rows.map((row) => {
      const adder = row.addedById ? people.get(row.addedById) : undefined;
      return {
        id: row.id,
        user: (row.userId && people.get(row.userId)) || null,
        email: row.email,
        store: row.store,
        note: row.note,
        addedBy: adder ? { id: adder.id, displayName: adder.displayName } : null,
        createdAt: iso(row.createdAt),
      };
    });
  }
}
