'use client';

import type {
  CheckoutSubscriptionRequest,
  PlanList,
  PremiumEntitlement,
  PremiumOverview,
  SubscriptionPlanChangePreview,
} from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { RadioCards } from '@/components/ui/RadioCards';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { QueryView } from '@/features/account/QueryView';
import { asForm, useOnline } from '@/features/account/request';
import { authPaths } from '@/features/auth/addresses';
import { PaymentOptions } from '@/features/store/PaymentOptions';
import { ENTITLEMENTS_KEY, billingApi, useEntitlements, usePlans } from '@/features/store/queries';
import { StoreNotice } from '@/features/store/StoreNotice';
import { useCheckout } from '@/features/store/useCheckout';
import { useI18n } from '@/i18n/provider';
import type { Translator } from '@/i18n/translator';
import { track } from '@/lib/analytics/track';
import { ApiError, describeError, isTransient } from '@/lib/api/errors';
import { SESSION_KEY, useSession } from '@/lib/session/provider';
import {
  benefitLines,
  givesAccess,
  isLiveGatewayPlan,
  isWebPlan,
  optionsFor,
  payAgainOption,
  planOf,
  priceText,
  renewalText,
  type WebPlan,
} from './plans';
import { PremiumStatus, useRenewal } from './PremiumStatus';

export interface PremiumScreenProps {
  returnTo?: string | null;
  /** `?plan=`: an id or a period such as `annual`, chosen first. */
  planHint?: string;
}

/** V16: plans with price per period, renewal and the way to cancel beside the button, and the plans the person has. */
export function PremiumScreen({ returnTo = null, planHint }: PremiumScreenProps) {
  const { t } = useI18n();
  const { status } = useSession();
  const plans = usePlans();
  const entitlements = useEntitlements();
  const episode = returnTo ? /\/ep\/(\d+)/.exec(returnTo)?.[1] : undefined;

  useEffect(() => {
    track('paywall_view', { source: returnTo ? 'locked_episode' : 'direct' });
  }, [returnTo]);

  return (
    <div className="grid max-w-300 gap-8">
      {returnTo && (
        <div>
          <Button
            variant="link"
            iconStart={ChevronLeft}
            label={episode ? t('access.backToEpisode', { n: Number(episode) }) : t('common.back')}
            href={returnTo}
          />
        </div>
      )}
      <header className="grid max-w-160 gap-2">
        <h1 className="type-display-md">{t('nav.premium')}</h1>
        <p className="text-body-lg text-fg-muted">{t('access.premiumPitch')}</p>
      </header>
      <OfflineNotice />
      {/* Without the plans the card still says what the person has and how to stop it. */}
      {entitlements.data && !plans.data && <PremiumStatus overview={entitlements.data} />}
      <QueryView
        query={plans}
        skeleton={
          <LoadingRegion className="grid gap-3 md:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-48 rounded-card" />
            ))}
          </LoadingRegion>
        }
      >
        {(list) =>
          status === 'user' && !entitlements.data && !entitlements.isError ? (
            <LoadingRegion className="grid gap-3 md:grid-cols-3">
              <Skeleton className="h-48 rounded-card" />
            </LoadingRegion>
          ) : (
            <Plans list={list} overview={entitlements.data ?? null} returnTo={returnTo} planHint={planHint} />
          )
        }
      </QueryView>
    </div>
  );
}

/**
 * What the button does for the chosen plan, as the server decides it (SubscriptionsService.checkout): one renewing web
 * plan per person, so a running one is kept, changed, paid again or turned back on, and only then is another one bought.
 */
type Step = 'buy' | 'change' | 'payAgain' | 'current' | 'resume' | 'wait';

function stepFor(plan: WebPlan, live: PremiumEntitlement | undefined, livePlan: WebPlan | undefined): Step {
  if (!live) return 'buy';
  const same = plan.id === livePlan?.id;
  switch (live.state) {
    case 'ACTIVE':
      // A quote exists only for a plan that renews; a cancelled one is turned back on first.
      return live.autoRenew ? (same ? 'current' : 'change') : same ? 'resume' : 'wait';
    case 'GRACE':
    case 'ON_HOLD':
      // The same plan paid again settles the failed renewal; another one cannot be quoted now.
      return same ? 'payAgain' : 'wait';
    default:
      return 'wait';
  }
}

