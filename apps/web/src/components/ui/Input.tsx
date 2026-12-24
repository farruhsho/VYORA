'use client';

import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { useState, type HTMLInputAutoCompleteAttribute, type ReactNode, type Ref } from 'react';
import { useI18n } from '@/i18n/provider';
import { useField } from './FormField';
import { IconButton } from './IconButton';
import { Spinner } from './Spinner';

export interface InputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  /** `code` is one field for a one-time code, so that pasting and autofill work. */
  type?: 'text' | 'email' | 'password' | 'number' | 'search' | 'code' | 'url';
  multiline?: boolean;
  /** A long text takes four lines and scrolls: always, or as soon as nobody writes in the field. */
  short?: 'always' | 'unfocused';
  placeholder?: string;
  /** Always set it for sign-in fields. Password managers and paste are never blocked. */
  autoComplete?: HTMLInputAutoCompleteAttribute;
  /** Keyboard of a phone, when the type alone does not choose it. */
  inputMode?: 'numeric' | 'decimal' | 'tel';
  /** What the Enter key of a phone keyboard says. */
  enterKeyHint?: 'next' | 'done' | 'go' | 'send' | 'search';
  maxLength?: number;
  prefix?: ReactNode;
  suffix?: ReactNode;
  icon?: LucideIcon;
  disabled?: boolean;
  readOnly?: boolean;
  loading?: boolean;
  /** Name for screen readers when there is no FormField around it. */
  ariaLabel?: string;
  ref?: Ref<HTMLInputElement>;
  testId?: string;
}

const CONTROL =
  'w-full min-w-0 bg-transparent text-(--vy-input-fg) outline-none placeholder:text-(--vy-input-placeholder) disabled:text-fg-disabled';

/** Frame shared by every control that looks like a field. */
export const fieldFrame = (invalid: boolean | undefined, disabled: boolean | undefined): string =>
  clsx(
    'flex w-full items-center gap-2 rounded-(--vy-input-radius) border px-(--vy-input-padding-x) text-body-md',
    'outline-offset-0 focus-within:outline-2',
    disabled ? 'bg-(--vy-input-bg-disabled)' : 'bg-(--vy-input-bg)',
    invalid
      ? 'border-(--vy-input-border-error) focus-within:outline-(--vy-input-border-error)'
      : 'border-(--vy-input-border) focus-within:outline-(--vy-input-border-focus) hover:border-(--vy-input-border-hover)',
  );

export function Input({
  value,
  onChange,
  onBlur,
  name,
  type = 'text',
  multiline,
  short,
  placeholder,
  autoComplete,
  inputMode,
  enterKeyHint,
  maxLength,
  prefix,
  suffix,
  icon: Icon,
  disabled,
  readOnly,
  loading,
  ariaLabel,
  ref,
  testId,
}: InputProps) {
  const { t } = useI18n();
  const field = useField();
  const [revealed, setRevealed] = useState(false);
  const shared = {
    id: field.id,
    name,
    value,
    placeholder,
    maxLength,
    disabled,
    readOnly,
    onBlur,
    'aria-invalid': field.invalid || undefined,
    'aria-describedby': field.describedBy,
    'aria-required': field.required || undefined,
    'aria-label': ariaLabel,
    'data-testid': testId,
    // People write their names and comments in any script. An empty field keeps the direction of the page, otherwise
    // `auto` puts the placeholder on the left in Arabic.
    dir: (type === 'text' || type === 'search') && value !== '' ? ('auto' as const) : undefined,
  };

  if (multiline) {
    return (
      <div className={clsx(fieldFrame(field.invalid, disabled), 'py-3')}>
        <textarea
          {...shared}
          rows={3}
          className={clsx(
            CONTROL,
            'field-sizing-content min-h-18 resize-none',
            short === 'always' ? 'max-h-28' : 'max-h-64',
            // It waits for the end of the press that took the focus away: what is pressed must not move from under the finger.
            short === 'unfocused' && 'transition-[max-height] delay-300 duration-0 not-focus:max-h-28',
          )}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    );
  }

  const isLatin = type === 'email' || type === 'password' || type === 'code' || type === 'url';
  return (
    <div className={clsx(fieldFrame(field.invalid, disabled), 'min-h-(--vy-input-height)')}>
      {Icon && <Icon size={20} strokeWidth={1.75} className="shrink-0 text-fg-subtle" aria-hidden />}
      {prefix && <span className="shrink-0 text-fg-subtle">{prefix}</span>}
      <input
        {...shared}
        ref={ref}
        type={type === 'code' || (type === 'password' && revealed) ? 'text' : type}
        dir={isLatin ? 'ltr' : shared.dir}
        inputMode={type === 'code' ? 'numeric' : type === 'number' ? 'decimal' : inputMode}
        enterKeyHint={enterKeyHint}
        autoComplete={type === 'code' ? 'one-time-code' : autoComplete}
        autoCapitalize={isLatin ? 'none' : undefined}
        spellCheck={isLatin ? false : undefined}
        className={clsx(
          CONTROL,
          'h-full py-2 [&::-webkit-search-cancel-button]:hidden',
          // An iPhone zooms the whole page into a field whose text is smaller than 16 px.
          type !== 'code' && 'max-md:text-[1rem]',
          isLatin && '[[dir=rtl]_&]:text-right',
          type === 'code' && 'type-numeric-md tracking-[0.3em]',
          type === 'number' && 'tabular-nums',
        )}
        onChange={(event) => onChange(event.target.value)}
      />
      {loading && <Spinner size={18} />}
      {suffix && <span className="shrink-0 text-fg-subtle">{suffix}</span>}
      {type === 'password' && (
        <span className="-me-3">
          <IconButton
            icon={revealed ? EyeOff : Eye}
            size="sm"
            label={t(revealed ? 'common.hidePassword' : 'common.showPassword')}
            onClick={() => setRevealed(!revealed)}
          />
        </span>
      )}
    </div>
  );
}
