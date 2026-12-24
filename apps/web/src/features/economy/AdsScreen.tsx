'use client';

import type {
  AdFormat,
  AdminAdConfig,
  AdminAdPlacement,
  AdminAdProvider,
  AdminAdRule,
  AdminUpdateAdProviderRequest,
  AdNetwork,
  AdRuleType,
  ClientPlatform,
} from '@platform/contracts';
import { adProofLevel } from '@platform/contracts/dist/admin';
import { AdFormatSchema, AdRuleTypeSchema } from '@platform/contracts/dist/generated/enums';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, type Environment } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox, Switch } from '@/components/ui/Choice';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useConfirmedQuery, waitsForPassword } from '@/features/account/useConfirmedQuery';
import { FlagList } from '@/features/settings/platform/Flags';
import { SettingsList, managedHere } from '@/features/settings/platform/SettingsList';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import { GoogleAdsCard } from './GoogleAdsCard';
import { Failure, MoreDetails, Section, StatusBadge, useOwnerChange } from './parts';
import { servingRule, useRewardPolicies } from './RewardPolicies';
import type { EconomyText } from './text';
import { useEconomyText } from './useEconomyText';

/**
 * What this build can do with each network, as in AD_NETWORKS of the server (ad-providers.service.ts): the public ids a
 * network needs before it can go live, and whether its callbacks are built at all.
 */
const NETWORK_CONFIG: Readonly<Record<AdNetwork, { isBuilt: boolean; requiredConfig: readonly string[] }>> = {
  ADMOB: { isBuilt: true, requiredConfig: ['appId'] },
  GAM_APP: { isBuilt: false, requiredConfig: ['networkCode'] },
  GAM_WEB: { isBuilt: false, requiredConfig: ['networkCode'] },
  APPLIXIR_WEB: { isBuilt: false, requiredConfig: ['zoneId'] },
  YANDEX_WEB: { isBuilt: true, requiredConfig: [] },
  TEST_WEB: { isBuilt: true, requiredConfig: [] },
};
const isBuilt = (network: AdNetwork) => NETWORK_CONFIG[network]?.isBuilt ?? true;

/**
 * The rules the server reads (RewardedUnlocksService.adRule): these two types, and only for the REWARDED format.
 * The other rows of the table change nothing.
 */
const WIRED_RULES: readonly AdRuleType[] = ['SESSION_TTL_MINUTES', 'DEVICE_DAILY'];
const WIRED_FORMAT: AdFormat = 'REWARDED';
const isWiredRule = (rule: Pick<AdminAdRule, 'format' | 'ruleType'>) =>
  rule.format === WIRED_FORMAT && WIRED_RULES.includes(rule.ruleType);

/** Setting keys with no reader in this build: they stay off the page until one exists. */
export const UNWIRED_SETTINGS: readonly string[] = ['ads.web_rewarded.enabled', 'ads.coin_rewards.enabled'];

/** A known placement by its name, any other by its key. */
const placementName = (e: EconomyText, key: string) => {
  const own = `placement_${key}`;
  return e.has(own) ? e(own) : key;
};
/** The label of a public id of a network, or its name when none is written. */
const configText = (e: EconomyText, prefix: 'providerConfig_' | 'providerConfigHelp_', name: string) => {
  const own = `${prefix}${name}`;
  return e.has(own) ? e(own) : undefined;
};

/** "AdMob on Android". */
const networkLabel = (e: EconomyText, provider: Pick<AdminAdProvider, 'network' | 'platform'>) =>
  e('networkOn', { network: e(`network_${provider.network}`), platform: e(`platform_${provider.platform}`) });

/**
 * A20 (docs/design/SIMPLE_UI.md, "Ads"): first whether ads of Google run and the button that moves it on, then the daily
 * limit and the stop switch. Networks, placements, caps per country, consent and settings open with one press.
 */
