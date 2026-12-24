'use client';

import type { AdminIntegration, AdminIntegrationTest, AdminReasonCode } from '@platform/contracts';
import { integrationPermission } from '@platform/contracts/dist/admin';
import type { UseQueryResult } from '@tanstack/react-query';
import { KeyRound, PlugZap, Unplug } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog, ReasonDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { api, keys } from '@/features/economy/api';
import { Failure, MoreDetails, reasonOptions, StatusBadge, useOwnerChange } from '@/features/economy/parts';
import type { EconomyText } from '@/features/economy/text';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { fieldLabel } from '@/features/settings/platform/values';
import { keys as studioKeys } from '@/features/video-studio/api';
import { useI18n } from '@/i18n/provider';
import { fieldErrors } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { SellerGuide, UnencryptedAddressWarning, WhereToFind } from './SellerParts';
import {
  DEFAULT_SELLER_REGION,
  FIRST_SELLER,
  SELLER_GUIDE,
  SELLER_REGIONS,
  isRegionField,
  isVideoSeller,
  regionLabel,
  type FieldGuide,
} from './sellers';

const GATEWAY_PREFIX = 'gateway-';

export function integrationName(e: EconomyText, key: string): string {
  if (key.startsWith(GATEWAY_PREFIX)) {
    const provider = key.slice(GATEWAY_PREFIX.length);
    const known = `gateway_${provider.replaceAll('-', '_')}`;
    return e('gatewayNamed', { name: e.has(known) ? e(known) : provider });
  }
  const own = `integration_${key.replaceAll('-', '_')}`;
  return e.has(own) ? e(own) : key;
}

const guideOf = (key: string, field: string): FieldGuide | undefined =>
  isVideoSeller(key) ? SELLER_GUIDE[key][field] : undefined;

interface IntegrationsProps {
  only?: (key: string) => boolean;
  /** These come first, in this order; the rest keeps the order of the API. */
  order?: readonly string[];
}

/** The list of all services: every part of the page reads the same one, so one password fills them all. */
export function useIntegrations() {
  return useConfirmedQuery({
    queryKey: keys.integrations,
    queryFn: ({ signal }) => api.admin.listIntegrations(undefined, { signal }),
  });
}

/**
 * Credentials of the outside services. Values are write-only: the page shows whether each field is set and a masked
 * hint, never the value. A saved credential is tested at once, and the result stays beside it.
 */
export function Integrations(props: IntegrationsProps) {
  const { query, dialog } = useIntegrations();
  return (
    <>
      <IntegrationCards {...props} query={query} />
      {dialog}
    </>
  );
}

function IntegrationCards({
  only,
  order = [],
  query,
}: IntegrationsProps & { query: UseQueryResult<{ items: AdminIntegration[] }> }) {
  const e = useEconomyText();
  const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const items = query.data?.items
    .filter((item) => !only || only(item.key))
    .sort((a, b) => place(a.key) - place(b.key));
  if (query.isError && !query.data)
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!items) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="stat" />
        <Skeleton shape="stat" />
      </LoadingRegion>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        compact
        variant="permission"
        title={e('integrationsEmptyTitle')}
        body={e('integrationsEmptyBody')}
      />
    );
  }
  // While nobody sells us video yet, one card carries the main button.
  const noSeller = !items.some((item) => isVideoSeller(item.key) && hasValues(item));
  return (
    <ul className="grid gap-4" data-testid="app-integrations">
      {items.map((integration) => (
        <IntegrationCard
          key={integration.key}
          integration={integration}
          isNext={noSeller && integration.key === FIRST_SELLER}
        />
      ))}
    </ul>
  );
}

const hasValues = ({ fields }: AdminIntegration): boolean => fields.some(({ isSet }) => isSet);

