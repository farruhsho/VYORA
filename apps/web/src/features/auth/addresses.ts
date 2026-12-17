import type { Reason } from './reason';

const withQuery = (path: string, values: Record<string, string | undefined>): string => {
  const query = new URLSearchParams(
    Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined),
  ).toString();
  return query ? `${path}?${query}` : path;
};

/** Addresses without the locale, like `config/routes.ts`. `next` is a full path with its locale. */
export const authPaths = {
  login: (next?: string, reason?: Reason) => withQuery('/login', { next, reason }),
  register: (next?: string, reason?: Reason) => withQuery('/register', { next, reason }),
  forgot: '/forgot-password',
  suspended: '/account-suspended',
  acceptLegal: (next?: string) => withQuery('/legal/accept', { next }),
  legal: (document: string) => `/legal/${document}`,
} as const;
