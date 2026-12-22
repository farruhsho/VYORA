'use client';

import type { AdEligibility, EpisodeListItem, SeriesDetails, SeriesResume } from '@platform/contracts';
import { walletRoutes } from '@platform/contracts/dist/routes/wallet.routes';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { ChevronRight, Lock } from 'lucide-react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { useState } from 'react';
import { EpisodeGrid, hasSeveralPrices } from '@/components/media/EpisodeGrid';
import { EpisodeTile } from '@/components/media/EpisodeTile';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { routes } from '@/config/routes';
import { MONEY_KEY } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import type { Episodes } from './useEpisodes';

const api = apiFor({ wallet: walletRoutes });

const GRID = 'grid grid-cols-4 gap-0.5 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-9';
const NUMBERS = 'grid-cols-6 gap-1 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12';
/** Up to here every episode is a still; a longer series gets numbered squares in ranges (QUALITY_BAR, SCREENS V08). */
export const STILLS_UP_TO = 30;

/**
 * Contact sheet of the series (V08, V09): the episode to go on with comes first, what was watched stands behind one
 * button, and the closed part has a heading with the reason instead of a lock on every sentence. A long series is a
 * grid of numbers in ranges, opened at the range of that episode.
 */
export function EpisodesPanel({
  series,
  query,
  resume,
  denied,
  everything = false,
  target,
}: {
  series: SeriesDetails;
  query: UseQueryResult<Episodes>;
  resume: SeriesResume | null;
  denied?: string;
  /** The page with all episodes does not hide the watched ones. */
  everything?: boolean;
  /** "Go to episode" (V09): a new object shows this episode, also when it was hidden. */
  target?: { number: number };
}) {
  const { t, path } = useI18n();
  const [showWatched, setShowWatched] = useState(everything);
  const [asked, setAsked] = useState(target);
  if (asked !== target) {
    setAsked(target);
    if (target) setShowWatched(true);
  }
  if (series.episodeCount === 0 || denied) return null;
  const long = (query.data?.items.length ?? series.episodeCount) > STILLS_UP_TO;

  if (!query.data) {
    // The same grid without the state of this person. These links are in the HTML, and they work without any script.
    return (
      <div className="pt-10">
        {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} compact />}
        <ol className={long ? clsx('grid px-4 md:px-8', NUMBERS) : GRID}>
          {Array.from({ length: Math.min(series.episodeCount, STILLS_UP_TO) }, (_, index) => (
            <li key={index}>
              <Link
                href={path(routes.episode(series, index + 1))}
                prefetch={false}
                className={clsx(
                  'bg-surface-2 type-title-md text-fg-muted tabular-nums hover:bg-surface-3',
                  long
                    ? 'grid aspect-square min-h-14 place-items-center rounded-control'
                    : 'block aspect-cover px-2 pt-1 outline-offset-[-2px]!',
                )}
              >
                <span className="sr-only">{t('access.episode', { n: index + 1 })}</span>
                <span aria-hidden>{index + 1}</span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  const { items, freeEpisodeCount } = query.data;
  const open = items.filter((episode) => episode.access.canWatch);
  const closed = items.filter((episode) => !episode.access.canWatch);
  const start = open.findIndex((episode) => episode.number === resume?.number);
  // One episode alone is not worth a button.
  const hidden = !showWatched && start > 1 ? open.slice(0, start) : [];
  const shown = open.slice(hidden.length);
  const severalPrices = hasSeveralPrices(closed);
  const current = resume && resume.reason !== 'START' ? resume.number : undefined;
  const select = (episode: EpisodeListItem) =>
    track('episode_tile_click', {
      seriesId: series.id,
      episodeId: episode.id,
      locked: !episode.access.canWatch,
    });
  const tile = (episode: EpisodeListItem, index: number) => (
    <li key={episode.id}>
      <EpisodeTile
        episode={episode}
        isCurrent={episode.number === current}
        showPrice={severalPrices}
        href={path(routes.episode(series, episode.number))}
        onSelect={() => select(episode)}
        priority={index < 4}
      />
    </li>
  );

  return (
    <div className="pt-1">
      <div
        className={clsx(
          'flex flex-wrap items-center justify-between gap-x-4 px-4 md:px-8',
          hidden.length > 0 ? 'min-h-11' : 'py-1',
        )}
      >
        <p className="text-body-sm text-fg-muted" data-testid="app-series-free">
          {freeEpisodeCount >= items.length
            ? t('viewer.allFree')
            : freeEpisodeCount > 0
              ? t('viewer.firstFree', { n: freeEpisodeCount })
              : ''}
        </p>
        {hidden.length > 0 && (
          <Button
            variant="link"
            label={t('viewer.showRange', { from: hidden[0]!.number, to: hidden.at(-1)!.number })}
            onClick={() => setShowWatched(true)}
            testId="app-show-watched"
          />
        )}
      </div>
      {long ? (
        <div className="px-4 pt-1 md:px-8" data-testid="app-episode-grid">
          <EpisodeGrid
            episodes={hidden.length > 0 ? items.filter((episode) => !hidden.includes(episode)) : items}
            currentNumber={current}
            variant="number"
            rangeSize={STILLS_UP_TO}
            className={NUMBERS}
            href={(episode) => path(routes.episode(series, episode.number))}
            onSelect={select}
            target={target}
          />
        </div>
      ) : (
        <ol className={GRID} data-testid="app-episode-grid">
          {shown.map(tile)}
          {closed.length > 0 && (
            <ClosedHeading series={series} closed={closed} severalPrices={severalPrices} />
          )}
          {closed.map((episode) => tile(episode, 9))}
        </ol>
      )}
    </div>
  );
}

/** A full row of the grid between the free and the closed stills, so neither row is broken on a phone. */
function ClosedHeading({
  series,
  closed,
  severalPrices,
}: {
  series: SeriesDetails;
  closed: readonly EpisodeListItem[];
  severalPrices: boolean;
}) {
  const { t, path } = useI18n();
  const first = closed[0]!;
  const last = closed.at(-1)!;
  const { price } = first.access;
  const premium = closed.every(({ access }) => access.label === 'PREMIUM' || access.label === 'EARLY');
  // The free way (brief 6): one rewarded ad opens one episode. Only when the server offers it to this person now.
  const offer = useAdUnlockOffer(premium ? undefined : first.id);
  const byAd = offer.data?.isEligible ? offer.data.quota.dailyLimit : undefined;
  const name =
    closed.length === 1
      ? t('access.episode', { n: first.number })
      : t('viewer.episodeRange', { from: first.number, to: last.number });
  return (
    <li className="col-span-full flex flex-col justify-center gap-1 px-4 py-3">
      <Lock size={20} strokeWidth={1.75} className="text-accent-fg" aria-hidden />
      <p className="type-title-md">
        {premium
          ? t('viewer.closedPremium', { episodes: name })
          : price !== null && !severalPrices
            ? t('viewer.closedPrice', { episodes: name, price: t('common.coins', { n: price }) })
            : t('viewer.closed', { episodes: name })}
      </p>
      {byAd !== undefined && (
        <p className="text-body-sm text-fg-muted" data-testid="app-series-free-by-ad">
          {t('viewer.closedFreeByAd', { limit: byAd })}
        </p>
      )}
      <Link
        href={path(routes.episode(series, first.number))}
        className="inline-flex min-h-11 items-center gap-0.5 text-label-lg text-accent-fg hover:underline"
      >
        {t('viewer.howToOpen')}
        <ChevronRight size={16} strokeWidth={2} className="flip-rtl shrink-0" aria-hidden />
      </Link>
    </li>
  );
}

/**
 * May this person open `episodeId` with a rewarded ad right now (BR-216, BR-757). The same question the locked sheet
 * asks: it answers NOT_OFFERED while guest unlocks are off or the policy refuses this person, and a limit reason when
 * today's ads are used. Under MONEY_KEY: an unlock invalidates it.
 */
function useAdUnlockOffer(episodeId: string | undefined) {
  const { status } = useSession();
  return useQuery<AdEligibility>({
    queryKey: [...MONEY_KEY, 'ad-unlock', status, episodeId],
    queryFn: ({ signal }) =>
      api.wallet.getAdEligibility({ query: { purpose: 'CONTENT_UNLOCK', episodeId: episodeId! } }, { signal }),
    enabled: episodeId !== undefined && (status === 'user' || status === 'guest'),
    staleTime: 30_000,
  });
}
