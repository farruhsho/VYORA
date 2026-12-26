'use client';

import { ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import { useMemo } from 'react';
import { FormField, useField } from '@/components/ui/FormField';
import { fieldFrame, Input } from '@/components/ui/Input';
import { useI18n } from '@/i18n/provider';

const FIRST_YEAR = 1900;

export interface Birth {
  month: string;
  year: string;
}

const isYear = (year: string): boolean =>
  /^\d{4}$/.test(year) && Number(year) >= FIRST_YEAR && Number(year) <= new Date().getFullYear();

/** `YYYY-MM`, or undefined while one of the two is missing. */
export const birthMonthOf = ({ month, year }: Birth): string | undefined =>
  month && isYear(year) ? `${year}-${month}` : undefined;

/**
 * Age gate (BR-1401). It asks in the same words whatever the answer is and never names a limit or an example: a hint
 * would only teach children what to type. The month is the list of the phone itself and the year is typed on its digits:
 * both are quicker than a list of a hundred years, and a browser can fill them in.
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
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-3">
      <FormField
        label={t('auth.birthMonth')}
        error={showErrors && !value.month ? t('auth.birthMonthMissing') : undefined}
        required="silent"
      >
        <MonthList value={value.month} onChange={(month) => onChange({ ...value, month })} />
      </FormField>
      <FormField
        label={t('auth.birthYear')}
        error={showErrors && !isYear(value.year) ? t('auth.birthYearMissing') : undefined}
        required="silent"
      >
        <Input
          name="bday-year"
          autoComplete="bday-year"
          inputMode="numeric"
          enterKeyHint="done"
          maxLength={4}
          placeholder={t('auth.birthYearHint')}
          value={value.year}
          onChange={(year) => onChange({ ...value, year: year.replace(/\D/g, '') })}
          testId="app-birth-year"
        />
      </FormField>
    </div>
  );
}

function MonthList({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  const { t, locale } = useI18n();
  const field = useField();
  const months = useMemo(() => {
    const name = new Intl.DateTimeFormat(locale.code, { month: 'long', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, index) => ({
      value: String(index + 1).padStart(2, '0'),
      label: name.format(Date.UTC(2000, index, 15)),
    }));
  }, [locale]);
  return (
    <div className={clsx(fieldFrame(field.invalid, false), 'relative min-h-(--vy-input-height) px-0!')}>
      <select
        id={field.id}
        name="bday-month"
        autoComplete="bday-month"
        value={value}
        aria-invalid={field.invalid || undefined}
        aria-describedby={field.describedBy}
        aria-required={field.required || undefined}
        onChange={(event) => onChange(event.target.value)}
        data-testid="app-birth-month"
        className={clsx(
          'w-full min-w-0 cursor-pointer self-stretch appearance-none truncate rounded-(--vy-input-radius) bg-(--vy-input-bg) ps-(--vy-input-padding-x) pe-10 outline-none max-md:text-[1rem]',
          value ? 'text-(--vy-input-fg)' : 'text-(--vy-input-placeholder)',
        )}
      >
        <option value="" disabled hidden>
          {t('auth.choose')}
        </option>
        {months.map((month) => (
          <option key={month.value} value={month.value} className="text-fg">
            {month.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={20}
        strokeWidth={1.75}
        className="pointer-events-none absolute end-3 text-fg-subtle"
        aria-hidden
      />
    </div>
  );
}
