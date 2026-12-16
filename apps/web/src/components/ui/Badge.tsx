import type { LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';

export type BadgeVariant =
  'neutral' | 'premium' | 'coin' | 'new' | 'free' | 'hot' | 'ai' | 'success' | 'warning' | 'danger' | 'info';

const VARIANT: Record<BadgeVariant, string> = {
  neutral: 'bg-(--vy-badge-neutral-bg) text-(--vy-badge-neutral-fg)',
  premium: 'bg-(--vy-badge-premium-bg) text-(--vy-badge-premium-fg)',
  coin: 'bg-(--vy-badge-coin-bg) text-(--vy-badge-coin-fg)',
  new: 'bg-(--vy-badge-new-bg) text-(--vy-badge-new-fg)',
  free: 'bg-(--vy-badge-free-bg) text-(--vy-badge-free-fg)',
  hot: 'bg-(--vy-badge-hot-bg) text-(--vy-badge-hot-fg)',
  ai: 'bg-(--vy-badge-ai-bg) text-(--vy-badge-ai-fg)',
  // States of staff screens. The word carries the meaning, the colour repeats it.
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-danger-subtle text-danger',
  info: 'bg-info-subtle text-info',
};

export interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  icon?: LucideIcon;
  /** Over a picture: a solid base below the tint keeps the contrast whatever the film shows. */
  onMedia?: boolean;
}

export function Badge({ label, variant = 'neutral', icon: Icon, onMedia }: BadgeProps) {
  return (
    <span className={clsx('inline-flex max-w-full rounded-badge', onMedia && 'bg-base')}>
      <span
        className={clsx(
          'inline-flex min-h-(--vy-badge-height) max-w-full items-center gap-1 rounded-badge px-(--vy-badge-padding-x) text-label-sm',
          VARIANT[variant],
        )}
      >
        {Icon && <Icon size={12} strokeWidth={2} className="shrink-0" aria-hidden />}
        <span className="truncate">{label}</span>
      </span>
    </span>
  );
}
