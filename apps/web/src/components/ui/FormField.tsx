'use client';

import { CircleAlert } from 'lucide-react';
import { createContext, use, useId, useMemo, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';

interface FieldState {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldState | null>(null);

/** Attributes a control needs to be tied to the label, helper and error of its FormField. */
export function useField(): Partial<FieldState> {
  return use(FieldContext) ?? {};
}

export interface FormFieldProps {
  label: string;
  /** Says "Required" in words. `silent` says it to screen readers only: for a form where nothing can be left out. */
  required?: boolean | 'silent';
  helper?: ReactNode;
  /** Starts with the name of the field: "Email: enter an address like name@example.com." */
  error?: string;
  counter?: { current: number; max: number };
  /** One small button in the corner of the field, for example «Clear». */
  action?: ReactNode;
  children: ReactNode;
}

/** Label, helper, error and counter of one control. The control inside picks up its ids by itself. */
export function FormField({
  label,
  required = false,
  helper,
  error,
  counter,
  action,
  children,
}: FormFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const hasHelper = Boolean(helper);
  const state = useMemo<FieldState>(
    () => ({
      id,
      describedBy:
        [hasHelper && `${id}-helper`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
      invalid: Boolean(error),
      required: Boolean(required),
    }),
    [id, hasHelper, error, required],
  );
  return (
    <FieldContext value={state}>
      <div className="grid content-start gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} id={`${id}-label`} className="text-title-sm text-(--vy-input-label)">
            {label}
          </label>
          {required === true && (
            <span className="text-caption text-fg-subtle" aria-hidden>
              {t('common.required')}
            </span>
          )}
          {/* It takes no room of its own: the field must not move when the button comes. */}
          {action && <span className="-my-2 shrink-0">{action}</span>}
        </div>
        {children}
        {error && (
          <p id={`${id}-error`} className="flex items-start gap-1.5 text-body-sm text-(--vy-input-error)">
            <CircleAlert size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        {(helper || counter) && (
          <div className="flex justify-between gap-3 text-body-sm text-(--vy-input-helper)">
            <span id={`${id}-helper`}>{helper}</span>
            {counter && (
              <span className="shrink-0 tabular-nums">{t('common.characters', { ...counter })}</span>
            )}
          </div>
        )}
      </div>
    </FieldContext>
  );
}

/** Moves the focus to the first invalid control of a form. Call it after a failed submit. */
export function focusFirstError(form: HTMLFormElement | null): void {
  // After the errors have been rendered.
  requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
