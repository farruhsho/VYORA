'use client';

import type { AdminAdPlacement, AdminAdProvider } from '@platform/contracts';
import { BRAND } from '@platform/contracts/dist/brand';
import { API_PREFIX } from '@platform/contracts/dist/common';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { useI18n } from '@/i18n/provider';
import { copyText } from '@/lib/clipboard';
import { api, keys } from './api';
import {
  APP_ID_SAMPLE,
  UNIT_ID_SAMPLE,
  checkGoogleAdIds,
  type GoogleAdIds,
  type GoogleAds,
} from './GoogleAdsState';
import { Failure, useOwnerChange } from './parts';
import { useEconomyText } from './useEconomyText';

export type GoogleAdsStep = 1 | 2 | 3;
const STEPS = 3;
const ADMOB_CONSOLE = 'https://admob.google.com';

/** The key of the placement that opens an episode, and its name beside a test unit that keeps the plain one. */
const UNLOCK_KEY = 'episode_unlock';
const OWN_UNLOCK_KEY = 'episode_unlock_live';

/**
 * AdMob in three steps: the account (only the owner can open it), the two numbers, and what is still in the way. Saving
 * switches nothing on: the network and a new placement keep their state, and a test unit goes on as it is.
 */
export function GoogleAdsDialog({
  google,
  provider,
  placements,
  online,
  start,
  onClose,
}: {
  google: GoogleAds;
  provider: AdminAdProvider;
  placements: readonly AdminAdPlacement[];
  /** Whether Google can reach this server at all. */
  online: boolean;
  start: GoogleAdsStep;
  onClose: () => void;
}) {
  const e = useEconomyText();
  const { t } = useI18n();
  const client = useQueryClient();
  const formId = useId();
  const [step, setStep] = useState(start);
  const { unit } = google;
  const stored: TypedIds = { app: provider.config.appId ?? '', unit: unit?.adUnitId ?? '' };
  /** Kept here, so a look back at step 1 does not lose the numbers. */
  const [ids, setIds] = useState(stored);
  const isTyped = step !== 3 && (ids.app.trim() !== stored.app || ids.unit.trim() !== stored.unit);
  const { close, question } = useCloseQuestion(isTyped, onClose);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(start);
  // The words of the next step are read out; at the opening the dialog itself takes the focus.
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  const { mutation, dialog, failure } = useOwnerChange({
    run: async ({ appId, unitId }: GoogleAdIds) => {
      try {
        if (appId !== provider.config.appId) {
          await api.admin.updateAdProvider({
            params: { adProviderId: provider.id },
            // The server replaces the whole map, so the other public ids go with it.
            body: { config: { ...provider.config, appId } },
          });
        }
        await saveUnit(unitId, unit, placements);
      } catch (error) {
        // The first of the two may be saved already: the page shows what the server has.
        void client.invalidateQueries({ queryKey: keys.ads });
        throw error;
      }
    },
    invalidate: keys.ads,
    done: () => {
      setStep(3);
      return undefined;
    },
  });

  const cancel = { label: t('common.cancel'), onClick: close };
  return (
    <>
      <Dialog
        open
        onClose={close}
        dismissible={!mutation.isPending}
        title={e('googleAdsConnect')}
        testId="app-google-ads-dialog"
        {...(step === 1
          ? { secondaryAction: cancel, primaryAction: { label: t('common.next'), onClick: () => setStep(2) } }
          : step === 2
            ? {
                secondaryAction: {
                  label: t('common.back'),
                  disabled: mutation.isPending,
                  onClick: () => setStep(1),
                },
                primaryAction: {
                  label: e('googleAdsSave'),
                  type: 'submit' as const,
                  form: formId,
                  loading: mutation.isPending,
                },
              }
            : {
                secondaryAction: { label: e('googleAdsChange'), onClick: () => setStep(2) },
                primaryAction: { label: e('googleAdsDone'), onClick: onClose },
              })}
      >
        <p className="text-caption text-fg-muted" data-testid="app-google-ads-step">
          {e('googleAdsStep', { n: step, total: STEPS })}
        </p>
        {step === 1 && <AccountStep heading={heading} />}
        {step === 2 && (
          <IdsStep
            heading={heading}
            formId={formId}
            ids={ids}
            onChange={setIds}
            running={provider.status === 'ACTIVE' && unit?.enabled === true}
            busy={mutation.isPending}
            failure={<Failure error={failure} />}
            onSave={(ids) => mutation.mutate(ids)}
          />
        )}
        {step === 3 && <NextStep heading={heading} google={google} online={online} />}
      </Dialog>
      {dialog}
      {question}
    </>
  );
}

