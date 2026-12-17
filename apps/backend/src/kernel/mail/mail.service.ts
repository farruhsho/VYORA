import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../clock/clock';
import { CryptoService } from '../crypto/crypto.service';
import { JobHandler, PermanentJobError, type JobContext, type JobHandlerOf } from '../jobs/job-handler';
import { JobsService } from '../jobs/jobs.service';
import { MetricsService } from '../metrics/metrics.service';
import {
  MailTemplates,
  type MailTemplateKey,
  type MailTemplateParams,
  type RenderedMail,
} from './mail.templates';

export interface QueuedMail<T extends MailTemplateKey = MailTemplateKey> {
  toUserId?: string;
  toEmail: string;
  template: T;
  locale: string;
  params: MailTemplateParams[T];
  isTest?: boolean;
}

@Injectable()
export class MailService {
  constructor(
    private readonly config: AppConfig,
    private readonly jobs: JobsService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  /** Stores the mail and its job in the caller's transaction. */
  async queue<T extends MailTemplateKey>(tx: Tx, mail: QueuedMail<T>): Promise<void> {
    const id = this.crypto.newId();
    await tx.emailOutbox.create({
      data: {
        id,
        userId: mail.toUserId ?? null,
        toEmail: mail.toEmail,
        templateKey: mail.template,
        locale: mail.locale,
        params: { ...mail.params },
        driver: this.config.get('EMAIL_DRIVER'),
        isTest: mail.isTest ?? false,
        scheduledAt: this.clock.now(),
      },
    });
    await this.jobs.enqueue('mail.send', { emailId: id }, { tx, dedupeKey: id });
  }
}

/** Renders a queued mail and hands it to the driver: an SMTP server, or the mailbox table of a developer. */
@Injectable()
@JobHandler('mail.send')
export class MailSendHandler implements JobHandlerOf<'mail.send'> {
  private readonly logger = new Logger('Mail');
  private transport: Transporter | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly templates: MailTemplates,
    private readonly metrics: MetricsService,
    private readonly clock: Clock,
  ) {}

  async handle({ emailId }: { emailId: string }, job: JobContext): Promise<void> {
    const { count } = await this.prisma.emailOutbox.updateMany({
      where: { id: emailId, status: 'QUEUED' },
      data: { attempts: { increment: 1 } },
    });
    if (count === 0) return;
    const mail = await this.prisma.emailOutbox.findUniqueOrThrow({ where: { id: emailId } });
    const render = this.templates.get(mail.templateKey);
    if (!render) throw new PermanentJobError('UNKNOWN_TEMPLATE', `No renderer for ${mail.templateKey}`);
    try {
      const rendered = await render({
        id: mail.id,
        userId: mail.userId,
        toEmail: mail.toEmail,
        locale: mail.locale,
        params: (mail.params ?? {}) as Record<string, unknown>,
      });
      if (!rendered) {
        await this.finish(emailId, { status: 'SUPPRESSED' });
        return;
      }
      if (this.config.get('EMAIL_DRIVER') === 'smtp') await this.sendBySmtp(emailId, mail.toEmail, rendered);
      else await this.keepInMailbox(emailId, mail.toEmail, rendered);
      this.metrics.count('mail.sent', { template: mail.templateKey });
    } catch (error) {
      this.metrics.count('mail.failed', { template: mail.templateKey });
      const lastError = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
      await this.prisma.emailOutbox.update({
        where: { id: emailId },
        data: { lastError, ...(job.isLastAttempt ? { status: 'FAILED' as const } : {}) },
      });
      throw error;
    }
  }

  private async sendBySmtp(id: string, to: string, mail: RenderedMail): Promise<void> {
    this.transport ??= createTransport(this.config.get('SMTP_URL'), {
      from: this.config.get('EMAIL_FROM'),
      disableFileAccess: true,
      disableUrlAccess: true,
    } as object);
    const result = (await this.transport.sendMail({
      to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      // The same id on a repeated send lets the mail server drop the copy.
      messageId: `<${id}@${new URL(this.config.get('PUBLIC_WEB_URL')).hostname}>`,
      headers: { 'Auto-Submitted': 'auto-generated' },
    })) as { messageId?: string };
    await this.finish(id, { status: 'SENT', providerMessageId: result.messageId?.slice(0, 255) ?? null });
  }

  /** Development only: nothing leaves the machine, and the person sees the mail in `dev_mailbox`. */
  private async keepInMailbox(id: string, toEmail: string, mail: RenderedMail): Promise<void> {
    if (this.config.isProduction)
      throw new PermanentJobError('MAIL_DRIVER', 'The development mailbox is not allowed');
    await this.prisma.inTransaction(async (tx) => {
      const data = { toEmail, subject: mail.subject, bodyText: mail.text, bodyHtml: mail.html };
      await tx.devMailbox.upsert({
        where: { outboxId: id },
        create: { outboxId: id, ...data },
        update: data,
      });
      await tx.emailOutbox.update({
        where: { id },
        data: { status: 'CAPTURED_DEV', sentAt: this.clock.now(), lastError: null },
      });
    });
    this.logger.log({ emailId: id }, 'A mail was kept in the development mailbox');
  }

  private async finish(
    id: string,
    data: { status: 'SENT' | 'SUPPRESSED'; providerMessageId?: string | null },
  ): Promise<void> {
    await this.prisma.emailOutbox.update({
      where: { id },
      data: { ...data, lastError: null, ...(data.status === 'SENT' ? { sentAt: this.clock.now() } : {}) },
    });
  }
}
