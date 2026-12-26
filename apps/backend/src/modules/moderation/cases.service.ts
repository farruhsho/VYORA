import {
  hasPermission,
  type Appeal,
  type ModerationAssignRequest,
  type ModerationCase,
  type ModerationCaseDetail,
  type ModerationDecideRequest,
  type ModerationReverseRequest,
  type Page,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type ModerationCase as CaseRow } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { MailService } from '../../kernel/mail/mail.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs, addWorkingDays, iso, isoOrNull } from '../../kernel/util/time';
import { RolesService } from '../auth/roles.service';
import { cutPage, inOrder, sortedPage } from '../catalog/sql-page';
import { DirectoryService } from '../users/directory.service';
import { APPEAL_WINDOW_MS, PRIORITIES, isApplicable } from './moderation.rules';
import { ModerationTargets, keyOf } from './moderation.targets';
import { ReportsService } from './reports.service';

type CaseQuery = RouteQuery<typeof routes.moderation.listCases>;
const OPEN_STATES = ['OPEN', 'IN_REVIEW'] as const;
/** A priority is worth more than any distance in time: P0 always before P1. */
const PRIORITY_WEIGHT = 1e13;

/**
 * The moderation queue (A16, BR-1310 to BR-1313): cases with their reports, the measure with a statement of reasons, and
 * its reversal. Every change has an audit row.
 */
