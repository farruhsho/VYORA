'use client';

import type { AdminPricePoint, AdminProduct, BillingStore, ProductType } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleCheck, Tag, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import { minorFrom } from './money';
import { Failure, useOwnerChange } from './parts';
import type { EconomyText } from './text';
import { useEconomyText } from './useEconomyText';

/** Web price lists: one for every bank gateway, one for Stripe. App Store and Google Play prices live in the stores. */
const WEB_STORES = ['GATEWAY', 'STRIPE'] as const;
const APP_STORES: readonly BillingStore[] = ['APPLE', 'GOOGLE'];

/** Web prices that run now or start later, the ones that let a product go on sale (BR-413). */
export function openWebPrices(product: AdminProduct, now: number): AdminPricePoint[] {
  return product.prices.filter(
    (price) =>
      price.isActive &&
      (price.effectiveTo === null || Date.parse(price.effectiveTo) > now) &&
      (WEB_STORES as readonly string[]).includes(price.store),
  );
}

/**
 * App stores with a switched-on route that sells this kind of product in the app. Null when the person may not read the
 * payment routes, or the API wants the password first: then nobody knows here whether a store product is needed. That is
 * worth a note beside the product, not a window for the password over the prices.
 */
export function useStoreRoutes(type: ProductType): BillingStore[] | null {
  const { can } = useSession();
  const allowed = can('platform.payment_provider.manage');
  const query = useQuery({
    queryKey: keys.paymentProviders,
    queryFn: ({ signal }) => api.admin.listPaymentProviders(undefined, { signal }),
    enabled: allowed,
  });
  if (!allowed || !query.data) return null;
  const { items, routes } = query.data;
  return APP_STORES.filter((store) =>
    routes.some(
      (route) =>
        route.isEnabled &&
        route.productType === type &&
        items.find((provider) => provider.id === route.providerId)?.store === store,
    ),
  );
}

export type Blocker =
  { kind: 'NO_WEB_PRICE' } | { kind: 'STORE'; store: BillingStore } | { kind: 'STORES_UNKNOWN' };

/** What the API would refuse an activation for, in the order the owner fixes it. Empty: it can go on sale. */
export function saleBlockers(
  product: AdminProduct,
  storeRoutes: BillingStore[] | null,
  now: number,
): Blocker[] {
  const blockers: Blocker[] = [];
  if (openWebPrices(product, now).length === 0) blockers.push({ kind: 'NO_WEB_PRICE' });
  const missing = product.parity.missingStores.filter((store) => APP_STORES.includes(store));
  if (storeRoutes === null) {
    if (missing.length > 0) blockers.push({ kind: 'STORES_UNKNOWN' });
  } else {
    for (const store of missing) if (storeRoutes.includes(store)) blockers.push({ kind: 'STORE', store });
  }
  return blockers;
}

function blockerText(e: EconomyText, blocker: Blocker, product: AdminProduct): string {
  const kind = e(`kind_${product.type}`);
  switch (blocker.kind) {
    case 'NO_WEB_PRICE':
      return e('blockNoWebPrice');
    case 'STORE':
      return e('blockStore', { store: e(`store_${blocker.store}`), kind });
    case 'STORES_UNKNOWN':
      return e('blockStoresUnknown', { kind });
  }
}

/**
 * Whether a product can go on sale now, and if not, why: shown beside it, not only after a refusal. A short badge that
 * opens the reasons, so a list of products that are all off sale does not repeat the same banner on every row.
 */
function SaleState({ product, blockers }: { product: AdminProduct; blockers: Blocker[] }) {
  const e = useEconomyText();
  // Only STORES_UNKNOWN left: the API decides, so this is a note and not a stop.
  const stops = blockers.filter((blocker) => blocker.kind !== 'STORES_UNKNOWN');
  return (
    <details data-testid="app-sale-state" className="group text-body-sm">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm [&::-webkit-details-marker]:hidden">
        <Badge
          variant={stops.length > 0 ? 'warning' : 'info'}
          icon={stops.length > 0 ? TriangleAlert : CircleCheck}
          label={stops.length > 0 ? e('notReadyTitle') : e('readyTitle')}
        />
        <span className="text-fg-muted underline-offset-2 group-open:hidden hover:underline">
          {e('saleWhy')}
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 text-fg-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-2 ps-1 text-fg-muted">
        {blockers.length > 0 ? (
          <ul className="grid list-disc gap-1 ps-5">
            {blockers.map((blocker) => (
              <li key={blocker.kind === 'STORE' ? blocker.store : blocker.kind}>
                {blockerText(e, blocker, product)}
              </li>
            ))}
          </ul>
        ) : (
          <p>{e('readyBody')}</p>
        )}
      </div>
    </details>
  );
}