function Plans({
  list,
  overview,
  returnTo,
  planHint,
}: {
  list: PlanList;
  overview: PremiumOverview | null;
  returnTo: string | null;
  planHint: string | undefined;
}) {
  const { t, format, path } = useI18n();
  const { status: session, me } = useSession();
  const router = useRouter();
  const online = useOnline();
  const errorId = useId();
  const payButton = useRef<HTMLButtonElement>(null);
  const items = list.items.filter(isWebPlan);
  const live = overview?.items.find(isLiveGatewayPlan);
  const livePlan = live ? planOf(live, items) : undefined;
  const hinted = items.find((plan) => plan.id === planHint || plan.period.toLowerCase() === planHint);
  const [chosen, setChosen] = useState<string | null>(null);
  const plan = items.find((item) => item.id === chosen) ?? hinted ?? livePlan ?? items[0];
  const failedRenewal = live?.state === 'GRACE' || live?.state === 'ON_HOLD';
  const settling = failedRenewal && plan !== undefined && plan.id === livePlan?.id;
  const offered = plan ? optionsFor(list, plan) : [];
  // Paying a failed renewal again goes through the provider the subscription runs on alone: the server refuses any
  // other one (CONFLICT), so no other one is offered (W2-4 CR9).
  const settleWith = settling ? payAgainOption(live, offered) : undefined;
  const options = settling ? (settleWith ? [settleWith] : []) : offered;
  const [optionKey, setOptionKey] = useState<string | null>(null);
  const option = options.find((item) => item.key === optionKey) ?? options[0];
  const [agreed, setAgreed] = useState(false);
  const [needsAgreement, setNeedsAgreement] = useState(false);
  const [doubleBilling, setDoubleBilling] = useState(false);

  const storePlan = overview?.items.find(
    (item) => givesAccess(item) && item.autoRenew && (item.store === 'APPLE' || item.store === 'GOOGLE'),
  );
  const storeName = t(storePlan?.store === 'APPLE' ? 'access.storeAPPLE' : 'access.storeGOOGLE');

  const checkout = useCheckout<CheckoutSubscriptionRequest>(
    (body, idempotencyKey) => billingApi.monetization.createSubscriptionCheckout({ body, idempotencyKey }),
    { kind: 'plan', to: returnTo },
  );
  const change = usePlanChange(live?.subscriptionId ?? null, list.renewalTerms?.version, checkout);
  const failure = checkout.error ?? change.error;
  const code = failure instanceof ApiError ? failure.code : undefined;
  useEffect(() => {
    if (!failure || !plan) return;
    track('purchase_failed', { planId: plan.id, code: code ?? 'UNKNOWN' });
    if (code === 'LEGAL_ACCEPTANCE_REQUIRED') {
      router.push(path(authPaths.acceptLegal(window.location.pathname + window.location.search)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure, code]);

  const canPay = list.availability === 'AVAILABLE' && list.paymentOptions.length > 0;
  const guest = session !== 'user';
  const minor = me !== null && me.ageBand !== 'ADULT';
  const choose = (id: string) => {
    setChosen(id);
    checkout.reset();
    change.reset();
  };
  const payAgain =
    failedRenewal &&
    livePlan &&
    canPay &&
    !guest &&
    !minor &&
    payAgainOption(live, optionsFor(list, livePlan))
      ? () => {
          flushSync(() => choose(livePlan.id));
          payButton.current?.focus();
        }
      : undefined;
  const card = overview && <PremiumStatus overview={overview} onPayAgain={payAgain} />;

  if (items.length === 0) {
    return (
      <>
        {card}
        {list.availability === 'AVAILABLE' ? (
          <EmptyState title={t('access.plansRegionTitle')} body={t('access.plansRegionBody')} />
        ) : (
          <StoreNotice availability={list.availability} />
        )}
      </>
    );
  }

  const step = plan ? stepFor(plan, live, livePlan) : 'wait';
  const paying = step === 'buy' || step === 'change' || step === 'payAgain';
  const liveName = live?.planName ?? t('nav.premium');
  const waiting =
    live?.state === 'ACTIVE'
      ? t('access.changeAfterEnd', { plan: liveName, date: format.date(live.periodEnd, 'dayLong') })
      : failedRenewal
        ? t(livePlan ? 'access.changeAfterPayment' : 'access.changeAfterCancel', { plan: liveName })
        : t('access.changeWhenActive', { plan: liveName });
  const body = (extra: Partial<CheckoutSubscriptionRequest> = {}): CheckoutSubscriptionRequest => ({
    planId: plan!.id,
    paymentOption: option?.key,
    withdrawalTextVersion: list.withdrawalText?.version,
    renewalTermsVersion: plan!.isAutoRenewing ? list.renewalTerms?.version : undefined,
    returnPath: path(routes.checkoutReturn),
    acceptDoubleBilling: false,
    ...extra,
  });
  const buy = (acceptDoubleBilling = false) => {
    if (!plan || !option || !paying) return;
    if (list.withdrawalText && !agreed) {
      setNeedsAgreement(true);
      return;
    }
    if (storePlan && !acceptDoubleBilling) {
      track('double_billing_warning_shown', { activeStore: storePlan.store! });
      setDoubleBilling(true);
      return;
    }
    setDoubleBilling(false);
    track('purchase_start', { planId: plan.id });
    if (step === 'change') change.preview(plan.id, body({ acceptDoubleBilling }));
    else checkout.start(body({ acceptDoubleBilling }));
  };
  const label = !plan
    ? ''
    : step === 'current'
      ? t('access.currentPlan')
      : step === 'change'
        ? t('access.switchTo', { plan: plan.name })
        : step === 'payAgain'
          ? t('access.payAgainFor', { price: priceText(t, format, plan) })
          : plan.isAutoRenewing
            ? t('access.subscribeFor', { price: priceText(t, format, plan) })
            : t('access.buyFor', { price: priceText(t, format, plan) });

  return (
    <>
      {card}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-12">
        <div className="grid content-start gap-6">
          {!canPay && (
            <StoreNotice
              availability={list.availability === 'AVAILABLE' ? 'AWAITING_CONFIGURATION' : list.availability}
            />
          )}
          <RadioCards
            legend={t('access.choosePlan')}
            className="md:grid-cols-2"
            value={plan?.id ?? null}
            onChange={choose}
            options={items.map((item) => ({
              value: item.id,
              testId: 'app-plan',
              content: <PlanContent plan={item} current={item.id === livePlan?.id} />,
            }))}
          />
        </div>
        {plan && (
          <aside className="grid content-start gap-4 lg:sticky lg:top-24" aria-label={plan.name}>
            <ul className="grid gap-2" aria-label={t('access.benefits')}>
              {benefitLines(t, plan).map((line) => (
                <li key={line} className="flex gap-3 text-body-md">
                  <Check size={20} strokeWidth={2} className="mt-0.5 shrink-0 text-success" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
            {guest ? (
              <div className="grid gap-3">
                <p className="text-body-md text-fg-muted">{t('access.planNeedsAccount')}</p>
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  label={t('auth.createAccount')}
                  href={path(authPaths.register(here(path, returnTo, plan.id), 'wallet'))}
                />
                <Button
                  size="lg"
                  fullWidth
                  label={t('nav.signIn')}
                  href={path(authPaths.login(here(path, returnTo, plan.id), 'wallet'))}
                />
              </div>
            ) : minor ? (
              <p className="text-body-md text-fg-muted">{t('access.adultOnly')}</p>
            ) : canPay ? (
              <div className="grid gap-4">
                {step === 'wait' ? (
                  <Banner variant="info" body={waiting} />
                ) : step === 'payAgain' && !option ? (
                  // The provider the plan runs on is not offered now, and no other one can settle it.
                  <Banner variant="info" body={t('access.payAgainUnavailable')} />
                ) : paying && !option ? (
                  // No way to pay here can charge again each period: a button would only be refused.
                  <Banner variant="info" body={t('access.noRenewingPayment')} />
                ) : step === 'resume' && live ? (
                  <ResumeRenewal item={live} />
                ) : (
                  <>
                    {paying && (
                      <PaymentOptions
                        options={options}
                        value={option?.key ?? null}
                        onChange={(key) => {
                          setOptionKey(key);
                          checkout.reset();
                        }}
                      />
                    )}
                    {paying && list.withdrawalText && (
                      <Checkbox
                        checked={agreed}
                        onChange={(value) => {
                          setAgreed(value);
                          if (value) setNeedsAgreement(false);
                        }}
                        invalid={needsAgreement}
                        label={list.withdrawalText.text}
                        description={needsAgreement ? t('errors.WITHDRAWAL_ACK_REQUIRED') : undefined}
                        testId="app-withdrawal"
                      />
                    )}
                    {/* While the dialog of a change is open, its error is shown in it: the page is inert. */}
                    {failure && !change.quote && code !== 'LEGAL_ACCEPTANCE_REQUIRED' && (
                      <div id={errorId}>
                        <Banner
                          variant="danger"
                          body={checkoutError(t, failure, failure === checkout.error ? step : null)}
                        />
                      </div>
                    )}
                    <Button
                      ref={payButton}
                      variant="primary"
                      size="lg"
                      fullWidth
                      label={label}
                      loading={checkout.busy || change.busy}
                      disabled={!online || step === 'current'}
                      describedBy={failure && !change.quote ? errorId : undefined}
                      onClick={() => buy()}
                      testId="app-subscribe"
                    />
                  </>
                )}
                {step !== 'wait' && (
                  <div className="grid gap-2 text-body-sm text-fg-muted" data-testid="app-renewal-terms">
                    <p>{renewalText(t, format, plan)}</p>
                    {list.renewalTerms && plan.isAutoRenewing && <p>{list.renewalTerms.text}</p>}
                    {plan.isAutoRenewing && <p>{t('access.howToCancel')}</p>}
                    {paying && option && (
                      <p>
                        {option.isTestMode
                          ? t('access.payTestMode')
                          : t('access.payAtBankPlan', { provider: option.name })}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </aside>
        )}
        {storePlan && (
          <Dialog
            open={doubleBilling}
            onClose={() => setDoubleBilling(false)}
            title={t('access.doubleBillingTitle', { store: storeName })}
            description={t('access.doubleBillingBody', { store: storeName })}
            primaryAction={{ label: t('access.keepPlan'), onClick: () => setDoubleBilling(false) }}
            secondaryAction={{ label: t('access.buyAnyway'), onClick: () => buy(true) }}
          />
        )}
        {change.quote && plan && (
          <PlanChangeDialog
            plan={plan}
            quote={change.quote}
            busy={change.busy || checkout.busy}
            requoted={change.requoted}
            error={code === 'LEGAL_ACCEPTANCE_REQUIRED' ? null : failure}
            onClose={change.reset}
            onConfirm={change.confirm}
          />
        )}
      </div>
    </>
  );
}

/**
 * The refusal of a plan's checkout in words (W2-3). PRODUCT_NOT_AVAILABLE means that plans cannot be bought now (for
 * example the gateway runs in test mode). CONFLICT has several causes on the server (SubscriptionsService.checkout): an
 * open payment page, a stale plan-change quote, a renewing store plan, or another provider for a failed renewal. Only a
 * plain purchase, and paying a failed renewal again (which offers nothing but the plan's own provider), leave the open
 * page as the cause; a change of plan keeps the general text.
 */
function checkoutError(t: Translator, error: Error, step: Step | null): string {
  if (step !== null && error instanceof ApiError) {
    if (error.code === 'CONFLICT' && (step === 'buy' || step === 'payAgain'))
      return t('access.planCheckoutOpen');
    if (error.code === 'PRODUCT_NOT_AVAILABLE') return t('access.plansNotBuyable');
  }
  return describeError(t, error).message;
}

/** The plan page with this plan chosen: where a sign-up for it comes back to. */
const here = (path: (value: string) => string, returnTo: string | null, planId: string) =>
  path(`${routes.premium}?plan=${planId}${returnTo ? `&return=${encodeURIComponent(returnTo)}` : ''}`);

function PlanContent({ plan, current }: { plan: WebPlan; current: boolean }) {
  const { t, format } = useI18n();
  return (
    <span className="grid w-full content-start gap-2">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-title-lg">{plan.name}</span>
        {current && <span className="text-label-md text-success">{t('access.currentPlan')}</span>}
      </span>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <bdi className="type-title-lg tabular-nums">{priceText(t, format, plan)}</bdi>
        {plan.offer.compareAt && (
          <s className="text-body-sm text-fg-muted tabular-nums">
            <span className="sr-only">{t('access.insteadOf')} </span>
            {format.money(plan.offer.compareAt)}
          </s>
        )}
      </span>
      <span className="text-body-sm text-fg-muted">{renewalText(t, format, plan)}</span>
      {plan.description && <span className="text-body-sm">{plan.description}</span>}
    </span>
  );
}

/** A cancelled web plan of this kind is turned back on instead of bought a second time. */
function ResumeRenewal({ item }: { item: PremiumEntitlement }) {
  const { t } = useI18n();
  const online = useOnline();
  const resume = useRenewal(item);
  return (
    <>
      {resume.error && <Banner variant="danger" body={describeError(t, resume.error).message} />}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        label={t('access.resumeRenewal')}
        loading={resume.isPending}
        disabled={!online}
        onClick={() => resume.mutate('resume')}
        testId="app-plan-resume"
      />
    </>
  );
}

const isConflict = (error: Error) => error instanceof ApiError && error.is('CONFLICT');

/**
 * Moving from one web plan to another (BR-613): a quote first, then the checkout for a change that starts now, or
 * `changePlan` for one that starts at the end of the period. A quote that got too old is refused with CONFLICT: it is
 * asked again and shown, and the person confirms the new one.
 */
function usePlanChange(
  subscriptionId: string | null,
  termsVersion: string | undefined,
  checkout: {
    start: (body: CheckoutSubscriptionRequest, onError?: (error: Error) => void) => void;
    reset: () => void;
  },
) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [quote, setQuote] = useState<SubscriptionPlanChangePreview | null>(null);
  const [requoted, setRequoted] = useState(false);
  const pending = useRef<CheckoutSubscriptionRequest>(null);
  const key = useRef<string>(null);

  const preview = useMutation({
    ...asForm,
    mutationFn: (planId: string) =>
      billingApi.monetization.previewPlanChange({
        params: { subscriptionId: subscriptionId! },
        query: { planId },
      }),
    onSuccess: setQuote,
  });
  const later = useMutation({
    ...asForm,
    mutationFn: (body: { planId: string; quotedAt: string }) => {
      key.current ??= newIdempotencyKey();
      return billingApi.monetization.changePlan({
        params: { subscriptionId: subscriptionId! },
        body: { ...body, renewalTermsVersion: termsVersion ?? '' },
        idempotencyKey: key.current,
      });
    },
    onSuccess: (overview) => {
      key.current = null;
      setQuote(null);
      client.setQueriesData({ queryKey: ENTITLEMENTS_KEY }, overview);
      void client.invalidateQueries({ queryKey: SESSION_KEY });
      toast.show({ variant: 'success', message: t('access.planChangeSaved') });
    },
    onError: (error) => {
      if (!isTransient(error)) key.current = null;
    },
  });

  const requote = (planId: string) => {
    setRequoted(true);
    preview.mutate(planId);
  };

  return {
    quote,
    requoted,
    busy: preview.isPending || later.isPending,
    error: preview.error ?? later.error,
    preview: (planId: string, body: CheckoutSubscriptionRequest) => {
      pending.current = body;
      setRequoted(false);
      preview.mutate(planId);
    },
    confirm: () => {
      const body = pending.current;
      if (!quote || !body) return;
      setRequoted(false);
      if (quote.starts === 'NOW') {
        checkout.start({ ...body, planChangeQuotedAt: quote.quotedAt }, (error) => {
          if (!isConflict(error)) return;
          checkout.reset();
          requote(body.planId);
        });
      } else {
        later.mutate(
          { planId: body.planId, quotedAt: quote.quotedAt },
          {
            onError: (error) => {
              if (!isConflict(error)) return;
              later.reset();
              requote(body.planId);
            },
          },
        );
      }
    },
    reset: () => {
      setQuote(null);
      setRequoted(false);
      preview.reset();
      later.reset();
      checkout.reset();
    },
  };
}

function PlanChangeDialog({
  plan,
  quote,
  busy,
  requoted,
  error,
  onClose,
  onConfirm,
}: {
  plan: WebPlan;
  quote: SubscriptionPlanChangePreview;
  busy: boolean;
  requoted: boolean;
  error: Error | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t, format } = useI18n();
  const day = format.date(quote.effectiveAt, 'dayLong');
  const renewal = t('access.changeRenews', {
    price: format.money(quote.renewalPrice),
    date: format.date(quote.renewsAt, 'dayLong'),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('access.switchTo', { plan: plan.name })}
      description={
        <span className="grid gap-2">
          {quote.starts === 'NOW' ? (
            <>
              <span>{t('access.changeNow', { price: format.money(quote.dueNow) })}</span>
              {quote.extraDays > 0 && (
                <span>
                  {t('access.changeCredit', { credit: format.money(quote.credit), n: quote.extraDays })}
                </span>
              )}
            </>
          ) : (
            <span>{t('access.changeLater', { date: day })}</span>
          )}
          <span>{renewal}</span>
        </span>
      }
      primaryAction={{
        label:
          quote.starts === 'NOW'
            ? t('access.payAmount', { amount: format.money(quote.dueNow) })
            : t('access.confirmChange'),
        loading: busy,
        onClick: onConfirm,
      }}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
      testId="app-plan-change"
    >
      {(error || requoted) && (
        <div className="grid gap-3">
          {requoted && !busy && !error && <Banner variant="info" body={t('access.quoteRenewed')} />}
          {error && <Banner variant="danger" body={describeError(t, error).message} />}
        </div>
      )}
    </Dialog>
  );
}
