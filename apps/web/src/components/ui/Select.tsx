'use client';

import { Check, ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/i18n/provider';
import { useField } from './FormField';
import { fieldFrame } from './Input';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  /** Language of the label, for an endonym. */
  lang?: string;
  disabled?: boolean;
}

export interface SelectProps {
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Default: more than 10 options. */
  searchable?: boolean;
  disabled?: boolean;
  /** Name for screen readers when there is no FormField around it. */
  ariaLabel?: string;
  /** 44 high, the smallest target (QUALITY_BAR 2), with smaller text: for filters of staff tables. */
  dense?: boolean;
  testId?: string;
}

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * A list to choose one value from (ARIA combobox with a listbox). The focus stays on the field; arrows move the active
 * option, letters jump to it or filter the list, Enter takes it, Escape closes.
 */
export function Select({
  options,
  value,
  onChange,
  placeholder,
  // A list that fits on a phone screen is not worth its keyboard, which would cover it.
  searchable = options.length > 25,
  disabled,
  ariaLabel,
  dense,
  testId,
}: SelectProps) {
  const { t } = useI18n();
  const field = useField();
  const ownId = useId();
  const id = field.id ?? ownId;
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const selected = options.find((option) => option.value === value);
  const shown = useMemo(() => {
    const needle = normalize(query.trim());
    return needle
      ? options.filter((option) => normalize(`${option.label} ${option.description ?? ''}`).includes(needle))
      : options;
  }, [options, query]);

  const show = () => {
    if (disabled || open) return;
    setQuery('');
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  };
  const choose = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    onChange(option.value);
    setQuery('');
    setOpen(false);
  };
  const move = (from: number, step: 1 | -1) => {
    for (let next = from; next >= 0 && next < shown.length; next += step) {
      if (!shown[next]?.disabled) return setActive(next);
    }
  };

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const typeAhead = (key: string) => {
    const now = Date.now();
    typed.current = { text: now - typed.current.at > 700 ? key : typed.current.text + key, at: now };
    const index = options.findIndex(
      (option) => !option.disabled && normalize(option.label).startsWith(normalize(typed.current.text)),
    );
    if (index < 0) return;
    if (open) setActive(index);
    else onChange(options[index]!.value);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { key } = event;
    const accepts = key === 'Enter' || (key === ' ' && !searchable);
    if (key === 'Tab') return setOpen(false);
    if (key === 'Escape') {
      if (!open) return;
      // Only the list closes, not the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      return setOpen(false);
    }
    if (!open && (accepts || key === 'ArrowDown' || key === 'ArrowUp')) {
      event.preventDefault();
      return show();
    }
    if (open) {
      const step: (() => void) | undefined = accepts
        ? () => choose(shown[active])
        : key === 'ArrowDown'
          ? () => move(active + 1, 1)
          : key === 'ArrowUp'
            ? () => move(active - 1, -1)
            : key === 'Home' && !searchable
              ? () => move(0, 1)
              : key === 'End' && !searchable
                ? () => move(shown.length - 1, -1)
                : undefined;
      if (step) {
        event.preventDefault();
        return step();
      }
    }
    if (!searchable && key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeAhead(key);
  };

  return (
    <div ref={root} className="relative">
      <div
        className={clsx(
          fieldFrame(field.invalid, disabled),
          dense ? 'min-h-11' : 'min-h-(--vy-input-height)',
          !disabled && 'cursor-pointer',
        )}
        onClick={() => {
          root.current?.querySelector('input')?.focus();
          if (open && !searchable) setOpen(false);
          else show();
        }}
      >
        <input
          id={id}
          role="combobox"
          type="text"
          autoComplete="off"
          readOnly={!searchable || !open}
          disabled={disabled}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
          aria-autocomplete={searchable ? 'list' : 'none'}
          aria-invalid={field.invalid || undefined}
          aria-describedby={field.describedBy}
          aria-required={field.required || undefined}
          aria-label={ariaLabel}
          lang={open ? undefined : selected?.lang}
          className={clsx(
            'w-full min-w-0 cursor-[inherit] truncate bg-transparent py-1.5 outline-none placeholder:text-(--vy-input-placeholder)',
            dense && 'text-body-sm',
          )}
          placeholder={open && searchable ? (selected?.label ?? t('common.typeToSearch')) : placeholder}
          value={open && searchable ? query : (selected?.label ?? '')}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          data-testid={testId}
        />
        <ChevronDown size={20} strokeWidth={1.75} className="shrink-0 text-fg-subtle" aria-hidden />
      </div>
      <ul
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : `${id}-label`}
        hidden={!open}
        className="absolute inset-x-0 top-full z-(--vy-z-dropdown) mt-1 max-h-72 overflow-y-auto rounded-control border border-line bg-surface-2 py-1 shadow-e3"
      >
        {open &&
          shown.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-${index}`}
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className={clsx(
                'flex min-h-11 items-center gap-3 px-4 py-2 text-body-sm',
                index === active && 'bg-hover',
                option.disabled && 'cursor-default opacity-40',
              )}
              onPointerMove={() => !option.disabled && setActive(index)}
              // The field keeps the focus.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              <span className="min-w-0 flex-1">
                <span lang={option.lang}>{option.label}</span>
                {option.description && (
                  <span className="block text-caption text-fg-subtle">{option.description}</span>
                )}
              </span>
              {option.value === value && (
                <Check size={18} strokeWidth={2} className="shrink-0 text-accent-fg" aria-hidden />
              )}
            </li>
          ))}
        {open && shown.length === 0 && (
          <li className="px-4 py-3 text-body-sm text-fg-muted" role="presentation">
            {t('common.noResults')}
          </li>
        )}
      </ul>
    </div>
  );
}
