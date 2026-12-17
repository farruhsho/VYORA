'use client';

import type { ContentRating } from '@platform/contracts';
import { clsx } from 'clsx';
import { useI18n } from '@/i18n/provider';

const SIGN: Record<ContentRating, string> = { ALL: '0+', AGE_13: '13+', AGE_16: '16+', AGE_18: '18+' };

/** "16+" in a line of facts. It stays in this order in right-to-left text. */
export function Rating({ rating }: { rating: ContentRating }) {
  const { t } = useI18n();
  return (
    <span className="font-semibold text-fg tabular-nums">
      <span aria-hidden dir="ltr">
        {SIGN[rating]}
      </span>
      <span className="sr-only">{t('access.rating', { sign: SIGN[rating] })}</span>
    </span>
  );
}

/**
 * Age mark in the corner of the film (B-08: at least 5 % of the screen, for as long as the film runs). Its box is 30.5 %
 * wide and 16.5 % high, which is 5.03 % of any frame. It needs a parent with `container-type: size`.
 */
export function RatingMark({ rating, quiet }: { rating: ContentRating; quiet?: boolean }) {
  const { t } = useI18n();
  return (
    <span
      role="img"
      aria-label={t('access.rating', { sign: SIGN[rating] })}
      data-testid="app-rating-mark"
      className={clsx(
        'pointer-events-none absolute start-3 top-[calc(env(safe-area-inset-top,0px)+3.75rem)] grid h-[16.5cqh] w-[30.5cqw] place-items-center rounded-frame',
        'border-2 border-current text-[min(13cqw,7.5cqh)] leading-none font-semibold text-media-fg tabular-nums',
        'drop-shadow-[0_0_3px_rgb(0_0_0/0.7)] transition-opacity duration-(--vy-duration-slow)',
        quiet ? 'opacity-40' : 'opacity-90',
      )}
    >
      <span dir="ltr">{SIGN[rating]}</span>
    </span>
  );
}
