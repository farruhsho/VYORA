'use client';

import type { EpisodePage } from '@platform/contracts';
import { ChevronRight, ListVideo, Maximize, Minimize } from 'lucide-react';
import { clsx } from 'clsx';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EpisodeGrid } from '@/components/media/EpisodeGrid';
import { PlayerPager } from '@/components/player/PlayerPager';
import { EpisodesSheet } from '@/components/player/sheets';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/IconButton';
import { routes } from '@/config/routes';
import { SITE } from '@/config/site';
import { useEpisodes } from '@/features/series/useEpisodes';
import {
  useFavorite,
  useFollow,
  useLike,
  useSeriesState,
  useShare,
} from '@/features/series/useSeriesActions';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { CALM, PHONE, useMediaQuery } from '@/lib/utils/useMediaQuery';
import { ActionRail } from './ActionRail';
import { NextEpisodeCard, TheEndCard } from './EndCards';
import { isDirectVisit, leaveWatch } from './entry';
import { EpisodeStage, type StageEpisode } from './EpisodeStage';
import { EpisodeText } from './EpisodeText';
import { PlayerTopBar } from './PlayerTopBar';
import { ReelBar, ReelCaption } from './ReelCaption';
import { usePlayerSettings } from './usePlayerSettings';

type Entry = StageEpisode & { number: number };

const numberOf = (pathname: string): number | undefined => {
  const match = /\/ep\/(\d+)$/.exec(pathname);
  return match ? Number(match[1]) : undefined;
};

/**
 * V10 and V31: a series as a strip of episodes, or one film. The address follows the strip without loading the page
 * again. On a phone the player fills the screen at once, also for somebody who opened the address itself (founder,
 * 2026-12-20): the text of the page stays under it for search engines and for wide screens.
 */
