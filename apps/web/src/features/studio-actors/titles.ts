/** The page title for `generateMetadata` (server code), read from the catalog itself like the other studio titles. */
import en from '@/i18n/messages/en/studioActors.json';
import ru from '@/i18n/messages/ru/studioActors.json';

export const actorsTitle = (localeCode: string): string => (localeCode === 'ru' ? ru : en).title;
