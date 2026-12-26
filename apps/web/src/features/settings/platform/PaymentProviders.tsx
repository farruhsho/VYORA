'use client';

import type {
  AdminPaymentProvider,
  AdminPaymentProviderList,
  AdminSetPaymentRoutesRequest,
  ClientPlatform,
  ProductType,
} from '@platform/contracts';
import { ClientPlatformSchema, ProductTypeSchema } from '@platform/contracts/dist/generated/enums';
import type { UseQueryResult } from '@tanstack/react-query';
import { Pencil, Plus, Route, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Environment } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { api, keys } from '@/features/economy/api';
import { Failure, MoreDetails, StatusBadge, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { methodNames } from '@/features/store/PaymentOptions';
import { useI18n } from '@/i18n/provider';
import { fieldLabel } from './values';

/**
 * Payment providers and where each one is offered. Their secrets are on the integrations tab, never here. Test mode is
 * not offered in production, where the API refuses it (BR-806).
 */
export function PaymentProviders({ environment }: { environment: Environment }) {
  const { query, dialog } = useConfirmedQuery({
    queryKey: keys.paymentProviders,
    queryFn: ({ signal }) => api.admin.listPaymentProviders(undefined, { signal }),
  });
  return (
    <>
      <ProviderCards environment={environment} query={query} />
      {dialog}
    </>
  );
}

function ProviderCards({
  environment,
  query,
}: {
  environment: Environment;
  query: UseQueryResult<AdminPaymentProviderList>;
}) {
  const e = useEconomyText();
  const data = query.data;
  if (query.isError && !data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!data) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="stat" />
        <Skeleton shape="stat" />
      </LoadingRegion>
    );
  }
  if (data.items.length === 0) {
    return <EmptyState compact title={e('providersEmptyTitle')} body={e('providersEmptyBody')} />;
  }
  return (
    <ul className="grid gap-4" data-testid="app-payment-providers">
      {data.items.map((provider) => (
        <ProviderCard
          key={provider.id}
          provider={provider}
          list={data}
          production={environment === 'PRODUCTION'}
        />
      ))}
    </ul>
  );
}

function ProviderCard({
  provider,
  list,
  production,
}: {
  provider: AdminPaymentProvider;
  list: AdminPaymentProviderList;
  production: boolean;
}) {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const [open, setOpen] = useState<'edit' | 'routes' | null>(null);
  const routes = list.routes.filter((route) => route.providerId === provider.id);
  const built = hasAdapter(provider, list);
  // The note of the registry is written for developers, so a provider we know has words of ours.
  const note = `providerNote_${provider.key}`;
  return (
    <li
      className="rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)"
      data-testid="app-payment-provider"
      data-key={provider.key}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="type-title-sm">{provider.displayName}</h3>
            <StatusBadge status={provider.status} />
            <Badge label={e(`store_${provider.store}`)} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" iconStart={Pencil} label={e('edit')} onClick={() => setOpen('edit')} />
          <Button
            variant="secondary"
            iconStart={Route}
            label={e('routes')}
            onClick={() => setOpen('routes')}
          />
        </div>
      </div>
      {!built && (
        <div className="mt-3" data-testid="app-provider-not-built">
          <Banner
            variant="info"
            live={false}
            title={e('providerNotBuiltTitle')}
            body={e('providerNotBuiltBody')}
          />
        </div>
      )}
      {(e.has(note) || provider.notes) && (
        <p className="mt-2 max-w-reading text-body-sm text-fg-muted">
          {e.has(note) ? e(note) : provider.notes}
        </p>
      )}
      {provider.lastError && (
        <p className="mt-2 text-body-sm text-danger">
          {e('lastError')}: {provider.lastError}
        </p>
      )}
      <div className="mt-3">
        <MoreDetails>
          <dl className="grid gap-x-6 gap-y-1 text-body-sm sm:grid-cols-[minmax(10rem,auto)_1fr]">
            <dt className="text-fg-muted">{e('methods')}</dt>
            <dd>{methodNames(t, provider.methods) || e('none')}</dd>
            <dt className="text-fg-muted">{e('currencies')}</dt>
            <dd>{provider.currencies.join(', ') || e('none')}</dd>
            <dt className="text-fg-muted">{e('fee')}</dt>
            <dd className="tabular-nums">
              {provider.feeBps === null ? e('notSet') : format.percent(provider.feeBps / 10_000, 2)}
            </dd>
            <dt className="text-fg-muted">{e('routes')}</dt>
            <dd>
              {routes.length === 0
                ? e('noRoutes')
                : routes
                    .map((route) =>
                      e('routeLine', {
                        country: route.countryCode ?? e('everyCountryShort'),
                        platform: e(`platform_${route.platform}`),
                        product: e(`product_${route.productType}`),
                        state: route.isEnabled ? e('on') : e('off'),
                      }),
                    )
                    .join('; ')}
            </dd>
          </dl>
          <p className="type-mono-md mt-2 text-caption text-fg-subtle">{provider.key}</p>
        </MoreDetails>
      </div>
      {open === 'edit' && (
        <EditProvider provider={provider} list={list} production={production} onClose={() => setOpen(null)} />
      )}
      {open === 'routes' && <EditRoutes provider={provider} list={list} onClose={() => setOpen(null)} />}
    </li>
  );
}

