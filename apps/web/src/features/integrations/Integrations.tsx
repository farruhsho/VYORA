'use client';

import type { AdminIntegration, AdminIntegrationTest, AdminReasonCode } from '@platform/contracts';
import { integrationPermission } from '@platform/contracts/dist/admin';
import { useQuery } from '@tanstack/react-query';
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
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { api, keys } from '@/features/economy/api';
import { Failure, reasonOptions, StatusBadge, useOwnerChange } from '@/features/economy/parts';
import type { EconomyText } from '@/features/economy/text';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { fieldLabel } from '@/features/settings/platform/values';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';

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

/**
 * Credentials of the outside services. Values are write-only: the page shows whether each field is set and a masked
 * hint, never the value. A saved credential is tested at once, and the result stays beside it.
 */
export function Integrations({ only }: { only?: (key: string) => boolean }) {
  const e = useEconomyText();
  const query = useQuery({
    queryKey: keys.integrations,
    queryFn: ({ signal }) => api.admin.listIntegrations(undefined, { signal }),
  });
  const items = query.data?.items.filter((item) => !only || only(item.key));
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
  return (
    <ul className="grid gap-4" data-testid="app-integrations">
      {items.map((integration) => (
        <IntegrationCard key={integration.key} integration={integration} />
      ))}
    </ul>
  );
}

function IntegrationCard({ integration }: { integration: AdminIntegration }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const canEdit = can(integrationPermission(integration.key));
  const [open, setOpen] = useState<'configure' | 'disconnect' | null>(null);
  const [result, setResult] = useState<AdminIntegrationTest | null>(null);
  const name = integrationName(e, integration.key);
  const anySet = integration.fields.some((field) => field.isSet && field.source === 'ADMIN');
  const test = useOwnerChange({
    run: () => api.admin.testIntegration({ params: { integrationKey: integration.key } }),
    invalidate: keys.integrations,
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
            {integration.isTestMode && <Badge variant="info" label={e('testMode')} />}
          </div>
          <p className="mt-0.5 text-caption text-fg-muted">
            {integration.lastCheckedAt
              ? e('lastTest', { when: format.date(integration.lastCheckedAt, 'dateTime') })
              : e('neverTested')}
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              iconStart={KeyRound}
              label={e('enterCredentials')}
              onClick={() => setOpen('configure')}
            />
            <Button
              variant="secondary"
              iconStart={PlugZap}
              label={e('testConnection')}
              loading={test.mutation.isPending}
              disabled={integration.status === 'AWAITING_CONFIGURATION'}
              onClick={() => {
                setResult(null);
                test.mutation.mutate(undefined);
              }}
            />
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
      {integration.status === 'AWAITING_CONFIGURATION' && (
        <p className="mt-3 text-body-sm text-fg-muted">{e('awaitingConfigurationBody')}</p>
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
                ? e('testPassed', { ms: result.latencyMs ?? 0 })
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
              {field.isSet ? (field.display ?? e('set')) : e('notSet')}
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
      {test.dialog}
      {open === 'configure' && (
        <Configure integration={integration} onClose={() => setOpen(null)} onTested={setResult} />
      )}
      {open === 'disconnect' && <Disconnect integration={integration} onClose={() => setOpen(null)} />}
    </li>
  );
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
  const body = Object.fromEntries([
    ...Object.entries(values)
      .filter(([name, value]) => value.trim() !== '' && !removed[name])
      .map(([name, value]) => [name, value.trim()] as const),
    ...Object.entries(removed)
      .filter(([, on]) => on)
      .map(([name]) => [name, null] as const),
  ]);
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
    done: (tested) => {
      if (tested) onTested(tested);
      onClose();
      return e('credentialsSaved');
    },
  });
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
          disabled: Object.keys(body).length === 0,
          loading: mutation.isPending,
          onClick: () => mutation.mutate(undefined),
        }}
      >
        <form
          className="grid gap-4"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            if (Object.keys(body).length > 0) mutation.mutate(undefined);
          }}
        >
          <Failure error={failure} />
          {editable.map((field) => (
            <div key={field.name} className="grid gap-2">
              <FormField
                label={fieldLabel(e, field.name)}
                required={field.isRequired && !field.isSet}
                helper={
                  field.isSet ? e('fieldSetHint', { hint: field.display ?? e('set') }) : e('fieldEmptyHint')
                }
              >
                <Input
                  type={field.isSecret ? 'password' : 'text'}
                  name={field.name}
                  value={values[field.name] ?? ''}
                  onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
                  autoComplete={field.isSecret ? 'new-password' : 'off'}
                  disabled={removed[field.name]}
                />
              </FormField>
              {field.isSet && (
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
