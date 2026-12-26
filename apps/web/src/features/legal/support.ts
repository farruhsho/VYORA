import { SITE } from '@/config/site';

/**
 * Text of the public support page: the App Store "Support URL" and the contact page of the Google Play listing
 * (docs/store/README.md). Russian and English only; other languages show the English text. The contact address is
 * `PUBLIC_SUPPORT_EMAIL` (accountDeletion.ts reads it); until the owner sets it the page says so instead of inventing one.
 *
 * Every answer here describes what the product does today; change it when the rule changes (for example the daily
 * number of rewarded unlocks, an owner setting).
 */
export interface SupportText {
  title: string;
  intro: string;
  contactTitle: string;
  contact: (email: string | null) => string;
  faqTitle: string;
  faq: { q: string; a: string }[];
  linksTitle: string;
  privacy: string;
  terms: string;
  deletion: string;
  developer: (name: string) => string;
}

const RU: SupportText = {
  title: `Поддержка ${SITE.name}`,
  intro: `Ответы на частые вопросы о сайте и приложениях ${SITE.name} для Android и iPhone и адрес, по которому можно написать нам.`,
  contactTitle: 'Написать в поддержку',
  contact: (email) =>
    email
      ? `Пишите на ${email}. Если вопрос касается аккаунта, пишите с адреса, к которому он привязан.`
      : 'Адрес поддержки ещё не опубликован. Пока его нет, ответы на частые вопросы ниже.',
  faqTitle: 'Частые вопросы',
  faq: [
    {
      q: 'Как смотреть бесплатно?',
      a: 'Первая серия каждого сериала открыта всем. Следующую серию можно открыть, посмотрев короткую рекламу до конца: серия откроется на 72 часа. Сейчас так можно открыть до 10 серий в день.',
    },
    {
      q: 'Я посмотрел рекламу, а серия не открылась',
      a: 'Серия открывается, только когда рекламная сеть подтвердит, что реклама досмотрена. Если реклама закрылась раньше или не загрузилась, попробуйте ещё раз позже. Если реклама досмотрена, а серия закрыта, напишите нам и укажите сериал, серию и время.',
    },
    {
      q: 'Нужен ли аккаунт?',
      a: 'Первые серии можно смотреть как гость. Бесплатный аккаунт сохраняет историю просмотров и «Мой список» на всех ваших устройствах; открывать серии за рекламу может понадобиться с аккаунтом.',
    },
    {
      q: 'Можно ли купить что-то в приложении?',
      a: 'В приложениях для Android и iPhone сейчас ничего не продаётся.',
    },
    {
      q: 'Для какого возраста сериалы?',
      a: 'У каждого сериала есть возрастная маркировка. В каталоге есть сериалы 16+.',
    },
    {
      q: 'Как удалить аккаунт?',
      a: 'В приложении: «Профиль» → «Настройки» → «Удалить аккаунт». На сайте: «Настройки» → «Удалить аккаунт». Подробности на странице удаления аккаунта.',
    },
  ],
  linksTitle: 'Документы',
  privacy: 'Политика конфиденциальности',
  terms: 'Условия использования',
  deletion: 'Удаление аккаунта',
  developer: (name) => `Приложение ${SITE.name}, разработчик: ${name}.`,
};

const EN: SupportText = {
  title: `${SITE.name} support`,
  intro: `Answers to common questions about the ${SITE.name} website and the Android and iPhone apps, and where to write to us.`,
  contactTitle: 'Contact support',
  contact: (email) =>
    email
      ? `Write to ${email}. For questions about your account, write from the address of the account.`
      : 'The support address is not published yet. Until it is, the answers below cover the common questions.',
  faqTitle: 'Common questions',
  faq: [
    {
      q: 'How do I watch for free?',
      a: 'The first episode of every series is open to everyone. To open the next one, watch a short ad to the end: the episode stays open for 72 hours. You can open up to 10 episodes a day this way.',
    },
    {
      q: 'I watched the ad but the episode is still locked',
      a: 'An episode opens only after the ad network confirms that the ad was watched to the end. If the ad closed early or did not load, try again later. If you watched it all and the episode stays locked, write to us with the series, the episode and the time.',
    },
    {
      q: 'Do I need an account?',
      a: 'You can start watching as a guest. A free account keeps your watch history and My list on all your devices; unlocking episodes with an ad may need an account.',
    },
    {
      q: 'Can I buy anything in the app?',
      a: 'Nothing is sold in the Android and iPhone apps at the moment.',
    },
    {
      q: 'What age are the series for?',
      a: 'Every series carries an age rating. Some series in the catalog are rated 16+.',
    },
    {
      q: 'How do I delete my account?',
      a: 'In the app: Profile → Settings → Delete account. On the website: Settings → Delete account. The account deletion page has the details.',
    },
  ],
  linksTitle: 'Documents',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
  deletion: 'Delete your account',
  developer: (name) => `The ${SITE.name} app, developed by ${name}.`,
};

export const supportText = (localeCode: string): SupportText => (localeCode === 'ru' ? RU : EN);
