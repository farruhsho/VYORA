'use client';

import type {
  CheckoutState,
  PlanList,
  PremiumOverview,
  ProductCoinPackList,
  Purchase,
  PurchasePage,
} from '@platform/contracts';
import { monetizationRoutes } from '@platform/contracts/dist/routes/monetization.routes';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { MONEY_KEY } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';

export const billingApi = apiFor({ monetization: monetizationRoutes });

export const ENTITLEMENTS_KEY = [...MONEY_KEY, 'entitlements'] as const;

/** Packs for the platform and region of the caller. Without a payment provider they come without a way to pay. */
export function useCoinPacks() {
  const { status } = useSession();
  return useQuery<ProductCoinPackList>({
    queryKey: [...MONEY_KEY, 'packs'],
    queryFn: ({ signal }) => billingApi.monetization.listCoinPacks(undefined, { signal }),
    enabled: status === 'user',
  });
}

/** Plans are shown to guests too; buying needs an account. */
export function usePlans() {
  const { locale } = useI18n();
  const { ready } = useSession();
  return useQuery<PlanList>({
    queryKey: [...MONEY_KEY, 'plans', locale.code],
    queryFn: ({ signal }) =>
      billingApi.monetization.listPlans({ query: { locale: locale.code } }, { signal }),
    enabled: ready,
  });
}

export function useEntitlements(enabled = true) {
  const { locale } = useI18n();
  const { status } = useSession();
  return useQuery<PremiumOverview>({
    queryKey: [...ENTITLEMENTS_KEY, locale.code],
    queryFn: ({ signal }) =>
      billingApi.monetization.getEntitlements({ query: { locale: locale.code } }, { signal }),
    enabled: status === 'user' && enabled,
  });
}

export function usePayments() {
  const { locale } = useI18n();
  const { status } = useSession();
  return useInfiniteQuery<PurchasePage>({
    queryKey: [...MONEY_KEY, 'payments', locale.code],
    queryFn: ({ pageParam, signal }) =>
      billingApi.monetization.listPayments(
        { query: { locale: locale.code, limit: 20, cursor: pageParam as string | undefined } },
        { signal },
      ),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: status === 'user',
    staleTime: 0,
  });
}

export function usePayment(paymentId: string) {
  const { locale } = useI18n();
  const { status } = useSession();
  return useQuery<Purchase>({
    queryKey: [...MONEY_KEY, 'payment', paymentId, locale.code],
    queryFn: ({ signal }) =>
      billingApi.monetization.getPayment(
        { params: { paymentId }, query: { locale: locale.code } },
        { signal },
      ),
    enabled: status === 'user',
  });
}

/** Final states of a checkout: nothing changes after them. */
export const isFinal = (status: CheckoutState['status']): boolean =>
  status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED';
