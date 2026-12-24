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
 * How long the age mark stands in the frame. B-08 (docs/legal/KG_LEGAL_READINESS.md; Law No. 185, Art. 3(1-1)): the mark
 * in the corner of the frame, at least 5 % of the screen, at the start of every episode (BR-1402). It stands for the first
 * `firstMs` of an episode, again for `againMs` when the same episode starts over from below `restartBelowMs` (a replay,
 * a return after its end), and then leaves the picture: the small "16+" in the caption line stays. Positions of the
 * episode, in ms. The app (lib/player/vertical_feed.dart, `AgeMarkTiming`) keeps the same numbers.
 */
export const AGE_MARK_TIMING = { firstMs: 5000, againMs: 3000, restartBelowMs: 1000 } as const;

/**
 * Age mark in the corner of the film (B-08: at least 5 % of the screen while it shows). Its box is 30.5 % wide and 16.5 %
 * high, which is 5.03 % of any frame. It needs a parent with `container-type: size`. Hidden, it keeps its place (no
 * shift) and leaves the reading order; with reduced motion it goes without a fade.
 */
export function RatingMark({ rating, shown = true }: { rating: ContentRating; shown?: boolean }) {
  const { t } = useI18n();
  return (
    <span
      role="img"
      aria-label={t('access.rating', { sign: SIGN[rating] })}
      aria-hidden={shown ? undefined : true}
      data-testid="app-rating-mark"
      data-shown={shown || undefined}
      className={clsx(
        'pointer-events-none absolute end-3 top-[calc(env(safe-area-inset-top,0px)+5.5rem)] grid h-[16.5cqh] w-[30.5cqw] place-items-center rounded-frame low:top-[calc(env(safe-area-inset-top,0px)+3.75rem)]',
        'border-[1.5px] border-current text-[min(13cqw,7.5cqh)] leading-none font-semibold text-media-fg tabular-nums',
        'drop-shadow-[0_0_2px_rgb(0_0_0/0.45)] transition-opacity duration-(--vy-duration-slow) motion-reduce:transition-none',
        shown ? 'opacity-65' : 'opacity-0',
      )}
    >
      <span dir="ltr">{SIGN[rating]}</span>
    </span>
  );
}