export function AdsScreen({ environment }: { environment: Environment }) {
  const e = useEconomyText();
  const { can } = useSession();
  const { query, dialog } = useConfirmedQuery({
    queryKey: keys.ads,
    queryFn: ({ signal }) => api.admin.getAdConfig(undefined, { signal }),
  });
  const config = query.data;
  return (
    <>
      <PageHeader title={e('adsTitle')} body={e('adsBody')} />
      <div className="grid grid-cols-1 gap-10">
        {query.isError && !config ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !config ? (
          <LoadingRegion className="grid gap-2">
            <Skeleton shape="stat" />
          </LoadingRegion>
        ) : (
          <GoogleAdsCard config={config} environment={environment} />
        )}
        <DailyUnlockLimit />
        {/* One press on «Continue» above loads the switches too, so they do not ask a second time. */}
        {can('platform.flags.edit') && !waitsForPassword(query) && (
          <Section id="ads-stop" title={e('adsStopTitle')} body={e('adsStopBody')} bodyVisible>
            <FlagList killSwitches only={['ads', 'rewarded_unlocks']} />
          </Section>
        )}
        <MoreDetails label={e('adsMore')} testId="app-ads-more">
          <div className="grid grid-cols-1 gap-10">
            {config && (
              <>
                <Providers providers={config.providers} production={environment === 'PRODUCTION'} />
                <Placements placements={config.placements} providers={config.providers} />
                <Rules rules={config.rules.filter(isWiredRule)} />
                <Consent consent={config.consent} />
              </>
            )}
            <SettingsList
              testId="app-ad-settings"
              title={e('adSettingsTitle')}
              include={(key) =>
                (key === 'guest.rewarded_unlocks_enabled' ||
                  (key.startsWith('ads.') && !key.startsWith('ads.coin_rewards.') && !managedHere(key))) &&
                !UNWIRED_SETTINGS.includes(key)
              }
            />
          </div>
        </MoreDetails>
      </div>
      {dialog}
    </>
  );
}

/**
 * The founder's limit of episodes opened for an ad per person and day lives in the reward policy (A19). It is shown here,
 * read-only, because the owner looks for it on the ads page.
 */
function DailyUnlockLimit() {
  const e = useEconomyText();
  const { can } = useSession();
  const policies = useRewardPolicies();
  if (!(can('economy.config.read') || can('economy.config.edit'))) return null;
  const rule = policies.data ? servingRule(policies.data.items, null, null) : undefined;
  return (
    <Section
      id="ads-daily-limit"
      title={e('adsDailyLimitTitle')}
      body={e('adsDailyLimitBody')}
      action={<Button variant="secondary" href="/admin/rewards" label={e('adsDailyLimitEdit')} />}
    >
      {policies.isError && !policies.data ? (
        <ErrorState error={policies.error} compact onRetry={() => void policies.refetch()} />
      ) : !policies.data ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <p className="text-body-md" data-testid="app-ads-daily-limit">
          {rule && !rule.isEnabled
            ? e('adsDailyLimitOff')
            : rule?.dailyLimit === undefined || rule.dailyLimit === null
              ? e('adsDailyLimitNone')
              : e('adsDailyLimitValue', { n: rule.dailyLimit })}
        </p>
      )}
    </Section>
  );
}

