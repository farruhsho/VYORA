'use client';

import type {
  CatalogGenreRef,
  CatalogImage,
  EpisodeAccessState,
  SeriesBadge,
  TopRank,
} from '@platform/contracts';
import {
  ChevronRight,
  Crown,
  Flame,
  Gift,
  ListVideo,
  LockOpen,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { routes } from '@/config/routes';
import type { Toggle } from '@/features/series/useSeriesActions';
import { useI18n } from '@/i18n/provider';

const SHADOW = '[text-shadow:0_1px_2px_rgb(0_0_0/0.6)]';

/**
 * Place of the series in a Top-10, from the ranking of the catalog: `topRank` of the feed item and of the page of an
 * episode. Null or missing: no chip, and no place is made up. `scopeLabel` names a genre list; it is not shown for `all`.
 */
export type { TopRank };

/** What the chips above the name can say, all from the server. */
export interface ReelFacts {
  topRank?: TopRank | null;
  /** NEW, HOT, FREE, PREMIUM of the series card: the server decides them. */
  badges?: readonly SeriesBadge[];
  /** The episode on screen. */
  access?: Pick<EpisodeAccessState, 'label' | 'canWatch'>;
  /** The first genre is shown as a chip. */
  genre?: CatalogGenreRef;
}

const CHIP =
  'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-label-md font-semibold text-media-fg';
const TONE = {
  top: 'bg-linear-to-r from-accent to-premium text-fg-on-accent',
  hot: 'bg-linear-to-r from-like/90 to-accent/80',
  new: 'bg-linear-to-r from-ai/90 to-like/60',
  free: 'bg-linear-to-r from-success-solid/90 to-success-solid/60',
  premium: 'bg-linear-to-r from-premium/90 to-premium/60 text-fg-on-accent',
  open: 'bg-white/18 backdrop-blur-sm',
  genre: 'bg-white/14 backdrop-blur-sm',
} as const;

/** Small chips above the name, as the labels of a feed of short videos: the place in a Top-10, new, free, the genre. */
export function ReelChips({ topRank, badges = [], access, genre }: ReelFacts) {
  const { t, path } = useI18n();
  const chips: { key: string; icon?: LucideIcon; tone: keyof typeof TONE; label: string; href?: string }[] =
    [];
  if (topRank && topRank.position >= 1 && topRank.position <= 10) {
    chips.push({
      key: 'top',
      icon: topRank.position === 1 ? Crown : Flame,
      tone: 'top',
      label:
        topRank.scope === 'all'
          ? t('player.topAll', { n: topRank.position })
          : t('player.topIn', { n: topRank.position, list: topRank.scopeLabel }),
    });
  }
  if (badges.includes('HOT') && !topRank)
    chips.push({ key: 'hot', icon: Flame, tone: 'hot', label: t('access.hot') });
  if (badges.includes('PREMIUM')) {
    chips.push({ key: 'premium', icon: Crown, tone: 'premium', label: t('access.premium') });
  }
  if (badges.includes('NEW')) chips.push({ key: 'new', icon: Sparkles, tone: 'new', label: t('access.new') });
  if (access?.label === 'FREE' || (!access && badges.includes('FREE'))) {
    chips.push({ key: 'free', icon: Gift, tone: 'free', label: t('access.free') });
  } else if (access?.label === 'UNLOCKED' && access.canWatch) {
    chips.push({ key: 'open', icon: LockOpen, tone: 'open', label: t('player.episodeOpen') });
  }
  if (genre)
    chips.push({ key: 'genre', tone: 'genre', label: genre.name, href: path(routes.genre(genre.slug)) });
  if (chips.length === 0) return null;
  return (
    <ul
      className="mb-1.5 flex min-w-0 flex-wrap gap-1.5 [text-shadow:none] low:hidden"
      data-testid="app-reel-chips"
    >
      {chips.slice(0, 3).map(({ key, icon: Icon, tone, label, href }) => (
        <li key={key} className="flex min-w-0">
          {href ? (
            <Link href={href} className={clsx(CHIP, TONE[tone], 'hit-area')} dir="auto">
              {label}
            </Link>
          ) : (
            <span className={clsx(CHIP, TONE[tone])} data-testid={`app-reel-chip-${key}`}>
              {Icon && <Icon size={12} strokeWidth={2.25} className="shrink-0" aria-hidden />}
              <span className="truncate">{label}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface ReelCaptionProps {
  /** The series: its poster in a ring, as the face of the story, and its name. */
  poster: CatalogImage | null;
  title: string;
  href: string;
  /** "Follow" beside the name, until the person follows. */
  follow?: Toggle;
  /** The episode in one line: "Episode 1. The crystal is silent", the AI label. */
  line: ReactNode;
  description?: string | null;
  descriptionLanguage?: string;
  tags?: readonly CatalogGenreRef[];
  /** Under the text once it is open: "Next episode", "Continue at 0:25". */
  extra?: ReactNode;
  /** Chips above the name: Top-10, new, free, genre. */
  facts?: ReelFacts;
}

/**
 * The text at the bottom start of a vertical video, laid out as in a feed of short videos: the face and the name of the
 * series with "Follow", one line about the episode, and "more" that opens the description, the tags and the links. Its
 * width ends before the action column; the player places it there. A phone held sideways leaves out the chips.
 */
export function ReelCaption({
  poster,
  title,
  href,
  follow,
  line,
  description,
  descriptionLanguage,
  tags = [],
  extra,
  facts,
}: ReelCaptionProps) {
  const { t, path } = useI18n();
  const [open, setOpen] = useState(false);
  const more = Boolean(description) || tags.length > 0 || Boolean(extra);

  return (
    <div className="pb-1">
      {facts && <ReelChips {...facts} />}
      <div className="flex min-w-0 items-center gap-2.5">
        <Link href={href} className="shrink-0 rounded-full" tabIndex={-1} aria-hidden>
          {/* A ring in the colours of the brand marks the series as the author of the story. */}
          <span className="block size-10 rounded-full bg-linear-to-tr from-accent to-like p-0.5">
            <span className="relative block size-full overflow-hidden rounded-full border-2 border-black bg-surface-2">
              <MediaImage image={poster} alt="" sizes="40px" />
            </span>
          </span>
        </Link>
        <Link href={href} className={clsx('min-w-0 truncate text-title-sm', SHADOW)} dir="auto">
          {title}
        </Link>
        {follow && !follow.on && (
          <button
            type="button"
            disabled={follow.disabled}
            onClick={() => follow.set(true)}
            className="inline-flex h-8 shrink-0 items-center rounded-control border border-media-fg/80 px-3 text-label-lg text-media-fg [text-shadow:0_1px_2px_rgb(0_0_0/0.4)] hit-area disabled:opacity-40"
            data-testid="app-caption-follow"
          >
            {t('viewer.follow')}
          </button>
        )}
      </div>

      <div className={clsx('mt-1.5 flex min-w-0 items-baseline gap-2 text-body-md text-media-fg', SHADOW)}>
        <div className={clsx('min-w-0', !open && 'truncate')} dir="auto">
          {line}
        </div>
        {more && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 font-semibold text-media-fg-muted hit-area"
            data-testid="app-player-more"
          >
            {t('common.more').toLowerCase()}
            {/* The spoken name starts with the visible word, so voice control finds it (WCAG 2.5.3). */}
            <span className="sr-only">{`: ${t('viewer.moreText')}`}</span>
          </button>
        )}
      </div>

      {open && (
        // Open, the text scrolls inside a part of the frame, so it never pushes the hairline of time out of it.
        <div
          className="mt-1 max-h-[38cqh] overflow-y-auto overscroll-contain"
          data-testid="app-player-description"
        >
          {description && (
            <p className={clsx('text-body-md text-media-fg', SHADOW)} lang={descriptionLanguage} dir="auto">
              {description}
            </p>
          )}
          {tags.length > 0 && (
            <p
              className={clsx(
                'mt-1 flex flex-wrap gap-x-2 text-body-sm font-semibold text-media-fg-muted',
                SHADOW,
              )}
            >
              {tags.slice(0, 4).map((genre) => (
                <Link key={genre.slug} href={path(routes.genre(genre.slug))} className="hit-area" dir="auto">
                  {`#${genre.name}`}
                </Link>
              ))}
            </p>
          )}
          {extra}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-1 text-body-md font-semibold text-media-fg-muted hit-area"
          >
            {t('common.less')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The dark bar under the picture on a phone, where a feed of short videos has its comment field: one rounded field with
 * the main way on from this episode, the list of the series. There are no comments, so none are offered.
 */
export function ReelBar({
  label,
  href,
  onClick,
  safe,
  testId,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
  /** The bar is the last thing on the screen: it keeps the home indicator free. */
  safe?: boolean;
  testId?: string;
}) {
  const className =
    'flex min-h-11 w-full items-center gap-3 rounded-full bg-surface-2 px-4 text-start text-body-md text-fg-muted transition-colors duration-(--vy-duration-fast) hover:bg-surface-3 active:bg-surface-3';
  // "Episode 1 of 3 · All episodes": the action is bright, so the pill reads as a button.
  const cut = label.lastIndexOf(' · ');
  const content = (
    <>
      <ListVideo size={20} strokeWidth={1.75} className="shrink-0 text-fg" aria-hidden />
      <span className="min-w-0 flex-1 truncate" dir="auto">
        {cut >= 0 && label.slice(0, cut + 3)}
        <span className="font-semibold text-fg">{cut >= 0 ? label.slice(cut + 3) : label}</span>
      </span>
      <ChevronRight size={18} strokeWidth={2} className="flip-rtl shrink-0" aria-hidden />
    </>
  );
  return (
    <div
      data-theme="dark"
      className={clsx('bg-canvas px-3 pt-2 pb-2', safe && 'pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]')}
    >
      {href ? (
        <Link href={href} className={className} data-testid={testId}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={className} data-testid={testId}>
          {content}
        </button>
      )}
    </div>
  );
}
