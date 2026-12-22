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

export const leftOf = (budget: Pick<AiBudget, 'limitMicrosUsd' | 'reservedMicrosUsd' | 'spentMicrosUsd'>) =>
  Math.max(0, budget.limitMicrosUsd - budget.reservedMicrosUsd - budget.spentMicrosUsd);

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
