'use client';

import type {
  AdminPlan,
  AdminPlanBenefits,
  AdminUpdatePlanRequest,
  PlanAdExperience,
  PlanContentAccess,
  PlanPeriod,
  PlanTier,
} from '@platform/contracts';
import {
  PlanAdExperienceSchema,
  PlanContentAccessSchema,
  PlanPeriodSchema,
  PlanTierSchema,
} from '@platform/contracts/dist/generated/enums';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox, Switch } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import { Failure, Section, useOwnerChange } from './parts';
import { OffSaleBanner, openWebPrices, ProductSale } from './products';
import type { EconomyText } from './text';
import { Subscribers } from '@/features/finance/Subscribers';
import { useEconomyText } from './useEconomyText';

/** The code of English in the list of languages: a bare «en» is not in it, and the API refuses it. */
const ENGLISH = 'en-US';
/** Languages whose plan names the owner types here; the others follow in the translation work. */
const LANGUAGES = [ENGLISH, 'ru'] as const;
const QUALITIES = [360, 540, 720, 1080] as const;

/** A21, the plans: Free, Basic, Standard, Premium and the owner's own. Subscribers keep what they paid for. */
export function PlansScreen() {
  const e = useEconomyText();
  const { locale } = useI18n();
  const { can } = useSession();
  const canEdit = can('economy.price.edit');
  const [editing, setEditing] = useState<AdminPlan | 'new' | null>(null);
  const query = useQuery({
    queryKey: keys.plans,
    queryFn: ({ signal }) => api.admin.listPlans(undefined, { signal }),
  });
  const plans = query.data?.items;
  const language = locale.code.slice(0, 2);
  const planLabel = (id: string) => {
    const plan = plans?.find((item) => item.id === id);
    return plan ? planName(plan, language, e) : undefined;
  };
  return (
    <>
      <PageHeader title={e('plansTitle')} body={e('plansBody')} />
      <Section
        id="plans"
        title={e('plansListTitle')}
        action={
          canEdit &&
          plans && (
            <Button
              variant="secondary"
              iconStart={Plus}
              label={e('newPlan')}
              onClick={() => setEditing('new')}
            />
          )
        }
      >
        {query.isError && !plans ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : !plans ? (
          <LoadingRegion className="grid gap-2">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        ) : plans.length === 0 ? (
          <EmptyState compact variant="first-use" title={e('plansEmptyTitle')} body={e('plansEmptyBody')} />
        ) : (
          <>
            <PlansOffSale plans={plans} />
            <ul className="divide-y divide-line-subtle border-y border-line-subtle">
              {plans.map((plan) => (
                <PlanRow
                  key={plan.id}
                  plan={plan}
                  canEdit={canEdit}
                  onEdit={canEdit ? () => setEditing(plan) : undefined}
                />
              ))}
            </ul>
          </>
        )}
      </Section>
      <Subscribers planLabel={planLabel} />
      {editing && (
        <PlanDialog plan={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

/** The typed name of the plan; without one, its tier and period in words ("Premium · Year"), never the raw code. */
function planName(plan: AdminPlan, language: string, e: EconomyText): string {
  const typed =
    plan.translations.find((item) => item.languageCode.split('-')[0] === language)?.name ??
    plan.translations.find((item) => item.languageCode === ENGLISH)?.name;
  if (typed) return typed;
  if (plan.period === 'NONE') return e(`tier_${plan.tier}`);
  const period =
    plan.period === 'CUSTOM' ? e('periodDays', { n: plan.periodDays ?? 0 }) : e(`period_${plan.period}`);
  return `${e(`tier_${plan.tier}`)} · ${period}`;
}

function benefitsLine(e: EconomyText, benefits: AdminPlanBenefits): string {
  return [
    e(`access_${benefits.contentAccess}`),
    e(`ads_${benefits.adExperience}`),
    e('quality', { n: benefits.maxQualityHeight }),
    e('streamsDevices', { streams: benefits.maxStreams, devices: benefits.maxDevices }),
    benefits.downloadsAllowed && e('downloads'),
    benefits.earlyAccess && e('earlyAccess'),
    benefits.monthlyBonusCoins > 0 && e('monthlyCoins', { n: benefits.monthlyBonusCoins }),
  ]
    .filter(Boolean)
    .join(', ');
}

function PlanRow({
  plan,
  canEdit,
  onEdit,
}: {
  plan: AdminPlan;
  canEdit: boolean;
  onEdit: (() => void) | undefined;
}) {
  const e = useEconomyText();
  const { locale, format } = useI18n();
  const [adding, setAdding] = useState(false);
  const name = planName(plan, locale.code.slice(0, 2), e);
  const [now] = useState(Date.now);
  const prices = plan.products.flatMap((product) => openWebPrices(product, now));
  const paid = plan.tier !== 'FREE';
  const hasProduct = plan.products.some((product) => product.type === 'SUBSCRIPTION');
  return (
    <li className="grid gap-4 py-4" data-testid="app-plan-row" data-code={plan.code}>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div className="min-w-0 flex-[1_1_18rem]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="type-title-sm" title={plan.code}>
              {name}
            </p>
            <Badge variant={plan.tier === 'FREE' ? 'free' : 'premium'} label={e(`tier_${plan.tier}`)} />
            <Badge
              variant={plan.isActive ? 'success' : 'neutral'}
              label={plan.isActive ? e('active') : e('inactive')}
            />
          </div>
          <p className="mt-1 text-body-sm text-fg-muted">{benefitsLine(e, plan.benefits)}</p>
        </div>
        <div className="min-w-0 flex-[1_1_14rem] text-body-sm">
          <p>
            {plan.period === 'CUSTOM'
              ? e('periodDays', { n: plan.periodDays ?? 0 })
              : e(`period_${plan.period}`)}
            {plan.isAutoRenewing && plan.period !== 'NONE' ? `, ${e('autoRenews')}` : ''}
          </p>
          {paid && (
            <p className="text-fg-muted">
              {prices.length > 0
                ? prices.map((price) => format.money(price.price)).join(', ')
                : e('noWebPrice')}
            </p>
          )}
          <p className="text-fg-muted tabular-nums">{e('subscribers', { n: plan.activeSubscribers })}</p>
        </div>
        {onEdit && (
          <Button
            variant="secondary"
            iconStart={Pencil}
            label={e('edit')}
            ariaLabel={e('editNamed', { name })}
            onClick={onEdit}
          />
        )}
      </div>
      {paid && (
        <div className="grid gap-3 ps-4 border-s-2 border-line-subtle" data-testid="app-plan-sale">
          <p className="text-label-lg">{e('planSaleTitle')}</p>
          {!plan.isActive && (
            <p className="text-body-sm text-fg-muted" data-testid="app-plan-readiness">
              {sellable(plan) ? e('planReady') : e('planNeedsProduct')}
            </p>
          )}
          {plan.products.map((product) => (
            <ProductSale
              key={product.id}
              product={product}
              name={e('planProductName', { name, sku: product.sku })}
              canEdit={canEdit}
              heading={
                <div className="flex flex-wrap items-center gap-2">
                  <p className="type-mono-md text-body-md">{product.sku}</p>
                  <Badge
                    variant={product.isActive ? 'success' : 'neutral'}
                    label={product.isActive ? e('active') : e('inactive')}
                  />
                </div>
              }
            />
          ))}
          {!hasProduct &&
            (canEdit ? (
              <div>
                <Button
                  variant="secondary"
                  iconStart={Plus}
                  label={e('addPlanProduct')}
                  ariaLabel={e('addPlanProductNamed', { name })}
                  onClick={() => setAdding(true)}
                />
              </div>
            ) : (
              <p className="text-body-sm text-fg-muted">{e('noPlanProduct')}</p>
            ))}
          {adding && <NewPlanProduct plan={plan} name={name} onClose={() => setAdding(false)} />}
        </div>
      )}
    </li>
  );
}

/** A paid plan goes on sale with an active subscription product, which itself needs a web price (BR-413). */
/**
 * One line above the plans: how many paid plans are not on sale. It counts plans, the rows below, not their store
 * products. A plan without a product of its own cannot be sold, so it counts too.
 */
function PlansOffSale({ plans }: { plans: readonly AdminPlan[] }) {
  const [now] = useState(Date.now);
  const paid = plans.filter((plan) => plan.tier !== 'FREE');
  const off = paid.filter((plan) => !plan.isActive || !sellable(plan));
  const noProduct = off.filter((plan) => !plan.products.some((product) => product.type === 'SUBSCRIPTION'));
  const noPrice = off.filter(
    (plan) =>
      !noProduct.includes(plan) && plan.products.every((product) => openWebPrices(product, now).length === 0),
  );
  return (
    <OffSaleBanner
      off={off.length}
      total={paid.length}
      noPrice={noPrice.length}
      noProduct={noProduct.length}
    />
  );
}

const sellable = (plan: AdminPlan) =>
  plan.products.some((product) => product.type === 'SUBSCRIPTION' && product.isActive);

/** The product that sells a plan. It starts off sale; its price and its switch are on the plan row. */
function NewPlanProduct({ plan, name, onClose }: { plan: AdminPlan; name: string; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const [sku, setSku] = useState(plan.code);
  const [checked, setChecked] = useState(false);
  const skuOk = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(sku) && sku.length <= 64;
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      api.admin.createProduct({
        body: {
          type: 'SUBSCRIPTION',
          sku,
          planId: plan.id,
          sortOrder: Math.min(100 + plan.sortOrder, 10_000),
          countryCodes: [],
        },
      }),
    invalidate: keys.plans,
    also: keys.products,
    done: (product) => {
      onClose();
      return e('planProductCreated', { sku: product.sku });
    },
  });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e('addPlanProductTitle', { name })}
        description={e('addPlanProductBody')}
        testId="app-new-plan-product"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: e('addPlanProduct'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (skuOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-4">
          <Failure error={failure} />
          <FormField
            label={e('sku')}
            helper={e('planSkuHelper')}
            error={checked && !skuOk ? e('skuError') : undefined}
          >
            <Input value={sku} onChange={setSku} autoComplete="off" maxLength={64} />
          </FormField>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

const FREE_BENEFITS: AdminPlanBenefits = {
  contentAccess: 'FREE_ONLY',
  adExperience: 'FULL_ADS',
  earlyAccess: false,
  maxQualityHeight: 720,
  maxStreams: 1,
  maxDevices: 5,
  downloadsAllowed: false,
  monthlyBonusCoins: 0,
};

const NUMBERS = {
  graceDays: [0, 30],
  sortOrder: [0, 10_000],
  maxStreams: [1, 10],
  maxDevices: [1, 50],
  monthlyBonusCoins: [0, 100_000],
  periodDays: [1, 365],
} as const;
type NumberField = keyof typeof NUMBERS;

const valid = (field: NumberField, text: string): boolean => {
  const value = Number(text);
  const [min, max] = NUMBERS[field];
  return text.trim() !== '' && Number.isInteger(value) && value >= min && value <= max;
};

function PlanDialog({ plan, onClose }: { plan: AdminPlan | undefined; onClose: () => void }) {
  const e = useEconomyText();
  const { t } = useI18n();
  const start = plan?.benefits ?? FREE_BENEFITS;
  const [code, setCode] = useState('');
  const [tier, setTier] = useState<Exclude<PlanTier, 'FREE'>>('BASIC');
  const [period, setPeriod] = useState<Exclude<PlanPeriod, 'NONE'>>('MONTHLY');
  const [autoRenew, setAutoRenew] = useState(true);
  const [isActive, setIsActive] = useState(plan?.isActive ?? false);
  const [benefits, setBenefits] = useState<AdminPlanBenefits>(
    start.contentAccess === 'SELECTED' ? { ...start, contentAccess: 'STANDARD' } : start,
  );
  const [numbers, setNumbers] = useState<Record<NumberField, string>>({
    graceDays: String(plan?.graceDays ?? 3),
    sortOrder: String(plan?.sortOrder ?? 0),
    maxStreams: String(start.maxStreams),
    maxDevices: String(start.maxDevices),
    monthlyBonusCoins: String(start.monthlyBonusCoins),
    periodDays: String(plan?.periodDays ?? 30),
  });
  const [names, setNames] = useState<Record<string, { name: string; description: string }>>(() =>
    Object.fromEntries(
      LANGUAGES.map((language) => {
        const own = plan?.translations.find((item) => item.languageCode === language);
        return [language, { name: own?.name ?? '', description: own?.description ?? '' }];
      }),
    ),
  );
  const [checked, setChecked] = useState(false);
  const fields: NumberField[] = ['graceDays', 'sortOrder', 'maxStreams', 'maxDevices', 'monthlyBonusCoins'];
  if (!plan && period === 'CUSTOM') fields.push('periodDays');
  const numbersOk = fields.every((field) => valid(field, numbers[field]));
  const codeOk = plan !== undefined || /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(code);
  const translations = [
    ...LANGUAGES.filter((language) => names[language]!.name.trim() !== '').map((language) => ({
      languageCode: language,
      name: names[language]!.name.trim(),
      description: names[language]!.description.trim() || null,
      extraBenefits: plan?.translations.find((item) => item.languageCode === language)?.extraBenefits ?? [],
    })),
    // Languages that are not typed here are kept as they are.
    ...(plan?.translations.filter((item) => !(LANGUAGES as readonly string[]).includes(item.languageCode)) ??
      []),
  ];
  const namesOk = names[ENGLISH]!.name.trim() !== '';
  // The API refuses a paid plan on sale without a product on sale; say so before it does.
  const activeOk = !plan || !isActive || plan.isActive || plan.tier === 'FREE' || sellable(plan);
  const edit: Required<Omit<AdminUpdatePlanRequest, 'note'>> = {
    trialDays: 0,
    graceDays: Number(numbers.graceDays),
    benefits: {
      ...benefits,
      contentAccess: benefits.contentAccess as Exclude<PlanContentAccess, 'SELECTED'>,
      maxStreams: Number(numbers.maxStreams),
      maxDevices: Number(numbers.maxDevices),
      monthlyBonusCoins: Number(numbers.monthlyBonusCoins),
    },
    isActive,
    sortOrder: Number(numbers.sortOrder),
    translations,
  };
  const { mutation, dialog, failure } = useOwnerChange({
    run: () =>
      plan
        ? api.admin.updatePlan({ params: { planId: plan.id }, body: edit })
        : api.admin.createPlan({
            body: {
              code,
              tier,
              period,
              periodDays: period === 'CUSTOM' ? Number(numbers.periodDays) : null,
              isAutoRenewing: autoRenew,
              ...edit,
            },
          }),
    invalidate: keys.plans,
    done: (saved) => {
      onClose();
      return e('planSaved', { code: saved.code });
    },
  });
  const numberField = (field: NumberField, label: string) => (
    <FormField
      label={label}
      error={
        checked && !valid(field, numbers[field])
          ? e('numberBetween', { min: NUMBERS[field][0], max: NUMBERS[field][1] })
          : undefined
      }
    >
      <Input
        type="number"
        value={numbers[field]}
        onChange={(value) => setNumbers((current) => ({ ...current, [field]: value }))}
      />
    </FormField>
  );
  const benefit = <K extends keyof AdminPlanBenefits>(field: K, value: AdminPlanBenefits[K]) =>
    setBenefits((current) => ({ ...current, [field]: value }));

  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={plan ? e('editPlanTitle', { code: plan.code }) : e('newPlan')}
        description={plan ? e('editPlanBody', { n: plan.activeSubscribers }) : e('newPlanBody')}
        testId="app-plan-dialog"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
        primaryAction={{
          label: e('savePlan'),
          loading: mutation.isPending,
          onClick: () => {
            setChecked(true);
            if (numbersOk && codeOk && namesOk && activeOk) mutation.mutate(undefined);
          },
        }}
      >
        <div className="grid gap-5">
          <Failure error={failure} explain={{ PRODUCT_NOT_AVAILABLE: e('planNeedsProduct') }} />
          {!plan && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label={e('planCode')}
                helper={e('planCodeHelper')}
                error={checked && !codeOk ? e('planCodeError') : undefined}
              >
                <Input value={code} onChange={setCode} maxLength={64} autoComplete="off" />
              </FormField>
              <FormField label={e('tier')}>
                <Select
                  value={tier}
                  onChange={(value) => setTier(value as Exclude<PlanTier, 'FREE'>)}
                  options={PlanTierSchema.options
                    .filter((value: PlanTier) => value !== 'FREE')
                    .map((value: PlanTier) => ({ value, label: e(`tier_${value}`) }))}
                />
              </FormField>
              <FormField label={e('period')}>
                <Select
                  value={period}
                  onChange={(value) => setPeriod(value as Exclude<PlanPeriod, 'NONE'>)}
                  options={PlanPeriodSchema.options
                    .filter((value: PlanPeriod) => value !== 'NONE')
                    .map((value: PlanPeriod) => ({ value, label: e(`period_${value}`) }))}
                />
              </FormField>
              {period === 'CUSTOM' && numberField('periodDays', e('periodDaysLabel'))}
              <div className="sm:col-span-2">
                <Checkbox checked={autoRenew} onChange={setAutoRenew} label={e('autoRenews')} />
              </div>
            </div>
          )}
          {plan ? (
            <div className="grid gap-2">
              <Switch
                checked={isActive}
                onChange={setIsActive}
                label={e('planActive')}
                description={e('planActiveHelper')}
              />
              {!activeOk && <Banner variant="warning" live={false} body={e('planNeedsProduct')} />}
            </div>
          ) : (
            <p className="text-body-sm text-fg-muted">{e('newPlanOffSale')}</p>
          )}
          {LANGUAGES.map((language) => (
            <fieldset key={language} className="grid gap-3">
              <legend className="mb-2 text-label-lg">
                {e(language === ENGLISH ? 'language_en' : 'language_ru')}
              </legend>
              <FormField
                label={e('planName')}
                required={language === ENGLISH}
                error={checked && language === ENGLISH && !namesOk ? e('planNameError') : undefined}
              >
                <Input
                  value={names[language]!.name}
                  maxLength={80}
                  onChange={(name) =>
                    setNames((current) => ({ ...current, [language]: { ...current[language]!, name } }))
                  }
                />
              </FormField>
              <FormField label={e('planDescription')}>
                <Input
                  multiline
                  value={names[language]!.description}
                  maxLength={500}
                  onChange={(description) =>
                    setNames((current) => ({
                      ...current,
                      [language]: { ...current[language]!, description },
                    }))
                  }
                />
              </FormField>
            </fieldset>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={e('contentAccess')}>
              <Select
                value={benefits.contentAccess}
                onChange={(value) => benefit('contentAccess', value as PlanContentAccess)}
                options={PlanContentAccessSchema.options
                  .filter((value: PlanContentAccess) => value !== 'SELECTED')
                  .map((value: PlanContentAccess) => ({ value, label: e(`access_${value}`) }))}
              />
            </FormField>
            <FormField label={e('adExperience')}>
              <Select
                value={benefits.adExperience}
                onChange={(value) => benefit('adExperience', value as PlanAdExperience)}
                options={PlanAdExperienceSchema.options.map((value: PlanAdExperience) => ({
                  value,
                  label: e(`ads_${value}`),
                }))}
              />
            </FormField>
            <FormField label={e('maxQuality')}>
              <Select
                value={String(benefits.maxQualityHeight)}
                onChange={(value) =>
                  benefit('maxQualityHeight', Number(value) as AdminPlanBenefits['maxQualityHeight'])
                }
                options={QUALITIES.map((value) => ({
                  value: String(value),
                  label: e('quality', { n: value }),
                }))}
              />
            </FormField>
            {numberField('maxStreams', e('maxStreams'))}
            {numberField('maxDevices', e('maxDevices'))}
            {numberField('monthlyBonusCoins', e('monthlyBonusCoins'))}
            {numberField('graceDays', e('graceDays'))}
            {numberField('sortOrder', e('sortOrder'))}
          </div>
          <div className="grid gap-2">
            <Checkbox
              checked={benefits.downloadsAllowed}
              onChange={(value) => benefit('downloadsAllowed', value)}
              label={e('downloads')}
            />
            <Checkbox
              checked={benefits.earlyAccess}
              onChange={(value) => benefit('earlyAccess', value)}
              label={e('earlyAccess')}
            />
          </div>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}
