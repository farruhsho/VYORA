'use client';

import type { AdminProduct } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import { Failure, Section, useOwnerChange } from './parts';
import { OffSaleSummary, ProductSale } from './products';
import { useEconomyText } from './useEconomyText';

/**
 * Coin packs with their store products and web prices. While App Store or Google Play sells coin packs in the app, a
 * pack goes on sale only beside an equal store product (BR-413).
 */
export function CoinPacks() {
  const e = useEconomyText();
  const { can } = useSession();
  const canEdit = can('economy.price.edit');
  const [creating, setCreating] = useState(false);
  const query = useQuery({
    queryKey: [...keys.products, 'COIN_PACK'],
    queryFn: ({ signal }) => api.admin.listProducts({ query: { type: 'COIN_PACK' } }, { signal }),
  });
  const packs = query.data?.items;
  return (
    <Section
      id="coin-packs"
      title={e('packsTitle')}
      body={e('packsBody')}
      action={
        canEdit &&
        packs && (
          <Button
            variant="secondary"
            iconStart={Plus}
            label={e('newPack')}
            onClick={() => setCreating(true)}
          />
        )
      }
    >
      {query.isError && !packs ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !packs ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : packs.length === 0 ? (
        <EmptyState
          compact
          variant="first-use"
          title={e('packsEmptyTitle')}
          body={e('packsEmptyBody')}
          action={
            canEdit
              ? { label: e('newPack'), variant: 'secondary', onClick: () => setCreating(true) }
              : undefined
          }
        />
      ) : (
        <>
          <OffSaleSummary products={packs} type="COIN_PACK" />
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {packs.map((pack) => (
              <PackRow key={pack.id} pack={pack} canEdit={canEdit} />
            ))}
          </ul>
        </>
      )}
      {creating && <NewPack onClose={() => setCreating(false)} />}
    </Section>
  );
}

function PackRow({ pack, canEdit }: { pack: AdminProduct; canEdit: boolean }) {
  const e = useEconomyText();
  const name = e('coinsN', { n: pack.coins ?? 0 });
  return (
    <li className="py-4" data-testid="app-coin-pack" data-sku={pack.sku}>
      <ProductSale
        product={pack}
        name={name}
        canEdit={canEdit}
        heading={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="type-title-sm tabular-nums" title={pack.sku}>
                {name}
              </p>
              <Badge
                variant={pack.isActive ? 'success' : 'neutral'}
                label={pack.isActive ? e('active') : e('inactive')}
              />
              {pack.isFirstPurchaseOffer && <Badge variant="coin" label={e('firstPurchase')} />}
            </div>
            <p className="text-caption text-fg-muted">
              {[
                pack.displayBonusCoins ? e('bonusShown', { n: pack.displayBonusCoins }) : null,
                pack.countryCodes.length > 0
                  ? e('onlyIn', { list: pack.countryCodes.join(', ') })
                  : e('everyCountry'),
              ]
                .filter(Boolean)
                .join('. ')}
            </p>
          </>
        }
      />
    </li>
  );
}

function NewPack({ onClose }: { onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const [sku, setSku] = useState('');
  const [coins, setCoins] = useState('');
  const [bonus, setBonus] = useState('');
  const [first, setFirst] = useState(false);
  const [checked, setChecked] = useState(false);
  const skuOk = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(sku) && sku.length <= 64;
  const coinsN = Number(coins);
  const coinsOk = Number.isInteger(coinsN) && coinsN >= 1 && coinsN <= 1_000_000;
  const bonusN = bonus.trim() === '' ? null : Number(bonus);
  const bonusOk = bonusN === null || (Number.isInteger(bonusN) && bonusN >= 0 && bonusN <= coinsN);
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.createProduct({
        body: {
          type: 'COIN_PACK',
          sku,
          coins: coinsN,
          displayBonusCoins: bonusN,
          isFirstPurchaseOffer: first,
          sortOrder: 0,
          countryCodes: [],
        },
      }),
    invalidate: keys.products,
    done: (product) => {
      onClose();
      return e('packCreated', { sku: product.sku });
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('newPack')}
        description={e('newPackBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: e('createPack'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (skuOk && coinsOk && bonusOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField
            label={e('sku')}
            helper={e('skuHelper')}
            error={checked && !skuOk ? e('skuError') : undefined}
          >
            <Input value={sku} onChange={setSku} autoComplete="off" maxLength={64} />
          </FormField>
          <FormField
            label={e('coins')}
            error={checked && !coinsOk ? e('numberBetween', { min: 1, max: 1_000_000 }) : undefined}
          >
            <Input type="number" value={coins} onChange={setCoins} />
          </FormField>
          <FormField
            label={e('bonusCoins')}
            helper={e('bonusCoinsHelper')}
            error={checked && !bonusOk ? e('bonusError') : undefined}
          >
            <Input type="number" value={bonus} onChange={setBonus} />
          </FormField>
          <Checkbox
            checked={first}
            onChange={setFirst}
            label={e('firstPurchase')}
            description={e('firstPurchaseHelper')}
          />
        </div>
      </Dialog>
      {dialog}
    </>
  );
}
