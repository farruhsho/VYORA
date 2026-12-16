'use client';

import { ArrowDown, ArrowRight, ArrowUp, CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useI18n } from '@/i18n/provider';
import { Skeleton } from './Skeleton';

export interface StatCardProps {
  label: string;
  /** Already formatted. */
  value: string;
  unit?: string;
  delta?: {
    /** Already formatted with its sign: "+12%". */
    value: string;
    direction: 'up' | 'down' | 'flat';
    /** More revenue is good, more cost is not. */
    goodWhen: 'up' | 'down';
    period: string;
  };
  /** Oldest first. */
  sparkline?: readonly number[];
  /** Every number leads to the records behind it (BI-006). */
  href?: string;
  status?: 'ok' | 'warning' | 'critical';
  loading?: boolean;
  testData?: boolean;
}

const STATUS = {
  ok: [CircleCheck, 'text-success', 'common.statusOk'],
  warning: [TriangleAlert, 'text-warning', 'common.statusWarning'],
  critical: [OctagonAlert, 'text-danger', 'common.statusCritical'],
} as const;
const ARROW = { up: ArrowUp, down: ArrowDown, flat: ArrowRight } as const;
const DIRECTION = { up: 'common.up', down: 'common.down', flat: 'common.noChange' } as const;

function Sparkline({ values }: { values: readonly number[] }) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map(
    (value, index) =>
      `${((index / Math.max(1, values.length - 1)) * 100).toFixed(1)},${(30 - ((value - min) / span) * 28).toFixed(1)}`,
  );
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-8 w-full text-fg-subtle" aria-hidden>
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function StatCard({
  label,
  value,
  unit,
  delta,
  sparkline,
  href,
  status,
  loading,
  testData,
}: StatCardProps) {
  const { t } = useI18n();
  if (loading) return <Skeleton shape="stat" />;
  const [StatusIcon, statusColor, statusText] = status ? STATUS[status] : [];
  const DeltaIcon = delta && ARROW[delta.direction];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-label-lg text-fg-muted">{label}</span>
        {StatusIcon && statusText && (
          <span className={clsx('inline-flex items-center gap-1 text-label-md', statusColor)}>
            <StatusIcon size={16} strokeWidth={1.75} aria-hidden />
            {t(statusText)}
          </span>
        )}
      </div>
      <p className="mt-2 flex items-baseline gap-1.5">
        <span className="type-numeric-md">{value}</span>
        {unit && <span className="text-body-sm text-fg-muted">{unit}</span>}
      </p>
      {delta && DeltaIcon && (
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-body-sm text-fg-subtle">
          <span
            className={clsx(
              'inline-flex items-center gap-1 tabular-nums',
              delta.direction !== 'flat' &&
                (delta.direction === delta.goodWhen ? 'text-success' : 'text-warning'),
            )}
          >
            <DeltaIcon
              size={14}
              strokeWidth={2}
              className={clsx(delta.direction === 'flat' && 'flip-rtl')}
              aria-hidden
            />
            <span className="sr-only">{t(DIRECTION[delta.direction])}</span>
            <bdi>{delta.value}</bdi>
          </span>
          <span>{t('common.versus', { period: delta.period })}</span>
        </p>
      )}
      {sparkline && sparkline.length > 1 && (
        <div className="mt-3">
          <Sparkline values={sparkline} />
        </div>
      )}
      {testData && (
        <p className="mt-3 flex items-center gap-1.5 border-t border-warning pt-2 text-label-md text-warning">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden />
          {t('common.testData')}
        </p>
      )}
    </>
  );
  const className =
    'block rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)';
  return href ? (
    <Link href={href} className={clsx(className, 'hover:bg-(--vy-card-bg-hover)')}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