@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly directory: DirectoryService,
    private readonly roles: RolesService,
    private readonly targets: ModerationTargets,
    private readonly reports: ReportsService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
  ) {}

  async list(actor: UserActor, query: CaseQuery): Promise<Page<ModerationCase>> {
    const now = this.clock.now();
    const filters: Prisma.Sql[] = [];
    if (query.status) filters.push(Prisma.sql`c.status::text IN (${Prisma.join(query.status)})`);
    if (query.priority) filters.push(Prisma.sql`c.priority::text IN (${Prisma.join(query.priority)})`);
    if (query.targetType) filters.push(Prisma.sql`c.target_type::text = ${query.targetType}`);
    if (query.category) {
      filters.push(Prisma.sql`EXISTS (SELECT 1 FROM reports r WHERE r.moderation_case_id = c.id
        AND r.category::text IN (${Prisma.join(query.category)}))`);
    }
    if (query.assignee === 'me') filters.push(Prisma.sql`c.assigned_to_id = ${actor.userId}::uuid`);
    else if (query.assignee === 'none') filters.push(Prisma.sql`c.assigned_to_id IS NULL`);
    else if (query.assignee) filters.push(Prisma.sql`c.assigned_to_id = ${query.assignee}::uuid`);
    if (query.overdue !== undefined) {
      const late = Prisma.sql`(c.status IN ('OPEN', 'IN_REVIEW') AND c.sla_due_at < ${now})`;
      filters.push(query.overdue ? late : Prisma.sql`NOT ${late}`);
    }
    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const millisOf = (column: Prisma.Sql) => Prisma.sql`(extract(epoch FROM ${column}) * 1000)::float8`;
    const { field, descending } = parse(query.sort);
    const value =
      field === 'urgency'
        ? Prisma.sql`(array_position(${PRIORITIES}::text[], c.priority::text) - 1) * ${PRIORITY_WEIGHT}::float8
            + ${millisOf(Prisma.sql`c.sla_due_at`)}`
        : millisOf(field === 'slaDueAt' ? Prisma.sql`c.sla_due_at` : Prisma.sql`c.created_at`);
    const page = cutPage(
      await sortedPage(
        this.prisma,
        { rows: Prisma.sql`SELECT c.id, ${value} AS value FROM moderation_cases c ${where}`, type: 'number', descending },
        query.cursor,
        query.limit,
      ),
      query.limit,
    );
    const rows = await this.prisma.moderationCase.findMany({ where: { id: { in: page.ids } } });
    return { items: await this.views(inOrder(page.ids, rows)), nextCursor: page.nextCursor };
  }

  async get(actor: UserActor, caseId: string): Promise<ModerationCaseDetail> {
    const row = await this.prisma.moderationCase.findUnique({ where: { id: caseId } });
    if (!row) throw notFound('moderation case');
    return this.detail(actor, row);
  }

  /** Take a case, give it to a colleague who may decide cases, or put it back into the queue. */
  async assign(actor: UserActor, caseId: string, { assigneeId }: ModerationAssignRequest): Promise<ModerationCaseDetail> {
    if (assigneeId !== null && assigneeId !== actor.userId) {
      const { permissions } = await this.roles.permissionsOf(assigneeId);
      if (!hasPermission(permissions, 'moderation.case.manage')) {
        throw new AppError('VALIDATION_FAILED', [
          { path: 'body.assigneeId', code: 'custom', message: 'This person cannot decide moderation cases' },
        ]);
      }
    }
    const row = await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, caseId);
      if (!isOpen(before)) throw new AppError('INVALID_STATE', { currentState: before.status });
      const updated = await tx.moderationCase.update({
        where: { id: caseId },
        data: { assignedToId: assigneeId, status: assigneeId === null ? 'OPEN' : 'IN_REVIEW' },
      });
      this.audit.record(tx, {
        action: assigneeId === null ? 'moderation.case.release' : 'moderation.case.assign',
        entityType: 'moderation_case',
        entityId: caseId,
        before: { assignedToId: before.assignedToId, status: before.status },
        after: { assignedToId: updated.assignedToId, status: updated.status },
      });
      return updated;
    });
    return this.detail(actor, row);
  }

  /**
   * BR-1312, BR-1313. NONE rejects the reports and closes the case; WARN records a warning to the owner with the
   * statement of reasons. Measures that change paid access or an account answer FEATURE_DISABLED until the founder has
   * decided the moderation rules (docs/KNOWN_ISSUES.md).
   */
  async decide(actor: UserActor, caseId: string, body: ModerationDecideRequest): Promise<ModerationCaseDetail> {
    if (!isApplicable(body.action)) {
      throw new AppError('FEATURE_DISABLED', { feature: `moderation.measure.${body.action}` });
    }
    const row = await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, caseId);
      if (!isOpen(before)) throw new AppError('INVALID_STATE', { currentState: before.status });
      const owner = (await this.targets.facts([before])).get(keyOf(before))?.ownerId ?? null;
      if (owner === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
      if (body.action === 'WARN' && owner === null) {
        throw new AppError('INVALID_STATE', { currentState: 'NO_OWNER' });
      }
      const now = this.clock.now();
      const rejects = body.action === 'NONE';
      const measure = await tx.moderationAction.create({
        data: { caseId, action: body.action, actorId: actor.userId, notes: body.notes ?? null, effectiveAt: now, createdAt: now },
      });
      await tx.report.updateMany({
        where: { moderationCaseId: caseId, status: { in: ['RECEIVED', 'LINKED'] } },
        data: { status: rejects ? 'REJECTED' : 'ACTIONED' },
      });
      const updated = await tx.moderationCase.update({
        where: { id: caseId },
        data: {
          status: rejects ? 'CLOSED' : 'DECIDED',
          decisionAction: body.action,
          decisionGround: body.ground,
          statementOfReasons: body.facts,
          automated: false,
          decidedById: actor.userId,
          decidedAt: now,
          assignedToId: before.assignedToId ?? actor.userId,
          appealDeadlineAt: rejects ? null : addMs(now, APPEAL_WINDOW_MS),
          closedAt: rejects ? now : null,
        },
      });
      this.audit.record(tx, {
        action: `moderation.case.decide.${body.action.toLowerCase()}`,
        entityType: 'moderation_case',
        entityId: caseId,
        before: { status: before.status, decisionAction: before.decisionAction },
        after: { status: updated.status, decisionAction: updated.decisionAction, ground: body.ground, ownerId: owner },
        reasonText: body.facts,
      });
      // BR-1313: the owner receives the statement of reasons and the appeal deadline by e-mail.
      if (!rejects) await this.tellOwner(tx, owner, measure.id);
      return updated;
    });
    return this.detail(actor, row);
  }

  /** Undo a warning after a mistake. Books a RESTORE with the facts the person receives. */
  async reverse(actor: UserActor, caseId: string, body: ModerationReverseRequest): Promise<ModerationCaseDetail> {
    const row = await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, caseId);
      const action = await tx.moderationAction.findFirst({ where: { id: body.actionId, caseId } });
      if (!action) throw notFound('moderation action');
      if (action.reversedAt !== null || action.action !== 'WARN') {
        throw new AppError('INVALID_STATE', { currentState: action.reversedAt ? 'REVERSED' : action.action });
      }
      const owner = (await this.targets.facts([before])).get(keyOf(before))?.ownerId ?? null;
      if (owner === actor.userId) throw new AppError('SELF_TARGET_FORBIDDEN');
      const now = this.clock.now();
      await tx.moderationAction.update({ where: { id: action.id }, data: { reversedAt: now } });
      const restore = await tx.moderationAction.create({
        data: { caseId, action: 'RESTORE', actorId: actor.userId, notes: body.notes ?? null, effectiveAt: now, createdAt: now },
      });
      const updated = await tx.moderationCase.update({
        where: { id: caseId },
        data: {
          status: 'DECIDED',
          decisionAction: 'RESTORE',
          statementOfReasons: body.facts,
          decidedById: actor.userId,
          decidedAt: now,
          appealDeadlineAt: null,
        },
      });
      this.audit.record(tx, {
        action: 'moderation.case.reverse',
        entityType: 'moderation_case',
        entityId: caseId,
        before: { decisionAction: before.decisionAction, actionId: action.id },
        after: { decisionAction: 'RESTORE' },
        reasonText: body.facts,
      });
      await this.tellOwner(tx, owner, restore.id);
      return updated;
    });
    return this.detail(actor, row);
  }

  /** The mail goes to the owner's account address. An account without an address cannot be told by mail yet. */
  private async tellOwner(tx: Tx, ownerId: string | null, actionId: string): Promise<void> {
    if (!ownerId) return;
    const owner = await tx.user.findUnique({
      where: { id: ownerId },
      select: { id: true, email: true, uiLocale: true, isTestAccount: true },
    });
    if (!owner?.email) return;
    await this.mail.queue(tx, {
      toUserId: owner.id,
      toEmail: owner.email,
      template: 'moderation.decision',
      locale: owner.uiLocale,
      params: { actionId },
      isTest: owner.isTestAccount,
    });
  }

  private async lock(tx: Tx, caseId: string): Promise<CaseRow> {
    await tx.$queryRaw`SELECT id FROM moderation_cases WHERE id = ${caseId}::uuid FOR UPDATE`;
    const row = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!row) throw notFound('moderation case');
    return row;
  }

  private async views(rows: readonly CaseRow[]): Promise<ModerationCase[]> {
    const ids = rows.map(({ id }) => id);
    const [facts, categories, appeals, staff] = await Promise.all([
      this.targets.facts(rows),
      this.prisma.$queryRaw<{ caseId: string; category: ModerationCase['categories'][number]['category']; count: number }[]>`
        SELECT moderation_case_id AS "caseId", category::text AS category, count(*)::int AS count
        FROM reports WHERE moderation_case_id IN (${ids.length ? Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`)) : Prisma.sql`NULL`})
        GROUP BY moderation_case_id, category
        ORDER BY count(*) DESC, category`,
      this.prisma.moderationAppeal.groupBy({
        by: ['caseId'],
        where: { caseId: { in: ids }, status: 'PENDING' },
        _count: { _all: true },
      }),
      this.directory.refs(rows.flatMap(({ assignedToId }) => assignedToId ?? [])),
    ]);
    const now = this.clock.now();
    const pending = new Set(appeals.map(({ caseId }) => caseId));
    return rows.map((row) => {
      const counted = categories.filter(({ caseId }) => caseId === row.id);
      const assignee = row.assignedToId ? staff.get(row.assignedToId) : undefined;
      return {
        id: row.id,
        target: facts.get(keyOf(row))!.view,
        priority: row.priority,
        status: row.status,
        reportCount: counted.reduce((sum, { count }) => sum + count, 0),
        categories: counted.map(({ category, count }) => ({ category, count })),
        assignedTo: assignee ? { id: assignee.id, displayName: assignee.displayName } : null,
        slaDueAt: iso(row.slaDueAt),
        isOverdue: isOpen(row) && row.slaDueAt < now,
        hasPendingAppeal: pending.has(row.id),
        decisionAction: row.decisionAction,
        decidedAt: isoOrNull(row.decidedAt),
        createdAt: iso(row.createdAt),
      };
    });
  }

  private async detail(actor: UserActor, row: CaseRow): Promise<ModerationCaseDetail> {
    const [[view], reports, actions, appeals, facts, notice] = await Promise.all([
      this.views([row]),
      this.prisma.report.findMany({
        where: { moderationCaseId: row.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
      this.prisma.moderationAction.findMany({ where: { caseId: row.id }, orderBy: [{ effectiveAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.moderationAppeal.findMany({ where: { caseId: row.id }, orderBy: { createdAt: 'asc' } }),
      this.targets.facts([row]),
      this.prisma.copyrightNotice.findFirst({ where: { moderationCaseId: row.id }, select: { id: true } }),
    ]);
    const ownerId = facts.get(keyOf(row))?.ownerId ?? null;
    const people = await this.directory.refs([
      ...(row.decidedById ? [row.decidedById] : []),
      ...actions.flatMap(({ actorId }) => actorId ?? []),
      ...appeals.flatMap(({ appellantUserId, decidedById }) => [appellantUserId, ...(decidedById ? [decidedById] : [])]),
      ...(ownerId ? [ownerId] : []),
    ]);
    const staff = (id: string | null) => {
      const ref = id ? people.get(id) : undefined;
      return ref ? { id: ref.id, displayName: ref.displayName } : null;
    };
    const person = (id: string) => people.get(id) ?? { id, displayName: `#${id.slice(-8)}`, isTestAccount: false };
    const now = this.clock.now();
    const answerDays = await this.settings.get('support.answer_due_working_days');
    return {
      ...view!,
      reports: await this.reports.staffViews(reports),
      statement:
        row.decisionAction && row.decidedAt
          ? {
              action: row.decisionAction,
              ground: row.decisionGround ?? '',
              facts: row.statementOfReasons ?? '',
              automated: row.automated,
              decidedAt: iso(row.decidedAt),
              appealDeadlineAt: isoOrNull(row.appealDeadlineAt),
            }
          : null,
      decidedBy: staff(row.decidedById),
      actions: actions.map((action) => ({
        id: action.id,
        action: action.action,
        actor: staff(action.actorId),
        automated: action.automated,
        notes: action.notes,
        effectiveAt: iso(action.effectiveAt),
        reversedAt: isoOrNull(action.reversedAt),
      })),
      appeals: appeals.map(
        (appeal): Appeal => ({
          id: appeal.id,
          caseId: appeal.caseId,
          appellant: person(appeal.appellantUserId),
          body: appeal.body,
          status: appeal.status,
          canDecide: row.decidedById !== actor.userId,
          // BR-1312: a different moderator decides within `support.answer_due_working_days`.
          dueAt: iso(addWorkingDays(appeal.createdAt, answerDays)),
          decidedBy: staff(appeal.decidedById),
          decidedAt: isoOrNull(appeal.decidedAt),
          decisionNote: appeal.decisionNote,
          createdAt: iso(appeal.createdAt),
        }),
      ),
      owner: ownerId ? { user: person(ownerId), ...(await this.ownerRecord(ownerId, now)) } : null,
      noticeId: notice?.id ?? null,
      isProtected: view!.categories.some(({ category }) => category === 'CSAM'),
      closedAt: isoOrNull(row.closedAt),
    };
  }

  /** Measures against this person in the last 12 months, and active copyright strikes. */
  private async ownerRecord(userId: string, now: Date): Promise<{ priorDecisions: number; activeStrikes: number }> {
    const since = addMs(now, -365 * DAY);
    const [[decisions], strikes] = await Promise.all([
      this.prisma.$queryRaw<{ count: number }[]>`
        SELECT count(DISTINCT c.id)::int AS count
        FROM moderation_cases c
        LEFT JOIN comments cm ON cm.id = c.comment_id
        LEFT JOIN series s ON s.id = c.series_id
        LEFT JOIN episodes e ON e.id = c.episode_id
        LEFT JOIN series es ON es.id = e.series_id
        WHERE c.decided_at >= ${since}
          AND c.decision_action IS NOT NULL AND c.decision_action NOT IN ('NONE', 'RESTORE')
          AND ${userId}::uuid IN (c.target_user_id, cm.user_id, s.owner_user_id, es.owner_user_id)`,
      this.prisma.copyrightStrike.count({ where: { userId, removedAt: null, expiresAt: { gt: now } } }),
    ]);
    return { priorDecisions: decisions?.count ?? 0, activeStrikes: strikes };
  }
}

const isOpen = (row: Pick<CaseRow, 'status'>) => (OPEN_STATES as readonly string[]).includes(row.status);

function parse(sort: CaseQuery['sort']): { field: 'urgency' | 'slaDueAt' | 'createdAt'; descending: boolean } {
  const descending = sort.startsWith('-');
  return { field: (descending ? sort.slice(1) : sort) as 'urgency' | 'slaDueAt' | 'createdAt', descending };
}
