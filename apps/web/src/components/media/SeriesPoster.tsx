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
  /** 0 to 1 of the episode the person is in. */
  progress?: number;
  href: string;
  onClick?: () => void;
  priority?: boolean;
}

/** One link per card. The badges come from the server, at most two. */
export function SeriesPoster({
  series,
  variant = 'rail',
  rank,
  progress,
  href,
  onClick,
  priority,
}: SeriesPosterProps) {
  const { t, format } = useI18n();
  const meta = [
    series.contentType === 'FILM' ? t('access.film') : t('access.episodeCount', { n: series.episodeCount }),
    series.genres[0]?.name,
  ]
    .filter(Boolean)
    .join(' · ');
  const badges = series.badges.map((badge) => BADGE[badge]);
  const ai = series.isAiGenerated ? t('common.aiGenerated') : undefined;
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
        rank !== undefined && 'ms-9 scroll-ms-9 md:ms-14 md:scroll-ms-14',
      )}
    >
      {rank !== undefined && (
        <span
          aria-hidden
          className="absolute -start-9 bottom-11 type-display-xl leading-none! text-fg-disabled select-none md:-start-14"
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
        <MediaImage
          image={series.poster}
          alt=""
          sizes={row ? '56px' : '(min-width: 840px) 176px, 33vw'}
          priority={priority}
          fallback={
            row ? undefined : <span className="line-clamp-4 text-center type-title-sm">{series.title}</span>
          }
        />
        {!row && badges.length > 0 && (
          <span className="absolute start-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1" aria-hidden>
            {badges.map((badge) => (
              <Badge key={badge.text} variant={badge.variant} label={t(badge.text)} onMedia />
            ))}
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
        {badges.length > 0 && (
          <span className="sr-only">, {badges.map((badge) => t(badge.text)).join(', ')}</span>
        )}
        {ai && <span className="mt-0.5 block text-caption text-ai">{ai}</span>}
      </span>
    </Link>
  );
}
