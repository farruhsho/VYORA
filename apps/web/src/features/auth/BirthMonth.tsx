'use client';

import { useMemo } from 'react';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';

const FIRST_YEAR = 1920;

export interface Birth {
  month: string;
  year: string;
}

/** `YYYY-MM`, or undefined while one of the two is missing. */
export const birthMonthOf = ({ month, year }: Birth): string | undefined =>
  month && year ? `${year}-${month}` : undefined;

/**
 * Age gate (BR-1401). It asks in the same words whatever the answer is and never names a limit: a hint would only teach
 * children what to type.
 */
export function BirthMonth({
  value,
  onChange,
  showErrors,
}: {
  value: Birth;
  onChange: (value: Birth) => void;
  showErrors: boolean;
}) {
  const { t, locale } = useI18n();
  const months = useMemo(() => {
    const name = new Intl.DateTimeFormat(locale.code, { month: 'long', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, index) => ({
      value: String(index + 1).padStart(2, '0'),
      label: name.format(Date.UTC(2000, index, 15)),
    }));
  }, [locale]);
  const years = useMemo(() => {
    const last = new Date().getFullYear();
    return Array.from({ length: last - FIRST_YEAR + 1 }, (_, index) => {
      const year = String(last - index);
      return { value: year, label: year };
    });
  }, []);
  return (
    <div className="grid grid-cols-2 gap-3">
      <FormField
        label={t('auth.birthMonth')}
        error={showErrors && !value.month ? t('auth.birthMonthMissing') : undefined}
      >
        <Select
          options={months}
          value={value.month}
          searchable={false}
          placeholder={t('auth.choose')}
          onChange={(month) => onChange({ ...value, month })}
          testId="app-birth-month"
        />
      </FormField>
      <FormField
        label={t('auth.birthYear')}
        error={showErrors && !value.year ? t('auth.birthYearMissing') : undefined}
      >
        <Select
          options={years}
          value={value.year}
          placeholder={t('auth.choose')}
          onChange={(year) => onChange({ ...value, year })}
          testId="app-birth-year"
        />
      </FormField>
    </div>
  );
}
