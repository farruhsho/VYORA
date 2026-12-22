'use client';

import type { EpisodeListItem } from '@platform/contracts';
import { Check, Crown, Lock, LockOpen, Play } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { useI18n } from '@/i18n/provider';
import { MediaImage } from './MediaImage';
import { CoinPrice } from './PriceTag';

export interface EpisodeTileProps {
  /** As the API returns it. The lock state, the price and the date are never worked out here. */
  episode: Pick<EpisodeListItem, 'number' | 'title' | 'durationMs' | 'thumbnail' | 'access' | 'progress'>;
  /**
   * `frame` is one 9:16 picture of a contact sheet, `number` a small square for long series, `list` a row with the
   * still.
   */
  variant?: 'frame' | 'list' | 'number';
  isCurrent?: boolean;
  /** Prices differ inside of the series: each locked frame shows its own. The spoken name always has the price. */
  showPrice?: boolean;
  /** Address of the episode. Without it the tile is a button for `onSelect`. */
  href?: string;
  /** Also for a locked episode: the screen then shows the locked sheet. */
  onSelect?: () => void;
  priority?: boolean;
}

export function EpisodeTile({
  episode,
  variant = 'frame',
  isCurrent,
  showPrice,
  href,
  onSelect,
  priority,
}: EpisodeTileProps) {
  const { t, format } = useI18n();
  const { label, price, opensAt, canWatch } = episode.access;
  const watched = episode.progress?.completed ?? false;
  const ratio =
    episode.progress && !watched && episode.progress.durationMs > 0
      ? episode.progress.positionMs / episode.progress.durationMs
      : 0;
  const locked = !canWatch;
  const crown = label === 'PREMIUM' || label === 'EARLY';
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
    variant === 'number' ? undefined : episode.title,
    state,
    isCurrent && t('access.playing'),
    watched && t('access.watched'),
    ratio > 0 && t('access.watchedPercent', { percent: format.percent(ratio) }),
  ]
    .filter(Boolean)
    .join(', ');

  const target = {
    label: name,
    current: isCurrent,
    testId: `app-episode-${episode.number}`,
    href,
    onSelect,
  };
  const bar = ratio > 0 && (
    <span className="absolute inset-x-0.5 bottom-0.5 h-[3px] bg-track" aria-hidden>
      <span className="block h-full bg-played" style={{ width: `${Math.round(ratio * 100)}%` }} />
    </span>
  );

  if (variant === 'number') {
    return (
      <Target
        {...target}
        className={clsx(
          'relative grid aspect-square min-h-14 w-full place-items-center overflow-hidden rounded-control type-title-md tabular-nums hover:bg-surface-raised',
          isCurrent ? 'bg-accent-subtle text-accent-fg ring-2 ring-accent ring-inset' : 'bg-surface-3',
          watched && !isCurrent && 'text-fg-subtle',
        )}
      >
        <span aria-hidden>{format.number(episode.number)}</span>
        <span className="absolute end-1 top-1 text-fg-muted" aria-hidden>
          {isCurrent ? (
            <Play size={12} className="fill-current" />
          ) : crown ? (
            <Crown size={12} strokeWidth={2} className="text-premium" />
          ) : locked ? (
            <Lock size={12} strokeWidth={2} />
          ) : (
            watched && <Check size={12} strokeWidth={2.5} />
          )}
        </span>
        {bar}
      </Target>
    );
  }

  const number = (
    <span className="type-title-lg text-fg-muted tabular-nums">{format.number(episode.number)}</span>
  );

  if (variant === 'frame') {
    return (
      <Target
        {...target}
        className={clsx(
          'relative block aspect-[9/16] w-full overflow-hidden bg-surface-2 text-media-fg tabular-nums',
          'transition-[scale] duration-(--vy-duration-base) ease-enter active:scale-[0.98] active:duration-(--vy-duration-instant)',
          'outline-offset-[-2px]! focus-visible:z-1',
          isCurrent && 'z-1 ring-2 ring-accent ring-inset',
          // Without a still (none, or one that did not load) the frame is the colour of a sheet: an edge keeps it a tile.
          // Drawn over the picture layer, which would cover a ring of the frame itself.
          !isCurrent &&
            'after:pointer-events-none after:absolute after:inset-0 after:ring-1 after:ring-line after:ring-inset',
        )}
      >
        <span className={clsx('absolute inset-0', watched && 'opacity-(--vy-opacity-muted)')} aria-hidden>
          <MediaImage
            image={episode.thumbnail}
            alt=""
            sizes="(min-width: 1200px) 120px, (min-width: 840px) 16vw, 25vw"
            priority={priority}
            fallback={number}
          />
        </span>
        {episode.thumbnail && (
          // Number and state stand at the top: they are seen even when only the head of the row is on the screen.
          <span
            className="absolute inset-x-0 top-0 h-14 bg-linear-to-b from-black/72 via-black/50 via-45% to-transparent"
            aria-hidden
          />
        )}
        <span
          className="absolute inset-x-0 top-0 flex min-h-7 items-center justify-between gap-1 px-2 pt-1"
          aria-hidden
        >
          <span className="type-title-md">{episode.thumbnail ? format.number(episode.number) : ''}</span>
          <span className="inline-flex items-center gap-0.5 text-body-sm font-semibold">
            {crown ? (
              <Crown size={14} strokeWidth={2.25} className="text-premium" />
            ) : locked ? (
              <>
                {showPrice && price !== null && format.number(price)}
                <Lock size={14} strokeWidth={2.25} />
              </>
            ) : (
              watched && <Check size={16} strokeWidth={2.25} />
            )}
          </span>
        </span>
        {isCurrent && <span className="absolute inset-0 ring-2 ring-accent ring-inset" aria-hidden />}
        {bar}
      </Target>
    );
  }

  const mark =
    label === 'FREE' ? (
      <Badge variant="free" label={t('access.free')} />
    ) : crown ? (
      <Badge variant="premium" icon={Crown} label={t('access.premium')} />
    ) : label === 'UNLOCKED' ? (
      <LockOpen size={16} strokeWidth={1.75} className="text-fg-muted" />
    ) : (
      <span className="inline-flex items-center gap-1.5">
        <Lock size={14} strokeWidth={2} className="text-fg-muted" />
        {price !== null && <CoinPrice amount={price} compact />}
      </span>
    );

  return (
    <Target
      {...target}
      className="flex w-full items-center gap-4 rounded-control p-2 text-start hover:bg-hover"
    >
      <span
        className={clsx(
          'relative block aspect-[9/16] w-14 shrink-0 overflow-hidden rounded-frame bg-surface-2',
          isCurrent && 'ring-2 ring-accent',
        )}
        aria-hidden
      >
        <span className={clsx('absolute inset-0', watched && 'opacity-(--vy-opacity-muted)')}>
          <MediaImage image={episode.thumbnail} alt="" sizes="56px" fallback={number} />
        </span>
        {bar}
      </span>
      <span className="min-w-0 flex-1" aria-hidden>
        <span className="block text-label-md text-fg-muted tabular-nums">
          {t('access.episodeShort', { n: episode.number })}
          {episode.durationMs !== null && ` · ${format.duration(episode.durationMs)}`}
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
    </Target>
  );
}

/** A link where the tile leads to a page, a button inside of the player. */
function Target({
  label,
  current,
  testId,
  href,
  onSelect,
  className,
  children,
}: {
  label: string;
  current?: boolean;
  testId: string;
  href?: string;
  onSelect?: () => void;
  className: string;
  children: ReactNode;
}) {
  const common = {
    'aria-label': label,
    'aria-current': current ? ('true' as const) : undefined,
    'data-testid': testId,
    className,
  };
  return href ? (
    <Link href={href} onClick={onSelect} prefetch={false} {...common}>
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onSelect} {...common}>
      {children}
    </button>
  );
}
