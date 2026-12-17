import { BRAND } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  MailTemplates,
  pickLocale,
  renderMail,
  type MailContent,
  type MailTemplateKey,
  type MailToRender,
  type RenderedMail,
} from '../../kernel/mail/mail.templates';
import { EmailLinksService } from './email-links.service';

type Text = Omit<MailContent, 'button'> & { button?: string };
type Texts = { en: Text; ru: Text };

const SIGN_IN_PAGE = 'login';
const SECURITY_PAGE = 'settings/security';

const NOT_YOU = {
  en: `If this was not you, change your password now and sign out your other devices in ${BRAND.name}.`,
  ru: `Если это были не вы, сразу смените пароль и завершите сеансы на других устройствах в ${BRAND.name}.`,
};

const TEXTS = {
  'auth.verify-email': {
    en: {
      subject: `Confirm your email for ${BRAND.name}`,
      paragraphs: ['Confirm this address to finish your registration.'],
      button: 'Confirm email',
      notes: ['The link works once, for 24 hours.', 'If you did not register, ignore this message.'],
    },
    ru: {
      subject: `Подтвердите почту для ${BRAND.name}`,
      paragraphs: ['Подтвердите этот адрес, чтобы завершить регистрацию.'],
      button: 'Подтвердить почту',
      notes: [
        'Ссылка действует 24 часа и только один раз.',
        'Если вы не регистрировались, просто удалите это письмо.',
      ],
    },
  },
  'auth.account-exists': {
    en: {
      subject: `You already have a ${BRAND.name} account`,
      paragraphs: [
        'Someone tried to use this address for another account, but it already has one. You can sign in.',
      ],
      button: 'Sign in',
      notes: [
        'Forgot the password? Choose "Forgot password" on the sign-in page.',
        'If this was not you, ignore this message.',
      ],
    },
    ru: {
      subject: `У вас уже есть аккаунт ${BRAND.name}`,
      paragraphs: [
        'Кто-то пытался использовать этот адрес для другого аккаунта, но аккаунт с ним уже есть. Вы можете войти.',
      ],
      button: 'Войти',
      notes: [
        'Забыли пароль? Нажмите «Забыли пароль» на странице входа.',
        'Если это были не вы, просто удалите это письмо.',
      ],
    },
  },
  'auth.reset-password': {
    en: {
      subject: `Reset your ${BRAND.name} password`,
      paragraphs: ['Choose a new password with the button below. All your other devices will be signed out.'],
      button: 'Choose a new password',
      notes: [
        'The link works once, for 30 minutes.',
        'If you did not ask for this, ignore this message. Your password stays the same.',
      ],
    },
    ru: {
      subject: `Сброс пароля ${BRAND.name}`,
      paragraphs: ['Задайте новый пароль по кнопке ниже. На всех других устройствах сеансы завершатся.'],
      button: 'Задать новый пароль',
      notes: [
        'Ссылка действует 30 минут и только один раз.',
        'Если вы этого не просили, удалите письмо. Пароль останется прежним.',
      ],
    },
  },
  'auth.password-changed': {
    en: {
      subject: `Your ${BRAND.name} password was changed`,
      paragraphs: ['Your password was changed.', NOT_YOU.en],
    },
    ru: {
      subject: `Пароль ${BRAND.name} изменён`,
      paragraphs: ['Пароль вашего аккаунта изменён.', NOT_YOU.ru],
    },
  },
  'auth.change-email': {
    en: {
      subject: `Confirm your new email for ${BRAND.name}`,
      paragraphs: [
        'Confirm this address to use it for your account. Until then the old address stays active.',
      ],
      button: 'Confirm new email',
      notes: ['The link works once, for 24 hours.', 'If you did not ask for this, ignore this message.'],
    },
    ru: {
      subject: `Подтвердите новую почту для ${BRAND.name}`,
      paragraphs: [
        'Подтвердите этот адрес, чтобы использовать его в аккаунте. До этого действует старый адрес.',
      ],
      button: 'Подтвердить новую почту',
      notes: [
        'Ссылка действует 24 часа и только один раз.',
        'Если вы этого не просили, просто удалите это письмо.',
      ],
    },
  },
  'auth.email-changed': {
    en: {
      subject: `The email of your ${BRAND.name} account is changing`,
      paragraphs: ['Someone asked to use a new email address for your account.', NOT_YOU.en],
    },
    ru: {
      subject: `Почта вашего аккаунта ${BRAND.name} меняется`,
      paragraphs: ['Для вашего аккаунта запрошена новая почта.', NOT_YOU.ru],
    },
  },
  'auth.new-device': {
    en: {
      subject: `New sign-in to ${BRAND.name}`,
      paragraphs: ['Your account was used to sign in on a new device.', NOT_YOU.en],
      button: 'Check your devices',
    },
    ru: {
      subject: `Новый вход в ${BRAND.name}`,
      paragraphs: ['В ваш аккаунт вошли с нового устройства.', NOT_YOU.ru],
      button: 'Проверить устройства',
    },
  },
  'auth.session-ended': {
    en: {
      subject: `We signed out one of your ${BRAND.name} devices`,
      paragraphs: [
        'An old sign-in key of this device was used again. That can mean that somebody copied it, so we ended the session.',
        'Sign in again. If you see a device that you do not know, change your password.',
      ],
      button: 'Check your devices',
    },
    ru: {
      subject: `Мы завершили один из ваших сеансов в ${BRAND.name}`,
      paragraphs: [
        'Старый ключ входа этого устройства использовали повторно. Возможно, его скопировали, поэтому мы завершили сеанс.',
        'Войдите снова. Если увидите незнакомое устройство, смените пароль.',
      ],
      button: 'Проверить устройства',
    },
  },
} satisfies Partial<Record<MailTemplateKey, Texts>>;

