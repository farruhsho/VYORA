import type {
  AdminDataRequest,
  AdminResolveDataRequestRequest,
  DataExport,
  DataExportDownload,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { DataRequest, DataRequestStatus, DataRequestType, Prisma } from '@prisma/client';
import { Readable } from 'node:stream';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { MailService } from '../../kernel/mail/mail.service';
import type { MailTemplateParams } from '../../kernel/mail/mail.templates';
import { StorageService, type ObjectRef } from '../../kernel/storage/storage.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, addMs, addWorkingDays, iso, isoOrNull } from '../../kernel/util/time';
import { AnalyticsService } from '../analytics/analytics.service';
import { AccountsService } from '../auth/accounts.service';
import { DirectoryService } from './directory.service';
import { UserDataContributors, type ExportFile } from './users.types';
import { jsonFile } from './users.data';
import { zip } from './zip';

/** BR-1432 */
const EXPORT_EVERY_MS = 7 * DAY;
const DOWNLOAD_MS = 7 * DAY;
const LINK_TTL_SECONDS = (5 * MINUTE) / 1000;
/** BR-1430 */
const DELETION_AFTER_MS = 30 * DAY;

type RequestMail = 'users.export-ready' | 'users.deletion-scheduled' | 'users.deletion-cancelled';

/** Copies and deletion of personal data (BR-1430 to BR-1432, NFR-PRIV-06). */
@Injectable()
export class DataRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly mail: MailService,
    private readonly storage: StorageService,
    private readonly accounts: AccountsService,
    private readonly analytics: AnalyticsService,
    private readonly contributors: UserDataContributors,
    private readonly directory: DirectoryService,
    private readonly settings: SettingsService,
  ) {}

  // ---- export ----

  async listExports(userId: string): Promise<{ items: DataExport[] }> {
    const rows = await this.prisma.dataRequest.findMany({
      where: { userId, type: 'EXPORT' },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: 20,
    });
    return { items: rows.map(toExport) };
  }

  async requestExport(actor: UserActor): Promise<DataExport> {
    return this.prisma.inTransaction(async (tx) => {
      await this.accounts.lock(tx, actor.userId);
      const now = this.clock.now();
      const last = await tx.dataRequest.findFirst({
        where: {
          userId: actor.userId,
          type: 'EXPORT',
          status: { in: ['PENDING', 'PROCESSING', 'COMPLETED'] },
          requestedAt: { gt: addMs(now, -EXPORT_EVERY_MS) },
        },
        orderBy: { requestedAt: 'desc' },
      });
      if (last) {
        const waitMs = last.requestedAt.getTime() + EXPORT_EVERY_MS - now.getTime();
        throw new AppError('DATA_EXPORT_TOO_SOON', { retryAfterSeconds: Math.ceil(waitMs / 1000) });
      }
      const row = await tx.dataRequest.create({
        data: {
          userId: actor.userId,
          type: 'EXPORT',
          requestedAt: now,
          createdAt: now,
          dueAt: addWorkingDays(now, await this.settings.getInTx(tx, 'privacy.request_due_working_days')),
        },
      });
      await this.jobs.enqueue('users.export', { requestId: row.id }, { tx, dedupeKey: row.id });
      await this.analytics.track(
        tx,
        'data_export_request',
        {},
        { userId: actor.userId, isTest: actor.isTestAccount },
      );
      this.recordSelf(tx, 'users.export.request', row);
      return toExport(row);
    });
  }

  async downloadLink(actor: UserActor, exportId: string): Promise<DataExportDownload> {
    return this.prisma.inTransaction(async (tx) => {
      const row = await tx.dataRequest.findFirst({
        where: { id: exportId, userId: actor.userId, type: 'EXPORT' },
      });
      if (!row) throw notFound('export');
      if (row.status !== 'COMPLETED') throw new AppError('INVALID_STATE', { currentState: row.status });
      const now = this.clock.now();
      if (!row.downloadExpiresAt || row.downloadExpiresAt <= now) throw new AppError('GONE');
      this.recordSelf(tx, 'users.export.download', row);
      return {
        url: await this.storage.presignDownload(archiveOf(row), {
          ttlSeconds: LINK_TTL_SECONDS,
          filename: 'my-data.zip',
        }),
        expiresAt: iso(addMs(now, LINK_TTL_SECONDS * 1000)),
      };
    });
  }

  /** Job `users.export`. Runs again from the start after a failure and writes the same object. */
  async runExport(requestId: string): Promise<void> {
    const { count } = await this.prisma.dataRequest.updateMany({
      where: { id: requestId, type: 'EXPORT', status: { in: ['PENDING', 'PROCESSING'] } },
      data: { status: 'PROCESSING' },
    });
    if (count === 0) return;
    const request = await this.prisma.dataRequest.findUniqueOrThrow({ where: { id: requestId } });
    const archive = archiveOf(request);
    const now = this.clock.now();
    await this.storage.put(archive, Readable.from(zip(this.files(request), now)), {
      contentType: 'application/zip',
    });
    await this.prisma.inTransaction(async (tx) => {
      const finished = await tx.dataRequest.updateMany({
        where: { id: requestId, status: 'PROCESSING' },
        data: { status: 'COMPLETED', completedAt: now, downloadExpiresAt: addMs(now, DOWNLOAD_MS) },
      });
      if (finished.count > 0) await this.tell(tx, request, 'users.export-ready');
    });
  }

  private async *files(request: DataRequest): AsyncGenerator<ExportFile> {
    yield jsonFile('about.json', {
      requestedAt: request.requestedAt,
      createdAt: this.clock.now(),
      contents: 'One JSON file per kind of data. Times are in UTC.',
    });
    for (const contributor of this.contributors.values()) yield* contributor.export(request.userId);
  }

  // ---- deletion ----

  async requestDeletion(actor: UserActor): Promise<Date> {
    return this.prisma.inTransaction(async (tx) => {
      const user = await this.accounts.lock(tx, actor.userId);
      if (user.status !== 'ACTIVE' && user.status !== 'SUSPENDED') {
        throw new AppError('INVALID_STATE', { currentState: user.status });
      }
      const now = this.clock.now();
      const deletionScheduledFor = addMs(now, DELETION_AFTER_MS);
      await this.accounts.setStatus(tx, user.id, 'PENDING_DELETION', 'Requested by the person', {
        deletionScheduledFor,
        keepSessionId: actor.sessionId,
      });
      const row = await tx.dataRequest.create({
        data: {
          userId: user.id,
          type: 'DELETION',
          requestedAt: now,
          createdAt: now,
          dueAt: deletionScheduledFor,
        },
      });
      await this.tell(tx, row, 'users.deletion-scheduled');
      await this.analytics.track(
        tx,
        'account_delete_request',
        {},
        { userId: user.id, isTest: user.isTestAccount },
      );
      this.recordSelf(tx, 'users.deletion.request', row);
      return deletionScheduledFor;
    });
  }

  async restore(actor: UserActor): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await this.accounts.lock(tx, actor.userId);
      if (user.status !== 'PENDING_DELETION')
        throw new AppError('INVALID_STATE', { currentState: user.status });
      const now = this.clock.now();
      const isStillSuspended =
        user.suspensionReason !== null && (!user.suspendedUntil || user.suspendedUntil > now);
      if (isStillSuspended) {
        await this.accounts.setStatus(tx, user.id, 'SUSPENDED', user.suspensionReason!, {
          ...(user.suspendedUntil ? { suspendedUntil: user.suspendedUntil } : {}),
          keepSessionId: actor.sessionId,
        });
      } else {
        await this.accounts.setStatus(tx, user.id, 'ACTIVE', 'Restored by the person');
      }
      const open = await tx.dataRequest.findFirst({
        where: { userId: user.id, type: 'DELETION', status: 'PENDING' },
        orderBy: { requestedAt: 'desc' },
      });
      if (!open) return;
      await tx.dataRequest.update({
        where: { id: open.id },
        data: { status: 'CANCELLED', completedAt: now },
      });
      await this.tell(tx, open, 'users.deletion-cancelled');
      this.recordSelf(tx, 'users.deletion.cancel', open);
    });
  }

  /** Cron `users.delete-due`: starts the deletions of the day and removes archives nobody can download any more. */
  async startDueDeletions(): Promise<void> {
    const now = this.clock.now();
    const due = await this.prisma.dataRequest.findMany({
      where: { type: 'DELETION', status: { in: ['PENDING', 'PROCESSING'] }, dueAt: { lte: now } },
      select: { id: true },
      take: 5_000,
    });
    await this.jobs.enqueueMany(
      'users.erase',
      due.map(({ id }) => ({ data: { requestId: id }, opts: { dedupeKey: id } })),
    );
    const expired = await this.prisma.dataRequest.findMany({
      where: {
        type: 'EXPORT',
        status: 'COMPLETED',
        downloadExpiresAt: { lte: now, gt: addMs(now, -7 * DAY) },
      },
    });
    for (const row of expired) await this.storage.delete(archiveOf(row));
  }

  /** Job `users.erase`: everything in one transaction, so nobody is half deleted. */
  async erase(requestId: string): Promise<void> {
    const userId = await this.prisma.inTransaction(
      async (tx) => {
        const request = await tx.dataRequest.findUnique({ where: { id: requestId } });
        if (!request || request.type !== 'DELETION') return null;
        const user = await this.accounts.lock(tx, request.userId);
        const now = this.clock.now();
        // Restored, or restored and asked again: that request has its own day.
        if (
          user.status !== 'PENDING_DELETION' ||
          !user.deletionScheduledFor ||
          user.deletionScheduledFor > now
        )
          return null;
        for (const contributor of this.contributors.values()) await contributor.erase(tx, user.id);
        await this.accounts.anonymize(tx, user.id);
        await tx.dataRequest.updateMany({
          where: { userId: user.id, type: 'DELETION', status: { in: ['PENDING', 'PROCESSING'] } },
          data: { status: 'COMPLETED', completedAt: now },
        });
        return user.id;
      },
      { timeoutMs: 60_000 },
    );
    if (userId === null) return;
    const exports = await this.prisma.dataRequest.findMany({ where: { userId, type: 'EXPORT' } });
    for (const row of exports) await this.storage.delete(archiveOf(row));
  }

  // ---- for staff ----

  async list(query: {
    type?: DataRequestType;
    status?: DataRequestStatus[];
    userId?: string;
    sort: 'dueAt' | '-dueAt' | 'requestedAt' | '-requestedAt';
    cursor?: string;
    limit: number;
  }) {
    const direction = query.sort.startsWith('-') ? 'desc' : 'asc';
    const column = query.sort.replace('-', '') as 'dueAt' | 'requestedAt';
    const where: Prisma.DataRequestWhereInput = {
      ...(query.type ? { type: query.type } : {}),
      ...(query.status ? { status: { in: query.status } } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      AND: [keysetWhere(column, decodeDateCursor(query.cursor), direction)],
    };
    const rows = await this.prisma.dataRequest.findMany({
      where,
      orderBy: [{ [column]: direction }, { id: direction }],
      take: query.limit + 1,
    });
    const views = new Map((await this.views(rows)).map((view) => [view.id, view]));
    return toPage(
      rows,
      query.limit,
      (row) => [iso(row[column]), row.id],
      (row) => views.get(row.id)!,
    );
  }

  async resolve(
    actor: UserActor,
    id: string,
    { decision, notes }: AdminResolveDataRequestRequest,
  ): Promise<AdminDataRequest> {
    const row = await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM data_requests WHERE id = ${id}::uuid FOR UPDATE`;
      const request = await tx.dataRequest.findUnique({ where: { id } });
      if (!request) throw notFound('data request');
      const isOpen = request.status === 'PENDING' || request.status === 'PROCESSING';
      // Only the jobs finish an export or a deletion, because only they have done the work.
      const isPossible =
        decision === 'RETRY'
          ? request.type !== 'CORRECTION'
          : decision === 'REJECT' || request.type === 'CORRECTION';
      if (!isOpen || !isPossible) throw new AppError('INVALID_STATE', { currentState: request.status });
      if (decision === 'REJECT' && request.type === 'DELETION') {
        // Refusing a deletion means restoring the account, which only its owner can do.
        throw new AppError('INVALID_STATE', { currentState: request.status });
      }
      const now = this.clock.now();
      const updated = await tx.dataRequest.update({
        where: { id },
        data: {
          notes,
          handledById: actor.userId,
          ...(decision === 'COMPLETE' ? { status: 'COMPLETED', completedAt: now } : {}),
          ...(decision === 'REJECT' ? { status: 'REJECTED', completedAt: now } : {}),
        },
      });
      if (decision === 'RETRY') {
        const queue = request.type === 'EXPORT' ? 'users.export' : 'users.erase';
        await this.jobs.enqueue(queue, { requestId: id }, { tx, dedupeKey: `${id}:retry:${now.getTime()}` });
      }
      this.audit.record(tx, {
        action: `users.data-request.${decision.toLowerCase()}`,
        entityType: 'data_request',
        entityId: id,
        before: { status: request.status },
        after: { status: updated.status },
        reasonText: notes,
      });
      return updated;
    });
    return (await this.views([row]))[0]!;
  }

  private async views(rows: readonly DataRequest[]): Promise<AdminDataRequest[]> {
    const people = await this.directory.refs(
      rows.flatMap(({ userId, handledById }) => [userId, handledById ?? []].flat()),
    );
    return rows.map((row) => {
      const handler = row.handledById ? people.get(row.handledById) : undefined;
      return {
        id: row.id,
        user: people.get(row.userId) ?? { id: row.userId, displayName: '', isTestAccount: false },
        type: row.type,
        status: row.status,
        requestedAt: iso(row.requestedAt),
        dueAt: iso(row.dueAt),
        completedAt: isoOrNull(row.completedAt),
        handledBy: handler ? { id: handler.id, displayName: handler.displayName } : null,
        notes: row.notes,
      };
    });
  }

  private async tell(tx: Tx, request: DataRequest, template: RequestMail): Promise<void> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: request.userId } });
    if (user.email === null) return;
    const params: MailTemplateParams[RequestMail] = { requestId: request.id };
    await this.mail.queue(tx, {
      toUserId: user.id,
      toEmail: user.email,
      template,
      locale: user.uiLocale,
      params,
      isTest: user.isTestAccount,
    });
  }

  private recordSelf(tx: Tx, action: string, row: DataRequest): void {
    this.audit.recordSelfService(tx, { action, entityType: 'data_request', entityId: row.id });
  }
}

/** Built from ids only, so the request alone finds its archive. */
const archiveOf = ({ id, userId }: Pick<DataRequest, 'id' | 'userId'>): ObjectRef => ({
  bucket: 'private',
  key: `exports/${userId}/${id}.zip`,
});

const toExport = (row: DataRequest): DataExport => ({
  id: row.id,
  status: row.status,
  requestedAt: iso(row.requestedAt),
  completedAt: isoOrNull(row.completedAt),
  downloadExpiresAt: isoOrNull(row.downloadExpiresAt),
});
