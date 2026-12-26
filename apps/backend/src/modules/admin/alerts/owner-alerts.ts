import { BRAND } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Clock } from '../../../kernel/clock/clock';
import { ContextService } from '../../../kernel/context/request-context';
import { MailService } from '../../../kernel/mail/mail.service';
import {
  MailTemplates,
  pickLocale,
  renderMail,
  type MailContent,
  type MailToRender,
} from '../../../kernel/mail/mail.templates';
import {
  PortsService,
  USER_DIRECTORY,
  type OwnerAlertKind,
  type OwnerAlertsPort,
  type UserDirectoryPort,
} from '../../../kernel/ports/ports';
import { iso } from '../../../kernel/util/time';
import type { Tx } from '../../../prisma/prisma.service';

/** What happened, for the owners (BR-858). Names and keys only: never a value, a secret or a link. */
export type SecurityAlertKind = OwnerAlertKind;

export interface OwnerSecurityAlert {
  kind: SecurityAlertKind;
  /** Integration key, flag key, provider key or the first broken record. */
  subject: string;
  actorId: string | null;
  at: string;
}

/** An AI budget reached a threshold (BR-1210). Queued by the AI gateway with the same recipients rule. */
export interface OwnerCostAlert {
  scope: string;
  percent: number;
  spentUsd: number;
  budgetUsd: number;
  at: string;
}

declare module '../../../kernel/mail/mail.templates' {
  interface MailTemplateParams {
    'owner.security-alert': OwnerSecurityAlert;
    'owner.cost-alert': OwnerCostAlert;
  }
}

type Lang = 'en' | 'ru';
const WHAT: Record<SecurityAlertKind, Record<Lang, (subject: string) => string>> = {
  CREDENTIALS_SET: {
    en: (subject) => `The credentials of ${subject} were saved`,
    ru: (subject) => `Сохранены новые ключи доступа ${subject}`,
  },
  CREDENTIALS_REMOVED: {
    en: (subject) => `The credentials of ${subject} were deleted`,
    ru: (subject) => `Ключи доступа ${subject} удалены`,
  },
  SWITCH_ON: {
    en: (subject) => `The switch ${subject} was turned on`,
    ru: (subject) => `Переключатель ${subject} включён`,
  },
  SWITCH_OFF: {
    en: (subject) => `The switch ${subject} was turned off`,
    ru: (subject) => `Переключатель ${subject} выключен`,
  },
  PROVIDER_CHANGED: {
    en: (subject) => `The provider ${subject} was changed`,
    ru: (subject) => `Изменён провайдер ${subject}`,
  },
  ROLES_CHANGED: {
    en: (subject) => `The roles of a staff member changed (${subject})`,
    ru: (subject) => `Изменены роли сотрудника (${subject})`,
  },
  SECOND_FACTOR_RESET: {
    en: (subject) => `The two-step sign-in of a staff member was reset (${subject})`,
    ru: (subject) => `Сброшен двухэтапный вход сотрудника (${subject})`,
  },
  SPEND_LIMIT_CHANGED: {
    en: (subject) => `The spending limit for paid AI models was changed (${subject})`,
    ru: (subject) => `Изменён лимит расходов на платные модели ИИ (${subject})`,
  },
  AUDIT_CHAIN_BROKEN: {
    en: (subject) => `The audit log chain is broken at record ${subject}`,
    ru: (subject) => `Цепочка журнала аудита нарушена на записи ${subject}`,
  },
};

const SECURITY = {
  en: (what: string, who: string, at: string): MailContent => ({
    subject: `${BRAND.name} security alert: ${what}`,
    paragraphs: [
      `${what}.`,
      `By: ${who}. Time: ${at}.`,
      'If this was not planned, open the audit log in the admin panel now.',
    ],
    notes: ['Every owner of the platform receives this message.'],
  }),
  ru: (what: string, who: string, at: string): MailContent => ({
    subject: `${BRAND.name}, безопасность: ${what}`,
    paragraphs: [
      `${what}.`,
      `Кто: ${who}. Когда: ${at}.`,
      'Если этого не планировали, сразу откройте журнал аудита в панели управления.',
    ],
    notes: ['Это письмо получает каждый владелец платформы.'],
  }),
};
const SYSTEM = { en: 'the system', ru: 'система' };

const COST = {
  en: (alert: OwnerCostAlert, at: string): MailContent => ({
    subject: `${BRAND.name} cost alert: ${alert.scope} at ${alert.percent}%`,
    paragraphs: [
      `The AI budget ${alert.scope} has used ${alert.percent}%: USD ${alert.spentUsd.toFixed(2)} of USD ${alert.budgetUsd.toFixed(2)}.`,
      `Time: ${at}.`,
    ],
  }),
  ru: (alert: OwnerCostAlert, at: string): MailContent => ({
    subject: `${BRAND.name}, расходы: ${alert.scope} на ${alert.percent}%`,
    paragraphs: [
      `Бюджет ИИ ${alert.scope} израсходован на ${alert.percent}%: ${alert.spentUsd.toFixed(2)} из ${alert.budgetUsd.toFixed(2)} USD.`,
      `Когда: ${at}.`,
    ],
  }),
};

/** `2026-12-18 06:30 UTC`: owners may live in different zones, so the mail names one. */
const utc = (at: string) => `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;

/**
 * Immediate alerts to every owner (BR-858): one row of the mail outbox per owner, in the transaction of the change, so a
 * change that is rolled back leaves no mail.
 */
@Injectable()
export class OwnerAlerts implements OnModuleInit, OwnerAlertsPort {
  constructor(
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.templates.register('owner.security-alert', (mail) => this.renderSecurity(mail));
    this.templates.register('owner.cost-alert', (mail) => {
      const alert = mail.params as unknown as OwnerCostAlert;
      return renderMail(mail.locale, pickLocale(COST, mail.locale)(alert, utc(alert.at)));
    });
  }

  async security(tx: Tx, kind: SecurityAlertKind, subject: string): Promise<void> {
    const actor = this.context.peek()?.actor;
    const params: OwnerSecurityAlert = {
      kind,
      subject,
      actorId: actor?.kind === 'user' ? actor.userId : null,
      at: iso(this.clock.now()),
    };
    for (const owner of await this.owners(tx)) {
      await this.mail.queue(tx, {
        toUserId: owner.id,
        toEmail: owner.email,
        template: 'owner.security-alert',
        locale: owner.uiLocale,
        params,
        isTest: owner.isTestAccount,
      });
    }
  }

  /** Active holders of the role `owner` with an address. Read in the transaction, so a role granted in it counts. */
  private async owners(tx: Tx) {
    const now = this.clock.now();
    const rows = await tx.userRoleAssignment.findMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        role: { key: 'owner' },
        user: { status: 'ACTIVE', email: { not: null } },
      },
      select: { user: { select: { id: true, email: true, uiLocale: true, isTestAccount: true } } },
      orderBy: { userId: 'asc' },
      distinct: ['userId'],
    });
    return rows.map(({ user }) => ({ ...user, email: user.email! }));
  }

  private async renderSecurity(mail: MailToRender) {
    const alert = mail.params as unknown as OwnerSecurityAlert;
    const lang: Lang = mail.locale.startsWith('ru') ? 'ru' : 'en';
    const what = WHAT[alert.kind]?.[lang]?.(alert.subject);
    if (!what) return null;
    const actor = alert.actorId
      ? (await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs([alert.actorId])).get(alert.actorId)
      : undefined;
    const who = actor?.displayName ?? SYSTEM[lang];
    return renderMail(mail.locale, SECURITY[lang](what, who, utc(alert.at)));
  }
}
