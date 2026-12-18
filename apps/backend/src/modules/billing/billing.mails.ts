import { BRAND, LAUNCH_LOCALES } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { MailService } from '../../kernel/mail/mail.service';
import {
  MailTemplates,
  pickLocale,
  renderMail,
  type MailContent,
  type MailTemplateKey,
  type MailTemplateParams,
  type MailToRender,
} from '../../kernel/mail/mail.templates';
import { iso } from '../../kernel/util/time';
import { toDecimal } from './freedompay.protocol';
import { planName } from './products.service';

declare module '../../kernel/mail/mail.templates' {
  interface MailTemplateParams {
    'billing.receipt': { paymentId: string };
    'billing.renewal-failed': { subscriptionId: string; nextTryAt: string | null };
    'billing.plan-ended': { subscriptionId: string };
    'billing.refunded': { refundId: string };
  }
}
type BillingTemplate = Extract<MailTemplateKey, `billing.${string}`>;

/** `350.00 KGS`: the amount as the bank shows it. */
const money = (amountMinor: number, currency: string) => `${toDecimal(amountMinor, currency)} ${currency}`;
/** `2026-12-18 06:30 UTC`: the mail names its zone, because a buyer may travel. */
const utc = (at: Date | string) => {
  const text = typeof at === 'string' ? at : iso(at);
  return `${text.slice(0, 10)} ${text.slice(11, 16)} UTC`;
};

interface Receipt {
  title: string;
  amount: string;
  at: string;
  reference: string;
  waiver: { version: string; at: string } | null;
}
interface Refunded {
  amount: string;
  paidAt: string;
  coins: number;
}

const TEXTS = {
  receipt: {
    en: (r: Receipt): MailContent => ({
      subject: `${BRAND.name}: payment received`,
      paragraphs: [
        `Thank you. We received your payment for ${r.title}.`,
        `Amount: ${r.amount}. Time: ${r.at}. Payment: ${r.reference}.`,
        ...(r.waiver
          ? [`You asked for delivery at once and waived the right of withdrawal (text ${r.waiver.version}, ${r.waiver.at}).`]
          : []),
      ],
      notes: ['This mail confirms the payment. It is not a fiscal receipt of the tax office.'],
    }),
    ru: (r: Receipt): MailContent => ({
      subject: `${BRAND.name}: оплата получена`,
      paragraphs: [
        `Спасибо. Мы получили оплату: ${r.title}.`,
        `Сумма: ${r.amount}. Время: ${r.at}. Платёж: ${r.reference}.`,
        ...(r.waiver
          ? [`Вы попросили выдать покупку сразу и отказались от права на отказ от покупки (текст ${r.waiver.version}, ${r.waiver.at}).`]
          : []),
      ],
      notes: ['Это письмо подтверждает оплату. Это не фискальный чек налоговой службы.'],
    }),
  },
  renewalFailed: {
    en: (plan: string, amount: string, next: string | null): MailContent => ({
      subject: `${BRAND.name}: your plan could not be renewed`,
      paragraphs: [
        `The bank declined the renewal of ${plan} (${amount}).`,
        next
          ? `We will try again on ${next}. You can also pay again on the page of your plan.`
          : 'We will not try again. Pay again on the page of your plan to keep it.',
      ],
    }),
    ru: (plan: string, amount: string, next: string | null): MailContent => ({
      subject: `${BRAND.name}: не удалось продлить подписку`,
      paragraphs: [
        `Банк отклонил продление: ${plan} (${amount}).`,
        next
          ? `Мы попробуем ещё раз ${next}. Вы также можете оплатить снова на странице подписки.`
          : 'Больше попыток не будет. Чтобы сохранить подписку, оплатите её снова на странице подписки.',
      ],
    }),
  },
  planEnded: {
    en: (plan: string, at: string): MailContent => ({
      subject: `${BRAND.name}: your plan has ended`,
      paragraphs: [`${plan} ended on ${at}. Nothing more is charged.`, 'Free episodes stay open, and you can choose a plan again at any time.'],
    }),
    ru: (plan: string, at: string): MailContent => ({
      subject: `${BRAND.name}: подписка закончилась`,
      paragraphs: [`${plan} закончилась ${at}. Больше ничего не списывается.`, 'Бесплатные серии остаются открытыми, а подписку можно выбрать снова в любой момент.'],
    }),
  },
  refunded: {
    en: (r: Refunded): MailContent => ({
      subject: `${BRAND.name}: refund sent`,
      paragraphs: [
        `We refunded ${r.amount} of your payment of ${r.paidAt}. Your bank may need a few days to show it.`,
        ...(r.coins > 0 ? [`${r.coins} coins of this purchase were taken back.`] : []),
      ],
    }),
    ru: (r: Refunded): MailContent => ({
      subject: `${BRAND.name}: деньги возвращены`,
      paragraphs: [
        `Мы вернули ${r.amount} по платежу от ${r.paidAt}. Банку может понадобиться несколько дней, чтобы показать возврат.`,
        ...(r.coins > 0 ? [`Монеты этой покупки списаны: ${r.coins}.`] : []),
      ],
    }),
  },
};
const BUTTONS = {
  payment: { en: 'View the payment', ru: 'Открыть платёж' },
  plan: { en: 'Open my plan', ru: 'Открыть подписку' },
};

