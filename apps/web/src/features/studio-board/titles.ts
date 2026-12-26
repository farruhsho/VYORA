/**
 * Page titles of the studio screens for `generateMetadata` (server code). They read the `studioScreens` catalog directly,
 * so the titles work before the namespace is registered with the server's i18n.
 */
import en from '@/i18n/messages/en/studioScreens.json';
import ru from '@/i18n/messages/ru/studioScreens.json';

type TitleKey = Extract<keyof typeof en, `title.${string}`>;

export function screenTitle(localeCode: string, key: TitleKey): string {
  return (localeCode === 'ru' ? ru : en)[key];
}
