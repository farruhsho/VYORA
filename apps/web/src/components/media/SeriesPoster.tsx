'use client';

import type { SeriesBadge, SeriesCard } from '@platform/contracts';
import { clsx } from 'clsx';
import Link from 'next/link';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useI18n } from '@/i18n/provider';
import { LinkPending } from './LinkPending';
import { MediaImage } from './MediaImage';

const BADGE: Record<
  SeriesBadge,
  { variant: BadgeVariant; text: 'access.new' | 'access.hot' | 'access.free' | 'access.premium' }
> = {
  NEW: { variant: 'new', text: 'access.new' },
  HOT: { variant: 'hot', text: 'access.hot' },
  FREE: { variant: 'free', text: 'access.free' },
  PREMIUM: { variant: 'premium', text: 'access.premium' },
};

export interface SeriesPosterProps {
  series: SeriesCard;
  /** `rail` has the fixed width of a row, `grid` fills its cell, `row` is a search result. */
  variant?: 'rail' | 'grid' | 'row';
  /** 1 for the first place: a large numeral beside the poster. */
  rank?: number;
  /** `top`: the numeral of a «Топ-10», large, golden and outlined. `quiet` (default): a grey numeral. */
  rankTone?: 'quiet' | 'top';
  /** 0 to 1 of the episode the person is in. */
  progress?: number;
  href: string;
  onClick?: () => void;
  priority?: boolean;
  /** Badges this list does not show: one that most cards carry, or one the rail already says (HOT on a Top rail). */
  hiddenBadges?: ReadonlySet<SeriesBadge>;
}

/**
 * One link per card. The server orders the badges PREMIUM > FREE > HOT > NEW; the card shows the first one the list does
 * not hide, so a badge stays rare enough to mean something. The AI label is on the series page and in the player
 * (AGE_CONTENT_RULES §6, BR-1336), not on every poster.
 */
export function SeriesPoster({
  series,
  variant = 'rail',
  rank,
  rankTone = 'quiet',
  progress,
  href,
  onClick,
  priority,
  hiddenBadges,
}: SeriesPosterProps) {
  const { t, format } = useI18n();
  const meta = [
    series.contentType === 'FILM' ? t('access.film') : t('access.episodeCount', { n: series.episodeCount }),
    series.genres[0]?.name,
  ]
    .filter(Boolean)
    .join(' · ');
  const shown = series.badges.find((one) => !hiddenBadges?.has(one));
  const badge = shown ? BADGE[shown] : undefined;
  const row = variant === 'row';

  return (
    <Link
      href={href}
      onClick={onClick}
      data-testid="app-series-poster"
      className={clsx(
        'group relative rounded-frame outline-offset-4',
        row ? 'flex items-center gap-4 py-2' : 'block',
        variant === 'rail' &&
          'w-(--vy-poster-width-mobile) shrink-0 snap-start md:w-(--vy-poster-width-desktop)',
        rank !== undefined && rankTone !== 'top' && 'ms-6 scroll-ms-6 md:ms-9 md:scroll-ms-9',
      )}
    >
      {rank !== undefined && rankTone !== 'top' && (
        <span
          aria-hidden
          className="absolute -start-6 bottom-12 type-display-md leading-none! text-fg-disabled select-none md:-start-9"
        >
          {format.number(rank)}
        </span>
      )}
      <span
        className={clsx(
          'relative block aspect-poster overflow-hidden rounded-frame bg-(--vy-poster-placeholder)',
          'transition-[filter] duration-(--vy-duration-base) group-hover:brightness-110',
          row ? 'w-14 shrink-0' : 'w-full',
        )}
      >
        <LinkPending />
        {rank !== undefined && rankTone === 'top' && (
          <span
            aria-hidden
            className="pointer-events-none absolute end-1.5 top-0.5 z-10 bg-linear-to-b from-(--vy-feature-coin) to-amber-200 bg-clip-text font-display text-[2.5rem] leading-none! font-black tracking-[-0.06em] text-transparent drop-shadow-[0_2px_6px_rgb(0_0_0/0.85)] select-none md:text-[3.25rem]"
          >
            {format.number(rank)}
          </span>
        )}
        <MediaImage
          image={series.poster}
          alt=""
          sizes={row ? '56px' : '(min-width: 840px) 176px, 33vw'}
          priority={priority}
          fallback={
            row ? undefined : <span className="line-clamp-4 text-center type-title-sm">{series.title}</span>
          }
        />
        {!row && badge && (
          <span
            className={clsx(
              'absolute start-2 top-2 flex',
              // The Top numeral owns the top-end corner; the badges stop short of it.
              rank !== undefined && rankTone === 'top'
                ? 'max-w-[calc(100%-3.5rem)]'
                : 'max-w-[calc(100%-1rem)]',
            )}
            aria-hidden
          >
            <Badge variant={badge.variant} label={t(badge.text)} onMedia />
          </span>
        )}
        {progress !== undefined && (
          <span className="absolute inset-x-0 bottom-0 h-[3px] bg-track" aria-hidden>
            <span className="block h-full bg-played" style={{ width: `${Math.round(progress * 100)}%` }} />
          </span>
        )}
      </span>
      <span className={clsx('min-w-0', row ? 'flex-1' : 'mt-(--vy-poster-gap) block')}>
        {rank !== undefined && <span className="sr-only">{t('access.rank', { n: rank })}, </span>}
        <span className="line-clamp-2 type-title-sm text-(--vy-poster-title)" dir="auto">
          {series.title}
        </span>
        <span className="mt-0.5 block text-caption text-(--vy-poster-meta)">{meta}</span>
        {badge && <span className="sr-only">, {t(badge.text)}</span>}
      </span>
    </Link>
  );
}
