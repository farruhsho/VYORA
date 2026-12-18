import type { FeedMode, SeriesRef } from '@platform/contracts';

/** Addresses of viewer pages without the locale. Use them with `path()` of `useI18n` or with `localizePath`. */
export const routes = {
  home: '/',
  feed: (mode?: FeedMode) => (mode && mode !== 'FOR_YOU' ? `/feed?mode=${mode.toLowerCase()}` : '/feed'),
  discover: '/discover',
  trending: '/discover/trending',
  explore: '/discover/explore',
  genre: (slug: string) => `/discover/genre/${slug}`,
  collection: (slug: string) => `/discover/collection/${slug}`,
  language: (code: string) => `/discover/language/${code}`,
  search: (query?: string) => (query ? `/search?q=${encodeURIComponent(query)}` : '/search'),
  login: (next?: string) => (next ? `/login?next=${encodeURIComponent(next)}` : '/login'),
  series: (series: Pick<SeriesRef, 'slug'>) => `/series/${series.slug}`,
  episodes: (series: Pick<SeriesRef, 'slug'>) => `/series/${series.slug}/episodes`,
  episode: (series: Pick<SeriesRef, 'slug'>, number: number) => `/series/${series.slug}/ep/${number}`,
  wallet: '/wallet',
  walletHistory: '/wallet/history',
  coinStore: '/wallet/coins',
  payments: '/wallet/payments',
  payment: (id: string) => `/wallet/payments/${id}`,
  /** The bank sends the buyer back here, with `?checkout={id}` added by the API. */
  checkoutReturn: '/wallet/checkout',
  premium: '/premium',
  unlocked: '/my-list/unlocked',
  security: '/settings/security',
} as const;