function Providers({ providers, production }: { providers: AdminAdProvider[]; production: boolean }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const [editing, setEditing] = useState<AdminAdProvider | null>(null);
  return (
    <Section id="ad-providers" title={e('adProvidersTitle')} body={e('adProvidersBody')}>
      {providers.length === 0 ? (
        <EmptyState compact title={e('adProvidersEmptyTitle')} body={e('adProvidersEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {providers.map((provider) => {
            const proof = provider.proofLevel ?? adProofLevel(provider.verificationMethod);
            return (
              <li
                key={provider.id}
                className="flex flex-wrap items-start gap-x-6 gap-y-2 py-3"
                data-testid="app-ad-provider"
              >
                <div className="min-w-0 flex-[1_1_16rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-body-md">{networkLabel(e, provider)}</p>
                    {isBuilt(provider.network) ? (
                      <>
                        <StatusBadge status={provider.status} />
                        <Badge
                          variant={proof === 'SERVER_VERIFIED' ? 'success' : 'warning'}
                          label={e(`proof_${proof}`)}
                        />
                      </>
                    ) : (
                      <Badge variant="neutral" label={e('notBuilt')} />
                    )}
                  </div>
                  <p className="text-caption text-fg-muted">
                    {[
                      provider.contentUnlockApproved ? e('unlockApproved') : e('unlockNotApproved'),
                      provider.clientAttestedAllowed && e('clientAttestedOn'),
                      provider.lastCheckedAt &&
                        e('checkedAt', { when: format.date(provider.lastCheckedAt, 'dateTime') }),
                    ]
                      .filter(Boolean)
                      .join('. ')}
                  </p>
                  {provider.lastError && <p className="text-caption text-danger">{provider.lastError}</p>}
                </div>
                {isBuilt(provider.network) && (
                  <Button
                    variant="secondary"
                    iconStart={Pencil}
                    label={e('edit')}
                    ariaLabel={e('editNamed', {
                      name: networkLabel(e, provider),
                    })}
                    onClick={() => setEditing(provider)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <ProviderDialog provider={editing} production={production} onClose={() => setEditing(null)} />
      )}
    </Section>
  );
}

type ProviderStatus = NonNullable<AdminUpdateAdProviderRequest['status']>;

/** The server replaces the whole map: the other public ids stay, an emptied field is removed. */
function configOf(current: Readonly<Record<string, string>>, ids: Readonly<Record<string, string>>) {
  const next: Record<string, string> = { ...current };
  for (const [name, value] of Object.entries(ids)) {
    if (value.trim()) next[name] = value.trim();
    else delete next[name];
  }
  return next;
}

/** The state is sent only when the owner picks a new one, so a network awaiting its keys can still get its policy. */
function ProviderDialog({
  provider,
  production,
  onClose,
}: {
  provider: AdminAdProvider;
  production: boolean;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const proof = provider.proofLevel ?? adProofLevel(provider.verificationMethod);
  const [status, setStatus] = useState<ProviderStatus | ''>('');
  const choices: ProviderStatus[] = production ? ['ACTIVE', 'DISABLED'] : ['SANDBOX', 'ACTIVE', 'DISABLED'];
  const [approved, setApproved] = useState(provider.contentUnlockApproved);
  const [attested, setAttested] = useState(provider.clientAttestedAllowed ?? false);
  const [source, setSource] = useState(provider.policySourceUrl ?? '');
  const [notes, setNotes] = useState(provider.policyNotes ?? '');
  const [priority, setPriority] = useState(String(provider.priority));
  const required = NETWORK_CONFIG[provider.network]?.requiredConfig ?? [];
  const [ids, setIds] = useState<Record<string, string>>(() =>
    Object.fromEntries(required.map((name) => [name, provider.config[name] ?? ''])),
  );
  const idsChanged = required.some((name) => (ids[name] ?? '').trim() !== (provider.config[name] ?? ''));
  const idsOk = required.every((name) => (ids[name] ?? '').trim().length <= 512);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const sourceOk = !approved || /^https:\/\/\S+$/.test(source.trim());
  const priorityN = priority.trim() === '' ? Number.NaN : Number(priority);
  const priorityOk = Number.isInteger(priorityN) && priorityN >= 0 && priorityN <= 1000;
  const newlyAttested = attested && !provider.clientAttestedAllowed;
  // BR-521 names the daily limit that still holds: the rule of this platform for every country.
  const policies = useRewardPolicies();
  const limit = policies.data
    ? servingRule(policies.data.items, null, provider.platform)?.dailyLimit
    : undefined;
  const attestOk = !newlyAttested || typed.trim() === provider.network;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateAdProvider({
        params: { adProviderId: provider.id },
        body: {
          ...(status ? { status } : {}),
          contentUnlockApproved: approved,
          clientAttestedAllowed: proof === 'CLIENT_ATTESTED' ? attested : false,
          policySourceUrl: source.trim() || null,
          policyNotes: notes.trim() || null,
          priority: priorityN,
          ...(idsChanged ? { config: configOf(provider.config, ids) } : {}),
        },
      }),
    invalidate: keys.ads,
    done: () => {
      onClose();
      return e('adProviderSaved');
    },
  });
  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={networkLabel(e, provider)}
        description={e(`proofBody_${proof}`)}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (sourceOk && priorityOk && attestOk && idsOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField label={e('status')}>
            <Select
              value={status}
              onChange={(value) => setStatus(value as ProviderStatus | '')}
              options={[
                { value: '', label: e('statusKeep', { state: e(`status_${provider.status}`) }) },
                ...choices.map((value) => ({ value, label: e(`status_${value}`) })),
              ]}
            />
          </FormField>
          {required.map((name) => (
            <FormField
              key={name}
              label={configText(e, 'providerConfig_', name) ?? name}
              helper={configText(e, 'providerConfigHelp_', name)}
            >
              <Input
                value={ids[name] ?? ''}
                onChange={(value) => setIds((current) => ({ ...current, [name]: value }))}
                maxLength={512}
                autoComplete="off"
              />
            </FormField>
          ))}
          <Switch
            checked={approved}
            onChange={setApproved}
            label={e('unlockApprovedLabel')}
            description={e('unlockApprovedHelper')}
          />
          <FormField
            label={e('policySource')}
            error={checked && !sourceOk ? e('policySourceError') : undefined}
          >
            <Input type="url" value={source} onChange={setSource} placeholder="https://" autoComplete="off" />
          </FormField>
          <FormField label={e('policyNotes')}>
            <Input multiline value={notes} onChange={setNotes} maxLength={2000} />
          </FormField>
          <FormField
            label={e('priority')}
            helper={e('priorityHelper')}
            error={checked && !priorityOk ? e('numberBetween', { min: 0, max: 1000 }) : undefined}
          >
            <Input type="number" value={priority} onChange={setPriority} />
          </FormField>
          {proof === 'CLIENT_ATTESTED' && (
            <div className="grid gap-3">
              <Banner
                variant="warning"
                live={false}
                title={e('clientAttestedRiskTitle')}
                body={
                  limit === undefined
                    ? e('clientAttestedRiskBodyNoLimit')
                    : e('clientAttestedRiskBody', { n: limit })
                }
              />
              <Switch checked={attested} onChange={setAttested} label={e('clientAttestedLabel')} />
              {newlyAttested && (
                <FormField
                  label={t('common.typeToConfirm', { name: provider.network })}
                  error={checked && !attestOk ? e('typeExactly', { name: provider.network }) : undefined}
                >
                  <Input value={typed} onChange={setTyped} autoComplete="off" />
                </FormField>
              )}
            </div>
          )}
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function Placements({
  placements,
  providers,
}: {
  placements: AdminAdPlacement[];
  providers: AdminAdProvider[];
}) {
  const e = useEconomyText();
  const [editing, setEditing] = useState<AdminAdPlacement | null>(null);
  const [stopping, setStopping] = useState<AdminAdPlacement | null>(null);
  const [adding, setAdding] = useState(false);
  const networks = providers.filter((provider) => isBuilt(provider.network));
  return (
    <Section
      id="ad-placements"
      title={e('placementsTitle')}
      body={e('placementsBody')}
      action={
        networks.length > 0 && (
          <Button
            variant="secondary"
            iconStart={Plus}
            label={e('addPlacement')}
            onClick={() => setAdding(true)}
          />
        )
      }
    >
      {placements.length === 0 ? (
        <EmptyState compact title={e('placementsEmptyTitle')} body={e('placementsEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {placements.map((placement) => (
            <li
              key={placement.id}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
              data-testid="app-ad-placement"
            >
              <div className="min-w-0 flex-[1_1_16rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body-md" title={placement.key}>
                    {placementName(e, placement.key)}
                  </p>
                  {placement.isTestUnit && <Badge variant="info" label={e('testUnit')} />}
                  {!placement.enabled && <Badge variant="danger" label={e('stopped')} />}
                </div>
                <p className="text-caption text-fg-muted">
                  {[
                    e(`format_${placement.format}`),
                    e(`platform_${placement.platform}`),
                    e(`network_${placement.network}`),
                    placement.rewardAmount !== null
                      ? e('coinsN', { n: placement.rewardAmount })
                      : e('rewardFromPolicy'),
                  ].join(', ')}
                </p>
                <p className="type-mono-md break-all text-caption text-fg-subtle">{placement.adUnitId}</p>
              </div>
              <Switch
                checked={placement.enabled}
                hideLabel
                label={e('switchNamed', { name: placement.key })}
                onChange={() => setStopping(placement)}
              />
              <Button
                variant="secondary"
                iconStart={Pencil}
                label={e('edit')}
                ariaLabel={e('editNamed', { name: placement.key })}
                onClick={() => setEditing(placement)}
              />
            </li>
          ))}
        </ul>
      )}
      {editing && <PlacementDialog placement={editing} onClose={() => setEditing(null)} />}
      {adding && <NewPlacementDialog providers={networks} onClose={() => setAdding(false)} />}
      {stopping && <TogglePlacement placement={stopping} onClose={() => setStopping(null)} />}
    </Section>
  );
}

function PlacementDialog({ placement, onClose }: { placement: AdminAdPlacement; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const [unit, setUnit] = useState(placement.adUnitId);
  const [isTestUnit, setIsTestUnit] = useState(placement.isTestUnit);
  const [reward, setReward] = useState(placement.rewardAmount === null ? '' : String(placement.rewardAmount));
  const [checked, setChecked] = useState(false);
  const rewardN = reward.trim() === '' ? null : Number(reward);
  const rewardOk = rewardN === null || (Number.isInteger(rewardN) && rewardN >= 1 && rewardN <= 1000);
  const unitOk = unit.trim().length > 0 && unit.length <= 200;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateAdPlacement({
        params: { placementId: placement.id },
        body: { adUnitId: unit.trim(), isTestUnit, rewardAmount: rewardN },
      }),
    invalidate: keys.ads,
    done: () => {
      onClose();
      return e('placementSaved', { key: placement.key });
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={placement.key}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (unitOk && rewardOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField label={e('adUnitId')} error={checked && !unitOk ? e('required') : undefined}>
            <Input value={unit} onChange={setUnit} maxLength={200} autoComplete="off" />
          </FormField>
          <Checkbox
            checked={isTestUnit}
            onChange={setIsTestUnit}
            label={e('testUnit')}
            description={e('testUnitHelper')}
          />
          <FormField
            label={e('rewardAmount')}
            helper={e('rewardAmountHelper')}
            error={checked && !rewardOk ? e('numberBetween', { min: 1, max: 1000 }) : undefined}
          >
            <Input type="number" value={reward} onChange={setReward} />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

/**
 * A new ad unit for a network of one platform. It starts switched off: switching it on checks that the network has its
 * public ids, the same way as for every other placement.
 */
function NewPlacementDialog({ providers, onClose }: { providers: AdminAdProvider[]; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const platforms = [...new Set(providers.map((provider) => provider.platform))];
  const [platform, setPlatform] = useState<ClientPlatform>(platforms[0]!);
  const networks = providers
    .filter((provider) => provider.platform === platform)
    .map(({ network }) => network);
  const [network, setNetwork] = useState<AdNetwork>(networks[0]!);
  const [formatValue, setFormat] = useState<AdFormat>('REWARDED');
  const [key, setKey] = useState('episode_unlock');
  const [unit, setUnit] = useState('');
  const [isTestUnit, setIsTestUnit] = useState(false);
  const [reward, setReward] = useState('');
  const [checked, setChecked] = useState(false);
  const keyOk = /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(key.trim()) && key.trim().length <= 64;
  const unitOk = unit.trim().length > 0 && unit.length <= 200;
  const rewardN = reward.trim() === '' ? null : Number(reward);
  const rewardOk = rewardN === null || (Number.isInteger(rewardN) && rewardN >= 1 && rewardN <= 1000);
  const chosen = networks.includes(network) ? network : networks[0]!;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.createAdPlacement({
        body: {
          key: key.trim(),
          format: formatValue,
          platform,
          network: chosen,
          adUnitId: unit.trim(),
          isTestUnit,
          enabled: false,
          rewardAmount: rewardN,
        },
      }),
    invalidate: keys.ads,
    done: (saved) => {
      onClose();
      return e('placementAdded', { key: saved.key });
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('addPlacement')}
        description={e('addPlacementBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (keyOk && unitOk && rewardOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField label={e('platform')}>
            <Select
              value={platform}
              onChange={(next) => setPlatform(next as ClientPlatform)}
              options={platforms.map((value) => ({ value, label: e(`platform_${value}`) }))}
            />
          </FormField>
          <FormField label={e('adNetwork')}>
            <Select
              value={chosen}
              onChange={(next) => setNetwork(next as AdNetwork)}
              options={networks.map((value) => ({ value, label: e(`network_${value}`) }))}
            />
          </FormField>
          <FormField label={e('adFormat')}>
            <Select
              value={formatValue}
              onChange={(next) => setFormat(next as AdFormat)}
              options={AdFormatSchema.options.map((option: AdFormat) => ({
                value: option,
                label: e(`format_${option}`),
              }))}
            />
          </FormField>
          <FormField
            label={e('placementKey')}
            helper={e('placementKeyHelper')}
            error={checked && !keyOk ? e('placementKeyError') : undefined}
          >
            <Input value={key} onChange={setKey} maxLength={64} autoComplete="off" />
          </FormField>
          <FormField label={e('adUnitId')} error={checked && !unitOk ? e('required') : undefined}>
            <Input value={unit} onChange={setUnit} maxLength={200} autoComplete="off" />
          </FormField>
          <Checkbox
            checked={isTestUnit}
            onChange={setIsTestUnit}
            label={e('testUnit')}
            description={e('testUnitHelper')}
          />
          <FormField
            label={e('rewardAmount')}
            helper={e('rewardAmountHelper')}
            error={checked && !rewardOk ? e('numberBetween', { min: 1, max: 1000 }) : undefined}
          >
            <Input type="number" value={reward} onChange={setReward} />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

/** A placement is a kill switch of its own: one confirmation, and nothing to type in a hurry. */
function TogglePlacement({ placement, onClose }: { placement: AdminAdPlacement; onClose: () => void }) {
  const e = useEconomyText();
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateAdPlacement({
        params: { placementId: placement.id },
        body: { enabled: !placement.enabled },
      }),
    invalidate: keys.ads,
    done: (saved) => {
      onClose();
      return saved.enabled ? e('placementOn', { key: saved.key }) : e('placementOff', { key: saved.key });
    },
  });
  return (
    <>
      <ConfirmDialog
        open
        danger={placement.enabled}
        onClose={onClose}
        onConfirm={() => mutation.mutate(undefined)}
        loading={mutation.isPending}
        title={
          placement.enabled
            ? e('placementStopTitle', { key: placement.key })
            : e('placementStartTitle', { key: placement.key })
        }
        body={placement.enabled ? e('placementStopBody') : e('placementStartBody')}
        confirmLabel={placement.enabled ? e('stopNow') : e('turnOn')}
      >
        <Failure error={failure} />
      </ConfirmDialog>
      {dialog}
    </>
  );
}

const ruleId = (rule: Pick<AdminAdRule, 'format' | 'countryCode' | 'ruleType'>) =>
  `${rule.format}|${rule.countryCode ?? '*'}|${rule.ruleType}`;

/** Caps, rewards and regions per format. The default row applies wherever a country has none of its own. */
function Rules({ rules }: { rules: AdminAdRule[] }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const [editing, setEditing] = useState<AdminAdRule | 'new' | null>(null);
  const [removing, setRemoving] = useState<AdminAdRule | null>(null);
  const sorted = [...rules].sort((a, b) => ruleId(a).localeCompare(ruleId(b)));
  return (
    <Section
      id="ad-rules"
      title={e('adRulesTitle')}
      body={e('adRulesBody')}
      action={
        <Button
          variant="secondary"
          iconStart={Plus}
          label={e('addCountryRule')}
          onClick={() => setEditing('new')}
        />
      }
    >
      {sorted.length === 0 ? (
        <EmptyState compact title={e('adRulesEmptyTitle')} body={e('adRulesEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {sorted.map((rule) => (
            <li
              key={ruleId(rule)}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
              data-testid="app-ad-rule"
            >
              <div className="min-w-0 flex-[1_1_16rem]">
                <p className="text-body-md">{ruleLabel(e, rule.ruleType)}</p>
                <p className="text-caption text-fg-muted">
                  {e(`format_${rule.format}`)}, {rule.countryCode ?? e('everyCountryShort')}
                </p>
              </div>
              <p className="type-numeric-md tabular-nums">{format.number(rule.value)}</p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  iconStart={Pencil}
                  label={e('edit')}
                  ariaLabel={e('editNamed', {
                    name: `${ruleLabel(e, rule.ruleType)} ${rule.countryCode ?? ''}`,
                  })}
                  onClick={() => setEditing(rule)}
                />
                {rule.countryCode !== null && (
                  <Button
                    variant="ghost"
                    iconStart={Trash2}
                    label={e('remove')}
                    ariaLabel={e('removeNamed', {
                      name: `${ruleLabel(e, rule.ruleType)} ${rule.countryCode}`,
                    })}
                    onClick={() => setRemoving(rule)}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RuleDialog rule={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
      {removing && <RemoveRule rule={removing} onClose={() => setRemoving(null)} />}
    </Section>
  );
}

const ruleLabel = (e: EconomyText, type: AdRuleType): string => e(`rule_${type}`);

function RuleDialog({ rule, onClose }: { rule: AdminAdRule | undefined; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  // The server reads these rules only for rewarded ads, so a new rule is always of that format.
  const formatValue: AdFormat = rule?.format ?? WIRED_FORMAT;
  const [type, setType] = useState<AdRuleType>(rule?.ruleType ?? 'DEVICE_DAILY');
  const [country, setCountry] = useState(rule?.countryCode ?? '');
  const [value, setValue] = useState(rule ? String(rule.value) : '');
  const [checked, setChecked] = useState(false);
  const code = country.trim().toUpperCase();
  const countryOk = rule ? true : /^[A-Z]{2}$/.test(code);
  const valueN = Number(value);
  const valueOk = value.trim() !== '' && Number.isInteger(valueN) && valueN >= 0;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateAdRules({
        body: {
          set: [
            {
              format: formatValue,
              ruleType: type,
              countryCode: rule ? rule.countryCode : code,
              value: valueN,
            },
          ],
          remove: [],
        },
      }),
    invalidate: keys.ads,
    done: () => {
      onClose();
      return e('adRuleSaved');
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={rule ? ruleLabel(e, rule.ruleType) : e('addCountryRule')}
        description={
          rule
            ? `${e(`format_${rule.format}`)}, ${rule.countryCode ?? e('everyCountryShort')}`
            : e('addCountryRuleBody')
        }
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: t('common.save'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (countryOk && valueOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          {!rule && (
            <>
              <FormField label={e('adFormat')} helper={e('adRuleFormatFixed')}>
                <Input value={e(`format_${WIRED_FORMAT}`)} onChange={() => undefined} readOnly />
              </FormField>
              <FormField label={e('ruleType')}>
                <Select
                  value={type}
                  onChange={(next) => setType(next as AdRuleType)}
                  options={AdRuleTypeSchema.options
                    .filter((option: AdRuleType) => WIRED_RULES.includes(option))
                    .map((option: AdRuleType) => ({
                      value: option,
                      label: ruleLabel(e, option),
                    }))}
                />
              </FormField>
              <FormField label={e('country')} error={checked && !countryOk ? e('countryError') : undefined}>
                <Input value={country} onChange={setCountry} maxLength={2} autoComplete="off" />
              </FormField>
            </>
          )}
          <FormField
            label={e('value')}
            helper={e(`ruleHelp_${type}`)}
            error={checked && !valueOk ? e('numberNeeded') : undefined}
          >
            <Input type="number" value={value} onChange={setValue} />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function RemoveRule({ rule, onClose }: { rule: AdminAdRule; onClose: () => void }) {
  const e = useEconomyText();
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.updateAdRules({
        body: {
          set: [],
          remove: [{ format: rule.format, ruleType: rule.ruleType, countryCode: rule.countryCode! }],
        },
      }),
    invalidate: keys.ads,
    done: () => {
      onClose();
      return e('adRuleRemoved');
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
        title={e('removeNamed', { name: `${ruleLabel(e, rule.ruleType)} ${rule.countryCode}` })}
        body={e('removeRuleBody')}
        confirmLabel={e('remove')}
      >
        <Failure error={failure} />
      </ConfirmDialog>
      {dialog}
    </>
  );
}

function Consent({ consent }: { consent: AdminAdConfig['consent'] }) {
  const e = useEconomyText();
  return (
    <Section id="ad-consent" title={e('consentTitle')} body={e('consentBody')}>
      <ul className="flex flex-wrap gap-3">
        {consent.map(({ region, isReady }) => (
          <li key={region}>
            <Badge
              variant={isReady ? 'success' : 'warning'}
              label={e(isReady ? 'consentReady' : 'consentMissing', { region: e(`consentRegion_${region}`) })}
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}
