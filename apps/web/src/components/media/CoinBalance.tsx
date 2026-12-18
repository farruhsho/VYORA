'use client';

import { RotateCw } from 'lucide-react';
import { clsx } from 'clsx';
import type { Wallet } from '@platform/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CoinIcon } from '@/components/ui/CoinIcon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';

/** Counts from the old to the new balance. Jumps when the person asked for less motion. */
function useCountedValue(target: number | null): number | null {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current ?? target;
    from.current = target;
    const calm = start === target || matchMedia('(prefers-reduced-motion: reduce)').matches;
    let began: number | undefined;
    const step = (now: number) => {
      began ??= now;
      const part = calm ? 1 : Math.min(1, (now - began) / 400);
      setShown(
        target === null || start === null
          ? target
          : Math.round(start + (target - start) * (1 - (1 - part) ** 3)),
      );
      if (part < 1) frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return target === null || shown === null ? target : shown;
}

export interface CoinBalanceProps {
  /** Undefined while loading. Always the number of the server (WAL-003). */
  wallet:
    | (Pick<Wallet, 'balance' | 'purchased' | 'bonus' | 'debt' | 'status' | 'nextExpiry'> &
        Partial<Pick<Wallet, 'test'>>)
    | undefined;
  variant?: 'chip' | 'header';
  error?: boolean;
  onRetry?: () => void;
  href?: string;
  /** `header` only: when the shown balance was read, said while it cannot be read again (offline). */
  readAt?: number;
}

export function CoinBalance({ wallet, variant = 'chip', error, onRetry, href, readAt }: CoinBalanceProps) {
  const { t, format } = useI18n();
  const shown = useCountedValue(wallet?.balance ?? null);
  const spoken = wallet ? t('access.balance', { coins: t('common.coins', { n: wallet.balance }) }) : '';

  if (variant === 'chip') {
    const className =
      'inline-flex h-8 items-center gap-1.5 rounded-chip bg-accent-subtle px-3 text-label-lg text-coin tabular-nums';
    const body = error ? (
      <>
        <CoinIcon size={18} />
        <span aria-hidden>–</span>
        <RotateCw size={14} strokeWidth={2} aria-hidden />
        <span className="sr-only">{t('access.balanceError')}</span>
      </>
    ) : (
      <>
        <CoinIcon size={18} />
        {shown === null ? (
          <Skeleton className="w-[3ch] bg-coin/30!" />
        ) : (
          <span aria-hidden>{format.number(shown)}</span>
        )}
        <span className="sr-only" aria-live="polite">
          {spoken}
        </span>
      </>
    );
    if (error && onRetry) {
      return (
        <button type="button" className={clsx(className, 'hit-area')} onClick={onRetry}>
          {body}
        </button>
      );
    }
    return href ? (
      <Link href={href} className={clsx(className, 'hit-area')} data-testid="app-coin-balance">
        {body}
      </Link>
    ) : (
      <span className={className} data-testid="app-coin-balance">
        {body}
      </span>
    );
  }

  return (
    <div className="grid gap-1" data-testid="app-coin-balance">
      <p className="flex items-center gap-2 text-coin">
        <CoinIcon size={28} />
        {shown === null ? (
          <Skeleton shape="title" className="w-24!" />
        ) : (
          <span className="type-numeric-lg" aria-hidden>
            {format.number(shown)}
          </span>
        )}
        <span className="sr-only" aria-live="polite">
          {spoken}
        </span>
      </p>
      {wallet && (
        <p className="text-body-sm text-fg-muted">
          {t('access.purchasedSplit', { purchased: wallet.purchased, bonus: wallet.bonus })}
        </p>
      )}
      {wallet?.test ? (
        <p className="text-body-sm text-fg-muted">{t('access.testCoinsInBalance', { n: wallet.test })}</p>
      ) : null}
      {wallet?.nextExpiry && (
        <p className="text-body-sm text-fg-muted">
          {t('access.bonusExpires', {
            coins: t('common.coins', { n: wallet.nextExpiry.coins }),
            date: format.date(wallet.nextExpiry.expiresAt, 'day'),
          })}
        </p>
      )}
      {wallet && wallet.debt > 0 && (
        <p className="text-body-sm text-warning">
          {t('access.coinDebt', { coins: t('common.coins', { n: wallet.debt }) })}
        </p>
      )}
      {wallet?.status === 'FROZEN' && <p className="text-body-sm text-warning">{t('access.walletReview')}</p>}
      {wallet && readAt !== undefined && (
        <p className="text-body-sm text-fg-muted" data-testid="app-balance-age">
          {t('access.balanceUpdated', { time: format.relative(new Date(readAt).toISOString()) })}
        </p>
      )}
    </div>
  );
}
