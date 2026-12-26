'use client';

import type {
  AdminReasonCode,
  AdminRewardPolicy,
  AdminRewardPolicyList,
  AdminSetRewardPolicyRequest,
  ClientPlatform,
  UnlockDurationMode,
  UnlockScope,
} from '@platform/contracts';
import {
  AdminReasonCodeSchema,
  ClientPlatformSchema,
  UnlockDurationModeSchema,
  UnlockScopeSchema,
} from '@platform/contracts/dist/generated/enums';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox, RadioGroup, Switch } from '@/components/ui/Choice';
import { Dialog, ReasonDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { BESIDE_HELP, HelpTip } from '@/components/ui/HelpTip';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import type { Formatter } from '@/i18n/format';
import { useI18n } from '@/i18n/provider';
import { describeError, fieldErrors } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import type { EconomyText } from './text';
import { useEconomyText } from './useEconomyText';

const REASON_MIN = 10;

export function useRewardPolicies() {
  const { can } = useSession();
  return useQuery({
    queryKey: keys.rewardPolicies,
    queryFn: ({ signal }) => api.admin.listRewardPolicies({ query: { includeRetired: false } }, { signal }),
    enabled: can('economy.config.read') || can('economy.config.edit'),
  });
}

/** `Asia/Bishkek` -> `Bishkek`: the place whose midnight starts a new day. */
export const placeOf = (zone: string): string => (zone.split('/').pop() ?? zone).replaceAll('_', ' ');

/**
 * What a new daily limit does today, before it is saved. A lower limit never takes back what was opened; whoever is at
 * or past it waits for the next midnight of the reset zone.
 */
export function limitEffect(e: EconomyText, before: number, after: number, zone: string): string | null {
  if (before === after) return null;
  const place = placeOf(zone);
  if (after === 0) return e('limitEffectZero', { before, place });
  return after < before
    ? e('limitEffectLower', { before, after, place })
    : e('limitEffectHigher', { before, after, more: after - before });
}

export function scopeLabel(
  e: EconomyText,
  rule: Pick<AdminRewardPolicy, 'countryCode' | 'platform'>,
): string {
  if (rule.countryCode && rule.platform)
    return e('scopeCountryPlatform', { country: rule.countryCode, platform: e(`platform_${rule.platform}`) });
  if (rule.countryCode) return e('scopeCountry', { country: rule.countryCode });
  if (rule.platform) return e('scopePlatform', { platform: e(`platform_${rule.platform}`) });
  return e('scopeDefault');
}

const isDefault = (rule: Pick<AdminRewardPolicy, 'countryCode' | 'platform'>) =>
  rule.countryCode === null && rule.platform === null;

/** The live rule that serves a country and platform: country and platform, country, platform, then the default. */
export function servingRule<R extends Pick<AdminRewardPolicy, 'countryCode' | 'platform'>>(
  rules: readonly R[],
  countryCode: string | null,
  platform: ClientPlatform | null,
): R | undefined {
  const order: [string | null, ClientPlatform | null][] = [
    [countryCode, platform],
    [countryCode, null],
    [null, platform],
    [null, null],
  ];
  for (const [country, on] of order) {
    const rule = rules.find((item) => item.countryCode === country && item.platform === on);
    if (rule) return rule;
  }
  return undefined;
}

/** `2026-12-31T23:59` (or with a space) in the zone of the browser -> ISO. Null when it is not such a moment. */
export function isoFromLocal(text: string): string | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const at = new Date(year, month - 1, day, hour, minute);
  // `Date` rolls 31 February over into March; such a text is not a date.
  const same =
    at.getFullYear() === year &&
    at.getMonth() === month - 1 &&
    at.getDate() === day &&
    at.getHours() === hour &&
    at.getMinutes() === minute;
  return same ? at.toISOString() : null;
}

