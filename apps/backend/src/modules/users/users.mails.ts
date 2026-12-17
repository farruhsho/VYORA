import { BRAND } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MailTemplates,
  pickLocale,
  renderMail,
  type MailToRender,
  type RenderedMail,
} from '../../kernel/mail/mail.templates';

type Text = { subject: string; paragraphs: string[]; notes?: string[] };
type Texts = { en: (date: string) => Text; ru: (date: string) => Text };

const EXPORT_READY: Texts = {
  en: (date) => ({
    subject: `Your ${BRAND.name} data is ready`,
    paragraphs: [
      'The copy of your data that you asked for is ready.',
      `Open Settings, Privacy in ${BRAND.name} to download it until ${date}. You will be asked to confirm that it is you.`,
    ],
    notes: ['For your safety this message has no download link.'],
  }),
  ru: (date) => ({
    subject: `Ваши данные ${BRAND.name} готовы`,
    paragraphs: [
      'Копия ваших данных, которую вы запросили, готова.',
      `Откройте «Настройки», «Конфиденциальность» в ${BRAND.name} и скачайте её до ${date}. Мы попросим подтвердить, что это вы.`,
    ],
    notes: ['Для вашей безопасности в этом письме нет ссылки на скачивание.'],
  }),
};
const DELETION_SCHEDULED: Texts = {
  en: (date) => ({
    subject: `Your ${BRAND.name} account will be deleted`,
    paragraphs: [
      `Your account will be deleted on ${date}. Coins, unlocked episodes and history will be lost.`,
      'To keep the account, sign in before that day and choose "Restore account".',
    ],
    notes: ['A subscription of the App Store or Google Play must be cancelled in the store.'],
  }),
  ru: (date) => ({
    subject: `Ваш аккаунт ${BRAND.name} будет удалён`,
    paragraphs: [
      `Аккаунт будет удалён ${date}. Монеты, открытые серии и история пропадут.`,
      'Чтобы сохранить аккаунт, войдите до этого дня и нажмите «Восстановить аккаунт».',
    ],
    notes: ['Подписку App Store или Google Play нужно отменить в самом магазине.'],
  }),
};
const DELETION_CANCELLED: Texts = {
  en: () => ({
    subject: `Your ${BRAND.name} account is restored`,
    paragraphs: ['Your account will not be deleted. Everything is as it was.'],
  }),
  ru: () => ({
    subject: `Ваш аккаунт ${BRAND.name} восстановлен`,
    paragraphs: ['Аккаунт не будет удалён. Всё осталось как было.'],
  }),
};

@Injectable()
export class UsersMails implements OnModuleInit {
  constructor(
    private readonly templates: MailTemplates,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.templates.register('users.export-ready', (mail) =>
      this.render(mail, EXPORT_READY, ({ status, downloadExpiresAt }) =>
        status === 'COMPLETED' ? downloadExpiresAt : null,
      ),
    );
    this.templates.register('users.deletion-scheduled', (mail) =>
      // Cancelled in the meantime: the mail would only frighten.
      this.render(mail, DELETION_SCHEDULED, ({ status, dueAt }) => (status === 'PENDING' ? dueAt : null)),
    );
    this.templates.register('users.deletion-cancelled', (mail) =>
      this.render(mail, DELETION_CANCELLED, ({ requestedAt }) => requestedAt),
    );
  }

  private async render(
    mail: MailToRender,
    texts: Texts,
    dateOf: (request: {
      status: string;
      dueAt: Date;
      requestedAt: Date;
      downloadExpiresAt: Date | null;
    }) => Date | null,
  ): Promise<RenderedMail | null> {
    const request = await this.prisma.dataRequest.findUnique({
      where: { id: String(mail.params.requestId) },
    });
    const date = request && dateOf(request);
    if (!date) return null;
    const shown = new Intl.DateTimeFormat(mail.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date);
    return renderMail(mail.locale, pickLocale<Texts['en']>(texts, mail.locale)(shown));
  }
}
