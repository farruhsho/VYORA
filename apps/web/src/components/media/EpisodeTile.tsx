'use client';

import type { EpisodeListItem } from '@platform/contracts';
import { Check, Crown, Lock, LockOpen, Play } from 'lucide-react';
import { clsx } from 'clsx';
import { Badge } from '@/components/ui/Badge';
import { useI18n } from '@/i18n/provider';
import { MediaImage } from './MediaImage';
import { CoinPrice } from './PriceTag';

export interface EpisodeTileProps {
  /** As the API returns it. The lock state, the price and the date are never worked out here. */
  episode: Pick<EpisodeListItem, 'number' | 'title' | 'durationMs' | 'thumbnail' | 'access' | 'progress'>;
  /** `number` is a small square for long series, `list` a row with the still. */
  variant?: 'grid' | 'list' | 'number';
  isCurrent?: boolean;
  /** Also for a locked episode: the screen then opens the unlock sheet. */
  onSelect: () => void;
}

export function EpisodeTile({ episode, variant = 'grid', isCurrent, onSelect }: EpisodeTileProps) {
  const { t, format } = useI18n();
  const { label, price, opensAt, canWatch } = episode.access;
  const watched = episode.progress?.completed ?? false;
  const ratio =
    episode.progress && !watched && episode.progress.durationMs > 0
      ? episode.progress.positionMs / episode.progress.durationMs
      : 0;
  const locked = !canWatch;
  const opens = opensAt ? t('access.from', { date: format.date(opensAt, 'day') }) : undefined;

  const state = {
    FREE: t('access.free'),
    UNLOCKED: t('access.unlocked'),
    PREMIUM: t('access.premium'),
    EARLY: [t('access.early'), opens].filter(Boolean).join(', '),
    LOCKED: price ? t('access.lockedFor', { price: t('common.coins', { n: price }) }) : t('access.locked'),
  }[label];
  const name = [
    t('access.episode', { n: episode.number }),
    variant === 'list' ? episode.title : undefined,
    state,
    isCurrent && t('access.playing'),
    watched && t('access.watched'),
    ratio > 0 && t('access.watchedPercent', { percent: format.percent(ratio) }),
  ]
    .filter(Boolean)
    .join(', ');

  const mark =
    label === 'FREE' ? (
      <Badge variant="free" label={t('access.free')} />
    ) : label === 'PREMIUM' || label === 'EARLY' ? (
      <Badge variant="premium" icon={Crown} label={t('access.premium')} />
    ) : label === 'UNLOCKED' ? (
      <LockOpen size={16} strokeWidth={1.75} className="text-fg-muted" />
    ) : (
      <span className="inline-flex items-center gap-1.5">
        <Lock size={14} strokeWidth={2} className="text-fg-muted" />
        {price !== null && <CoinPrice amount={price} compact />}
      </span>
    );

  const button = {
    type: 'button' as const,
    onClick: onSelect,
    'aria-label': name,
    'aria-current': isCurrent ? ('true' as const) : undefined,
    'data-testid': `app-episode-${episode.number}`,
  };
  const bar = ratio > 0 && (
    <span className="absolute inset-x-0 bottom-0 h-[3px] bg-track">
      <span className="block h-full bg-played" style={{ width: `${Math.round(ratio * 100)}%` }} />
    </span>
  );

  if (variant === 'number') {
    return (
      <button
        {...button}
        className={clsx(
          'relative grid aspect-square min-h-14 w-full place-items-center overflow-hidden rounded-control text-title-md tabular-nums hover:bg-surface-raised',
          isCurrent ? 'bg-accent-subtle text-accent-fg ring-2 ring-accent ring-inset' : 'bg-surface-3',
          watched && !isCurrent && 'text-fg-subtle',
        )}
      >
        <span aria-hidden>{format.number(episode.number)}</span>
        <span className="absolute end-1 top-1 text-fg-muted" aria-hidden>
          {isCurrent ? (
            <Play size={12} className="fill-current" />
          ) : label === 'PREMIUM' || label === 'EARLY' ? (
            <Crown size={12} strokeWidth={2} className="text-premium" />
          ) : locked ? (
            <Lock size={12} strokeWidth={2} />
          ) : (
            watched && <Check size={12} strokeWidth={2.5} />
          )}
        </span>
        <span aria-hidden>{bar}</span>
      </button>
    );
  }

  const still = (
    <span
      className={clsx(
        'relative block aspect-cover overflow-hidden rounded-frame bg-surface-2',
        variant === 'list' ? 'w-14 shrink-0' : 'w-full',
        isCurrent && 'ring-2 ring-accent',
      )}
    >
      <span className={clsx('absolute inset-0', (watched || locked) && 'opacity-(--vy-opacity-muted)')}>
        <MediaImage
          image={episode.thumbnail}
          alt=""
          sizes={variant === 'list' ? '56px' : '(min-width: 840px) 176px, 33vw'}
          fallback={
            <span className="type-title-lg text-fg-muted tabular-nums">{format.number(episode.number)}</span>
          }
        />
      </span>
      {locked && (
        <span className="absolute inset-0 grid place-items-center bg-black/32">
          <Lock size={variant === 'list' ? 18 : 24} strokeWidth={1.75} className="text-media-icon" />
        </span>
      )}
      {bar}
    </span>
  );

  if (variant === 'list') {
    return (
      <button
        {...button}
        className="flex w-full items-center gap-4 rounded-control p-2 text-start hover:bg-hover"
      >
        {still}
        <span className="min-w-0 flex-1" aria-hidden>
          <span className="block text-label-md text-fg-muted">
            {t('access.episodeShort', { n: episode.number })}
            {episode.durationMs !== null && (
              <span className="tabular-nums"> · {format.duration(episode.durationMs)}</span>
            )}
          </span>
          {episode.title && (
            <span className="mt-0.5 line-clamp-2 type-title-sm" dir="auto">
              {episode.title}
            </span>
          )}
          {(isCurrent || watched || opens) && (
            <span
              className={clsx('mt-0.5 block text-caption', isCurrent ? 'text-accent-fg' : 'text-fg-subtle')}
            >
              {isCurrent ? t('access.playing') : (opens ?? t('access.watched'))}
            </span>
          )}
        </span>
        <span aria-hidden className="shrink-0">
          {mark}
        </span>
      </button>
    );
  }
  return (
    <button {...button} className="group block w-full self-start rounded-frame text-start outline-offset-4">
      {still}
      <span className="mt-2 flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1" aria-hidden>
        <span className={clsx('type-title-sm', isCurrent && 'text-accent-fg')}>
          {t('access.episodeShort', { n: episode.number })}
        </span>
        {mark}
      </span>
      {opens && (
        <span className="block text-caption text-fg-subtle" aria-hidden>
          {opens}
        </span>
      )}
    </button>
  );
}