function IntegrationCard({ integration, isNext }: { integration: AdminIntegration; isNext: boolean }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const canEdit = can(integrationPermission(integration.key));
  const [open, setOpen] = useState<'configure' | 'disconnect' | null>(null);
  const [result, setResult] = useState<AdminIntegrationTest | null>(null);
  const name = integrationName(e, integration.key);
  const seller = isVideoSeller(integration.key) ? integration.key : null;
  const anySet = integration.fields.some((field) => field.isSet && field.source === 'ADMIN');
  // Nothing is entered yet: the card says where the key is, and leaves out what would only say «nothing here».
  const isEmptySeller = seller !== null && !hasValues(integration);
  const test = useOwnerChange({
    run: () => api.admin.testIntegration({ params: { integrationKey: integration.key } }),
    invalidate: keys.integrations,
    ...(seller ? { also: studioKeys.all } : {}),
    done: (outcome) => {
      setResult(outcome);
      return undefined;
    },
  });
  return (
    <li
      className="rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)"
      data-testid="app-integration"
      data-key={integration.key}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="type-title-sm">{name}</h3>
            <StatusBadge status={integration.status} />
            {/* A seller of video has no test keys: every key there spends real money. */}
            {integration.isTestMode && !seller && <Badge variant="info" label={e('testMode')} />}
          </div>
          {!isEmptySeller && (
            <p className="mt-0.5 text-caption text-fg-muted">
              {integration.lastCheckedAt
                ? e('lastTest', { when: format.date(integration.lastCheckedAt, 'dateTime') })
                : e('neverTested')}
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={isNext ? 'primary' : 'secondary'}
              iconStart={KeyRound}
              label={e(!seller ? 'enterCredentials' : anySet ? 'replaceKey' : 'enterKey')}
              onClick={() => setOpen('configure')}
            />
            {!isEmptySeller && (
              <Button
                variant="secondary"
                iconStart={PlugZap}
                label={e(seller ? 'checkKey' : 'testConnection')}
                loading={test.mutation.isPending}
                disabled={integration.status === 'AWAITING_CONFIGURATION'}
                onClick={() => {
                  setResult(null);
                  test.mutation.mutate(undefined);
                }}
              />
            )}
            {anySet && (
              <Button
                variant="ghost"
                iconStart={Unplug}
                label={e('disconnect')}
                onClick={() => setOpen('disconnect')}
              />
            )}
          </div>
        )}
      </div>
      {integration.status === 'AWAITING_CONFIGURATION' && !seller && (
        <p className="mt-3 text-body-sm text-fg-muted">{e('awaitingConfigurationBody')}</p>
      )}
      {seller === FIRST_SELLER && <SellerGuide seller={seller} />}
      {seller && seller !== FIRST_SELLER && (
        <div className="mt-3">
          <MoreDetails testId="app-seller-more">
            <SellerGuide seller={seller} />
          </MoreDetails>
        </div>
      )}
      {integration.lastError && !result && (
        <div className="mt-3">
          <Banner variant="danger" live={false} title={e('lastTestFailed')} body={integration.lastError} />
        </div>
      )}
      {result && (
        <div className="mt-3" data-testid="app-integration-test">
          <Banner
            variant={result.ok ? 'success' : result.latencyMs === null ? 'info' : 'danger'}
            title={
              result.ok
                ? e(seller ? 'keyAccepted' : 'testPassed', { ms: result.latencyMs ?? 0 })
                : result.latencyMs === null
                  ? e('testNotAvailable')
                  : e('testFailed')
            }
            // The API explains a missing test in English for the logs; the page says it in its own language.
            body={
              result.ok ? '' : result.latencyMs === null ? e('testNotAvailableBody') : (result.message ?? '')
            }
          />
        </div>
      )}
      <div className="mt-3">
        <Failure error={test.failure} />
      </div>
      {!isEmptySeller && (
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-body-sm sm:grid-cols-[minmax(10rem,auto)_1fr]">
          {integration.fields.map((field) => (
            <div
              key={field.name}
              className="contents"
              data-testid="app-integration-field"
              data-name={field.name}
            >
              <dt className="text-fg-muted">
                {fieldLabel(e, field.name)}
                {field.isRequired && <span aria-hidden> *</span>}
              </dt>
              <dd className="break-all">
                {field.isSet ? shownValue(e, integration, field) : e('notSet')}
                {field.source === 'ENVIRONMENT' && (
                  <span className="text-fg-muted">{`, ${e('fromEnvironment')}`}</span>
                )}
              </dd>
            </div>
          ))}
          {integration.webhookUrl && (
            <>
              <dt className="text-fg-muted">{e('webhookUrl')}</dt>
              <dd className="type-mono-md break-all">{integration.webhookUrl}</dd>
            </>
          )}
        </dl>
      )}
      {test.dialog}
      {open === 'configure' && (
        <Configure integration={integration} onClose={() => setOpen(null)} onTested={setResult} />
      )}
      {open === 'disconnect' && <Disconnect integration={integration} onClose={() => setOpen(null)} />}
    </li>
  );
}

/** What the page may show of a stored value: the masked hint of a secret, the name of a region, else the value. */
function shownValue(
  e: EconomyText,
  integration: AdminIntegration,
  field: AdminIntegration['fields'][number],
): string {
  const region = isRegionField(integration, field.name) ? regionLabel(field.display) : null;
  return region ? e(region) : (field.display ?? e('set'));
}

