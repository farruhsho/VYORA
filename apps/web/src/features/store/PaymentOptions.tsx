'use client';

import type { PaymentMethodKind, ProductPaymentOption } from '@platform/contracts';
import { Badge } from '@/components/ui/Badge';
import { RadioGroup } from '@/components/ui/Choice';
import { useI18n } from '@/i18n/provider';
import type { Translator } from '@/i18n/translator';

export const methodNames = (t: Translator, methods: readonly PaymentMethodKind[]): string =>
  methods.map((method) => t(`access.method${method}`)).join(', ');

/** The ways to pay that the server offers for this country, best first (BR-417). One way needs no choice. */
export function PaymentOptions({
  options,
  value,
  onChange,
}: {
  options: readonly ProductPaymentOption[];
  value: string | null;
  onChange: (key: string) => void;
}) {
  const { t } = useI18n();
  if (options.length === 1) {
    const [only] = options;
    return (
      <p className="flex flex-wrap items-center gap-2 text-body-md">
        <span>{t('access.payWith', { provider: only!.name })}</span>
        {only!.methods.length > 0 && <span className="text-fg-muted">{methodNames(t, only!.methods)}</span>}
        {only!.isTestMode && <Badge variant="warning" label={t('access.testMode')} />}
      </p>
    );
  }
  return (
    <RadioGroup
      label={t('access.payWithLabel')}
      value={value}
      onChange={onChange}
      options={options.map((option) => ({
        value: option.key,
        label: (
          <span className="flex flex-wrap items-center gap-2">
            {option.name}
            {option.isTestMode && <Badge variant="warning" label={t('access.testMode')} />}
          </span>
        ),
        description: option.methods.length > 0 ? methodNames(t, option.methods) : undefined,
      }))}
    />
  );
}
