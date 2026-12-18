'use client';

import { clsx } from 'clsx';
import { useId, type ReactNode } from 'react';

export interface RadioCardOption {
  value: string;
  /** What the card shows. Its text is the name of the choice for a screen reader, so the price is part of it. */
  content: ReactNode;
  disabled?: boolean;
  testId?: string;
}

/**
 * One choice of a few, each a card: coin packs, plans (COMPONENTS CoinPackCard, PlanCard). A native radio group inside,
 * so the arrow keys move between the cards and the choice is one stop for the Tab key.
 */
export function RadioCards({
  legend,
  options,
  value,
  onChange,
  className,
  hideLegend,
}: {
  legend: string;
  options: readonly RadioCardOption[];
  value: string | null;
  onChange: (value: string) => void;
  /** Grid of the cards. */
  className?: string;
  hideLegend?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={hideLegend ? 'sr-only' : 'mb-3 type-title-md'}>{legend}</legend>
      <div className={clsx('grid gap-3', className)}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              data-testid={option.testId}
              data-selected={selected || undefined}
              className={clsx(
                'relative flex min-h-11 rounded-card border p-4 transition-[background-color,border-color,scale] duration-(--vy-duration-base) ease-enter',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                option.disabled
                  ? 'border-line-subtle bg-surface-1 opacity-60'
                  : selected
                    ? 'cursor-pointer border-accent bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-accent)]'
                    : 'cursor-pointer border-line bg-surface-1 hover:bg-surface-2 active:scale-[0.98] active:duration-(--vy-duration-instant)',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.content}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
