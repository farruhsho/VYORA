'use client';

import { clsx } from 'clsx';
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';

const SHAPE = {
  text: 'h-4 w-full rounded-badge',
  title: 'h-7 w-2/3 rounded-badge',
  poster: 'aspect-poster w-full rounded-frame',
  cover: 'aspect-cover w-full rounded-frame',
  row: 'h-13 w-full rounded-control',
  stat: 'h-28 w-full rounded-card',
} as const;

export function Skeleton({ shape = 'text', className }: { shape?: keyof typeof SHAPE; className?: string }) {
  return (
    <span aria-hidden className={clsx('block animate-vy-skeleton bg-surface-2', SHAPE[shape], className)} />
  );
}

/**
 * Holds skeletons. One quiet "Loading" for screen readers, and nothing at all during the first 300 ms: a fast answer
 * must not flash grey boxes (COMPONENTS 4.12).
 */
export function LoadingRegion({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div aria-busy className={className} data-testid="app-loading">
      <span role="status" className="sr-only">
        {visible ? t('common.loading') : ''}
      </span>
      <div className={clsx('contents', !visible && 'invisible *:invisible')}>{children}</div>
    </div>
  );
}
