import type {
  AdminEpisodeRef,
  CopyrightElement,
  CopyrightNotice,
  CopyrightNoticeDetail,
  CopyrightNoticeReceipt,
  CopyrightNoticeRequest,
  Page,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type CopyrightNotice as NoticeRow } from '@prisma/client';
import { notFound } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { MailService } from '../../kernel/mail/mail.service';
import { addMs, iso, isoOrNull } from '../../kernel/util/time';
import { cutPage, inOrder, millis, sortedPage } from '../catalog/sql-page';
import { DirectoryService } from '../users/directory.service';
import { NOTICE_ACTION_MS, NOTICE_RETENTION_MS, shortReference } from './moderation.rules';
import { ModerationTargets } from './moderation.targets';

type NoticeQuery = RouteQuery<typeof routes.moderation.listNotices>;
/** States in which the 24 hours of BR-1321 still run. */
const WAITING = ['RECEIVED', 'VALID'] as const;

/**
 * Copyright notices (A17, BR-1320, BR-1321, BR-1326): a rights holder writes without an account, staff read the notices
 * with their deadlines. Deciding a notice takes content down and books strikes, which wait for the founder's moderation
 * rules (NEEDS_DECISION), so this service only receives and shows.
 */
@Injectable()
export class NoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly context: ContextService,
    private readonly directory: DirectoryService,
    private readonly targets: ModerationTargets,
  ) {}

  /** The web form requires every element, so a notice from it is complete. The receipt also goes by e-mail. */
  async submit(body: CopyrightNoticeRequest): Promise<CopyrightNoticeReceipt> {
    const row = await this.prisma.inTransaction(async (tx) => {
      const now = this.clock.now();
      const notice = await tx.copyrightNotice.create({
        data: {
          kind: 'NOTICE',
          claimantName: body.claimantName,
          claimantEmail: body.claimantEmail,
          claimantContact: body.claimantContact,
          workDescription: body.workDescription,
          targetUrls: body.targetUrls,
          signature: body.signature,
          goodFaithStatement: body.goodFaithStatement,
          accuracyStatement: body.accuracyStatement,
          receivedAt: now,
          createdAt: now,
        },
      });
      await this.mail.queue(tx, {
        toEmail: notice.claimantEmail,
        template: 'moderation.notice-received',
        locale: this.context.get().locale,
        params: { noticeId: notice.id },
      });
      // The notice row is the evidence of a public form; staff get a chain row for their own actions.
      this.audit.recordSelfService(tx, { action: 'moderation.notice.submit', entityType: 'copyright_notice', entityId: notice.id });
      return notice;
    });
    return { reference: shortReference('C', row.id), receivedAt: iso(row.receivedAt) };
  }

  async list(query: NoticeQuery): Promise<Page<CopyrightNotice>> {
    const now = this.clock.now();
    const filters: Prisma.Sql[] = [];
    if (query.kind) filters.push(Prisma.sql`n.kind::text = ${query.kind}`);
    if (query.status) filters.push(Prisma.sql`n.status::text IN (${Prisma.join(query.status)})`);
    if (query.episodeId) filters.push(Prisma.sql`n.episode_id = ${query.episodeId}::uuid`);
    if (query.overdue !== undefined) {
      const late = Prisma.sql`(n.status::text IN (${Prisma.join(WAITING)}) AND n.received_at < ${addMs(now, -NOTICE_ACTION_MS)})`;
      filters.push(query.overdue ? late : Prisma.sql`NOT ${late}`);
    }
    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const column = query.sort.endsWith('restoreDeadline') ? Prisma.sql`n.restore_deadline` : Prisma.sql`n.received_at`;
    const page = cutPage(
      await sortedPage(
        this.prisma,
        {
          rows: Prisma.sql`SELECT n.id, ${millis(column)} AS value FROM copyright_notices n ${where}`,
          type: 'number',
          descending: query.sort.startsWith('-'),
        },
        query.cursor,
        query.limit,
      ),
      query.limit,
    );
    const rows = await this.prisma.copyrightNotice.findMany({ where: { id: { in: page.ids } } });
    return { items: await this.views(inOrder(page.ids, rows)), nextCursor: page.nextCursor };
  }

  async get(noticeId: string): Promise<CopyrightNoticeDetail> {
    const row = await this.prisma.copyrightNotice.findUnique({ where: { id: noticeId } });
    if (!row) throw notFound('copyright notice');
    const [[view], related, strike] = await Promise.all([
      this.views([row]),
      this.prisma.copyrightNotice.findMany({
        where: {
          OR: [
            { parentNoticeId: row.id },
            ...(row.parentNoticeId ? [{ id: row.parentNoticeId }, { parentNoticeId: row.parentNoticeId, id: { not: row.id } }] : []),
          ],
        },
        orderBy: { receivedAt: 'asc' },
      }),
      this.prisma.copyrightStrike.findFirst({ where: { noticeId: row.id }, orderBy: { issuedAt: 'asc' } }),
    ]);
    const respondentId = await this.respondentOf(row);
    const now = this.clock.now();
    const people = await this.directory.refs([...(respondentId ? [respondentId] : []), ...(strike ? [strike.userId] : [])]);
    const person = (id: string) => people.get(id) ?? { id, displayName: `#${id.slice(-8)}`, isTestAccount: false };
    const activeCount = strike
      ? await this.prisma.copyrightStrike.count({ where: { userId: strike.userId, removedAt: null, expiresAt: { gt: now } } })
      : 0;
    return {
      ...view!,
      claimantEmail: row.claimantEmail,
      claimantContact: row.claimantContact,
      workDescription: row.workDescription,
      targetUrls: row.targetUrls,
      signature: row.signature,
      goodFaithStatement: row.goodFaithStatement,
      accuracyStatement: row.accuracyStatement,
      respondent: respondentId ? person(respondentId) : null,
      related: await this.views(related),
      strike: strike
        ? {
            id: strike.id,
            user: person(strike.userId),
            noticeId: strike.noticeId,
            issuedAt: iso(strike.issuedAt),
            expiresAt: iso(strike.expiresAt),
            isActive: strike.removedAt === null && strike.expiresAt > now,
            activeCount,
            removedAt: isoOrNull(strike.removedAt),
            removedReason: strike.removedReason,
          }
        : null,
      retainUntil: iso(addMs(row.receivedAt, NOTICE_RETENTION_MS)),
    };
  }

  private async views(rows: readonly NoticeRow[]): Promise<CopyrightNotice[]> {
    const facts = await this.targets.facts(
      rows.flatMap(({ episodeId }) =>
        episodeId ? [{ targetType: 'EPISODE' as const, episodeId, seriesId: null, commentId: null, targetUserId: null }] : [],
      ),
    );
    return rows.map((row) => {
      const target = row.episodeId ? facts.get(`EPISODE:${row.episodeId}`)?.view : undefined;
      const episode: AdminEpisodeRef | null = target?.type === 'EPISODE' ? target.episode : null;
      const missing = missingOf(row);
      return {
        id: row.id,
        reference: shortReference('C', row.id),
        kind: row.kind,
        parentNoticeId: row.parentNoticeId,
        claimantName: row.claimantName,
        status: row.status,
        seriesId: row.seriesId,
        episode,
        missing,
        caseId: row.moderationCaseId,
        receivedAt: iso(row.receivedAt),
        actionDueAt: missing.length === 0 ? iso(addMs(row.receivedAt, NOTICE_ACTION_MS)) : null,
        actionedAt: isoOrNull(row.actionedAt),
        restoreEligibleFrom: isoOrNull(row.restoreEligibleFrom),
        restoreDeadline: isoOrNull(row.restoreDeadline),
        courtActionReportedAt: isoOrNull(row.courtActionReportedAt),
      };
    });
  }

  /** The producer of the named series or episode. */
  private async respondentOf(row: NoticeRow): Promise<string | null> {
    if (row.episodeId) {
      const episode = await this.prisma.episode.findUnique({
        where: { id: row.episodeId },
        select: { series: { select: { ownerUserId: true } } },
      });
      return episode?.series.ownerUserId ?? null;
    }
    if (row.seriesId) {
      return (await this.prisma.series.findUnique({ where: { id: row.seriesId }, select: { ownerUserId: true } }))?.ownerUserId ?? null;
    }
    return null;
  }
}

/** BR-1320: the elements of 512(c)(3) that the notice lacks. */
export function missingOf(
  row: Pick<NoticeRow, 'signature' | 'workDescription' | 'targetUrls' | 'claimantContact' | 'goodFaithStatement' | 'accuracyStatement'>,
): CopyrightElement[] {
  const missing: CopyrightElement[] = [];
  if (row.signature.trim().length < 2) missing.push('SIGNATURE');
  if (row.workDescription.trim().length === 0) missing.push('WORK');
  if (row.targetUrls.length === 0) missing.push('MATERIAL');
  if (!row.claimantContact?.trim()) missing.push('CONTACT');
  if (!row.goodFaithStatement) missing.push('GOOD_FAITH');
  if (!row.accuracyStatement) missing.push('ACCURACY');
  return missing;
}
