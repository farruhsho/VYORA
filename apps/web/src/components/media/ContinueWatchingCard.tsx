'use client';

import type { PlaybackContinueItem } from '@platform/contracts';
import { Lock, Play, X } from 'lucide-react';
import Link from 'next/link';
import { IconButton } from '@/components/ui/IconButton';
import { useI18n } from '@/i18n/provider';
import { MediaImage } from './MediaImage';
import { CoinPrice } from './PriceTag';

export function ContinueWatchingCard({
  item,
  href,
  onClick,
  onRemove,
}: {
  item: Pick<PlaybackContinueItem, 'series' | 'episode' | 'resume' | 'access'>;
  href: string;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  const { t, format } = useI18n();
  const { series, episode, resume, access } = item;
  const isNext = resume.reason === 'NEXT_EPISODE';
  const duration = episode.durationMs ?? 0;
  const film = series.contentType === 'FILM';
  const short = film ? t('access.film') : t('access.episodeShort', { n: episode.number });
  const spoken = film ? short : t('access.episode', { n: episode.number });
  const line = isNext
    ? t('access.nextUp', { episode: short })
    : duration > 0
      ? `${short} · ${t('access.timeLeft', { time: format.duration(duration - resume.positionMs) })}`
      : short;

  return (
    <div className="relative w-37 md:w-55">
      <Link href={href} onClick={onClick} className="group block rounded-frame outline-offset-4">
        {/* Read as one sentence. Not an aria-label: the name has to contain the words people see (WCAG 2.5.3). */}
        <span className="sr-only">{`${t('access.resume', { title: series.title, episode: spoken })}, ${line}`}</span>
        <span className="relative block aspect-poster overflow-hidden rounded-frame bg-surface-2">
          <MediaImage
            image={episode.thumbnail ?? series.poster}
            alt=""
            sizes="(min-width: 840px) 220px, 148px"
          />
          <span className="absolute inset-0 scrim-bottom" />
          <span className="absolute start-3 bottom-4 grid size-10 place-items-center rounded-full bg-black/48 text-media-icon">
            {access.canWatch ? (
              <Play size={20} className="fill-current" aria-hidden />
            ) : (
              <Lock size={18} strokeWidth={1.75} aria-hidden />
            )}
          </span>
          {!access.canWatch && access.price !== null && (
            <span className="absolute end-3 bottom-6">
              <CoinPrice amount={access.price} compact />
            </span>
          )}
          {!isNext && duration > 0 && (
            <span className="absolute inset-x-0 bottom-0 h-[3px] bg-track">
              <span
                className="block h-full bg-played"
                style={{ width: `${Math.round((resume.positionMs / duration) * 100)}%` }}
              />
            </span>
          )}
        </span>
        <span aria-hidden className="mt-2 line-clamp-1 type-title-sm" dir="auto">
          {series.title}
        </span>
        <span aria-hidden className="mt-0.5 block text-caption text-fg-muted tabular-nums">
          {line}
        </span>
      </Link>
      {onRemove && (
        <span className="absolute end-1 top-1">
          <IconButton
            icon={X}
            size="sm"
            variant="media"
            label={t('common.remove', { name: series.title })}
            onClick={onRemove}
          />
        </span>
      )}
    </div>
  );
}