type Status = 'SANDBOX' | 'ACTIVE' | 'DISABLED';

/**
 * Whether this build has code for the provider. A row without it (Finik, KICB, Stripe and the stores today) can never take
 * money, whatever is entered, so the page says so instead of looking like a provider that only waits for its key.
 */
function hasAdapter(provider: AdminPaymentProvider, list: AdminPaymentProviderList): boolean {
  return list.adapters.some((adapter) => adapter.key === provider.adapterKey);
}

/**
 * The state is sent only when the owner picks a new one: the page knows the state in effect, not the one stored, and a
 * merchant id must be savable before the secret key exists.
 */
function EditProvider({
  provider,
  list,
  production,
  onClose,
}: {
  provider: AdminPaymentProvider;
  list: AdminPaymentProviderList;
  production: boolean;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const fields = list.adapters.find((adapter) => adapter.key === provider.adapterKey)?.configFields ?? [];
  const [status, setStatus] = useState<Status | ''>('');
  // Without a code adapter the API refuses Test mode and Connected, so they are not offered (only Off).
  const choices: Status[] = !hasAdapter(provider, list)
    ? ['DISABLED']
    : production
      ? ['ACTIVE', 'DISABLED']
      : ['SANDBOX', 'ACTIVE', 'DISABLED'];
  const [displayName, setDisplayName] = useState(provider.displayName);
  const [fee, setFee] = useState(provider.feeBps === null ? '' : String(provider.feeBps));
  const [config, setConfig] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((name) => [name, provider.config[name] ?? ''])),
  );
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const feeN = fee.trim() === '' ? null : Number(fee);
  const feeOk = feeN === null || (Number.isInteger(feeN) && feeN >= 0 && feeN <= 5000);
  const nameOk = displayName.trim().length > 0 && displayName.length <= 100;
  const filled = Object.fromEntries(
    Object.entries(config)
      .filter(([, value]) => value.trim() !== '')
      .map(([k, v]) => [k, v.trim()]),
  );
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updatePaymentProvider({
        params: { paymentProviderId: provider.id },
        body: {
          ...(status ? { status } : {}),
          displayName: displayName.trim(),
          feeBps: feeN,
          config: filled,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      }),
    invalidate: keys.paymentProviders,
    done: () => {
      onClose();
      return e('providerSaved', { name: displayName.trim() });
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={provider.displayName}
        description={e('providerEditBody')}
        testId="app-edit-provider"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (feeOk && nameOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField label={e('status')} helper={e('providerStatusHelper')}>
            <Select
              value={status}
              onChange={(value) => setStatus(value as Status | '')}
              options={[
                { value: '', label: e('statusKeep', { state: e(`status_${provider.status}`) }) },
                ...choices.map((value) => ({ value, label: e(`status_${value}`) })),
              ]}
            />
          </FormField>
          <FormField label={e('displayName')} error={checked && !nameOk ? e('required') : undefined}>
            <Input value={displayName} onChange={setDisplayName} maxLength={100} />
          </FormField>
          <FormField
            label={e('feeBps')}
            helper={e('feeBpsHelper')}
            error={checked && !feeOk ? e('numberBetween', { min: 0, max: 5000 }) : undefined}
          >
            <Input type="number" value={fee} onChange={setFee} />
          </FormField>
          {fields.map((name) => (
            <FormField key={name} label={fieldLabel(e, name)} helper={e('publicFieldHelper')}>
              <Input
                value={config[name] ?? ''}
                onChange={(value) => setConfig((current) => ({ ...current, [name]: value }))}
                maxLength={512}
                autoComplete="off"
              />
            </FormField>
          ))}
          <FormField label={e('note')} helper={e('noteHelper')}>
            <Input multiline value={note} onChange={setNote} maxLength={1000} />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

type RouteRow = AdminSetPaymentRoutesRequest['routes'][number];

function EditRoutes({
  provider,
  list,
  onClose,
}: {
  provider: AdminPaymentProvider;
  list: AdminPaymentProviderList;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const [rows, setRows] = useState<
    (Omit<RouteRow, 'countryCode' | 'priority'> & { countryCode: string; priority: string })[]
  >(() =>
    list.routes
      .filter((route) => route.providerId === provider.id)
      .map((route) => ({
        countryCode: route.countryCode ?? '',
        platform: route.platform,
        productType: route.productType,
        priority: String(route.priority),
        isEnabled: route.isEnabled,
        storePolicyRef: route.storePolicyRef,
      })),
  );
  const [checked, setChecked] = useState(false);
  const parsed: RouteRow[] = rows.map((row) => ({
    countryCode: row.countryCode.trim() === '' ? null : row.countryCode.trim().toUpperCase(),
    platform: row.platform,
    productType: row.productType,
    // `Number('')` is 0, the best place of all: an emptied field must not move a route to the front.
    priority: row.priority.trim() === '' ? Number.NaN : Number(row.priority),
    isEnabled: row.isEnabled,
    storePolicyRef: row.storePolicyRef?.trim() || null,
  }));
  const inApp = provider.store === 'APPLE' || provider.store === 'GOOGLE';
  const countryOk = (row: RouteRow) => row.countryCode === null || /^[A-Z]{2}$/.test(row.countryCode);
  const priorityOk = (row: RouteRow) =>
    Number.isInteger(row.priority) && row.priority >= 0 && row.priority <= 1000;
  const ok = parsed.every((row) => countryOk(row) && priorityOk(row));
  const change = (index: number, next: Partial<(typeof rows)[number]>) =>
    setRows((current) => current.map((row, at) => (at === index ? { ...row, ...next } : row)));
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.setPaymentRoutes({ params: { paymentProviderId: provider.id }, body: { routes: parsed } }),
    invalidate: keys.paymentProviders,
    done: () => {
      onClose();
      return e('routesSaved', { name: provider.displayName });
    },
  });
  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('routesOf', { name: provider.displayName })}
        description={e('routesBody')}
        testId="app-edit-routes"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (ok) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-5">
          <Failure error={failure} />
          {inApp && parsed.some((row) => row.isEnabled) && (
            <Banner
              variant="warning"
              live={false}
              body={e('storeRouteWarning', { store: e(`store_${provider.store}`) })}
            />
          )}
          {rows.length === 0 && <p className="text-body-sm text-fg-muted">{e('noRoutes')}</p>}
          {rows.map((row, index) => {
            const badCountry = checked && !countryOk(parsed[index]!);
            const badPriority = checked && !priorityOk(parsed[index]!);
            return (
              <fieldset key={index} className="grid items-end gap-3 sm:grid-cols-3">
                <legend className="mb-2 text-label-lg">{e('routeN', { n: index + 1 })}</legend>
                <FormField
                  label={e('country')}
                  helper={e('countryOrEvery')}
                  error={badCountry ? e('countryError') : undefined}
                >
                  <Input
                    value={row.countryCode}
                    onChange={(value) => change(index, { countryCode: value })}
                    maxLength={2}
                    autoComplete="off"
                  />
                </FormField>
                <FormField label={e('platform')}>
                  <Select
                    value={row.platform}
                    onChange={(value) => change(index, { platform: value as ClientPlatform })}
                    options={ClientPlatformSchema.options.map((value: ClientPlatform) => ({
                      value,
                      label: e(`platform_${value}`),
                    }))}
                  />
                </FormField>
                <FormField label={e('productType')}>
                  <Select
                    value={row.productType}
                    onChange={(value) => change(index, { productType: value as ProductType })}
                    options={ProductTypeSchema.options.map((value: ProductType) => ({
                      value,
                      label: e(`product_${value}`),
                    }))}
                  />
                </FormField>
                <FormField
                  label={e('priority')}
                  helper={e('routePriorityHelper')}
                  error={badPriority ? e('numberBetween', { min: 0, max: 1000 }) : undefined}
                >
                  <Input
                    type="number"
                    value={row.priority}
                    onChange={(value) => change(index, { priority: value })}
                  />
                </FormField>
                <FormField label={e('storePolicyRef')} helper={e('storePolicyRefHelper')}>
                  <Input
                    value={row.storePolicyRef ?? ''}
                    onChange={(value) => change(index, { storePolicyRef: value })}
                    maxLength={512}
                    autoComplete="off"
                  />
                </FormField>
                <div className="flex items-center justify-between gap-2 pb-2">
                  <Checkbox
                    checked={row.isEnabled}
                    onChange={(isEnabled) => change(index, { isEnabled })}
                    label={e('on')}
                  />
                  <IconButton
                    icon={Trash2}
                    label={e('removeRoute', { n: index + 1 })}
                    onClick={() => setRows((current) => current.filter((_, at) => at !== index))}
                  />
                </div>
              </fieldset>
            );
          })}
          <div>
            <Button
              variant="secondary"
              iconStart={Plus}
              label={e('addRoute')}
              onClick={() =>
                setRows((current) => [
                  ...current,
                  {
                    countryCode: 'KG',
                    platform: 'WEB',
                    productType: 'COIN_PACK',
                    priority: '100',
                    isEnabled: true,
                    storePolicyRef: null,
                  },
                ])
              }
            />
          </div>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}