/** Our own unit takes the new number. The first one gets a row of its own, switched off, so nothing that runs changes. */
async function saveUnit(
  adUnitId: string,
  unit: AdminAdPlacement | undefined,
  placements: readonly AdminAdPlacement[],
): Promise<void> {
  if (unit) {
    if (unit.adUnitId === adUnitId) return;
    await api.admin.updateAdPlacement({ params: { placementId: unit.id }, body: { adUnitId } });
    return;
  }
  const admob = placements.filter(({ network, platform }) => network === 'ADMOB' && platform === 'ANDROID');
  // The same number, entered before and marked as a test: it is ours, and it starts switched off like a new one.
  const marked = admob.find(
    (row) => row.adUnitId === adUnitId && row.isTestUnit && row.format === 'REWARDED',
  );
  if (marked) {
    await api.admin.updateAdPlacement({
      params: { placementId: marked.id },
      body: { isTestUnit: false, enabled: false },
    });
    return;
  }
  await api.admin.createAdPlacement({
    body: {
      key: admob.some(({ key }) => key === UNLOCK_KEY) ? OWN_UNLOCK_KEY : UNLOCK_KEY,
      format: 'REWARDED',
      platform: 'ANDROID',
      network: 'ADMOB',
      adUnitId,
      isTestUnit: false,
      enabled: false,
      rewardAmount: null,
    },
  });
}

function StepHeading({ ref, children }: { ref: Ref<HTMLHeadingElement>; children: ReactNode }) {
  return (
    <h3 ref={ref} tabIndex={-1} className="mt-1 type-title-md outline-none">
      {children}
    </h3>
  );
}

function AccountStep({ heading }: { heading: Ref<HTMLHeadingElement> }) {
  const e = useEconomyText();
  return (
    <>
      <StepHeading ref={heading}>{e('googleAdsAccountTitle')}</StepHeading>
      <p className="mt-2 text-body-md text-fg-muted">{e('googleAdsAccountBody')}</p>
      <a
        href={ADMOB_CONSOLE}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-label-lg text-link underline-offset-4 hover:underline"
      >
        {e('googleAdsOpen')}
        <ExternalLink size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
        <span className="sr-only">{e('opensNewTab')}</span>
      </a>
      <ol className="mt-2 grid list-decimal gap-2 ps-5 text-body-md">
        <li>{e('googleAdsAccountCountry')}</li>
        <li>{e('googleAdsAccountAddress')}</li>
        <li>{e('googleAdsAccountApp', { name: BRAND.name })}</li>
        <li>{e('googleAdsAccountUnit')}</li>
      </ol>
      <p className="mt-4 text-body-sm text-fg-muted">{e('googleAdsAccountSecret')}</p>
    </>
  );
}

/** What stands in the two fields. */
interface TypedIds {
  app: string;
  unit: string;
}

