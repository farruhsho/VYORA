import { Crown, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { clsx } from 'clsx';
import type { MouseEvent, ReactNode, Ref } from 'react';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'premium' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  /** `primary` is Lumen. One per view (BRAND 5.5). */
  variant?: ButtonVariant;
  /** `sm` 36 for dense staff screens, and 44 for a finger on a phone; `md` 44, `lg` 52 for the unlock sheet and paywalls. */
  size?: ButtonSize;
  iconStart?: LucideIcon;
  iconEnd?: LucideIcon;
  /** Keeps the label and the width, shows a spinner and ignores clicks. */
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  type?: 'button' | 'submit';
  /** Form the submit button belongs to when it sits outside of it (a dialog footer). */
  form?: string;
  /** Renders a link that looks like a button. */
  href?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  /** Shown after the label: a price tag. It is part of the accessible name. */
  trailing?: ReactNode;
  /** Replaces the label for screen readers, for example "Sign out of Pixel 9". Must contain the visible label. */
  ariaLabel?: string;
  /** Id of the text that explains why the button is disabled. */
  describedBy?: string;
  ref?: Ref<HTMLButtonElement>;
  autoFocus?: boolean;
  testId?: string;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-(--vy-button-primary-bg) text-(--vy-button-primary-fg) hover:bg-(--vy-button-primary-bg-hover) active:bg-(--vy-button-primary-bg-pressed)',
  secondary:
    'border border-(--vy-button-secondary-border) bg-(--vy-button-secondary-bg) text-(--vy-button-secondary-fg) hover:bg-(--vy-button-secondary-bg-hover) active:bg-(--vy-button-secondary-bg-pressed)',
  ghost:
    'text-(--vy-button-ghost-fg) hover:bg-(--vy-button-ghost-bg-hover) active:bg-(--vy-button-ghost-bg-pressed)',
  danger:
    'bg-(--vy-button-danger-bg) text-(--vy-button-danger-fg) hover:bg-(--vy-button-danger-bg-hover) active:bg-(--vy-button-danger-bg-pressed)',
  premium:
    'border border-(--vy-button-secondary-border) bg-(--vy-button-secondary-bg) text-(--vy-button-secondary-fg) hover:bg-(--vy-button-secondary-bg-hover) active:bg-(--vy-button-secondary-bg-pressed)',
  link: 'text-link underline-offset-4 hover:underline',
};
const DISABLED =
  'border border-(--vy-button-disabled-border) bg-(--vy-button-disabled-bg) text-(--vy-button-disabled-fg)';

const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-(--vy-button-height-sm) px-(--vy-button-padding-x-sm) text-label-md max-md:min-h-(--vy-button-height-md)',
  md: 'min-h-(--vy-button-height-md) px-(--vy-button-padding-x-md) text-label-lg',
  lg: 'min-h-(--vy-button-height-lg) px-(--vy-button-padding-x-lg) text-label-lg',
};
const ICON: Record<ButtonSize, number> = { sm: 16, md: 20, lg: 20 };

export function Button({
  label,
  variant = 'secondary',
  size = 'md',
  iconStart,
  iconEnd: IconEnd,
  loading = false,
  disabled = false,
  fullWidth = false,
  type = 'button',
  form,
  href,
  onClick,
  trailing,
  ariaLabel,
  describedBy,
  ref,
  autoFocus,
  testId,
}: ButtonProps) {
  const IconStart = iconStart ?? (variant === 'premium' ? Crown : undefined);
  const className = clsx(
    'inline-flex items-center justify-center gap-(--vy-button-gap) rounded-control py-2 text-center select-none',
    'transition-[background-color,scale] duration-(--vy-duration-fast) ease-standard',
    disabled && variant !== 'link' ? DISABLED : VARIANT[variant],
    variant === 'link' && disabled && 'opacity-60',
    variant === 'link' ? 'min-h-11 text-label-lg' : SIZE[size],
    !disabled && !loading && 'active:scale-[0.98]',
    fullWidth && 'w-full',
    loading && 'cursor-progress',
  );
  const content = (
    <>
      {loading ? (
        <Spinner size={ICON[size]} />
      ) : (
        IconStart && (
          <IconStart
            size={ICON[size]}
            strokeWidth={1.75}
            className={clsx('shrink-0', variant === 'premium' && !disabled && 'text-premium')}
            aria-hidden
          />
        )
      )}
      <span>{label}</span>
      {trailing}
      {IconEnd && <IconEnd size={ICON[size]} strokeWidth={1.75} className="flip-rtl shrink-0" aria-hidden />}
    </>
  );

  if (href !== undefined && !disabled) {
    return (
      <Link href={href} className={className} onClick={onClick} aria-label={ariaLabel} data-testid={testId}>
        {content}
      </Link>
    );
  }
  return (
    <button
      ref={ref}
      type={type}
      form={form}
      className={className}
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      autoFocus={autoFocus}
      data-testid={testId}
      // `loading` keeps the focus, which `disabled` would lose. The click does nothing, also for a submit button.
      onClick={(event) => {
        if (loading) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {content}
    </button>
  );
}
