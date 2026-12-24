'use client';

import { clsx } from 'clsx';
import { useId } from 'react';

export interface ChoiceChip {
  value: string;
  label: string;
  testId?: string;
}

/**
 * One choice of a few as small chips: length, quality. Native radio buttons inside, so the arrow keys move between them and
 * the whole row is one stop for the Tab key. The chips are narrow, because the three qualities have to stand in one row of
 * the shot panel (344 px beside its scroll bar) and of a phone of 360 px.
 */
export function ChoiceChips({
  legend,
  options,
  value,
  onChange,
  inOneRow = false,
}: {
  legend: string;
  options: readonly ChoiceChip[];
  value: string;
  onChange: (value: string) => void;
  /** Short numbers: they share one row, also on the narrowest phone. */
  inOneRow?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 type-title-sm">{legend}</legend>
      <div className={clsx('flex', inOneRow ? 'gap-1' : 'flex-wrap gap-1.5')}>
        {options.map((option) => (
          <label
            key={option.value}
            data-testid={option.testId}
            className={clsx(
              'inline-flex cursor-pointer items-center justify-center rounded-chip border text-label-md tabular-nums',
              inOneRow ? 'min-h-11 min-w-0 max-w-14 flex-1' : 'hit-area min-h-9 min-w-11 px-2.5 max-sm:px-2',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
              option.value === value
                ? 'border-transparent bg-(--vy-chip-selected-bg) text-(--vy-chip-selected-fg)'
                : 'border-(--vy-chip-border) bg-(--vy-chip-bg) text-(--vy-chip-fg) hover:bg-(--vy-chip-bg-hover)',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