/** One line above a list of products: how many are off sale and the most common reason, instead of a banner per row. */
export function OffSaleSummary({ products, type }: { products: readonly AdminProduct[]; type: ProductType }) {
  const storeRoutes = useStoreRoutes(type);
  const [now] = useState(Date.now);
  const off = products.filter((product) => !product.isActive);
  if (off.length === 0) return null;
  const noPrice = off.filter((product) =>
    saleBlockers(product, storeRoutes, now).some((blocker) => blocker.kind === 'NO_WEB_PRICE'),
  ).length;
  return <OffSaleBanner off={off.length} total={products.length} noPrice={noPrice} />;
}

/**
 * The summary line itself. `off` of `total` rows are not on sale; `noProduct` of them have nothing to sell yet and
 * `noPrice` have no web price. It counts the rows the screen shows (packs, or plans), not the products under them.
 */
export function OffSaleBanner({
  off,
  total,
  noPrice,
  noProduct = 0,
}: {
  off: number;
  total: number;
  noPrice: number;
  noProduct?: number;
}) {
  const e = useEconomyText();
  if (off === 0) return null;
  const reasons = [
    noProduct > 0 && e('offSaleNoProduct', { n: noProduct }),
    noPrice > 0 && e('offSaleNoPrice', { n: noPrice }),
  ].filter(Boolean);
  return (
    <div data-testid="app-off-sale-summary">
      <Banner
        variant="warning"
        live={false}
        title={e('offSaleCount', { n: off, total })}
        body={reasons.length > 0 ? reasons.join(' ') : e('offSaleOpenRow')}
      />
    </div>
  );
}

/**
 * The sale of one product: its store products, its web prices and the controls that add or end a price and put it on
 * or off sale. `name` says which product a dialog is about, `heading` is drawn on the left of the controls.
 */
