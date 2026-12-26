/** The page title for `generateMetadata` (server code), read from the catalog itself like the other studio titles. */
import en from '@/i18n/messages/en/studioShoot.json';
import ru from '@/i18n/messages/ru/studioShoot.json';

export const shootTitle = (localeCode: string): string => (localeCode === 'ru' ? ru : en).title;
