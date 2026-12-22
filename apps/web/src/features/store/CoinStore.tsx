'use client';

import type { CheckoutCoinPackRequest, ProductCoinPack, ProductCoinPackList } from '@platform/contracts';
import { ChevronLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { CoinIcon } from '@/components/ui/CoinIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { RadioCards } from '@/components/ui/RadioCards';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { QueryView } from '@/features/account/QueryView';
import { useOnline } from '@/features/account/request';
import { authPaths } from '@/features/auth/addresses';
import { useWallet } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { ApiError, describeError } from '@/lib/api/errors';
import { PaymentOptions } from './PaymentOptions';
import { billingApi, useCoinPacks } from './queries';
import { StoreNotice } from './StoreNotice';
import { useCheckout } from './useCheckout';

export interface CoinStoreProps {
  /** Coins missing for the episode the person came from. */
  shortfall?: number;
  /** Localized path back to that episode, with its sheet open. */
  returnTo?: string | null;
}

/** V17: coin packs with the price of the bank, and the way to its payment page. Coins come only after its answer. */
export function CoinStore({ shortfall, returnTo = null }: CoinStoreProps) {
  const { t } = useI18n();
  const wallet = useWallet();
  const packs = useCoinPacks();
  const episode = returnTo ? /\/ep\/(\d+)/.exec(returnTo)?.[1] : undefined;

  useEffect(() => {
    track('coin_store_view', { source: returnTo ? 'locked_episode' : 'wallet', shortfall });
  }, [returnTo, shortfall]);

  return (
    <div className="grid max-w-300 gap-6">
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
      <header className="grid gap-2">
        <h1 className="type-display-md">{t('access.storeTitle')}</h1>
        {wallet.data && (
          <p className="text-body-lg text-fg-muted tabular-nums">
            {t('access.youHave', { coins: t('common.coins', { n: wallet.data.balance }) })}
            {shortfall !== undefined &&
              ` · ${t('access.missing', { coins: t('common.coins', { n: shortfall }) })}`}
          </p>
        )}
      </header>
      <OfflineNotice />
      <QueryView
        query={packs}
        skeleton={
          <LoadingRegion className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((key) => (
              <Skeleton key={key} className="h-36 rounded-card" />
            ))}
          </LoadingRegion>
        }
      >
        {(list) => <Packs list={list} shortfall={shortfall} episode={episode} returnTo={returnTo} />}
      </QueryView>
      <p className="max-w-160 text-body-sm text-fg-muted">
        {t('access.purchasedNeverExpire')} {t('access.coinsNoCash')}
      </p>
    </div>
  );
}

/** The smallest pack that covers what is missing: chosen first, and marked (J-07 F1). */
function coveringPack(items: readonly ProductCoinPack[], shortfall: number | undefined) {
  if (shortfall === undefined) return undefined;
  return items.filter((pack) => pack.coins >= shortfall).sort((a, b) => a.coins - b.coins)[0];
}