export function WatchScreen({ page }: { page: EpisodePage }) {
  const { t, path } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const settings = usePlayerSettings();
  const calm = useMediaQuery(CALM);
  const phone = useMediaQuery(PHONE);
  const share = useShare();
  const { series } = page;
  const film = series.contentType === 'FILM';
  const seriesPath = path(routes.series(series));

  const [direct] = useState(isDirectVisit);
  useEffect(() => leaveWatch, []);
  useEffect(() => {
    document.documentElement.dataset.immersive = 'full';
    return () => {
      delete document.documentElement.dataset.immersive;
    };
  }, []);

  // ---- the strip ----
  const list = useEpisodes(series.id);
  const state = useSeriesState(series.id);
  const entries = useMemo<Entry[]>(() => {
    if (list.data && list.data.items.length > 0) {
      return list.data.items.map(({ id, number, title, thumbnail, access }) => ({
        id,
        number,
        title,
        still: thumbnail,
        canWatch: access.canWatch,
      }));
    }
    // Until the list is here: the episode of the page and its neighbours. Their right to watch is not known.
    return [page.previous, page.episode, page.next]
      .filter((ref) => ref !== null)
      .map(({ id, number, title, thumbnail }) => ({
        id,
        number,
        title,
        still: thumbnail,
        canWatch: number === page.episode.number && page.isFree ? true : undefined,
      }));
  }, [list.data, page]);

  // The address is right when somebody comes back to this page: the strip may have moved since it was loaded.
  const [number, setNumber] = useState(() => numberOf(pathname) ?? page.episode.number);
  const found = entries.findIndex((entry) => entry.number === number);
  const index = Math.max(
    0,
    found >= 0 ? found : entries.findIndex((entry) => entry.number === page.episode.number),
  );
  const current = entries[index]!;
  const [ended, setEnded] = useState<number | null>(null);

  const go = useCallback(
    (target: number) => {
      const entry = entries[target];
      if (!entry) return;
      setNumber(entry.number);
      setEnded(null);
      window.history.replaceState(null, '', path(routes.episode(series, entry.number)));
    },
    [entries, path, series],
  );
  const name = (entry: Entry) => t('access.episode', { n: entry.number });
  // The strip moves without loading a page: the name of the tab follows the address, also back to the first episode.
  useEffect(() => {
    const name = film
      ? t('viewer.watchFilm', { title: series.title })
      : t('viewer.episodeOf', { title: series.title, n: number });
    document.title = `${name} · ${SITE.name}`;
  }, [film, number, series.title, t]);

  const onEnded = (position: number) => {
    const next = entries[position + 1];
    // The reason why it is closed is the next thing to see, not a countdown to it.
    if (next?.canWatch === false) go(position + 1);
    else setEnded(entries[position]!.number);
  };

  // ---- what a person does with the series ----
  const ids = { seriesId: series.id, episodeId: current.id };
  // The list says whether this person liked the episode (K-015). Until it is here the heart likes, and the answer shows
  // the state. The count follows the heart from the number the list gave.
  const listed = list.data?.items.find((item) => item.id === current.id);
  const liked = useLike(ids, listed?.isLiked);
  const like = {
    ...liked,
    count: listed ? listed.likeCount - Number(listed.isLiked) + Number(liked.on) : undefined,
  };
  const favorite = useFavorite(series.id, state.data?.isFavorite);
  const follow = useFollow(series.id, state.data?.isFollowing);
  const shareIt = () =>
    void share({
      url: film ? seriesPath : path(routes.episode(series, current.number)),
      title: series.title,
      seriesId: series.id,
      episodeId: current.id,
    });
  const actions = <ActionRail series={series} like={like} favorite={favorite} onShare={shareIt} />;
  const openEpisodes = () => {
    track('episode_list_open', { seriesId: series.id, source: 'player' });
    setSheet(true);
  };

  // ---- episodes: a sheet on a phone, a panel beside the player on a wide screen ----
  const asked = useSearchParams().get('sheet');
  const [sheet, setSheet] = useState(asked === 'episodes');
  const pick = (chosen: number) => {
    const target = entries.findIndex((entry) => entry.number === chosen);
    track('episode_tile_click', {
      seriesId: series.id,
      episodeId: entries[target]?.id ?? current.id,
      locked: entries[target]?.canWatch === false,
    });
    go(target);
    setSheet(false);
  };

  const frame = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const changed = () => setWide(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen?.().catch(() => {});
  };

  // Somebody who opened the address itself goes back to the page of the series: there is nothing behind it on the site.
  const back = direct ? undefined : () => router.back();

  const card = (position: number) => {
    const entry = entries[position]!;
    if (ended !== entry.number) return undefined;
    const next = entries[position + 1];
    if (next) {
      const ref = { seriesId: series.id, episodeId: next.id };
      return (
        <NextEpisodeCard
          number={next.number}
          title={next.title}
          still={next.still}
          auto={settings.autoplay && !calm}
          onNext={(automatic) => {
            if (automatic) track('autoplay_next', { ...ref, cancelled: false });
            else track('next_episode_click', ref);
            go(position + 1);
          }}
          onCancel={() => {
            track('autoplay_next', { ...ref, cancelled: true });
            setEnded(null);
          }}
        />
      );
    }
    return (
      <TheEndCard
        title={t(film ? 'player.filmEnd' : 'player.seriesEnd')}
        body={
          film
            ? undefined
            : t(series.completion === 'COMPLETED' ? 'player.seriesDone' : 'player.seriesGoesOn')
        }
        primary={{ label: t('player.moreStories'), href: path(routes.discover) }}
        secondary={{ label: t(film ? 'access.backToFilm' : 'access.backToSeries'), href: seriesPath }}
      />
    );
  };

  return (
    <div className="media-compact player-frame:px-8 player-frame:pb-12">
      <div className="player-frame:flex player-frame:justify-center player-frame:gap-6 player-frame:pt-2 player-frame:lg:gap-8">
        <div
          ref={frame}
          className={clsx(
            'relative bg-canvas player-frame:me-18 player-frame:h-[calc(100dvh-var(--vy-size-topbar-height)-1.5rem)] player-frame:bg-transparent',
            'fullscreen:me-0! fullscreen:grid fullscreen:h-dvh! fullscreen:place-items-center fullscreen:bg-canvas',
            'player-full:fixed player-full:inset-0 player-full:z-(--vy-z-player-controls) player-full:h-dvh',
          )}
          data-testid="app-watch"
          data-full
        >
          <div className="h-full player-frame:aspect-cover">
            <PlayerPager
              label={series.title}
              items={entries}
              itemKey={(entry) => String(entry.number)}
              index={index}
              onIndexChange={go}
              aside={actions}
              renderItem={(entry, slot) => {
                const position = entries.indexOf(entry);
                const next = entries[position + 1];
                return (
                  <EpisodeStage
                    {...slot}
                    series={series}
                    episode={entry}
                    freeEpisodeCount={list.data?.freeEpisodeCount}
                    settings={settings}
                    source="series"
                    onLike={() => !like.on && like.set(true)}
                    onEnded={() => onEnded(position)}
                    card={card(position)}
                    top={
                      <PlayerTopBar
                        title={series.title}
                        href={seriesPath}
                        line={
                          film
                            ? undefined
                            : t('player.position', {
                                n: entry.number,
                                total: list.data?.totalCount ?? series.episodeCount,
                              })
                        }
                        onBack={back}
                      />
                    }
                    rail={
                      <span className="contents player-frame:hidden">
                        <ActionRail series={series} like={like} favorite={favorite} onShare={shareIt}>
                          {!film && (
                            <IconButton
                              icon={ListVideo}
                              variant="rail"
                              label={t('player.episodes')}
                              caption={t('player.episodes')}
                              hasPopup="dialog"
                              onClick={openEpisodes}
                              testId="app-rail-episodes"
                            />
                          )}
                        </ActionRail>
                      </span>
                    }
                    caption={
                      <ReelCaption
                        poster={series.poster}
                        title={series.title}
                        href={seriesPath}
                        follow={follow}
                        line={
                          <span className="inline-flex max-w-full items-center gap-2">
                            <span className="truncate">
                              {film
                                ? t('access.film')
                                : entry.title
                                  ? `${name(entry)}. ${entry.title}`
                                  : name(entry)}
                            </span>
                            {series.isAiGenerated && (
                              <Badge variant="ai" label={t('common.aiGenerated')} onMedia />
                            )}
                          </span>
                        }
                        // The page knows the text of the episode it was opened with.
                        description={entry.number === page.episode.number ? page.recap : null}
                        descriptionLanguage={page.textLanguage}
                        tags={series.genres}
                        facts={{
                          // The place in a Top-10 from the ranking of the catalog; nothing without it.
                          topRank: page.topRank,
                          badges: series.badges,
                          access: list.data?.items.find((item) => item.number === entry.number)?.access,
                          genre: series.genres[0],
                        }}
                        extra={
                          next && (
                            <button
                              type="button"
                              className="-mx-1 mt-1 inline-flex min-h-11 items-center gap-1 rounded-control px-1 text-label-lg text-media-fg"
                              data-testid="app-next-episode"
                              onClick={() => {
                                track('next_episode_click', { seriesId: series.id, episodeId: next.id });
                                go(position + 1);
                              }}
                            >
                              {t('player.next')}
                              <ChevronRight size={20} strokeWidth={2} className="flip-rtl" aria-hidden />
                            </button>
                          )
                        }
                      />
                    }
                    below={
                      phone ? (
                        <ReelBar
                          safe
                          label={
                            film
                              ? t('access.backToFilm')
                              : `${t('player.position', {
                                  n: entry.number,
                                  total: list.data?.totalCount ?? series.episodeCount,
                                })} · ${t('viewer.allEpisodes')}`
                          }
                          href={film ? seriesPath : undefined}
                          onClick={film ? undefined : openEpisodes}
                          testId="app-watch-episodes-bar"
                        />
                      ) : undefined
                    }
                    controls={
                      <>
                        {!film && (
                          // On a phone the list is in the action column; from 840 px that column stands beside the
                          // frame, and up to 1200 px no panel of episodes does.
                          <span className="player-full:hidden lg:hidden">
                            <IconButton
                              icon={ListVideo}
                              variant="player"
                              directional
                              label={t('player.episodes')}
                              hasPopup="dialog"
                              onClick={openEpisodes}
                              testId="app-player-episodes"
                            />
                          </span>
                        )}
                        <span className="player-full:hidden">
                          <IconButton
                            icon={wide ? Minimize : Maximize}
                            variant="player"
                            label={t(wide ? 'player.leaveFullScreen' : 'player.fullScreen')}
                            onClick={toggleFullScreen}
                            testId="app-player-fullscreen"
                          />
                        </span>
                      </>
                    }
                  />
                );
              }}
            />
          </div>
        </div>
        {!film && list.data && (
          <aside
            aria-label={t('player.episodes')}
            className="hidden h-[calc(100dvh-var(--vy-size-topbar-height)-1.5rem)] w-90 shrink-0 overflow-y-auto overscroll-contain rounded-card bg-surface-1 p-4 player-frame:lg:block"
          >
            <h2 className="type-title-md">{t('player.episodes')}</h2>
            <p className="mt-1 mb-4 text-body-sm text-fg-muted">
              {t('viewer.episodesFree', {
                n: list.data.totalCount,
                free: list.data.freeEpisodeCount,
              })}
            </p>
            <EpisodeGrid
              episodes={list.data.items}
              currentNumber={current.number}
              onSelect={(episode) => pick(episode.number)}
            />
          </aside>
        )}
      </div>

      <p className="sr-only" role="status">
        {film ? '' : t('player.nowPlaying', { n: current.number, title: series.title })}
      </p>
      <EpisodeText page={page} number={current.number} />

      {!film && (
        <EpisodesSheet
          open={sheet}
          onClose={() => setSheet(false)}
          seriesTitle={series.title}
          episodes={list.data?.items ?? []}
          currentNumber={current.number}
          onSelect={(episode) => pick(episode.number)}
        />
      )}
    </div>
  );
}
