'use client';

import type { PremiumEntitlement, PremiumOverview } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Crown, ExternalLink } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { asForm, useOnline } from '@/features/account/request';
import { ENTITLEMENTS_KEY, billingApi } from '@/features/store/queries';
import { useI18n } from '@/i18n/provider';
import { describeError, isTransient } from '@/lib/api/errors';
import { SESSION_KEY } from '@/lib/session/provider';
import { isLiveGatewayPlan, isWebSubscription } from './plans';

const STORE = {
  APPLE: 'access.storeAPPLE',
  GOOGLE: 'access.storeGOOGLE',
  STRIPE: 'access.storeSTRIPE',
  GATEWAY: 'access.storeGATEWAY',
} as const;

export interface PremiumStatusProps {
  overview: PremiumOverview;
  /** Chooses the plan of a web plan whose renewal failed and leads to its button: paying again settles it. */
  onPayAgain?: () => void;
}

/** The plans the person has now (PremiumStatusCard): until when, whether it renews, and how to stop it. */
export function PremiumStatus({ overview, onPayAgain }: PremiumStatusProps) {
  const items = overview.items.filter((item) => item.state !== 'EXPIRED' && item.state !== 'REVOKED');
  if (items.length === 0) return null;
  return (
    <section className="grid gap-3" data-testid="app-premium-status">
      {items.map((item) => (
        <Entitlement
          key={item.id}
          item={item}
          onPayAgain={isLiveGatewayPlan(item) ? onPayAgain : undefined}
        />
      ))}
    </section>
  );
}

const CANCELLABLE: readonly PremiumEntitlement['state'][] = ['ACTIVE', 'GRACE', 'ON_HOLD'];

/** In GRACE or ON_HOLD the paid period is already over: the server ends the plan at once, not at the period end. */
const endsNow = (item: PremiumEntitlement) => item.state !== 'ACTIVE';

/**
 * Cancelling and resuming the renewal of a web plan. One key per press of the button, kept for its retries (BR-354).
 * The answer is the new overview, shared by every part of the page that shows it.
 */
export function useRenewal(item: PremiumEntitlement) {
  const { t, format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const key = useRef<string>(null);
  const day = format.date(item.periodEnd, 'dayLong');
  return useMutation({
    ...asForm,
    mutationFn: (action: 'cancel' | 'resume') => {
      key.current ??= newIdempotencyKey();
      const input = { params: { subscriptionId: item.subscriptionId! }, idempotencyKey: key.current };
      return action === 'cancel'
        ? billingApi.monetization.cancelSubscription(input)
        : billingApi.monetization.resumeSubscription(input);
    },
    onSuccess: (overview, action) => {
      key.current = null;
      client.setQueriesData({ queryKey: ENTITLEMENTS_KEY }, overview);
      void client.invalidateQueries({ queryKey: SESSION_KEY });
      toast.show({
        variant: 'success',
        message:
          action === 'resume'
            ? t('access.resumedToast', { date: day })
            : endsNow(item)
              ? t('access.cancelledNowToast')
              : t('access.cancelledToast', { date: day }),
      });
    },
    // Only a lost connection or a failure of the server repeats the same key.
    onError: (error) => {
      if (!isTransient(error)) key.current = null;
    },
  });
}

function Entitlement({ item, onPayAgain }: { item: PremiumEntitlement; onPayAgain?: () => void }) {
  const { t, format } = useI18n();
  const online = useOnline();
  const [asking, setAsking] = useState(false);
  const web = isWebSubscription(item);
  const day = (iso: string) => format.date(iso, 'dayLong');
  const change = useRenewal(item);
  const store = item.store ? t(STORE[item.store]) : '';

  const until =
    item.state === 'GRACE' && item.graceEndsAt ? item.graceEndsAt : (item.accessUntil ?? item.periodEnd);
  const line =
    item.state === 'PENDING'
      ? t('access.planPending')
      : item.state === 'ON_HOLD'
        ? t('access.planOnHold')
        : item.state === 'PAUSED' && item.pausedUntil
          ? t('access.planPaused', { date: day(item.pausedUntil) })
          : item.autoRenew && item.state === 'ACTIVE'
            ? t('access.planRenews', { date: day(item.periodEnd) })
            : t('access.planUntil', { date: day(until) });
  // A web plan is paid again on this page (J-13); a plan of a store is repaired in the store.
  const failed =
    item.state === 'GRACE'
      ? web
        ? t('access.planGraceWeb', { date: day(until) })
        : t('access.planGraceStore', { date: day(until), store })
      : item.state === 'ON_HOLD'
        ? web
          ? t('access.planOnHoldWeb')
          : t('access.planOnHoldStore', { store })
        : null;
  const payAgain =
    onPayAgain && online
      ? { label: t('access.payAgain'), onClick: onPayAgain, testId: 'app-pay-again' }
      : undefined;

  return (
    <article className="grid gap-4 rounded-card border border-line bg-surface-1 p-5">
      <header className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <Crown size={28} strokeWidth={1.75} className="mt-0.5 shrink-0 text-premium" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="type-title-lg">{item.planName ?? t('nav.premium')}</h2>
          <p className="text-body-md text-fg-muted">{line}</p>
          {item.nextPlanName && (
            <p className="text-body-md text-fg-muted">
              {t('access.nextPlan', { plan: item.nextPlanName, date: day(item.periodEnd) })}
            </p>
          )}
        </div>
        <span className="flex flex-wrap gap-2">
          {item.store && <Badge label={store} />}
          {item.isTrial && <Badge variant="info" label={t('access.trial')} />}
        </span>
      </header>
      {failed && (
        <Banner variant={item.state === 'GRACE' ? 'warning' : 'danger'} body={failed} action={payAgain} />
      )}
      {change.error && !asking && <Banner variant="danger" body={describeError(t, change.error).message} />}
      <div className="flex flex-wrap gap-3">
        {web && item.autoRenew && CANCELLABLE.includes(item.state) && (
          <Button
            label={t('access.cancelRenewal')}
            onClick={() => {
              change.reset();
              setAsking(true);
            }}
            disabled={!online}
            testId="app-cancel-renewal"
          />
        )}
        {web && !item.autoRenew && item.state === 'ACTIVE' && (
          <Button
            label={t('access.resumeRenewal')}
            loading={change.isPending}
            disabled={!online}
            onClick={() => change.mutate('resume')}
            testId="app-resume-renewal"
          />
        )}
        {!web && item.manageUrl && (
          <a
            href={item.manageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-label-lg text-link underline-offset-4 hover:underline"
          >
            {t('access.manageIn', { store })}
            <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        onClose={() => {
          setAsking(false);
          change.reset();
        }}
        title={t('access.cancelTitle')}
        body={
          endsNow(item)
            ? t('access.cancelEndsNowBody')
            : t('access.cancelBody', { date: day(item.periodEnd) })
        }
        confirmLabel={t('access.cancelRenewal')}
        danger
        loading={change.isPending}
        onConfirm={() =>
          change.mutate('cancel', {
            onSuccess: () => setAsking(false),
          })
        }
      >
        {/* The page behind the dialog is inert: its error belongs here. */}
        {change.error && <Banner variant="danger" body={describeError(t, change.error).message} />}
      </ConfirmDialog>
    </article>
  );
}