const MFA_TEXTS = {
  on: {
    en: {
      subject: 'Two-step sign-in is on',
      paragraphs: ['Two-step sign-in is now on. Keep your recovery codes in a safe place.', NOT_YOU.en],
    },
    ru: {
      subject: 'Двухэтапный вход включён',
      paragraphs: ['Двухэтапный вход включён. Храните коды восстановления в надёжном месте.', NOT_YOU.ru],
    },
  },
  off: {
    en: { subject: 'Two-step sign-in is off', paragraphs: ['Two-step sign-in was turned off.', NOT_YOU.en] },
    ru: { subject: 'Двухэтапный вход выключен', paragraphs: ['Двухэтапный вход выключен.', NOT_YOU.ru] },
  },
} satisfies Record<string, Texts>;

@Injectable()
export class AuthMails implements OnModuleInit {
  constructor(
    private readonly templates: MailTemplates,
    private readonly links: EmailLinksService,
  ) {}

  onModuleInit(): void {
    for (const key of ['auth.verify-email', 'auth.reset-password', 'auth.change-email'] as const) {
      this.templates.register(key, async (mail) => {
        const url = await this.links.urlOf(String(mail.params.emailTokenId), mail.locale);
        // Null: the person asked for a newer link or used this one already.
        return url === null ? null : this.render(mail, TEXTS[key], url);
      });
    }
    this.templates.register('auth.account-exists', (mail) =>
      this.render(mail, TEXTS['auth.account-exists'], this.links.pageUrl(mail.locale, SIGN_IN_PAGE)),
    );
    for (const key of [
      'auth.password-changed',
      'auth.email-changed',
      'auth.new-device',
      'auth.session-ended',
    ] as const) {
      this.templates.register(key, (mail) =>
        this.render(mail, TEXTS[key], this.links.pageUrl(mail.locale, SECURITY_PAGE)),
      );
    }
    this.templates.register('auth.mfa-changed', (mail) =>
      this.render(mail, mail.params.enabled === true ? MFA_TEXTS.on : MFA_TEXTS.off, ''),
    );
  }

  private render(mail: MailToRender, texts: Texts, url: string): RenderedMail {
    const { button, ...content } = pickLocale<Text>(texts, mail.locale);
    return renderMail(mail.locale, { ...content, ...(button ? { button: { label: button, url } } : {}) });
  }
}