function IdsStep({
  heading,
  formId,
  ids: { app, unit },
  onChange,
  running,
  busy,
  failure,
  onSave,
}: {
  heading: Ref<HTMLHeadingElement>;
  formId: string;
  ids: TypedIds;
  onChange: (ids: TypedIds) => void;
  /** The saved unit is switched on in a network that is on: a new number is used at once. */
  running: boolean;
  busy: boolean;
  failure: ReactNode;
  onSave: (ids: GoogleAdIds) => void;
}) {
  const e = useEconomyText();
  const form = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [checked, setChecked] = useState(false);
  const check = checkGoogleAdIds(app, unit);
  const errors = checked && check.kind === 'BAD' ? check : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    if (check.kind === 'OK') onSave({ appId: check.appId, unitId: check.unitId });
    else focusFirstError(form.current);
  };
  return (
    <form ref={form} id={formId} onSubmit={submit} noValidate>
      <StepHeading ref={heading}>{e('googleAdsIdsTitle')}</StepHeading>
      <p className="mt-2 text-body-md text-fg-muted">{e('googleAdsIdsBody')}</p>
      <div className="mt-4 grid gap-4">
        {failure}
        {running && <Banner variant="warning" live={false} body={e('googleAdsIdsLive')} />}
        <FormField
          label={e('googleAdsAppId')}
          helper={e('googleAdsAppIdHelp')}
          error={errors?.app && e(errors.app, { sample: APP_ID_SAMPLE })}
        >
          <Input
            ref={first}
            value={app}
            onChange={(next) => onChange({ app: next, unit })}
            placeholder={APP_ID_SAMPLE}
            maxLength={200}
            autoComplete="off"
          />
        </FormField>
        <FormField
          label={e('googleAdsUnitId')}
          helper={e('googleAdsUnitIdHelp')}
          error={errors?.unit && e(errors.unit, { sample: UNIT_ID_SAMPLE })}
        >
          <Input
            value={unit}
            onChange={(next) => onChange({ app, unit: next })}
            placeholder={UNIT_ID_SAMPLE}
            maxLength={200}
            autoComplete="off"
          />
        </FormField>
        {check.kind === 'SWAPPED' && (
          <Banner
            variant="warning"
            body={e('googleAdsSwapped')}
            action={{
              label: e('googleAdsSwap'),
              onClick: () => {
                onChange({ app: unit, unit: app });
                // The button goes away with its message.
                first.current?.focus();
              },
            }}
          />
        )}
      </div>
    </form>
  );
}

/**
 * Where Google reports a watched ad. The site passes `/api` on to the server, so its own address is the right one; null on
 * an address that Google cannot call.
 */
export const callbackAddress = ({
  protocol,
  origin,
}: Pick<Location, 'protocol' | 'origin'>): string | null =>
  protocol === 'https:' ? `${origin}${API_PREFIX}/ads/ssv/admob` : null;

function Callback() {
  const e = useEconomyText();
  const toast = useToast();
  const address = callbackAddress(window.location);
  if (address === null) return e('googleAdsCallbackElsewhere');
  const copy = async () => {
    try {
      await copyText(address);
      toast.show({ variant: 'success', message: e('googleAdsCallbackCopied') });
    } catch {
      toast.show({ variant: 'error', message: e('googleAdsCallbackCopyFailed') });
    }
  };
  return (
    <>
      {e('googleAdsNextCallback')}
      <span className="mt-2 flex flex-wrap items-center gap-2">
        <span
          className="type-mono-md min-w-0 break-all select-all"
          dir="ltr"
          data-testid="app-google-ads-callback"
        >
          {address}
        </span>
        <Button
          size="sm"
          variant="secondary"
          iconStart={Copy}
          label={e('googleAdsCallbackCopy')}
          onClick={() => void copy()}
        />
      </span>
    </>
  );
}

/** What is still in the way, never more than is true: the app holds the App ID itself, this page cannot put it there. */
function NextStep({
  heading,
  google: { state, reason, provider, unit },
  online,
}: {
  heading: Ref<HTMLHeadingElement>;
  google: GoogleAds;
  online: boolean;
}) {
  const e = useEconomyText();
  const isOn = provider?.status === 'ACTIVE' && provider.contentUnlockApproved && unit?.enabled === true;
  return (
    <>
      <StepHeading ref={heading}>
        {e(state === 'LIVE' ? 'googleAdsLiveTitle' : 'googleAdsSavedTitle')}
      </StepHeading>
      {state !== 'LIVE' && (
        <ol className="mt-3 grid list-decimal gap-2 ps-5 text-body-md">
          {state === 'STOPPED' && <li>{e(`googleAdsWhy_${reason}`)}</li>}
          <li>{online ? <Callback /> : e('googleAdsNextServer')}</li>
          <li>{e('googleAdsNextBuild')}</li>
          {!isOn && <li>{e('googleAdsNextSwitch')}</li>}
        </ol>
      )}
      <p className="mt-4 text-body-sm text-fg-muted">{e('googleAdsNextSite')}</p>
    </>
  );
}
