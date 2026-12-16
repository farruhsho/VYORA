import type { SeriesRef } from '@platform/contracts';

/** Addresses of viewer pages without the locale. Use them with `path()` of `useI18n` or with `localizePath`. */
export const routes = {
  home: '/',
  discover: '/discover',
  login: (next?: string) => (next ? `/login?next=${encodeURIComponent(next)}` : '/login'),
  series: (series: Pick<SeriesRef, 'slug'>) => `/series/${series.slug}`,
  episode: (series: Pick<SeriesRef, 'slug'>, number: number) => `/series/${series.slug}/ep/${number}`,
  wallet: '/wallet',
  coinStore: '/wallet/coins',
  premium: '/premium',
  security: '/settings/security',
} as const;
