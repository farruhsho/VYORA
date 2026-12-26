import { BRAND } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MailTemplates,
  pickLocale,
  renderMail,
  type MailContent,
  type MailToRender,
  type RenderedMail,
} from '../../kernel/mail/mail.templates';
import { shortReference } from './moderation.rules';
import { ModerationTargets, keyOf } from './moderation.targets';

declare module '../../kernel/mail/mail.templates' {
  interface MailTemplateParams {
    'support.ticket-received': { ticketId: string };
    'support.reply': { messageId: string };
    'moderation.notice-received': { noticeId: string };
    'moderation.decision': { actionId: string };
  }
}

type Texts<A> = { en: (args: A) => MailContent; ru: (args: A) => MailContent };

/**
 * `subject` is the text the person wrote. It is repeated only to the address of a signed-in account: a ticket without an
 * account comes from the public form, where anyone can type any address, so quoting it would let a stranger send their
 * own text under our name. That receipt names only the number.
 */
const TICKET_RECEIVED: Texts<{ reference: string; subject: string | null }> = {
  en: ({ reference, subject }) => ({
    subject: `${BRAND.name} support: we received ${reference}`,
    paragraphs: [
      subject === null
        ? `We received your message. Its number is ${reference}.`
        : `We received your message "${subject}". Its number is ${reference}.`,
      'A person from our team will answer by e-mail. Please name this number if you write to us again.',
    ],
  }),
  ru: ({ reference, subject }) => ({
    subject: `Поддержка ${BRAND.name}: обращение ${reference} получено`,
    paragraphs: [
      subject === null
        ? `Мы получили ваше обращение. Его номер ${reference}.`
        : `Мы получили ваше обращение «${subject}». Его номер ${reference}.`,
      'Сотрудник поддержки ответит вам по электронной почте. Если напишете нам снова, укажите этот номер.',
    ],
  }),
};

const REPLY: Texts<{ reference: string; body: string }> = {
  en: ({ reference, body }) => ({
    subject: `${BRAND.name} support: answer to ${reference}`,
    paragraphs: [`Answer to your request ${reference}:`, body],
    notes: [`To answer, open Help in ${BRAND.name} or write to support and name ${reference}.`],
  }),
  ru: ({ reference, body }) => ({
    subject: `Поддержка ${BRAND.name}: ответ на ${reference}`,
    paragraphs: [`Ответ на ваше обращение ${reference}:`, body],
    notes: [`Чтобы ответить, откройте «Помощь» в ${BRAND.name} или напишите в поддержку и укажите ${reference}.`],
  }),
};

const NOTICE_RECEIVED: Texts<{ reference: string; due: string }> = {
  en: ({ reference, due }) => ({
    subject: `${BRAND.name}: copyright notice ${reference} received`,
    paragraphs: [
      `We received your copyright notice. Its number is ${reference}.`,
      `A complete notice is reviewed by ${due}. We will write to you at this address.`,
    ],
  }),
  ru: ({ reference, due }) => ({
    subject: `${BRAND.name}: уведомление о нарушении авторских прав ${reference} получено`,
    paragraphs: [
      `Мы получили ваше уведомление о нарушении авторских прав. Его номер ${reference}.`,
      `Полное уведомление будет рассмотрено до ${due}. Мы ответим на этот адрес.`,
    ],
  }),
};

type Target = { kind: 'TITLE'; title: string } | { kind: 'COMMENT' } | { kind: 'ACCOUNT' };
const targetEn = (target: Target) =>
  target.kind === 'TITLE' ? `"${target.title}"` : target.kind === 'COMMENT' ? 'your comment' : 'your account';
const targetRu = (target: Target) =>
  target.kind === 'TITLE' ? `«${target.title}»` : target.kind === 'COMMENT' ? 'ваш комментарий' : 'ваш аккаунт';

/** BR-1313: the owner receives the statement of reasons of a measure, and how to object within the appeal window. */
const WARNING: Texts<{ reference: string; target: Target; ground: string; facts: string; deadline: string }> = {
  en: ({ reference, target, ground, facts, deadline }) => ({
    subject: `${BRAND.name}: moderation warning, case ${reference}`,
    paragraphs: [
      `After reports, our moderators reviewed ${targetEn(target)} and issued a warning. Nothing was removed and your access did not change.`,
      `Rule: ${ground}`,
      `Facts: ${facts}`,
      `If you disagree, write to support by ${deadline} and name the case ${reference}. We will review your objection.`,
    ],
  }),
  ru: ({ reference, target, ground, facts, deadline }) => ({
    subject: `${BRAND.name}: предупреждение модерации, дело ${reference}`,
    paragraphs: [
      `После жалоб модераторы проверили ${targetRu(target)} и вынесли предупреждение. Ничего не удалено, ваш доступ не изменился.`,
      `Правило: ${ground}`,
      `Обстоятельства: ${facts}`,
      `Если вы не согласны, напишите в поддержку до ${deadline} и укажите номер дела ${reference}. Мы рассмотрим ваше возражение.`,
    ],
  }),
};

