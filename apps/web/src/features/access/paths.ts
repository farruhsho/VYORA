import { routes } from '@/config/routes';
import { safeNext } from '@/lib/session/next-path';

/** Query parameter that opens the sheet of a locked episode again after a detour (SCREENS V11). */
export const SHEET_UNLOCK = 'sheet=unlock';

/** The episode with its sheet open: where a purchase or a sign-up comes back to. */
export const unlockReturn = (episodePath: string): string => `${episodePath}?${SHEET_UNLOCK}`;

const withQuery = (path: string, values: Record<string, string | number | undefined>): string => {
  const query = new URLSearchParams(
    Object.entries(values)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([name, value]) => [name, String(value)]),
  ).toString();
  return query ? `${path}?${query}` : path;
};

/** Addresses without the locale, like `config/routes.ts`. `returnTo` is a full path with its locale. */
export const moneyPaths = {
  coinStore: ({ shortfall, returnTo }: { shortfall?: number; returnTo?: string } = {}) =>
    withQuery(routes.coinStore, { shortfall, return: returnTo }),
  premium: ({ returnTo, plan }: { returnTo?: string; plan?: string } = {}) =>
    withQuery(routes.premium, { plan, return: returnTo }),
  history: (filter?: string) => withQuery(routes.walletHistory, { type: filter?.toLowerCase() }),
} as const;

type Param = string | string[] | undefined | null;

/** `?return=`: only a path of this site, never another origin. */
export const parseReturn = (value: Param): string | null => safeNext(value, '') || null;

/** `?shortfall=`: the coins that are missing, a whole positive number. */
export function parseShortfall(value: Param): number | undefined {
  if (typeof value !== 'string' || !/^[1-9]\d{0,6}$/.test(value)) return undefined;
  return Number(value);
}