/** Empty fields stay as they are; a ticked "remove" deletes the stored value. Saving tests the connection at once. */
function Configure({
  integration,
  onClose,
  onTested,
}: {
  integration: AdminIntegration;
  onClose: () => void;
  onTested: (result: AdminIntegrationTest) => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const editable = integration.fields.filter((field) => field.source === 'ADMIN');
  const [values, setValues] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const seller = isVideoSeller(integration.key);
  const changed = Object.fromEntries([
    ...Object.entries(values)
      .filter(([name, value]) => value.trim() !== '' && !removed[name])
      .map(([name, value]) => [name, value.trim()] as const),
    ...Object.entries(removed)
      .filter(([, on]) => on)
      .map(([name]) => [name, null] as const),
  ]);
  const nothing = Object.keys(changed).length === 0;
  // The region has a default on the screen, so it is saved together with the first value the owner types.
  const regionMissing = editable.some((field) => isRegionField(integration, field.name) && !field.isSet);
  const body = nothing || !regionMissing ? changed : { region: DEFAULT_SELLER_REGION, ...changed };
  const { mutation, dialog, failure } = useOwnerChange({
    run: async () => {
      const saved = await api.admin.configureIntegration({
        params: { integrationKey: integration.key },
        body: { values: body },
      });
      if (saved.status === 'AWAITING_CONFIGURATION') return null;
      return api.admin.testIntegration({ params: { integrationKey: integration.key } });
    },
    invalidate: keys.integrations,
    ...(seller ? { also: studioKeys.all } : {}),
    done: (tested) => {
      if (tested) onTested(tested);
      onClose();
      return e('credentialsSaved');
    },
  });
  const refused = fieldErrors(failure);
  const errorOf = (name: string): string | undefined => {
    const guide = refused[`values.${name}`] ? guideOf(integration.key, name) : undefined;
    return guide && e(guide.refused);
  };
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('credentialsOf', { name: integrationName(e, integration.key) })}
        description={e('credentialsBody')}
        testId="app-configure-integration"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: e('saveAndTest'),
          disabled: nothing,
          loading: mutation.isPending,
          onClick: () => mutation.mutate(undefined),
        }}
      >
        <form
          className="grid gap-4"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            if (!nothing) mutation.mutate(undefined);
          }}
        >
          <UnencryptedAddressWarning />
          <Failure error={failure} />
          {editable.map((field) => (
            <div key={field.name} className="grid gap-2">
              <FormField
                label={fieldLabel(e, field.name)}
                required={field.isRequired && !field.isSet}
                error={errorOf(field.name)}
                helper={<FieldHelp integration={integration} field={field} />}
              >
                {isRegionField(integration, field.name) ? (
                  <Select
                    options={SELLER_REGIONS.map((region) => ({
                      value: region.value,
                      label: e(region.label),
                    }))}
                    value={values[field.name] ?? field.display ?? DEFAULT_SELLER_REGION}
                    onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
                    testId="app-seller-region"
                  />
                ) : (
                  <Input
                    type={field.isSecret ? 'password' : 'text'}
                    name={field.name}
                    value={values[field.name] ?? ''}
                    onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
                    autoComplete={field.isSecret ? 'new-password' : 'off'}
                    disabled={removed[field.name]}
                  />
                )}
              </FormField>
              {field.isSet && !isRegionField(integration, field.name) && (
                <Checkbox
                  checked={removed[field.name] === true}
                  onChange={(on) => setRemoved((current) => ({ ...current, [field.name]: on }))}
                  label={e('removeValue', { name: fieldLabel(e, field.name) })}
                />
              )}
            </div>
          ))}
        </form>
      </Dialog>
      {dialog}
    </>
  );
}

/** Whether the value is stored, and where to find a new one. */
function FieldHelp({
  integration,
  field,
}: {
  integration: AdminIntegration;
  field: AdminIntegration['fields'][number];
}) {
  const e = useEconomyText();
  const guide = guideOf(integration.key, field.name);
  // The list of regions shows its value by itself.
  const state = isRegionField(integration, field.name)
    ? null
    : field.isSet
      ? e('fieldSetHint', { hint: field.display ?? e('set') })
      : guide
        ? null
        : e('fieldEmptyHint');
  return (
    <>
      {state}
      {state && guide && ' '}
      {guide && <WhereToFind guide={guide} />}
    </>
  );
}

function Disconnect({ integration, onClose }: { integration: AdminIntegration; onClose: () => void }) {
  const e = useEconomyText();
  const name = integrationName(e, integration.key);
  const { mutation, dialog, failure } = useOwnerChange({
    run: (reason: { code: string; text: string }) =>
      api.admin.disconnectIntegration({
        params: { integrationKey: integration.key },
        body: { reasonCode: reason.code as AdminReasonCode, reasonText: reason.text },
      }),
    invalidate: keys.integrations,
    ...(isVideoSeller(integration.key) ? { also: studioKeys.all } : {}),
    done: () => {
      onClose();
      return e('disconnected', { name });
    },
  });
  return (
    <>
      <ReasonDialog
        open
        danger
        onClose={onClose}
        title={e('disconnectTitle', { name })}
        body={
          <>
            {e('disconnectBody')}
            <Failure error={failure} />
          </>
        }
        confirmLabel={e('disconnect')}
        loading={mutation.isPending}
        reasons={reasonOptions(e)}
        onConfirm={(reason) => mutation.mutate(reason)}
      />
      {dialog}
    </>
  );
}
