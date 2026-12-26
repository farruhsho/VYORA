'use client';

import type { AdminFlag, AdminReasonCode, FeatureFlagKey } from '@platform/contracts';
import { AdminReasonCodeSchema } from '@platform/contracts/dist/generated/enums';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Switch } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useConfirmedQuery } from '@/features/account/useConfirmedQuery';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { api, keys } from '@/features/economy/api';
import { flagLabel } from '@/features/economy/flagLabel';
import type { EconomyText } from '@/features/economy/text';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';

const REASON_MIN = 10;
const REASON_MAX = 1000;

/**
 * The flags the server checks in this build (SettingsService.flag and requireFlag). A switch for any other key is saved
 * but stops or starts nothing, so it is shown as such and cannot be flipped: an emergency stop must never only look real.
 */
const WIRED_FLAGS: ReadonlySet<string> = new Set<FeatureFlagKey>([
  'registrations',
  'payments.gateway',
  'ads',
  'rewarded_unlocks',
  'viewer_mfa',
  'ai_generation',
]);
export const isWiredFlag = (key: string): boolean => WIRED_FLAGS.has(key);

export function useFlags(enabled = true) {
  return useConfirmedQuery({
    queryKey: keys.flags,
    queryFn: ({ signal }) => api.admin.listFlags(undefined, { signal }),
    enabled,
  });
}

interface FlagListProps {
  killSwitches: boolean;
  only?: readonly FeatureFlagKey[];
}

/** Feature flags or kill switches. A switch takes effect on every server within 30 seconds, without a restart. */
export function FlagList(props: FlagListProps) {
  const { query, dialog } = useFlags();
  return (
    <>
      <FlagRows {...props} query={query} />
      {dialog}
    </>
  );
}