function Packs({
  list,
  shortfall,
  episode,
  returnTo,
}: {
  list: ProductCoinPackList;
  shortfall: number | undefined;
  episode: string | undefined;
  returnTo: string | null;
}) {
  const { t, format, path } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const errorId = useId();
  const items = list.items.filter((pack) => pack.offer.store === 'WEB');
  const covering = coveringPack(items, shortfall);
  const [chosen, setChosen] = useState<string | null>(null);
  const packId =
    chosen ?? covering?.id ?? items.find((pack) => pack.isFirstPurchaseOffer)?.id ?? items[0]?.id;
  const pack = items.find((item) => item.id === packId);
  const [optionKey, setOptionKey] = useState<string | null>(null);
  const option = list.paymentOptions.find((item) => item.key === optionKey) ?? list.paymentOptions[0];
  const [agreed, setAgreed] = useState(false);
  const [needsAgreement, setNeedsAgreement] = useState(false);

  const checkout = useCheckout<CheckoutCoinPackRequest>(
    (body, idempotencyKey) => billingApi.monetization.createCoinCheckout({ body, idempotencyKey }),
    { kind: 'coins', to: returnTo },
  );
  const failure = checkout.error;
  const code = failure instanceof ApiError ? failure.code : undefined;
  useEffect(() => {
    if (!failure || !pack) return;
    track('coin_purchase_failed', { productId: pack.id, code: code ?? 'UNKNOWN' });
    if (code === 'LEGAL_ACCEPTANCE_REQUIRED') {
      router.push(path(authPaths.acceptLegal(window.location.pathname + window.location.search)));
    }
    // `pack` is read when the error arrives, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure, code, router, path]);

  if (items.length === 0) {
    return list.availability === 'AVAILABLE' ? (
      <EmptyState title={t('access.storeRegionTitle')} body={t('access.storeRegionBody')} />
    ) : (
      <StoreNotice availability={list.availability} returnTo={returnTo} />
    );
  }

  const canPay = list.availability === 'AVAILABLE' && list.paymentOptions.length > 0;
  const price = pack?.offer.store === 'WEB' ? pack.offer.price : null;
  const pay = () => {
    if (!pack || !option) return;
    if (list.withdrawalText && !agreed) {
      setNeedsAgreement(true);
      return;
    }
    track('coin_purchase_start', { productId: pack.id });
    checkout.start({
      productId: pack.id,
      paymentOption: option.key,
      withdrawalTextVersion: list.withdrawalText ? list.withdrawalText.version : undefined,
      returnPath: path(routes.checkoutReturn),
    });
  };

  return (
    <div className="grid gap-6">
      {!canPay && list.availability !== 'AVAILABLE' && (
        <StoreNotice availability={list.availability} returnTo={returnTo} />
      )}
      {!canPay && list.availability === 'AVAILABLE' && (
        <StoreNotice availability="AWAITING_CONFIGURATION" returnTo={returnTo} />
      )}
      <RadioCards
        legend={t('access.choosePack')}
        hideLegend
        className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
        value={packId ?? null}
        onChange={(value) => {
          setChosen(value);
          checkout.reset();
        }}
        options={items.map((item) => ({
          value: item.id,
          testId: 'app-coin-pack',
          disabled: !canPay,
          content: (
            <PackContent
              pack={item}
              covers={item.id === covering?.id ? episode : undefined}
              coversShortfall={item.id === covering?.id}
            />
          ),
        }))}
      />
      {canPay && (
        <div className="grid max-w-130 gap-4">
          <PaymentOptions
            options={list.paymentOptions}
            value={option?.key ?? null}
            onChange={(key) => {
              setOptionKey(key);
              checkout.reset();
            }}
          />
          {list.withdrawalText && (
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
          {failure && code !== 'LEGAL_ACCEPTANCE_REQUIRED' && (
            <div id={errorId}>
              <Banner variant="danger" body={describeError(t, failure).message} />
            </div>
          )}
          <Button
            variant="primary"
            size="lg"
            fullWidth
            label={price ? t('access.payAmount', { amount: format.money(price) }) : t('access.pay')}
            loading={checkout.busy}
            disabled={!online || !pack}
            describedBy={failure ? errorId : undefined}
            onClick={pay}
            testId="app-pay"
          />
          <p className="text-body-sm text-fg-muted">
            {option?.isTestMode
              ? t('access.payTestMode')
              : t('access.payAtBank', { provider: option?.name ?? '' })}
          </p>
        </div>
      )}
    </div>
  );
}

function PackContent({
  pack,
  covers,
  coversShortfall,
}: {
  pack: ProductCoinPack;
  covers: string | undefined;
  coversShortfall: boolean;
}) {
  const { t, format } = useI18n();
  const { offer } = pack;
  return (
    <span className="grid w-full content-start gap-1">
      <span className="flex items-center gap-2 text-coin">
        <CoinIcon size={22} />
        <span className="type-numeric-md tabular-nums">{format.number(pack.coins)}</span>
        <span className="sr-only">{t('common.coins', { n: pack.coins })}</span>
      </span>
      {pack.bonusCoins > 0 && (
        <span className="text-body-sm text-success">{t('access.bonusIncluded', { n: pack.bonusCoins })}</span>
      )}
      {offer.store === 'WEB' && (
        <span className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <bdi className="type-title-md tabular-nums">{format.money(offer.price)}</bdi>
          {offer.compareAt && (
            <s className="text-body-sm text-fg-muted tabular-nums">
              <span className="sr-only">{t('access.insteadOf')} </span>
              {format.money(offer.compareAt)}
            </s>
          )}
        </span>
      )}
      {(pack.isFirstPurchaseOffer || coversShortfall) && (
        <span className="mt-2 flex flex-wrap gap-1">
          {pack.isFirstPurchaseOffer && <Badge variant="coin" label={t('access.firstPurchase')} />}
          {coversShortfall && (
            <Badge
              variant="new"
              label={covers ? t('access.coversEpisode', { n: Number(covers) }) : t('access.coversShortfall')}
            />
          )}
        </span>
      )}
    </span>
  );
}