export function ProductSale({
  product,
  name,
  heading,
  canEdit,
}: {
  product: AdminProduct;
  name: string;
  heading: ReactNode;
  canEdit: boolean;
}) {
  const e = useEconomyText();
  const { format } = useI18n();
  const storeRoutes = useStoreRoutes(product.type);
  const [dialog, setDialog] = useState<'price' | 'toggle' | AdminPricePoint | null>(null);
  const [now] = useState(Date.now);
  const prices = openWebPrices(product, now);
  const blockers = saleBlockers(product, storeRoutes, now);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">{heading}</div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              iconStart={Tag}
              label={e('addPrice')}
              ariaLabel={e('addPriceNamed', { name })}
              onClick={() => setDialog('price')}
            />
            <Button
              variant="ghost"
              label={product.isActive ? e('deactivate') : e('activate')}
              ariaLabel={product.isActive ? e('deactivateNamed', { name }) : e('activateNamed', { name })}
              onClick={() => setDialog('toggle')}
            />
          </div>
        )}
      </div>
      {!product.isActive && <SaleState product={product} blockers={blockers} />}
      <dl className="grid gap-x-6 gap-y-1 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
        <dt className="text-fg-muted">{e('storeProducts')}</dt>
        <dd>
          {product.storeSkus.length === 0
            ? e('noStoreProducts')
            : product.storeSkus
                .map(
                  (sku) =>
                    `${e(`store_${sku.store}`)}: ${sku.storeProductId}${sku.isActive ? '' : ` (${e('inactive')})`}`,
                )
                .join(', ')}
        </dd>
        <dt className="text-fg-muted">{e('webPrices')}</dt>
        <dd>
          {prices.length === 0 ? (
            e('noWebPrice')
          ) : (
            <ul className="grid gap-1">
              {prices.map((price) => (
                <li key={price.id} className="flex flex-wrap items-center gap-2" data-testid="app-web-price">
                  <span className="tabular-nums">{format.money(price.price)}</span>
                  <span className="text-fg-muted">
                    {e('priceWhere', {
                      store: e(`store_${price.store}`),
                      country: price.countryCode ?? e('everyCountryShort'),
                      since: format.date(price.effectiveFrom, 'date'),
                    })}
                  </span>
                  {canEdit && (
                    <Button
                      variant="link"
                      label={e('endPrice')}
                      ariaLabel={e('endPriceNamed', { price: format.money(price.price) })}
                      onClick={() => setDialog(price)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
      {dialog === 'price' && <NewPrice product={product} name={name} onClose={() => setDialog(null)} />}
      {dialog === 'toggle' && (
        <ToggleProduct product={product} name={name} blockers={blockers} onClose={() => setDialog(null)} />
      )}
      {dialog !== null && typeof dialog === 'object' && (
        <EndPrice product={product} price={dialog} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function NewPrice({ product, name, onClose }: { product: AdminProduct; name: string; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const [store, setStore] = useState<(typeof WEB_STORES)[number]>('GATEWAY');
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState('KGS');
  const [amount, setAmount] = useState('');
  const [taxInclusive, setTaxInclusive] = useState(true);
  const [checked, setChecked] = useState(false);
  const code = country.trim().toUpperCase();
  const countryOk = code === '' || /^[A-Z]{2}$/.test(code);
  const currencyOk = /^[A-Z]{3}$/.test(currency);
  const minor = currencyOk ? minorFrom(amount, currency) : null;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.createProductPrice({
        params: { productId: product.id },
        body: { store, countryCode: code === '' ? null : code, amountMinor: minor!, currency, taxInclusive },
      }),
    invalidate: keys.products,
    also: keys.plans,
    done: () => {
      onClose();
      return e('priceAdded');
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('addPriceTitleNamed', { name })}
        description={e('addPriceBody')}
        testId="app-new-price"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: e('addPrice'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (countryOk && currencyOk && minor !== null && minor > 0) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Failure error={failure} />
          </div>
          <FormField label={e('webStore')}>
            <Select
              value={store}
              onChange={(value) => setStore(value as (typeof WEB_STORES)[number])}
              options={WEB_STORES.map((value) => ({ value, label: e(`store_${value}`) }))}
            />
          </FormField>
          <FormField
            label={e('country')}
            helper={e('countryOrEvery')}
            error={checked && !countryOk ? e('countryError') : undefined}
          >
            <Input value={country} onChange={setCountry} maxLength={2} autoComplete="off" />
          </FormField>
          <FormField label={e('currency')} error={checked && !currencyOk ? e('currencyError') : undefined}>
            <Input
              value={currency}
              onChange={(value) => setCurrency(value.toUpperCase())}
              maxLength={3}
              autoComplete="off"
            />
          </FormField>
          <FormField
            label={e('amount')}
            error={checked && (minor === null || minor <= 0) ? e('amountError') : undefined}
          >
            <Input value={amount} onChange={setAmount} placeholder="99.00" autoComplete="off" />
          </FormField>
          <div className="sm:col-span-2">
            <Checkbox checked={taxInclusive} onChange={setTaxInclusive} label={e('taxInclusive')} />
          </div>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

/** Putting on sale is offered only when nothing known stops it; the API checks the same again (BR-413). */
function ToggleProduct({
  product,
  name,
  blockers,
  onClose,
}: {
  product: AdminProduct;
  name: string;
  blockers: Blocker[];
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const pack = product.type === 'COIN_PACK';
  const stops = product.isActive ? [] : blockers.filter((blocker) => blocker.kind !== 'STORES_UNKNOWN');
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateProduct({ params: { productId: product.id }, body: { isActive: !product.isActive } }),
    invalidate: keys.products,
    also: keys.plans,
    done: (saved) => {
      onClose();
      return saved.isActive ? e('productOn', { name }) : e('productOff', { name });
    },
  });
  return (
    <>
      <Dialog
        open
        size="sm"
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={product.isActive ? e('deactivateTitle', { name }) : e('activateTitle', { name })}
        description={
          product.isActive
            ? e(pack ? 'deactivateBody' : 'productDeactivateBody')
            : e(pack ? 'activateBody' : 'productActivateBody')
        }
        testId="app-toggle-product"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: product.isActive ? e('deactivate') : e('activate'),
          variant: product.isActive ? 'danger' : 'primary',
          disabled: stops.length > 0,
          loading: mutation.isPending,
          onClick: () => mutation.mutate(undefined),
        }}
      >
        <div className="grid gap-3">
          {stops.length > 0 && (
            <Banner
              variant="warning"
              live={false}
              title={e('notReadyTitle')}
              body={
                <ul className="grid list-disc gap-1 ps-5">
                  {stops.map((blocker) => (
                    <li key={blocker.kind === 'STORE' ? blocker.store : blocker.kind}>
                      {blockerText(e, blocker, product)}
                    </li>
                  ))}
                </ul>
              }
            />
          )}
          <Failure
            error={failure}
            explain={{ PRODUCT_NOT_AVAILABLE: e('activationRefused', { kind: e(`kind_${product.type}`) }) }}
          />
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function EndPrice({
  product,
  price,
  onClose,
}: {
  product: AdminProduct;
  price: AdminPricePoint;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { mutation, dialog, failure } = useOwnerChange({
    run: () => api.admin.endProductPrice({ params: { productId: product.id, priceId: price.id } }),
    invalidate: keys.products,
    also: keys.plans,
    done: () => {
      onClose();
      return e('priceEnded');
    },
  });
  return (
    <>
      <ConfirmDialog
        open
        danger
        onClose={onClose}
        onConfirm={() => mutation.mutate(undefined)}
        loading={mutation.isPending}
        title={e('endPriceNamed', { price: format.money(price.price) })}
        body={e('endPriceBody')}
        confirmLabel={e('endPrice')}
      >
        <Failure error={failure} />
      </ConfirmDialog>
      {dialog}
    </>
  );
}
