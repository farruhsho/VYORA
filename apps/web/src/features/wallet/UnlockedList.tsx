'use client';

import type { UnlockSeriesPage, UnlockedEpisode } from '@platform/contracts';
import { ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useId, useState } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { authPaths } from '@/features/auth/addresses';
import { LoadMore } from '@/features/library/LoadMore';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useUnlockedEpisodes, useUnlockedSeries } from './queries';

type SeriesItem = UnlockSeriesPage['items'][number];

/** V19 "Unlocked": what the person owns, by series, and how each episode was opened. */
export function UnlockedList() {
  const { t, path } = useI18n();
  const { status } = useSession();
  const query = useUnlockedSeries();

  if (status === 'guest') {
    const here = path(routes.unlocked);
    return (
      <EmptyState
        title={t('access.unlockedGuestTitle')}
        body={t('access.unlockedGuestBody')}
        action={{ label: t('auth.createAccount'), href: path(authPaths.register(here, 'library')) }}
        secondaryAction={{ label: t('nav.signIn'), href: path(authPaths.login(here, 'library')) }}
      />
    );
  }

  return (
    <QueryView
      query={query}
      skeleton={
        <LoadingRegion className="grid max-w-190 gap-4">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} shape="row" />
          ))}
        </LoadingRegion>
      }
    >
      {(data) => {
        const items = data.pages.flatMap((page) => page.items);
        if (items.length === 0) {
          return (
            <EmptyState
              title={t('access.unlockedEmptyTitle')}
              body={t('access.unlockedEmptyBody')}
              action={{ label: t('access.browseSeries'), href: path(routes.discover) }}
            />
          );
        }
        return (
          <div className="grid max-w-190 gap-8">
            <ul
              className="divide-y divide-line-subtle border-y border-line-subtle"
              data-testid="app-unlocked"
            >
              {items.map((item) => (
                <SeriesRow key={item.series.id} item={item} />
              ))}
            </ul>
            <LoadMore query={query} />
          </div>
        );
      }}
    </QueryView>
  );
}

function SeriesRow({ item }: { item: SeriesItem }) {
  const { t, format } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const { series, episodeCount, lastUnlockedAt } = item;
  const film = series.contentType === 'FILM';
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-control px-3 py-3 text-start hover:bg-hover"
      >
        <span className="relative block aspect-poster w-14 shrink-0 overflow-hidden rounded-frame bg-(--vy-poster-placeholder)">
          <MediaImage image={series.poster} alt="" sizes="56px" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block type-title-sm [overflow-wrap:anywhere]" dir="auto">
            {series.title}
          </span>
          <span className="block text-body-sm text-fg-muted">
            {film ? t('access.filmUnlocked') : t('access.episodesUnlocked', { n: episodeCount })}
            {' · '}
            {format.date(lastUnlockedAt, 'day')}
          </span>
        </span>
        <ChevronDown
          size={20}
          strokeWidth={1.75}
          className={clsx(
            'shrink-0 text-fg-subtle transition-transform duration-(--vy-duration-base) ease-standard',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      <div id={id} hidden={!open}>
        {open && <Episodes item={item} />}
      </div>
    </li>
  );
}

const SOURCE = {
  COINS: 'access.sourceCoins',
  PROMO: 'access.sourcePromo',
  ADMIN: 'access.sourceAdmin',
  POLICY_GRANDFATHER: 'access.sourceKept',
  MERGE: 'access.sourceMerge',
  REWARDED_AD: 'access.sourceAd',
} as const satisfies Record<UnlockedEpisode['source'], string>;

function Episodes({ item }: { item: SeriesItem }) {
  const { t, format, path } = useI18n();
  const query = useUnlockedEpisodes(item.series.id, true);
  return (
    <div className="pb-4 ps-[4.5rem]">
      <QueryView
        query={query}
        compact
        skeleton={
          <LoadingRegion className="grid gap-2">
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(data) => (
          <>
            <ul className="grid gap-1">
              {data.pages
                .flatMap((page) => page.items)
                .map(({ episode, source, coinsSpent, unlockedAt, accessUntil }) => (
                  <li key={episode.id}>
                    <Link
                      href={path(routes.episode(item.series, episode.number))}
                      className="-mx-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-control px-3 py-2 hover:bg-hover"
                    >
                      <span className="text-body-md">
                        {item.series.contentType === 'FILM'
                          ? t('access.film')
                          : t('access.episode', { n: episode.number })}
                      </span>
                      <Badge label={t(SOURCE[source])} />
                      <span className="ms-auto text-body-sm text-fg-muted tabular-nums">
                        {coinsSpent > 0 && `${t('common.coins', { n: coinsSpent })} · `}
                        {accessUntil
                          ? t('access.openUntil', { date: format.date(accessUntil, 'dateTime') })
                          : format.date(unlockedAt, 'day')}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
            <LoadMore query={query} />
          </>
        )}
      </QueryView>
    </div>
  );
}