const WITHDRAWN: Texts<{ reference: string; target: Target; facts: string }> = {
  en: ({ reference, target, facts }) => ({
    subject: `${BRAND.name}: warning withdrawn, case ${reference}`,
    paragraphs: [`We withdrew the warning about ${targetEn(target)} (case ${reference}).`, `Reason: ${facts}`],
  }),
  ru: ({ reference, target, facts }) => ({
    subject: `${BRAND.name}: предупреждение отменено, дело ${reference}`,
    paragraphs: [`Мы отменили предупреждение по делу ${reference} (${targetRu(target)}).`, `Причина: ${facts}`],
  }),
};

/** Mails of support and moderation. The outbox row holds ids only; the text is read when the mail is sent. */
@Injectable()
export class ModerationMails implements OnModuleInit {
  constructor(
    private readonly templates: MailTemplates,
    private readonly prisma: PrismaService,
    private readonly targets: ModerationTargets,
  ) {}

  onModuleInit(): void {
    this.templates.register('support.ticket-received', (mail) => this.ticketReceived(mail));
    this.templates.register('support.reply', (mail) => this.reply(mail));
    this.templates.register('moderation.notice-received', (mail) => this.noticeReceived(mail));
    this.templates.register('moderation.decision', (mail) => this.decision(mail));
  }

  private async ticketReceived(mail: MailToRender): Promise<RenderedMail | null> {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: String(mail.params.ticketId) } });
    if (!ticket) return null;
    const texts = pickLocale(TICKET_RECEIVED, mail.locale);
    return renderMail(mail.locale, texts({ reference: ticket.reference, subject: ticket.userId ? ticket.subject : null }));
  }

  private async reply(mail: MailToRender): Promise<RenderedMail | null> {
    const message = await this.prisma.supportTicketMessage.findUnique({
      where: { id: String(mail.params.messageId) },
      include: { ticket: { select: { reference: true } } },
    });
    // An internal note is never mailed, even if it was queued by mistake.
    if (!message || message.isInternal) return null;
    const texts = pickLocale(REPLY, mail.locale);
    return renderMail(mail.locale, texts({ reference: message.ticket.reference, body: message.body }));
  }

  /**
   * A warning or its withdrawal. A warning that was withdrawn before its mail went out is not sent: the withdrawal mail
   * follows. The facts are read from the case, which holds the statement of the latest decision.
   */
  private async decision(mail: MailToRender): Promise<RenderedMail | null> {
    const action = await this.prisma.moderationAction.findUnique({
      where: { id: String(mail.params.actionId) },
      include: { case: true },
    });
    if (!action || action.case.decisionAction !== action.action) return null;
    if (action.action === 'WARN' && action.reversedAt !== null) return null;
    const row = action.case;
    const facts = (await this.targets.facts([row])).get(keyOf(row));
    const target: Target = facts?.title
      ? { kind: 'TITLE', title: facts.title }
      : row.targetType === 'COMMENT'
        ? { kind: 'COMMENT' }
        : { kind: 'ACCOUNT' };
    const reference = shortReference('M', row.id);
    if (action.action === 'RESTORE') {
      return renderMail(mail.locale, pickLocale(WITHDRAWN, mail.locale)({ reference, target, facts: row.statementOfReasons ?? '' }));
    }
    if (action.action !== 'WARN' || !row.appealDeadlineAt) return null;
    const deadline = new Intl.DateTimeFormat(mail.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(row.appealDeadlineAt);
    return renderMail(
      mail.locale,
      pickLocale(WARNING, mail.locale)({
        reference,
        target,
        ground: row.decisionGround ?? '',
        facts: row.statementOfReasons ?? '',
        deadline,
      }),
    );
  }

  private async noticeReceived(mail: MailToRender): Promise<RenderedMail | null> {
    const notice = await this.prisma.copyrightNotice.findUnique({ where: { id: String(mail.params.noticeId) } });
    if (!notice) return null;
    const due = new Date(notice.receivedAt.getTime() + 24 * 60 * 60 * 1000);
    const shown = new Intl.DateTimeFormat(mail.locale, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(due);
    const texts = pickLocale(NOTICE_RECEIVED, mail.locale);
    return renderMail(mail.locale, texts({ reference: shortReference('C', notice.id), due: `${shown} UTC` }));
  }
}