/** An ISO moment as the browser's local `2026-12-31T23:59`, the form the field takes. */
export function localFromIso(iso: string): string {
  const at = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The rules of rewarded unlocks: one ad opens one episode or film, 10 a day by default (D-036). */
export function RewardPolicies() {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const query = useRewardPolicies();
  const [editing, setEditing] = useState<AdminRewardPolicy | 'new' | null>(null);
  const [retiring, setRetiring] = useState<AdminRewardPolicy | null>(null);
  const canEdit = can('economy.reward_limit.edit');
  const data = query.data;

  return (
    <section aria-labelledby="reward-policies-title" className="grid gap-3" data-testid="app-reward-policies">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1">
          <h2 id="reward-policies-title" className={`min-w-0 type-title-md ${BESIDE_HELP}`}>
            {e('policiesTitle')}
          </h2>
          <HelpTip about={e('policiesTitle')}>{e('policiesBody')}</HelpTip>
          {data && (
            <p className="mt-1 max-w-reading basis-full text-body-sm text-fg-muted">
              {e(placeOf(data.resetTimeZone) === data.resetTimeZone ? 'resetLineZone' : 'resetLine', {
                place: placeOf(data.resetTimeZone),
                zone: data.resetTimeZone,
                when: format.date(data.nextResetAt, 'dateTime', data.resetTimeZone),
              })}
            </p>
          )}
        </div>
        {canEdit && data && (
          <Button
            variant="secondary"
            iconStart={Plus}
            label={e('addRule')}
            onClick={() => setEditing('new')}
          />
        )}
      </header>
      {query.isError && !data ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !data ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : data.items.length === 0 ? (
        <EmptyState compact title={e('policiesEmptyTitle')} body={e('policiesEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {data.items.map((rule) => (
            <li
              key={rule.id}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
              data-testid="app-reward-policy"
            >
              <div className="min-w-0 flex-[1_1_16rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body-md">{scopeLabel(e, rule)}</p>
                  {!rule.isEnabled && <Badge variant="warning" label={e('rewardedOff')} />}
                </div>
                <p className="text-caption text-fg-muted">
                  {e('changedByAt', {
                    name: rule.createdBy?.displayName ?? e('system'),
                    when: format.date(rule.createdAt, 'dateTime'),
                  })}
                  {'. '}
                  {e('versionNumber', { version: rule.version })}
                </p>
              </div>
              <div className="min-w-0 flex-[1_1_14rem]">
                <p className="type-numeric-md tabular-nums" data-testid="app-daily-limit">
                  {e('perDay', { n: rule.dailyLimit })}
                </p>
                <p className="text-caption text-fg-muted">{ruleLine(e, format, rule)}</p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="secondary"
                    iconStart={Pencil}
                    label={e('edit')}
                    ariaLabel={e('editNamed', { name: scopeLabel(e, rule) })}
                    onClick={() => setEditing(rule)}
                  />
                  {!isDefault(rule) && (
                    <Button
                      variant="ghost"
                      iconStart={Archive}
                      label={e('retire')}
                      ariaLabel={e('retireNamed', { name: scopeLabel(e, rule) })}
                      onClick={() => setRetiring(rule)}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && data && (
        <RewardPolicyDialog
          live={editing === 'new' ? undefined : editing}
          list={data}
          onClose={() => setEditing(null)}
        />
      )}
      <RetireRule rule={retiring} onClose={() => setRetiring(null)} />
    </section>
  );
}

function ruleLine(e: EconomyText, format: Formatter, rule: AdminRewardPolicy): string {
  return [
    rule.weeklyLimit === null ? e('noWeeklyLimit') : e('perWeek', { n: rule.weeklyLimit }),
    rule.titleDailyLimit !== null && e('perTitle', { n: rule.titleDailyLimit }),
    e('cooldown', { n: rule.cooldownSeconds }),
    rule.durationMode === 'PERIOD'
      ? e('durationHours', { n: rule.durationHours ?? 0 })
      : rule.durationMode === 'FIXED_END' && rule.fixedEndAt
        ? e('durationUntil', { when: format.date(rule.fixedEndAt, 'dateTime') })
        : e('durationPermanent'),
  ]
    .filter(Boolean)
    .join(', ');
}

type Draft = Omit<
  AdminSetRewardPolicyRequest,
  | 'dailyLimit'
  | 'weeklyLimit'
  | 'titleDailyLimit'
  | 'cooldownSeconds'
  | 'minAccountAgeHours'
  | 'maxRiskScore'
  | 'durationHours'
  | 'fixedEndAt'
> & {
  /** As typed, in the zone of the browser; it becomes ISO only when the rule is saved. */
  fixedEndAt: string;
  dailyLimit: string;
  weeklyLimit: string;
  titleDailyLimit: string;
  cooldownSeconds: string;
  minAccountAgeHours: string;
  maxRiskScore: string;
  durationHours: string;
};

const DEFAULTS: AdminSetRewardPolicyRequest = {
  countryCode: null,
  platform: null,
  isEnabled: true,
  dailyLimit: 10,
  weeklyLimit: null,
  titleDailyLimit: null,
  cooldownSeconds: 30,
  minAccountAgeHours: 0,
  requireVerifiedEmail: false,
  maxRiskScore: 70,
  allowedScopes: ['EPISODE', 'FILM'],
  durationMode: 'PERMANENT',
  durationHours: null,
  fixedEndAt: null,
  reasonText: '',
};

const text = (value: number | null) => (value === null ? '' : String(value));
const toDraft = (rule: AdminSetRewardPolicyRequest): Draft => ({
  ...rule,
  dailyLimit: text(rule.dailyLimit),
  weeklyLimit: text(rule.weeklyLimit),
  titleDailyLimit: text(rule.titleDailyLimit),
  cooldownSeconds: text(rule.cooldownSeconds),
  minAccountAgeHours: text(rule.minAccountAgeHours),
  maxRiskScore: text(rule.maxRiskScore),
  durationHours: text(rule.durationHours),
  fixedEndAt: rule.fixedEndAt === null ? '' : localFromIso(rule.fixedEndAt),
  reasonText: '',
});

type Numbers =
  | 'dailyLimit'
  | 'weeklyLimit'
  | 'titleDailyLimit'
  | 'cooldownSeconds'
  | 'minAccountAgeHours'
  | 'maxRiskScore'
  | 'durationHours';
const BOUNDS: Record<Numbers, readonly [number, number, boolean]> = {
  dailyLimit: [0, 100, false],
  weeklyLimit: [1, 700, true],
  titleDailyLimit: [1, 100, true],
  cooldownSeconds: [0, 86_400, false],
  minAccountAgeHours: [0, 8760, false],
  maxRiskScore: [0, 100, false],
  durationHours: [1, 8760, false],
};

function parse(
  draft: Draft,
  now: number,
): {
  body: AdminSetRewardPolicyRequest | null;
  errors: Partial<Record<keyof Draft, 'invalid' | 'past'>>;
} {
  const errors: Partial<Record<keyof Draft, 'invalid' | 'past'>> = {};
  const number = (field: Numbers): number | null => {
    const [min, max, optional] = BOUNDS[field];
    const raw = draft[field].trim();
    if (raw === '' && optional) return null;
    const value = Number(raw);
    if (raw === '' || !Number.isInteger(value) || value < min || value > max) errors[field] = 'invalid';
    return value;
  };
  const fixedEndAt = draft.durationMode === 'FIXED_END' ? isoFromLocal(draft.fixedEndAt) : null;
  const body: AdminSetRewardPolicyRequest = {
    countryCode: draft.countryCode ? draft.countryCode.trim().toUpperCase() : null,
    platform: draft.platform,
    isEnabled: draft.isEnabled,
    dailyLimit: number('dailyLimit') ?? 0,
    weeklyLimit: number('weeklyLimit'),
    titleDailyLimit: number('titleDailyLimit'),
    cooldownSeconds: number('cooldownSeconds') ?? 0,
    minAccountAgeHours: number('minAccountAgeHours') ?? 0,
    requireVerifiedEmail: draft.requireVerifiedEmail,
    maxRiskScore: number('maxRiskScore') ?? 0,
    allowedScopes: draft.allowedScopes,
    durationMode: draft.durationMode,
    durationHours: draft.durationMode === 'PERIOD' ? number('durationHours') : null,
    fixedEndAt,
    reasonText: draft.reasonText.trim(),
  };
  if (body.countryCode !== null && !/^[A-Z]{2}$/.test(body.countryCode)) errors.countryCode = 'invalid';
  if (body.allowedScopes.length === 0) errors.allowedScopes = 'invalid';
  if (draft.durationMode === 'FIXED_END') {
    // A moment that has passed would close every unlock of the rule at once.
    if (fixedEndAt === null) errors.fixedEndAt = 'invalid';
    else if (Date.parse(fixedEndAt) <= now) errors.fixedEndAt = 'past';
  }
  if (body.reasonText.length < REASON_MIN) errors.reasonText = 'invalid';
  return { body: Object.keys(errors).length === 0 ? body : null, errors };
}

function RewardPolicyDialog({
  live,
  list,
  onClose,
}: {
  live: AdminRewardPolicy | undefined;
  list: AdminRewardPolicyList;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const [draft, setDraft] = useState<Draft>(() => toDraft(live ?? DEFAULTS));
  const [checked, setChecked] = useState(false);
  // The moment of the last save attempt: an end that has passed since then is refused again on the next one.
  const [now, setNow] = useState(Date.now);
  const { errors } = parse(draft, now);
  const show = (field: keyof Draft) => checked && errors[field] !== undefined;
  const set = <K extends keyof Draft>(field: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [field]: value }));
  const typedCountry = draft.countryCode?.trim().toUpperCase() ?? '';
  // A new rule takes over from the rule that serves its country and platform today.
  const serving =
    live ?? servingRule(list.items, /^[A-Z]{2}$/.test(typedCountry) ? typedCountry : null, draft.platform);
  const before = serving?.dailyLimit ?? DEFAULTS.dailyLimit;
  const after = Number(draft.dailyLimit);
  const effect =
    Number.isInteger(after) && draft.dailyLimit.trim() !== ''
      ? limitEffect(e, before, after, list.resetTimeZone)
      : null;

  const save = useMutation({
    mutationFn: (request: AdminSetRewardPolicyRequest) =>
      confirmed(() => api.admin.setRewardPolicy({ body: request })),
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: keys.rewardPolicies });
      toast.show({
        message: e('ruleSaved', { scope: scopeLabel(e, saved), n: saved.dailyLimit }),
        variant: 'success',
      });
      onClose();
    },
  });
  const failure = visibleError(save.error);
  const serverFields = fieldErrors(save.error);
  const range = (field: Numbers) => {
    const [min, max] = BOUNDS[field];
    return e('numberBetween', { min, max });
  };
  const numberField = (field: Numbers, label: string, helper?: string) => (
    <FormField
      label={label}
      error={show(field) || serverFields[field] ? range(field) : undefined}
      helper={helper ?? range(field)}
    >
      <Input
        type="number"
        value={draft[field]}
        onChange={(value) => set(field, value)}
        testId={`app-rule-${field}`}
      />
    </FormField>
  );

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!save.isPending}
        size="lg"
        title={live ? e('editRuleTitle', { scope: scopeLabel(e, live) }) : e('newRuleTitle')}
        description={e('ruleDialogBody')}
        testId="app-reward-policy-dialog"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: save.isPending }}
        primaryAction={{
          label: e('saveRule'),
          loading: save.isPending,
          onClick: () => {
            const at = Date.now();
            setNow(at);
            setChecked(true);
            const { body } = parse(draft, at);
            if (body) save.mutate(body);
          },
        }}
      >
        <div className="grid gap-5">
          {failure !== null && failure !== undefined && (
            <Banner variant="danger" body={describeError(t, failure).message} />
          )}
          {!live && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label={e('country')}
                helper={e('countryHelper')}
                error={show('countryCode') ? e('countryError') : undefined}
              >
                <Input
                  value={draft.countryCode ?? ''}
                  onChange={(value) => set('countryCode', value === '' ? null : value)}
                  maxLength={2}
                  autoComplete="off"
                />
              </FormField>
              <FormField label={e('platform')}>
                <Select
                  value={draft.platform ?? ''}
                  onChange={(value) => set('platform', value === '' ? null : (value as ClientPlatform))}
                  options={[
                    { value: '', label: e('everyPlatform') },
                    ...ClientPlatformSchema.options.map((value) => ({
                      value,
                      label: e(`platform_${value}`),
                    })),
                  ]}
                />
              </FormField>
            </div>
          )}
          <Switch
            checked={draft.isEnabled}
            onChange={(value) => set('isEnabled', value)}
            label={e('rewardedEnabled')}
            description={e('rewardedEnabledHelper')}
          />
          <div className="grid gap-3">
            {numberField('dailyLimit', e('dailyLimit'), e('dailyLimitHelper'))}
            {effect && (
              <Banner
                variant={after < before ? 'warning' : 'info'}
                live
                body={<span data-testid="app-limit-effect">{effect}</span>}
              />
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {numberField('weeklyLimit', e('weeklyLimit'), e('emptyMeansNone'))}
            {numberField('titleDailyLimit', e('titleDailyLimit'), e('emptyMeansNone'))}
            {numberField('cooldownSeconds', e('cooldownSeconds'))}
            {numberField('minAccountAgeHours', e('minAccountAgeHours'))}
            {numberField('maxRiskScore', e('maxRiskScore'), e('maxRiskScoreHelper'))}
          </div>
          <Checkbox
            checked={draft.requireVerifiedEmail}
            onChange={(value) => set('requireVerifiedEmail', value)}
            label={e('requireVerifiedEmail')}
          />
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-label-lg">{e('allowedScopes')}</legend>
            {UnlockScopeSchema.options.map((scope: UnlockScope) => (
              <Checkbox
                key={scope}
                checked={draft.allowedScopes.includes(scope)}
                invalid={show('allowedScopes')}
                onChange={(on) =>
                  set(
                    'allowedScopes',
                    on
                      ? [...draft.allowedScopes, scope]
                      : draft.allowedScopes.filter((item) => item !== scope),
                  )
                }
                label={e(`scope_${scope}`)}
              />
            ))}
            {show('allowedScopes') && <p className="text-body-sm text-danger">{e('allowedScopesError')}</p>}
          </fieldset>
          <RadioGroup
            label={e('unlockDuration')}
            value={draft.durationMode}
            onChange={(value) => set('durationMode', value as UnlockDurationMode)}
            options={UnlockDurationModeSchema.options.map((mode: UnlockDurationMode) => ({
              value: mode,
              label: e(`duration_${mode}`),
            }))}
          />
          {draft.durationMode === 'PERIOD' && numberField('durationHours', e('durationHoursLabel'))}
          {draft.durationMode === 'FIXED_END' && (
            <FormField
              label={e('fixedEndAt')}
              helper={e('fixedEndAtHelper', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}
              error={
                show('fixedEndAt')
                  ? e(errors.fixedEndAt === 'past' ? 'fixedEndAtPast' : 'fixedEndAtError')
                  : undefined
              }
            >
              <Input
                value={draft.fixedEndAt}
                placeholder="2026-12-31T23:59"
                onChange={(value) => set('fixedEndAt', value)}
                autoComplete="off"
                testId="app-rule-fixedEndAt"
              />
            </FormField>
          )}
          <FormField
            label={t('common.reasonText')}
            required
            helper={e('ruleReasonHelper', { n: REASON_MIN })}
            error={show('reasonText') ? e('reasonTooShort', { n: REASON_MIN }) : undefined}
            counter={{ current: draft.reasonText.length, max: 1000 }}
          >
            <Input
              multiline
              value={draft.reasonText}
              onChange={(value) => set('reasonText', value)}
              maxLength={1000}
            />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

/** A country or platform rule ends; its people follow the next more general rule at once. */
function RetireRule({ rule, onClose }: { rule: AdminRewardPolicy | null; onClose: () => void }) {
  const e = useEconomyText();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const retire = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: { code: string; text: string } }) =>
      confirmed(() =>
        api.admin.retireRewardPolicy({
          params: { rewardPolicyId: id },
          body: { reasonCode: reason.code as AdminReasonCode, reasonText: reason.text },
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.rewardPolicies });
      toast.show({ message: e('ruleRetired'), variant: 'success' });
      onClose();
    },
    onError: (error) => {
      const visible = visibleError(error);
      if (visible) toast.show({ message: e('ruleRetireFailed'), variant: 'error' });
    },
  });
  return (
    <>
      <ReasonDialog
        open={rule !== null}
        onClose={onClose}
        title={rule ? e('retireTitle', { scope: scopeLabel(e, rule) }) : ''}
        body={e('retireBody')}
        confirmLabel={e('retire')}
        danger
        loading={retire.isPending}
        reasons={AdminReasonCodeSchema.options.map((value) => ({ value, label: e(`reason_${value}`) }))}
        onConfirm={(reason) => rule && retire.mutate({ id: rule.id, reason })}
      />
      {dialog}
    </>
  );
}
