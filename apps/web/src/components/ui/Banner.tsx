'use client';

import { CircleCheck, Crown, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { Button, type ButtonProps } from './Button';
import { IconButton } from './IconButton';

export type BannerVariant = 'info' | 'success' | 'warning' | 'danger' | 'premium';

const STYLE: Record<BannerVariant, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: 'bg-info-subtle', icon: 'text-info', Icon: Info },
  success: { box: 'bg-success-subtle', icon: 'text-success', Icon: CircleCheck },
  warning: { box: 'bg-warning-subtle', icon: 'text-warning', Icon: TriangleAlert },
  danger: { box: 'bg-danger-subtle', icon: 'text-danger', Icon: OctagonAlert },
  premium: { box: 'bg-premium-subtle', icon: 'text-premium', Icon: Crown },
};

export interface BannerProps {
  variant?: BannerVariant;
  title?: string;
  body: ReactNode;
  action?: ButtonProps;
  onDismiss?: () => void;
  /** False when a live region that stays on the page holds the banner: it is announced once, by that region. */
  live?: boolean;
}

/** Stays until the reason is gone. For a passing message use a toast. */
export function Banner({ variant = 'info', title, body, action, onDismiss, live = true }: BannerProps) {
  const { t } = useI18n();
  const { box, icon, Icon } = STYLE[variant];
  return (
    <div
      role={!live ? undefined : variant === 'danger' ? 'alert' : 'status'}
      className={clsx('flex items-start gap-3 rounded-card p-4', box)}
      data-testid={`app-banner-${variant}`}
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden className={clsx('mt-0.5 shrink-0', icon)} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          {title && <p className="text-title-sm">{title}</p>}
          <div className={clsx('text-body-sm', title && 'mt-0.5 text-fg-muted')}>{body}</div>
        </div>
        {/* 44 px, like every target of the page content (QUALITY_BAR 2). */}
        {action && <Button {...action} />}
      </div>
      {onDismiss && (
        <span className="-my-2.5 -me-2.5">
          <IconButton icon={X} label={t('common.dismiss')} size="sm" onClick={onDismiss} />
        </span>
      )}
    </div>
  );
}