function FlagRows({ killSwitches, only, query }: FlagListProps & Pick<ReturnType<typeof useFlags>, 'query'>) {
  const e = useEconomyText();
  const items = query.data?.items.filter(
    (flag) => flag.isKillSwitch === killSwitches && (!only || only.includes(flag.key)),
  );
  if (query.isError && !query.data) {
    return <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />;
  }
  if (!items) {
    return (
      <LoadingRegion className="grid gap-2">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  if (items.length === 0) {
    return <EmptyState compact title={e('flagsEmptyTitle')} body={e('flagsEmptyBody')} />;
  }
  return (
    <ul className="divide-y divide-line-subtle border-y border-line-subtle" data-testid="app-flags">
      {items.map((flag) => (
        <FlagRow key={flag.key} flag={flag} />
      ))}
    </ul>
  );
}

function FlagRow({ flag }: { flag: AdminFlag }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const [next, setNext] = useState<boolean | null>(null);
  const label = flagLabel(e, flag.key, flag.description);
  const stopped = flag.isKillSwitch && !flag.enabled;
  const wired = isWiredFlag(flag.key);
  return (
    <li
      className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
      data-testid="app-flag"
      data-key={flag.key}
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-md" title={flag.key}>
            {label}
          </p>
          <Badge
            variant={stopped ? 'danger' : flag.enabled ? 'success' : 'neutral'}
            label={
              flag.isKillSwitch
                ? flag.enabled
                  ? e('running')
                  : e('stopped')
                : flag.enabled
                  ? e('on')
                  : e('off')
            }
          />
          {!wired && <Badge variant="neutral" label={e('flagNotWired')} />}
        </div>
        <p className="text-caption text-fg-muted">
          {[
            rulesLine(e, flag),
            flag.updatedAt &&
              e('changedByAt', {
                name: flag.updatedBy?.displayName ?? e('system'),
                when: format.date(flag.updatedAt, 'dateTime'),
              }),
          ]
            .filter(Boolean)
            .join('. ')}
        </p>
      </div>
      <Switch
        checked={flag.enabled}
        onChange={setNext}
        disabled={!wired || !can('platform.flags.edit')}
        hideLabel
        label={e('switchNamed', { name: label })}
        testId={`app-flag-${flag.key}`}
      />
      {next !== null && <FlagChange flag={flag} enabled={next} onClose={() => setNext(null)} />}
    </li>
  );
}

function rulesLine(e: EconomyText, { rules }: AdminFlag): string {
  const parts = [
    rules.platforms &&
      e('rulePlatforms', { list: rules.platforms.map((platform) => e(`platform_${platform}`)).join(', ') }),
    rules.countries && e('ruleCountries', { list: rules.countries.join(', ') }),
    rules.percentage !== null && e('rulePercentage', { n: rules.percentage }),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : e('ruleEveryone');
}

/**
 * Every switch needs a reason for the audit log. In an emergency nobody should have to write one, so stopping a kill
 * switch comes with a reason that may stay as it is. The password and the code are asked by the server as for any switch.
 */
function FlagChange({ flag, enabled, onClose }: { flag: AdminFlag; enabled: boolean; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const stopping = flag.isKillSwitch && !enabled;
  const [code, setCode] = useState<string>(stopping ? 'OTHER' : '');
  const [text, setText] = useState(stopping ? e('stopReasonDefault') : '');
  const label = flagLabel(e, flag.key, flag.description);
  const isWritten = text.trim().length >= REASON_MIN;
  const ready = stopping || (code !== '' && isWritten);
  const change = useMutation({
    mutationFn: () =>
      confirmed(() =>
        api.admin.updateFlag({
          params: { flagKey: flag.key },
          body: {
            enabled,
            reasonCode: code as AdminReasonCode,
            // A word or two are enough in a hurry: the ready reason stands before them.
            reasonText: isWritten ? text.trim() : `${e('stopReasonDefault')} ${text}`.trim(),
          },
        }),
      ),
    onSuccess: async (outcome) => {
      await client.invalidateQueries({ queryKey: keys.flags });
      toast.show(
        outcome.outcome === 'PENDING_APPROVAL'
          ? { message: e('sentForApproval') }
          : {
              message: enabled ? e('flagOnDone', { name: label }) : e('flagOffDone', { name: label }),
              variant: 'success',
            },
      );
      onClose();
    },
  });
  const failure = visibleError(change.error);
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.isPending}
        title={enabled ? e('flagOnTitle', { name: label }) : e('flagOffTitle', { name: label })}
        description={
          flag.isKillSwitch ? (enabled ? e('killSwitchOnBody') : e('killSwitchOffBody')) : e('flagBody')
        }
        size="sm"
        testId="app-flag-change"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.isPending }}
        primaryAction={{
          label: enabled ? e('turnOn') : flag.isKillSwitch ? e('stopNow') : e('turnOff'),
          variant: stopping ? 'danger' : 'primary',
          disabled: !ready,
          loading: change.isPending,
          onClick: () => change.mutate(),
        }}
      >
        <div className="grid gap-4">
          {failure !== null && failure !== undefined && (
            <Banner variant="danger" body={describeError(t, failure).message} />
          )}
          {stopping ? (
            <FormField label={e('stopReason')}>
              <Input value={text} onChange={setText} maxLength={REASON_MAX} autoComplete="off" />
            </FormField>
          ) : (
            <>
              <FormField label={t('common.reasonCode')} required>
                <Select
                  value={code}
                  onChange={setCode}
                  placeholder={t('common.reasonCode')}
                  options={AdminReasonCodeSchema.options.map((value) => ({
                    value,
                    label: e(`reason_${value}`),
                  }))}
                />
              </FormField>
              <FormField
                label={t('common.reasonText')}
                required
                helper={t('common.reasonHelper', { n: REASON_MIN })}
                counter={{ current: text.length, max: REASON_MAX }}
              >
                <Input multiline value={text} onChange={setText} maxLength={REASON_MAX} />
              </FormField>
            </>
          )}
        </div>
      </Dialog>
      {dialog}
    </>
  );
}
