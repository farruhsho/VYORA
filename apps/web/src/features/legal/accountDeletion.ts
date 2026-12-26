import { SITE } from '@/config/site';

/**
 * Text of the public account-deletion page (Google Play "Delete account URL", Apple 5.1.1(v)). It is a page of record
 * for the stores, so it lives here in full and in Russian and English only; other languages show the English text.
 *
 * The developer name must match the store listing exactly: `PUBLIC_DEVELOPER_NAME` (server env), the brand otherwise.
 * The contact address: `PUBLIC_SUPPORT_EMAIL`. Neither is a secret.
 */
export interface DeletionText {
  title: string;
  intro: string;
  stepsTitle: string;
  steps: string[];
  appTitle: string;
  appSteps: string[];
  graceTitle: string;
  grace: string;
  deletedTitle: string;
  deleted: string[];
  keptTitle: string;
  kept: string[];
  storesTitle: string;
  stores: string;
  noAccessTitle: string;
  noAccess: (email: string | null) => string;
  developer: (name: string) => string;
  signIn: string;
  openSettings: string;
}

const RU: DeletionText = {
  title: `Удаление аккаунта ${SITE.name}`,
  intro: `На этой странице описано, как удалить аккаунт ${SITE.name} и связанные с ним данные. Переустанавливать приложение не нужно.`,
  stepsTitle: 'На сайте',
  steps: [
    'Войдите в свой аккаунт на сайте.',
    'Откройте «Настройки» → «Удалить аккаунт» (адрес /settings/delete-account).',
    'Прочитайте, что будет удалено, подтвердите удаление. Если у аккаунта нет пароля, подтвердите вход через Google или Apple.',
  ],
  appTitle: 'В приложении для Android или iPhone',
  appSteps: ['Откройте «Профиль» → «Настройки».', 'Нажмите «Удалить аккаунт» и подтвердите.'],
  graceTitle: '30 дней на отмену',
  grace:
    'После запроса аккаунт сразу перестаёт быть доступен другим людям, а через 30 дней удаляется окончательно. В течение этих 30 дней удаление можно отменить, просто войдя в аккаунт. Мы отправим письмо с подтверждением запроса.',
  deletedTitle: 'Что удаляется',
  deleted: [
    'профиль: имя, адрес электронной почты, аватар, месяц рождения;',
    'вход через Google и Apple (связь с ними отзывается);',
    'история просмотров, «Мой список», лайки, оценки и настройки;',
    'устройства и сеансы входа, push-токены;',
    'оставшиеся монеты на счёте (купленные монеты при удалении не возвращаются).',
  ],
  keptTitle: 'Что сохраняется и почему',
  kept: [
    'записи о платежах и движении монет хранятся в обезличенном виде (без имени и почты) столько, сколько требует бухгалтерский и налоговый учёт;',
    'записи о нарушениях и мошенничестве хранятся в обезличенном виде для защиты сервиса, не дольше установленного законом срока;',
    'резервные копии перезаписываются в течение 35 дней.',
  ],
  storesTitle: 'Подписки в Google Play и App Store',
  stores:
    'Удаление аккаунта не отменяет подписку, оформленную через Google Play или App Store. Отмените её сами: Google Play → Профиль → Платежи и подписки → Подписки, или на iPhone: Настройки → ваше имя → Подписки.',
  noAccessTitle: 'Нет доступа к аккаунту?',
  noAccess: (email) =>
    email
      ? `Восстановите пароль на странице входа. Если это не помогает, напишите на ${email} с адреса, привязанного к аккаунту.`
      : 'Восстановите пароль на странице входа или войдите через Google или Apple.',
  developer: (name) => `Приложение ${SITE.name}, разработчик: ${name}.`,
  signIn: 'Войти',
  openSettings: 'Перейти к удалению аккаунта',
};

const EN: DeletionText = {
  title: `Delete your ${SITE.name} account`,
  intro: `This page explains how to delete your ${SITE.name} account and the data linked to it. You do not need to reinstall the app.`,
  stepsTitle: 'On the website',
  steps: [
    'Sign in to your account on the website.',
    'Open Settings → Delete account (the address /settings/delete-account).',
    'Read what will be deleted and confirm. If your account has no password, confirm with Google or Apple.',
  ],
  appTitle: 'In the Android or iPhone app',
  appSteps: ['Open Profile → Settings.', 'Tap Delete account and confirm.'],
  graceTitle: '30 days to change your mind',
  grace:
    'After the request your account is hidden from other people at once and deleted for good after 30 days. Until then you can cancel by signing in. We send an email that confirms the request.',
  deletedTitle: 'What is deleted',
  deleted: [
    'your profile: name, email address, avatar, birth month;',
    'Google and Apple sign-in (the link is revoked);',
    'watch history, My list, likes, ratings and settings;',
    'devices, sign-in sessions and push tokens;',
    'the coins left in your wallet (purchased coins are not refunded on deletion).',
  ],
  keptTitle: 'What is kept, and why',
  kept: [
    'records of payments and coin movements are kept anonymised (no name or email) for as long as accounting and tax law requires;',
    'records of abuse and fraud are kept anonymised to protect the service, no longer than the law allows;',
    'backups are overwritten within 35 days.',
  ],
  storesTitle: 'Google Play and App Store subscriptions',
  stores:
    'Deleting the account does not cancel a subscription bought through Google Play or the App Store. Cancel it yourself: Google Play → Profile → Payments & subscriptions → Subscriptions, or on iPhone: Settings → your name → Subscriptions.',
  noAccessTitle: 'Cannot sign in?',
  noAccess: (email) =>
    email
      ? `Reset your password on the sign-in page. If that does not help, write to ${email} from the address of the account.`
      : 'Reset your password on the sign-in page, or sign in with Google or Apple.',
  developer: (name) => `The ${SITE.name} app, developed by ${name}.`,
  signIn: 'Sign in',
  openSettings: 'Go to account deletion',
};

export const deletionText = (localeCode: string): DeletionText => (localeCode === 'ru' ? RU : EN);

/** Server only. */
export function developerName(): string {
  return process.env.PUBLIC_DEVELOPER_NAME?.trim() || SITE.name;
}

/** Server only. Null when the owner has not set one. */
export function supportEmail(): string | null {
  const value = process.env.PUBLIC_SUPPORT_EMAIL?.trim();
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
