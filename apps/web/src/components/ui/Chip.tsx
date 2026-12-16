'use client';

import { X, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { useI18n } from '@/i18n/provider';

export interface ChipProps {
  label: string;
  icon?: LucideIcon;
  count?: number;
  /** A filter: on is the inverse colour, never Lumen. */
  selected?: boolean;
  onClick?: () => void;
  /** An input chip with a remove button. */
  onRemove?: () => void;
  disabled?: boolean;
}

export function Chip({ label, icon: Icon, count, selected, onClick, onRemove, disabled }: ChipProps) {
  const { t, format } = useI18n();
  const className = clsx(
    'inline-flex min-h-(--vy-chip-height) shrink-0 items-center gap-(--vy-chip-gap) rounded-chip border px-(--vy-chip-padding-x) text-label-md',
    selected
      ? 'border-transparent bg-(--vy-chip-selected-bg) text-(--vy-chip-selected-fg)'
      : 'border-(--vy-chip-border) bg-(--vy-chip-bg) text-(--vy-chip-fg)',
    onClick && !selected && 'hover:bg-(--vy-chip-bg-hover)',
    disabled && 'opacity-40',
    onRemove && 'pe-1',
  );
  const content = (
    <>
      {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden />}
      <span>{label}</span>
      {count !== undefined && <span className="tabular-nums opacity-70">{format.number(count)}</span>}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className={clsx(className, 'hit-area')}
        aria-pressed={selected ?? false}
        disabled={disabled}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }
  return (
    <span className={className}>
      {content}
      {onRemove && (
        <button
          type="button"
          className="hit-area grid size-6 place-items-center rounded-full hover:bg-hover"
          aria-label={t('common.remove', { name: label })}
          onClick={onRemove}
        >
          <X size={14} strokeWidth={2} aria-hidden />
        </button>
      )}
    </span>
  );
}
