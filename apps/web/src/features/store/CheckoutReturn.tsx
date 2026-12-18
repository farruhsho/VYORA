'use client';

import type { CheckoutState } from '@platform/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, Clock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { moneyPaths } from '@/features/access/paths';
import { MONEY_KEY } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { SESSION_KEY, useSession } from '@/lib/session/provider';
import { readReturn, type CheckoutReturn as Back } from './checkout';
import { billingApi, isFinal } from './queries';

/** Asks every 2 s at first, then every 5 s; after 3 minutes it stops and says that the bank is late. */
const FAST_MS = 2000;
const SLOW_MS = 5000;
const FAST_FOR_MS = 30_000;
const GIVE_UP_MS = 3 * 60_000;

/**
 * The page the bank sends the buyer back to. Coming back proves nothing: only the state of the checkout, which the
 * server sets after it asked the bank itself, says whether the money arrived (BR-401, BR-416).
 */
export function CheckoutReturn({ checkoutId }: { checkoutId: string | null }) {
  const { t, locale, path } = useI18n();
  const { status } = useSession();
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  // Read once on this tab; the server has no storage, and its first picture (waiting) does not use it.
  const [back] = useState<Back | null>(() =>
    checkoutId && typeof window !== 'undefined' ? readReturn(checkoutId) : null,
  );

  const [late, setLate] = useState(false);
  const checkout = useQuery<CheckoutState>({
    // Outside of the money keys: what the payment changed loads again, the final answer stays.
    queryKey: ['checkout', checkoutId, locale.code],
    queryFn: ({ signal }) =>
      billingApi.monetization.getCheckout(
        { params: { checkoutId: checkoutId! }, query: { locale: locale.code } },
        { signal },
      ),
    enabled: status === 'user' && checkoutId !== null && !late,
    refetchInterval: (query) => {
      const state = query.state.data;
      if (state && isFinal(state.status)) return false;
      return query.state.dataUpdateCount < FAST_FOR_MS / FAST_MS ? FAST_MS : SLOW_MS;
    },
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
  const state = checkout.data;
  const final = state !== undefined && isFinal(state.status);
  useEffect(() => {
    if (final || late || !checkoutId) return;
    const timer = setTimeout(() => setLate(true), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [final, late, checkoutId]);

  const onCompleted = useEffectEvent((done: CheckoutState) => {
    // Coins, plans, prices of locked episodes and the account itself have changed.
    void client.invalidateQueries({ queryKey: MONEY_KEY });
    void client.invalidateQueries({ queryKey: ['playback', 'access'] });
    void client.invalidateQueries({ queryKey: ['series', 'episodes'] });
    void client.invalidateQueries({ queryKey: SESSION_KEY });
    if (!back?.to) return;
    toast.show({ variant: 'success', message: doneText(t, done, back.kind) });
    router.replace(back.to);
  });
  const completed = state?.status === 'COMPLETED';
  useEffect(() => {
    if (completed && state) onCompleted(state);
    // Once per checkout: the state does not change after COMPLETED.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completed]);

  if (!checkoutId) {
    return (
      <EmptyState
        level={1}
        title={t('access.checkoutMissingTitle')}
        body={t('access.checkoutMissingBody')}
        action={{ label: t('access.walletTitle'), href: path(routes.wallet) }}
      />
    );
  }
  if (!state && checkout.isError) {
    return <ErrorState error={checkout.error} onRetry={() => void checkout.refetch()} />;
  }
  if (!state || !final) return late ? <Late onAgain={() => setLate(false)} /> : <Waiting />;

  const kind = back?.kind ?? (state.payment?.kind === 'COIN_PACK' || !state.payment ? 'coins' : 'plan');
  const again =
    kind === 'plan'
      ? path(moneyPaths.premium({ returnTo: back?.to ?? undefined }))
      : path(moneyPaths.coinStore({ returnTo: back?.to ?? undefined }));
  const episode = back?.to ? /\/ep\/(\d+)/.exec(back.to)?.[1] : undefined;
  const onward = back?.to
    ? {
        label: episode ? t('access.backToEpisode', { n: Number(episode) }) : t('common.continue'),
        href: back.to,
      }
    : { label: t('access.walletTitle'), href: path(kind === 'plan' ? routes.premium : routes.wallet) };

  if (state.status === 'COMPLETED') {
    return (
      <Result
        icon={CircleCheck}
        tone="text-success"
        title={doneText(t, state, kind)}
        body={t(kind === 'plan' ? 'access.planDoneBody' : 'access.coinsDoneBody')}
        badge={state.payment?.isTest ? t('access.testPayment') : undefined}
      >
        <Button
          variant="primary"
          size="lg"
          label={onward.label}
          href={onward.href}
          testId="app-checkout-onward"
        />
        {state.payment && (
          <Button size="lg" label={t('access.seeReceipt')} href={path(routes.payment(state.payment.id))} />
        )}
      </Result>
    );
  }
  const reason =
    state.status === 'CANCELLED'
      ? t('access.checkoutCancelled')
      : state.status === 'EXPIRED'
        ? t('access.checkoutExpired')
        : t(`access.checkoutFailed${state.failureCode ?? 'PROVIDER_ERROR'}`);
  return (
    <Result icon={CircleX} tone="text-danger" title={t('access.checkoutNotPaidTitle')} body={reason}>
      <Button
        variant="primary"
        size="lg"
        label={t('access.tryAgain')}
        href={again}
        testId="app-checkout-again"
      />
      {back?.to && <Button size="lg" label={onward.label} href={onward.href} />}
    </Result>
  );
}

function doneText(t: ReturnType<typeof useI18n>['t'], state: CheckoutState, kind: Back['kind']): string {
  if (kind === 'plan') return t('access.planDoneTitle');
  const coins = state.payment?.coins ?? 0;
  return coins > 0
    ? t('access.coinsDoneTitle', { coins: t('common.coins', { n: coins }) })
    : t('access.paidTitle');
}

/** After three minutes without a final answer: the asking stops until the person asks again. */
function Late({ onAgain }: { onAgain: () => void }) {
  const { t, path } = useI18n();
  return (
    <Result
      icon={Clock}
      tone="text-fg-muted"
      title={t('access.checkoutLateTitle')}
      body={t('access.checkoutLateBody')}
    >
      <Button
        variant="primary"
        size="lg"
        label={t('access.checkAgain')}
        onClick={onAgain}
        testId="app-checkout-check"
      />
      <Button size="lg" label={t('access.walletTitle')} href={path(routes.wallet)} />
    </Result>
  );
}

function Waiting() {
  const { t } = useI18n();
  return (
    <div
      className="grid max-w-130 justify-items-start gap-4 py-8"
      role="status"
      data-testid="app-checkout-waiting"
    >
      <Spinner size={32} />
      <h1 className="type-display-md">{t('access.checkoutWaitingTitle')}</h1>
      <p className="text-body-lg text-fg-muted">{t('access.checkoutWaitingBody')}</p>
    </div>
  );
}

function Result({
  icon: Icon,
  tone,
  title,
  body,
  badge,
  children,
}: {
  icon: typeof CircleCheck;
  tone: string;
  title: string;
  body: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="grid max-w-130 justify-items-start gap-4 py-8"
      data-testid="app-checkout-result"
      aria-live="polite"
    >
      <Icon size={40} strokeWidth={1.5} className={tone} aria-hidden />
      <h1 className="type-display-md">{title}</h1>
      {badge && <Badge variant="warning" label={badge} />}
      <p className="text-body-lg text-fg-muted">{body}</p>
      <div className="mt-2 flex flex-wrap gap-3">{children}</div>
    </section>
  );
}
