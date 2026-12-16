'use client';

import { Check, Minus } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, type ReactNode } from 'react';

interface ChoiceBase {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  /** For a control whose name is written elsewhere, such as a table row. */
  hideLabel?: boolean;
  testId?: string;
}

const ROW = 'flex min-h-11 items-start gap-3 py-2.5';

function Texts({
  id,
  label,
  description,
  hidden,
}: {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  hidden?: boolean;
}) {
  return (
    <span className={hidden ? 'sr-only' : 'grid min-w-0 flex-1 gap-0.5'}>
      <span id={`${id}-label`} className="text-body-md">
        {label}
      </span>
      {description && (
        <span id={`${id}-text`} className="text-body-sm text-fg-muted">
          {description}
        </span>
      )}
    </span>
  );
}

/** A setting that takes effect at once. For consent use Checkbox. */
export function Switch({ checked, onChange, label, description, disabled, hideLabel, testId }: ChoiceBase) {
  const id = useId();
  return (
    <label className={clsx(ROW, disabled ? 'opacity-50' : 'cursor-pointer')}>
      <Texts id={id} label={label} description={description} hidden={hideLabel} />
      <span className="relative inline-flex h-6 w-11 shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer absolute inset-0 size-full cursor-[inherit] appearance-none rounded-full border border-line-input bg-surface-raised transition-colors duration-(--vy-duration-base) checked:border-transparent checked:bg-accent"
          checked={checked}
          disabled={disabled}
          aria-labelledby={`${id}-label`}
          aria-describedby={description ? `${id}-text` : undefined}
          onChange={(event) => onChange(event.target.checked)}
          data-testid={testId}
        />
        <span className="pointer-events-none absolute start-1 top-1 size-4 rounded-full bg-fg transition-transform duration-(--vy-duration-base) ease-standard peer-checked:translate-x-[calc(var(--app-dir)*1.25rem)] peer-checked:bg-fg-on-accent" />
      </span>
    </label>
  );
}

export interface CheckboxProps extends ChoiceBase {
  /** Some but not all rows are selected. */
  indeterminate?: boolean;
  invalid?: boolean;
}

/** Several choices, or consent. A consent box is never ticked in advance (BR-410). */
export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled,
  hideLabel,
  indeterminate = false,
  invalid,
  testId,
}: CheckboxProps) {
  const id = useId();
  const on = checked || indeterminate;
  const Mark = indeterminate ? Minus : Check;
  return (
    <label
      className={clsx(
        hideLabel ? 'inline-flex align-middle' : ROW,
        disabled ? 'opacity-50' : 'cursor-pointer',
      )}
    >
      <span
        className={clsx('relative inline-grid size-5 shrink-0 place-items-center', !hideLabel && 'mt-0.5')}
      >
        <input
          type="checkbox"
          ref={(element) => {
            if (element) element.indeterminate = indeterminate;
          }}
          className={clsx(
            'size-5 cursor-[inherit] appearance-none rounded-badge border-[1.5px]',
            on ? 'border-transparent bg-accent' : invalid ? 'border-danger' : 'border-line-input',
          )}
          checked={checked}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-labelledby={`${id}-label`}
          aria-describedby={description ? `${id}-text` : undefined}
          onChange={(event) => onChange(event.target.checked)}
          data-testid={testId}
        />
        {on && (
          <Mark
            size={14}
            strokeWidth={3}
            className="pointer-events-none absolute text-fg-on-accent"
            aria-hidden
          />
        )}
      </span>
      <Texts id={id} label={label} description={description} hidden={hideLabel} />
    </label>
  );
}

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

/** One choice of a few. Arrow keys move inside the group, as with every native radio group. */
export function RadioGroup({
  label,
  options,
  value,
  onChange,
  hideLabel,
}: {
  label: string;
  options: readonly RadioOption[];
  value: string | null;
  onChange: (value: string) => void;
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <fieldset className="grid content-start">
      <legend className={hideLabel ? 'sr-only' : 'mb-1 text-title-sm text-(--vy-input-label)'}>
        {label}
      </legend>
      {options.map((option) => (
        <label key={option.value} className={clsx(ROW, option.disabled ? 'opacity-50' : 'cursor-pointer')}>
          <input
            type="radio"
            name={id}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            aria-labelledby={`${id}-${option.value}-label`}
            aria-describedby={option.description ? `${id}-${option.value}-text` : undefined}
            className="mt-0.5 size-5 shrink-0 cursor-[inherit] appearance-none rounded-full border-[1.5px] border-line-input checked:border-[6px] checked:border-accent"
          />
          <Texts id={`${id}-${option.value}`} label={option.label} description={option.description} />
        </label>
      ))}
    </fieldset>
  );
}
