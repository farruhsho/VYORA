/** The two limits of the owner on paid generation (BR-1201, D-045). Pure rules and the read of both. */
import type { AiBudget } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { minorFrom } from '@/features/economy/money';
import { api, keys } from '@/features/video-studio/api';

export const LIMIT_SCOPES = ['PLATFORM_DAILY', 'PLATFORM_MONTHLY'] as const;
export type LimitScope = (typeof LIMIT_SCOPES)[number];

/** Screen of the limits, linked from the studio and the integrations. */
export const LIMITS_PAGE = '/admin/ai/settings';
export const KEYS_PAGE = '/admin/settings?tab=integrations';
export const STUDIO_PAGE = '/studio/generate';

const MICROS_PER_CENT = 10_000;
/** The largest limit the API takes. */
export const MAX_LIMIT_USD = 1_000_000;

/** `20` or `20,50` dollars in micro-dollars. Null when the text is not such an amount. */
export function limitFrom(text: string): number | null {
  const cents = minorFrom(text, 'USD');
  return cents === null || cents > MAX_LIMIT_USD * 100 ? null : cents * MICROS_PER_CENT;
}

/** The amount as a person types it: 20 or 20.5. */
export const limitText = (microsUsd: number): string => String(microsUsd / 1_000_000);

/** A sum that is gone, in whole cents and never too low: what is left of a limit is never shown too high then. */
export const centsUp = (microsUsd: number): number =>
  Math.ceil(microsUsd / MICROS_PER_CENT) * MICROS_PER_CENT;

/** The three parts of a limit in whole cents. On the screen they add up to the limit: 16.47 + 43.53 = 60. */
export function limitParts({
  limitMicrosUsd,
  spentMicrosUsd,
  reservedMicrosUsd,
}: Pick<AiBudget, 'limitMicrosUsd' | 'reservedMicrosUsd' | 'spentMicrosUsd'>) {
  const spent = centsUp(spentMicrosUsd);
  const used = centsUp(spentMicrosUsd + reservedMicrosUsd);
  return { spent, reserved: used - spent, left: Math.max(0, limitMicrosUsd - used) };
}

export function useSpendLimits(enabled = true) {
  const query = useQuery({
    queryKey: keys.limits(),
    queryFn: ({ signal }) =>
      api.ai.listBudgets({ query: { scope: [...LIMIT_SCOPES], limit: 10 } }, { signal }),
    enabled,
    // Takes reserve and spend while the page is open.
    refetchInterval: 30_000,
  });
  const of = (scope: LimitScope) => query.data?.items.find((budget) => budget.scope === scope) ?? null;
  return { query, daily: of('PLATFORM_DAILY'), monthly: of('PLATFORM_MONTHLY') };
}
