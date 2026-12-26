import type {
  ModerationReport,
  Page,
  Report,
  ReportRequest,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type ModerationCase, type Report as ReportRow } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import type { GuestActor, UserActor } from '../../kernel/context/actor';
import { SettingsService } from '../../kernel/settings/settings.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, iso, isoOrNull } from '../../kernel/util/time';
import { cutPage, inOrder, millis, sortedPage } from '../catalog/sql-page';
import {
  DEPRIORITIZE_SHARE,
  DEPRIORITIZE_WINDOW,
  REPORTS_PER_DAY,
  dueAt,
  morePressing,
  priorityOf,
  shortReference,
} from './moderation.rules';
import { ModerationTargets, keyOf, type TargetColumns } from './moderation.targets';

type Reporter = UserActor | GuestActor;
type StaffReportQuery = RouteQuery<typeof routes.moderation.listReports>;

/**
 * Reports of viewers (SOC-004, BR-1310, BR-1311, BR-1315). Every report joins the open case of its target, or opens one,
 * so staff work through cases and not through single reports.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly targets: ModerationTargets,
  ) {}

  /** The same person reporting the same target again, while it is open, gets the first report back. */
  async create(actor: Reporter, body: ReportRequest): Promise<Report> {
    const reporter =
      actor.kind === 'user'
        ? { reporterUserId: actor.userId }
        : { reporterGuestSessionId: actor.guestSessionId };
    const row = await this.prisma.inTransaction(async (tx) => {
      const columns = await this.targets.columnsOf(tx, body.targetType, body.targetId);
      // One writer per target: the second of two reports at the same moment sees the case of the first.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`moderation:${keyOf(columns)}`}, 0))`;
      const same = await tx.report.findFirst({
        where: { ...reporter, ...ModerationTargets.sameTarget(columns), status: { in: ['RECEIVED', 'LINKED'] } },
        orderBy: { createdAt: 'asc' },
      });
      if (same) return same;
      const now = this.clock.now();
      const today = await tx.report.findMany({
        where: { ...reporter, createdAt: { gt: new Date(now.getTime() - DAY) } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
        take: REPORTS_PER_DAY,
      });
      if (today.length >= REPORTS_PER_DAY) {
        const freeAt = today[0]!.createdAt.getTime() + DAY;
        throw new AppError('REPORT_LIMIT', { retryAfterSeconds: Math.max(1, Math.ceil((freeAt - now.getTime()) / 1000)) });
      }
      const priority = priorityOf(body.category);
      const slaDueAt = dueAt(now, priority, await this.settings.getInTx(tx, 'support.answer_due_working_days'));
      const caseId = await this.joinCase(tx, columns, priority, slaDueAt);
      return tx.report.create({
        data: {
          ...reporter,
          ...columns,
          category: body.category,
          priority,
          description: body.description ?? null,
          status: 'LINKED',
          moderationCaseId: caseId,
          slaDueAt,
          // BR-1311: the answer of this request is the acknowledgement.
          acknowledgedAt: now,
          createdAt: now,
        },
      });
    });
    return (await this.viewerViews([row]))[0]!;
  }

  /** BR-1311: own reports and what came of them. */
  async listMine(actor: Reporter, query: { cursor?: string; limit: number }): Promise<Page<Report>> {
    const reporter =
      actor.kind === 'user' ? { reporterUserId: actor.userId } : { reporterGuestSessionId: actor.guestSessionId };
    const rows = await this.prisma.report.findMany({
      where: { ...reporter, AND: [keysetWhere('createdAt', decodeDateCursor(query.cursor), 'desc')] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const views = new Map((await this.viewerViews(rows)).map((view) => [view.id, view]));
    return toPage(rows, query.limit, (row) => [iso(row.createdAt), row.id], (row) => views.get(row.id)!);
  }

  /** Single reports for staff, rejected and duplicate ones too. */
  async listForStaff(query: StaffReportQuery): Promise<Page<ModerationReport>> {
    const filters: Prisma.Sql[] = [];
    if (query.status) filters.push(Prisma.sql`r.status::text IN (${Prisma.join(query.status)})`);
    if (query.priority) filters.push(Prisma.sql`r.priority::text IN (${Prisma.join(query.priority)})`);
    if (query.category) filters.push(Prisma.sql`r.category::text IN (${Prisma.join(query.category)})`);
    if (query.targetType) filters.push(Prisma.sql`r.target_type::text = ${query.targetType}`);
    if (query.caseId) filters.push(Prisma.sql`r.moderation_case_id = ${query.caseId}::uuid`);
    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const column = query.sort.endsWith('slaDueAt') ? Prisma.sql`r.sla_due_at` : Prisma.sql`r.created_at`;
    const page = cutPage(
      await sortedPage(
        this.prisma,
        {
          rows: Prisma.sql`SELECT r.id, ${millis(column)} AS value FROM reports r ${where}`,
          type: 'number',
          descending: query.sort.startsWith('-'),
        },
        query.cursor,
        query.limit,
      ),
      query.limit,
    );
    const rows = await this.prisma.report.findMany({ where: { id: { in: page.ids } } });
    return { items: await this.staffViews(inOrder(page.ids, rows)), nextCursor: page.nextCursor };
  }

  /** Reports as staff see them. Reporters by id only; a deprioritized one is marked (BR-1315). */
  async staffViews(rows: readonly ReportRow[]): Promise<ModerationReport[]> {
    const facts = await this.targets.facts(rows);
    const deprioritized = await this.deprioritized(rows.flatMap(({ reporterUserId }) => reporterUserId ?? []));
    return rows.map((row) => ({
      id: row.id,
      caseId: row.moderationCaseId,
      target: facts.get(keyOf(row))!.view,
      category: row.category,
      priority: row.priority,
      description: row.description,
      status: row.status,
      reporter: {
        kind: row.reporterUserId ? 'USER' : row.reporterGuestSessionId ? 'GUEST' : 'UNKNOWN',
        userId: row.reporterUserId,
        isDeprioritized: row.reporterUserId ? deprioritized.has(row.reporterUserId) : false,
      },
      slaDueAt: iso(row.slaDueAt),
      acknowledgedAt: isoOrNull(row.acknowledgedAt),
      createdAt: iso(row.createdAt),
    }));
  }

  /** BR-1315: people whose last 30 or more reports were rejected more than 80 % of the time. */
  private async deprioritized(userIds: readonly string[]): Promise<Set<string>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT recent.reporter_user_id AS id
      FROM (
        SELECT reporter_user_id, status,
               row_number() OVER (PARTITION BY reporter_user_id ORDER BY created_at DESC) AS n
        FROM reports
        WHERE reporter_user_id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
          AND status IN ('ACTIONED', 'REJECTED')
      ) recent
      WHERE recent.n <= ${DEPRIORITIZE_WINDOW}
      GROUP BY recent.reporter_user_id
      HAVING count(*) >= ${DEPRIORITIZE_WINDOW}
         AND count(*) FILTER (WHERE recent.status = 'REJECTED') > ${DEPRIORITIZE_SHARE} * count(*)`;
    return new Set(rows.map(({ id }) => id));
  }

  /** The open case of the target, made more urgent when needed, or a new one. */
  private async joinCase(
    tx: Tx,
    columns: TargetColumns,
    priority: ModerationCase['priority'],
    slaDueAt: Date,
  ): Promise<string> {
    const open = await tx.moderationCase.findFirst({
      where: { ...ModerationTargets.sameTarget(columns), status: { in: ['OPEN', 'IN_REVIEW'] } },
      orderBy: { createdAt: 'asc' },
    });
    if (!open) {
      const created = await tx.moderationCase.create({
        data: { ...columns, priority, slaDueAt, createdAt: this.clock.now() },
        select: { id: true },
      });
      return created.id;
    }
    const pressing = morePressing(open.priority, priority);
    const due = open.slaDueAt < slaDueAt ? open.slaDueAt : slaDueAt;
    if (pressing !== open.priority || due !== open.slaDueAt) {
      await tx.moderationCase.update({ where: { id: open.id }, data: { priority: pressing, slaDueAt: due } });
    }
    return open.id;
  }

  /** BR-1311: the state and, for P0 to P2, the outcome. A measure against a person stays undisclosed. */
  private async viewerViews(rows: readonly ReportRow[]): Promise<Report[]> {
    const caseIds = [...new Set(rows.flatMap(({ moderationCaseId }) => moderationCaseId ?? []))];
    const [facts, cases] = await Promise.all([
      this.targets.facts(rows),
      this.prisma.moderationCase.findMany({
        where: { id: { in: caseIds } },
        select: { id: true, status: true, decidedAt: true },
      }),
    ]);
    const caseById = new Map(cases.map((row) => [row.id, row]));
    return rows.map((row) => {
      const caseRow = row.moderationCaseId ? caseById.get(row.moderationCaseId) : undefined;
      const decided = row.status === 'ACTIONED' || row.status === 'REJECTED' || row.status === 'DUPLICATE';
      const disclosed = decided && row.priority !== 'P3' && row.targetType !== 'USER';
      return {
        id: row.id,
        reference: shortReference('R', row.id),
        targetType: row.targetType,
        targetTitle: facts.get(keyOf(row))?.title ?? null,
        category: row.category,
        state: decided ? 'DECIDED' : caseRow?.status === 'IN_REVIEW' ? 'IN_REVIEW' : 'RECEIVED',
        outcome: disclosed ? (row.status === 'ACTIONED' ? 'ACTION_TAKEN' : 'NO_VIOLATION') : null,
        createdAt: iso(row.createdAt),
        decidedAt: decided ? isoOrNull(caseRow?.decidedAt) : null,
      };
    });
  }
}
