import {
  hasPermission,
  type AdminReplyTicketRequest,
  type AdminTicket,
  type AdminTicketDetail,
  type AdminUpdateTicketRequest,
  type Page,
  type RouteQuery,
  type Ticket,
  type TicketCategory,
  type TicketDetail,
  type TicketMessage,
  type TicketReplyRequest,
  type TicketRequest,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type SupportTicket, type SupportTicketMessage } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { MailService } from '../../kernel/mail/mail.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { iso, isoOrNull } from '../../kernel/util/time';
import { RolesService } from '../auth/roles.service';
import { cutPage, inOrder, millis, sortedPage } from '../catalog/sql-page';
import { DirectoryService } from '../users/directory.service';
import { PRIORITIES } from './moderation.rules';

type StaffTicketQuery = RouteQuery<typeof routes.admin.listTickets>;
type MessageAuthor = SupportTicketMessage['author'];

/** No 0/O, 1/I/L: a reference is read aloud on the phone. */
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const PRIORITY_WEIGHT = 1e13;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Support tickets (PROF-005, V28, A02). A person writes with or without an account and reads the answers; staff answer
 * by e-mail or leave internal notes. Attachments wait for the upload route (U-08), so a ticket names none.
 */
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly context: ContextService,
    private readonly directory: DirectoryService,
    private readonly roles: RolesService,
  ) {}

  // ---- the person ----

  async create(actor: Actor, body: TicketRequest): Promise<Ticket> {
    if (body.attachmentIds.length > 0) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.attachmentIds', code: 'custom', message: 'Attachments are not accepted yet' },
      ]);
    }
    const userId = actor.kind === 'user' ? actor.userId : null;
    if (!userId && !body.contactEmail) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.contactEmail', code: 'custom', message: 'An e-mail address is needed for the answer' },
      ]);
    }
    const row = await this.prisma.inTransaction(async (tx) => {
      if (body.relatedTo) await this.checkRelated(tx, userId, body.relatedTo);
      const now = this.clock.now();
      const ticket = await tx.supportTicket.create({
        data: {
          reference: await this.newReference(tx),
          userId,
          contactEmail: userId ? null : body.contactEmail!,
          category: body.category,
          subject: body.subject,
          body: body.body,
          storeTransactionId: body.storeTransactionId ?? null,
          relatedEntityType: body.relatedTo?.type ?? null,
          relatedEntityId: body.relatedTo?.id ?? null,
          createdAt: now,
        },
      });
      await this.tell(tx, ticket, 'support.ticket-received', { ticketId: ticket.id });
      return ticket;
    });
    return toTicket(row);
  }

  async listMine(actor: UserActor, query: { cursor?: string; limit: number }): Promise<Page<Ticket>> {
    const rows = await this.prisma.supportTicket.findMany({
      where: {
        userId: actor.userId,
        isInternal: false,
        AND: [keysetWhere('updatedAt', decodeDateCursor(query.cursor), 'desc')],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => [iso(row.updatedAt), row.id], toTicket);
  }

  /** Another person's ticket does not exist for the caller (404). */
  async getMine(actor: UserActor, ticketId: string): Promise<TicketDetail> {
    const ticket = await this.own(this.prisma, actor, ticketId);
    const messages = await this.prisma.supportTicketMessage.findMany({
      where: { ticketId, isInternal: false },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      ...toTicket(ticket),
      messages: [
        { id: ticket.id, author: 'USER', body: ticket.body, attachments: [], createdAt: iso(ticket.createdAt) },
        ...messages.map(toMessage),
      ],
    };
  }

  /** A resolved ticket opens again; a closed one needs a new ticket. */
  async replyMine(actor: UserActor, ticketId: string, body: TicketReplyRequest): Promise<TicketMessage> {
    if (body.attachmentIds.length > 0) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.attachmentIds', code: 'custom', message: 'Attachments are not accepted yet' },
      ]);
    }
    const message = await this.prisma.inTransaction(async (tx) => {
      await this.lock(tx, ticketId);
      const ticket = await this.own(tx, actor, ticketId);
      if (ticket.status === 'CLOSED') throw new AppError('INVALID_STATE', { currentState: ticket.status });
      const now = this.clock.now();
      const created = await tx.supportTicketMessage.create({
        data: { ticketId, author: 'USER', authorId: actor.userId, body: body.body, createdAt: now },
      });
      await tx.supportTicket.update({ where: { id: ticketId }, data: { status: 'OPEN', closedAt: null } });
      return created;
    });
    return toMessage(message);
  }

  // ---- staff ----

  async list(actor: UserActor, query: StaffTicketQuery): Promise<Page<AdminTicket>> {
    const filters: Prisma.Sql[] = [];
    if (query.q) {
      const q = query.q.trim();
      const options = [
        Prisma.sql`t.reference ILIKE ${`${q.replace(/[%_\\]/g, '')}%`}`,
        Prisma.sql`t.store_transaction_id = ${q}`,
      ];
      if (UUID.test(q)) options.push(Prisma.sql`t.user_id = ${q}::uuid`, Prisma.sql`t.id = ${q}::uuid`);
      filters.push(Prisma.sql`(${Prisma.join(options, ' OR ')})`);
    }
    if (query.status) filters.push(Prisma.sql`t.status::text IN (${Prisma.join(query.status)})`);
    if (query.category) filters.push(Prisma.sql`t.category::text IN (${Prisma.join(query.category)})`);
    if (query.priority) filters.push(Prisma.sql`t.priority::text IN (${Prisma.join(query.priority)})`);
    if (query.userId) filters.push(Prisma.sql`t.user_id = ${query.userId}::uuid`);
    if (query.assignee === 'ME') filters.push(Prisma.sql`t.assigned_to_id = ${actor.userId}::uuid`);
    else if (query.assignee === 'NONE') filters.push(Prisma.sql`t.assigned_to_id IS NULL`);
    else if (query.assignee) filters.push(Prisma.sql`t.assigned_to_id = ${query.assignee}::uuid`);
    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const descending = query.sort.startsWith('-');
    const value = query.sort.endsWith('priority')
      ? // Most urgent first, and inside one priority the oldest first: it waited longest.
        Prisma.sql`(array_position(${PRIORITIES}::text[], t.priority::text) - 1) * ${PRIORITY_WEIGHT}::float8
          + ${millis(Prisma.sql`t.created_at`)}`
      : millis(Prisma.sql`t.created_at`);
    const page = cutPage(
      await sortedPage(
        this.prisma,
        { rows: Prisma.sql`SELECT t.id, ${value} AS value FROM support_tickets t ${where}`, type: 'number', descending },
        query.cursor,
        query.limit,
      ),
      query.limit,
    );
    const rows = await this.prisma.supportTicket.findMany({ where: { id: { in: page.ids } } });
    return { items: await this.views(inOrder(page.ids, rows)), nextCursor: page.nextCursor };
  }

  async get(ticketId: string): Promise<AdminTicketDetail> {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw notFound('ticket');
    return this.detail(ticket);
  }

  async update(ticketId: string, body: AdminUpdateTicketRequest): Promise<AdminTicketDetail> {
    if (body.assigneeId) await this.requireAgent(body.assigneeId);
    const row = await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, ticketId);
      if (before.status === 'CLOSED' && body.status !== 'OPEN') {
        throw new AppError('INVALID_STATE', { currentState: before.status });
      }
      const status = body.status ?? before.status;
      const closing = status === 'RESOLVED' || status === 'CLOSED';
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status,
          ...(body.priority ? { priority: body.priority } : {}),
          ...(body.category ? { category: body.category } : {}),
          ...(body.assigneeId !== undefined ? { assignedToId: body.assigneeId } : {}),
          closedAt: closing ? (before.closedAt ?? this.clock.now()) : null,
        },
      });
      this.audit.record(tx, {
        action: 'support.ticket.update',
        entityType: 'support_ticket',
        entityId: ticketId,
        before: pick(before),
        after: pick(updated),
      });
      return updated;
    });
    return this.detail(row);
  }

  /** A reply goes to the person by e-mail and into V28; a note stays among staff. */
  async reply(actor: UserActor, ticketId: string, body: AdminReplyTicketRequest): Promise<AdminTicketDetail> {
    const row = await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, ticketId);
      if (before.status === 'CLOSED') throw new AppError('INVALID_STATE', { currentState: before.status });
      const message = await this.addStaffMessage(tx, actor, before, body.body, body.isInternal);
      const status = body.status ?? (body.isInternal ? before.status : 'PENDING_USER');
      const closing = status === 'RESOLVED' || status === 'CLOSED';
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status,
          assignedToId: before.assignedToId ?? actor.userId,
          closedAt: closing ? (before.closedAt ?? this.clock.now()) : null,
        },
      });
      this.audit.record(tx, {
        action: body.isInternal ? 'support.ticket.note' : 'support.ticket.reply',
        entityType: 'support_ticket',
        entityId: ticketId,
        before: { status: before.status },
        after: { status: updated.status, messageId: message.id },
      });
      return updated;
    });
    return this.detail(row);
  }

  /** For other staff flows of this module (a declined refund request): the message and its mail, in the caller's transaction. */
  async addStaffMessage(
    tx: Tx,
    actor: UserActor,
    ticket: SupportTicket,
    body: string,
    isInternal: boolean,
  ): Promise<SupportTicketMessage> {
    const message = await tx.supportTicketMessage.create({
      data: { ticketId: ticket.id, author: 'STAFF', authorId: actor.userId, body, isInternal, createdAt: this.clock.now() },
    });
    if (!isInternal) await this.tell(tx, ticket, 'support.reply', { messageId: message.id });
    return message;
  }

  /** Locks the ticket row for a change. */
  async lock(tx: Tx, ticketId: string): Promise<SupportTicket> {
    await tx.$queryRaw`SELECT id FROM support_tickets WHERE id = ${ticketId}::uuid FOR UPDATE`;
    const row = await tx.supportTicket.findUnique({ where: { id: ticketId } });
    if (!row) throw notFound('ticket');
    return row;
  }

  async views(rows: readonly SupportTicket[]): Promise<AdminTicket[]> {
    const people = await this.directory.refs(rows.flatMap(({ userId, assignedToId }) => [userId, assignedToId].filter((id): id is string => id !== null)));
    return rows.map((row) => {
      const assignee = row.assignedToId ? people.get(row.assignedToId) : undefined;
      return {
        id: row.id,
        reference: row.reference,
        user: row.userId ? (people.get(row.userId) ?? { id: row.userId, displayName: `#${row.userId.slice(-8)}`, isTestAccount: false }) : null,
        category: row.category,
        priority: row.priority,
        status: row.status,
        subject: row.subject,
        assignee: assignee ? { id: assignee.id, displayName: assignee.displayName } : null,
        isInternal: row.isInternal,
        createdAt: iso(row.createdAt),
        closedAt: isoOrNull(row.closedAt),
      };
    });
  }

  private async detail(ticket: SupportTicket): Promise<AdminTicketDetail> {
    const [[view], messages] = await Promise.all([
      this.views([ticket]),
      this.prisma.supportTicketMessage.findMany({
        where: { ticketId: ticket.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const staff = await this.directory.refs(messages.flatMap(({ author, authorId }) => (author === 'STAFF' && authorId ? [authorId] : [])));
    return {
      ...view!,
      body: ticket.body,
      contactEmail: ticket.contactEmail,
      storeTransactionId: ticket.storeTransactionId,
      relatedEntity:
        ticket.relatedEntityType && ticket.relatedEntityId
          ? { type: ticket.relatedEntityType, id: ticket.relatedEntityId }
          : null,
      attachments: messages.flatMap(({ attachmentAssetIds }) => attachmentAssetIds.map((assetId) => ({ assetId, fileName: null }))),
      messages: messages.map((message) => {
        const ref = message.author === 'STAFF' && message.authorId ? staff.get(message.authorId) : undefined;
        return {
          id: message.id,
          author: message.author,
          staff: ref ? { id: ref.id, displayName: ref.displayName } : null,
          body: message.body,
          isInternal: message.isInternal,
          createdAt: iso(message.createdAt),
        };
      }),
    };
  }

  private async own(db: Tx, actor: UserActor, ticketId: string): Promise<SupportTicket> {
    const ticket = await db.supportTicket.findFirst({ where: { id: ticketId, userId: actor.userId, isInternal: false } });
    if (!ticket) throw notFound('ticket');
    return ticket;
  }

  /** What a ticket is about has to belong to the sender (PROF-005). */
  private async checkRelated(tx: Tx, userId: string | null, related: NonNullable<TicketRequest['relatedTo']>): Promise<void> {
    const mine = (owner: string | null | undefined) => {
      if (!userId || owner !== userId) throw notFound(related.type.toLowerCase().replace('_', ' '));
    };
    switch (related.type) {
      case 'PAYMENT':
        return mine((await tx.payment.findUnique({ where: { id: related.id }, select: { userId: true } }))?.userId);
      case 'COIN_OPERATION':
        return mine((await tx.coinOperation.findUnique({ where: { id: related.id }, select: { userId: true } }))?.userId);
      case 'SUBSCRIPTION':
        return mine((await tx.subscription.findUnique({ where: { id: related.id }, select: { userId: true } }))?.userId);
      case 'REPORT':
        return mine((await tx.report.findUnique({ where: { id: related.id }, select: { reporterUserId: true } }))?.reporterUserId);
      case 'SERIES':
        if (!(await tx.series.findUnique({ where: { id: related.id }, select: { id: true } }))) throw notFound('series');
        return;
      case 'EPISODE':
        if (!(await tx.episode.findFirst({ where: { id: related.id, deletedAt: null }, select: { id: true } }))) {
          throw notFound('episode');
        }
        return;
    }
  }

  private async requireAgent(userId: string): Promise<void> {
    const { permissions } = await this.roles.permissionsOf(userId);
    if (!hasPermission(permissions, 'users.support.manage')) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.assigneeId', code: 'custom', message: 'This person does not answer support tickets' },
      ]);
    }
  }

  private async newReference(tx: Tx): Promise<string> {
    for (;;) {
      const reference = `T-${Array.from({ length: 6 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join('')}`;
      if (!(await tx.supportTicket.findUnique({ where: { reference }, select: { id: true } }))) return reference;
    }
  }

  /** The mail goes to the account's address, or to the address of a ticket without an account. */
  private async tell<T extends 'support.ticket-received' | 'support.reply'>(
    tx: Tx,
    ticket: SupportTicket,
    template: T,
    params: T extends 'support.reply' ? { messageId: string } : { ticketId: string },
  ): Promise<void> {
    const user = ticket.userId
      ? await tx.user.findUnique({ where: { id: ticket.userId }, select: { id: true, email: true, uiLocale: true, isTestAccount: true } })
      : null;
    const toEmail = user?.email ?? ticket.contactEmail;
    if (!toEmail) return;
    await this.mail.queue(tx, {
      ...(user ? { toUserId: user.id } : {}),
      toEmail,
      template,
      locale: user?.uiLocale ?? this.context.get().locale,
      params: params as never,
      isTest: user?.isTestAccount ?? false,
    });
  }
}

/** The person sees the category they chose; a review that staff started stays an internal matter (BR-545). */
const visibleCategory = (category: SupportTicket['category']): TicketCategory =>
  category === 'FINANCE_REVIEW' ? 'PAYMENT' : category === 'FRAUD_REVIEW' ? 'OTHER' : category;

const toTicket = (row: SupportTicket): Ticket => ({
  id: row.id,
  reference: row.reference,
  category: visibleCategory(row.category),
  subject: row.subject,
  status: row.status,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

/** Staff are not named to the person. */
const toMessage = (row: SupportTicketMessage): TicketMessage => ({
  id: row.id,
  author: row.author as MessageAuthor,
  body: row.body,
  attachments: [],
  createdAt: iso(row.createdAt),
});

const pick = (row: SupportTicket) => ({
  status: row.status,
  priority: row.priority,
  category: row.category,
  assignedToId: row.assignedToId,
});