/**
 * Mails of billing: receipt of a payment, failed renewal with the next try, end of a plan, refund done. A row of the
 * outbox holds ids only; the renderer reads the numbers when the mail is sent.
 */
@Injectable()
export class BillingMails implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
    private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.templates.register('billing.receipt', (mail) => this.renderReceipt(mail));
    this.templates.register('billing.renewal-failed', (mail) => this.renderRenewalFailed(mail));
    this.templates.register('billing.plan-ended', (mail) => this.renderPlanEnded(mail));
    this.templates.register('billing.refunded', (mail) => this.renderRefunded(mail));
  }

  /** In the transaction of the change, so a change that is rolled back sends nothing. Nobody without an address. */
  async queue<T extends BillingTemplate>(tx: Tx, userId: string, template: T, params: MailTemplateParams[T]): Promise<void> {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true, status: true, uiLocale: true, isTestAccount: true },
    });
    if (!user?.email || user.status !== 'ACTIVE') return;
    await this.mail.queue(tx, {
      toUserId: userId,
      toEmail: user.email,
      template,
      locale: user.uiLocale,
      params,
      isTest: user.isTestAccount,
    });
  }

  private async renderReceipt(mail: MailToRender) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: String(mail.params.paymentId) },
      include: { product: { include: { plan: { include: { translations: true } } } } },
    });
    if (!payment?.capturedAt) return null;
    const plan = payment.product?.plan;
    const ru = isRu(mail.locale);
    const title = payment.coinsCredited > 0 ? `${payment.coinsCredited} ${ru ? 'монет' : 'coins'}` : plan ? planName(plan, mail.locale) : payment.product?.sku ?? '';
    const content = pickLocale(TEXTS.receipt, mail.locale)({
      title,
      amount: money(payment.grossMinor, payment.currency),
      at: utc(payment.capturedAt),
      reference: payment.id,
      waiver:
        payment.withdrawalWaiverAt && payment.withdrawalWaiverVersion
          ? { version: payment.withdrawalWaiverVersion, at: utc(payment.withdrawalWaiverAt) }
          : null,
    });
    return this.render(mail, content, BUTTONS.payment, `wallet/payments/${payment.id}`);
  }

  private async renderRenewalFailed(mail: MailToRender) {
    const subscription = await this.subscription(String(mail.params.subscriptionId));
    if (!subscription?.renewalAmountMinor || !subscription.renewalCurrency) return null;
    const next = typeof mail.params.nextTryAt === 'string' ? utc(mail.params.nextTryAt) : null;
    const content = pickLocale(TEXTS.renewalFailed, mail.locale)(
      planName(subscription.plan, mail.locale),
      money(subscription.renewalAmountMinor, subscription.renewalCurrency),
      next,
    );
    return this.render(mail, content, BUTTONS.plan, 'premium');
  }

  private async renderPlanEnded(mail: MailToRender) {
    const subscription = await this.subscription(String(mail.params.subscriptionId));
    if (!subscription) return null;
    const content = pickLocale(TEXTS.planEnded, mail.locale)(planName(subscription.plan, mail.locale), utc(subscription.currentPeriodEnd));
    return this.render(mail, content, BUTTONS.plan, 'premium');
  }

  private async renderRefunded(mail: MailToRender) {
    const refund = await this.prisma.refund.findUnique({ where: { id: String(mail.params.refundId) }, include: { payment: true } });
    if (!refund || refund.status !== 'SUCCEEDED') return null;
    const content = pickLocale(TEXTS.refunded, mail.locale)({
      amount: money(refund.amountMinor, refund.currency),
      paidAt: utc(refund.payment.capturedAt ?? refund.payment.purchasedAt),
      coins: Math.max(0, refund.coinsClawedBack),
    });
    return this.render(mail, content, BUTTONS.payment, `wallet/payments/${refund.paymentId}`);
  }

  private subscription(id: string) {
    return this.prisma.subscription.findUnique({ where: { id }, include: { plan: { include: { translations: true } } } });
  }

  private render(mail: MailToRender, content: MailContent, label: { en: string; ru: string }, page: string) {
    const segment = LAUNCH_LOCALES.find(({ code }) => code === mail.locale)?.urlSegment ?? 'en';
    const url = `${this.config.get('PUBLIC_WEB_URL')}/${segment}/${page}`;
    return renderMail(mail.locale, { ...content, button: { label: pickLocale(label, mail.locale), url } });
  }
}

const isRu = (locale: string) => locale.split('-')[0] === 'ru';
