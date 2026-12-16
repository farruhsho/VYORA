'use client';

import { Check } from 'lucide-react';
import { clsx } from 'clsx';
import { Badge, type BadgeVariant } from './Badge';
import { Spinner } from './Spinner';

export interface LanguageOption {
  /** Locale code, track id, or a word such as `off`. */
  value: string;
  /** The name of the language in itself. Never a flag (BRAND 2). */
  label: string;
  lang?: string;
  /** Second line, for example the name in the interface language. */
  hint?: string;
  badges?: { label: string; variant: BadgeVariant }[];
}

export interface LanguagePickerProps {
  label: string;
  options: readonly LanguageOption[];
  value: string;
  onChange: (value: string) => void;
  /** Option that is being switched to. */
  pending?: string;
  hideLabel?: boolean;
}

/** One list for the interface language, the audio track and the subtitles. Native radios bring the keyboard along. */
export function LanguagePicker({ label, options, value, onChange, pending, hideLabel }: LanguagePickerProps) {
  return (
    <fieldset>
      <legend className={hideLabel ? 'sr-only' : 'pb-2 text-title-sm text-fg-muted'}>{label}</legend>
      <div className="-mx-3 grid">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={clsx(
                'relative flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-3 py-2 hover:bg-hover',
                'has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-focus',
                selected ? 'text-fg' : 'text-fg-muted',
              )}
            >
              <input
                type="radio"
                name={label}
                className="sr-only"
                checked={selected}
                onChange={() => onChange(option.value)}
              />
              <span className="min-w-0 flex-1">
                <span lang={option.lang} className="text-body-md">
                  {option.label}
                </span>
                {option.hint && <span className="ms-2 text-body-sm text-fg-subtle">{option.hint}</span>}
              </span>
              {option.badges?.map((badge) => (
                <Badge key={badge.label} {...badge} />
              ))}
              <span className="grid size-5 shrink-0 place-items-center text-accent-fg">
                {pending === option.value ? (
                  <Spinner size={18} />
                ) : (
                  selected && <Check size={20} strokeWidth={2} aria-hidden />
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
