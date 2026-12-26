'use client';

import type { FeedFeedbackKind, FeedItem, FeedMode, FeedPage } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { ChevronRight, Ellipsis, EyeOff, Play, Search, ThumbsDown } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { PlayerPager, type PagerSlot } from '@/components/player/PlayerPager';
import { EpisodesSheet } from '@/components/player/sheets';
import { OfflineBanner } from '@/components/shell/OfflineBanner';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { authPaths } from '@/features/auth/addresses';
import { useEpisodes } from '@/features/series/useEpisodes';
import { useFavorite, useFollow, useLike, useShare } from '@/features/series/useSeriesActions';
import { ActionRail } from '@/features/watch/ActionRail';
import { NextEpisodeCard, TheEndCard } from '@/features/watch/EndCards';
import { EpisodeStage } from '@/features/watch/EpisodeStage';
import { PlayerWordmark } from '@/features/watch/PlayerTopBar';
import { ReelBar, ReelCaption } from '@/features/watch/ReelCaption';
import { usePlayerSettings, type PlayerSettings } from '@/features/watch/usePlayerSettings';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { CALM, useMediaQuery } from '@/lib/utils/useMediaQuery';
import { useOnline } from '@/lib/utils/useOnline';

const api = apiFor({ catalog: catalogRoutes });
const MODES = ['FOLLOWING', 'FOR_YOU', 'TRENDING'] as const satisfies readonly FeedMode[];

/** Where each strip stands, so that coming back from a series shows the same picture. Lives as long as the page. */
const places = new Map<FeedMode, number>();

type Entry = FeedItem & { page: FeedPage };

/** V02: endless full-screen episodes. One swipe is one item; what cannot be watched says why (BR-912). */
export function FeedScreen() {
  const { t, locale, path } = useI18n();
  const session = useSession();
  const asked = useSearchParams().get('mode');
  const mode = MODES.find((known) => known.toLowerCase() === asked) ?? 'FOR_YOU';
  const [allLanguages, setAllLanguages] = useState(false);
  const needsAccount = mode === 'FOLLOWING' && session.status === 'guest';

  const feed = useInfiniteQuery({
    queryKey: ['feed', mode, locale.code, allLanguages],
    queryFn: ({ pageParam, signal }) =>
      api.catalog.getFeed(
        { query: { mode, locale: locale.code, allLanguages, cursor: pageParam } },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: session.ready && !needsAccount,
    // A new answer is a new order: the strip would change under the finger.
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });

  useEffect(() => {
    document.documentElement.dataset.immersive = 'feed';
    return () => {
      delete document.documentElement.dataset.immersive;
    };
  }, []);

  const items = useMemo<Entry[]>(() => {
    const seen = new Set<string>();
    return (feed.data?.pages ?? []).flatMap((page) =>
      page.items.flatMap((item) => {
        if (seen.has(item.episode.id)) return [];
        seen.add(item.episode.id);
        return [{ ...item, page }];
      }),
    );
  }, [feed.data]);

  const error = session.status === 'error' ? session.error : feed.error;
  let body: ReactNode;
  if (needsAccount) {
    body = (
      <Message>
        <EmptyState
          title={t('viewer.followingGuestTitle')}
          body={t('viewer.followingGuestBody')}
          action={{
            label: t('viewer.createAccount'),
            variant: 'primary',
            href: path(authPaths.register(path(routes.feed(mode)), 'follow')),
          }}
        />
      </Message>
    );
  } else if (items.length > 0) {
    body = (
      <Strip
        key={`${mode}-${allLanguages}`}
        mode={mode}
        items={items}
        more={feed.hasNextPage && !feed.isFetching && !feed.isError ? feed.fetchNextPage : undefined}
      />
    );
  } else if (error) {
    body = (
      <Message>
        <ErrorState
          error={error}
          onRetry={() => (session.status === 'error' ? session.retry() : void feed.refetch())}
        />
      </Message>
    );
  } else if (feed.data) {
    body = (
      <Message>
        {mode === 'FOLLOWING' ? (
          <EmptyState
            title={t('viewer.followingEmptyTitle')}
            body={t('viewer.followingEmptyBody')}
            action={{ label: t('viewer.discoverTitle'), href: path(routes.discover) }}
          />
        ) : (
          <EmptyState
            title={t('viewer.feedEmptyTitle')}
            body={t('viewer.feedEmptyBody')}
            action={
              allLanguages
                ? { label: t('viewer.discoverTitle'), href: path(routes.discover) }
                : { label: t('viewer.allLanguages'), onClick: () => setAllLanguages(true) }
            }
            secondaryAction={{ label: t('viewer.addLanguage'), href: path('/settings/language') }}
          />
        )}
      </Message>
    );
  } else {
    body = (
      <LoadingRegion className="grid size-full place-items-center bg-locked">
        <Spinner size={32} />
      </LoadingRegion>
    );
  }

  return (
    <div className="media-compact player-frame:flex player-frame:justify-center player-frame:pt-2">
      <h1 className="sr-only">{t('nav.forYou')}</h1>
      <div
        className="bg-canvas player-full:fixed player-full:inset-0 player-frame:me-18 player-frame:h-[calc(100dvh-var(--vy-size-topbar-height)-1.5rem)] player-frame:bg-transparent low:z-(--vy-z-player-controls)"
        data-testid="app-feed"
      >
        {/* On a phone the strip fills the screen: no top bar and no tabs, the bar below the picture keeps the home indicator free. */}
        <div className="relative h-full player-frame:aspect-cover">
          {body}
          {items.length === 0 && (
            <OfflineBanner className="absolute inset-x-3 top-14 z-10 player-full:top-[calc(env(safe-area-inset-top,0px)+5.5rem)]" />
          )}
          {/* One bar for the whole strip: it stays while the pictures pass below it. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 transition-opacity duration-(--vy-duration-fade) in-data-[chrome=hidden]:opacity-0 in-data-[chrome=hidden]:**:pointer-events-none!">
            <PlayerWordmark />
            <div className="relative flex items-center justify-center player-frame:pt-[env(safe-area-inset-top,0px)] low:pt-[env(safe-area-inset-top,0px)] *:pointer-events-auto">
              <Tabs
                label={t('viewer.feedModes')}
                variant="media"
                value={mode}
                items={MODES.map((id) => ({
                  id,
                  label: t(
                    id === 'FOR_YOU'
                      ? 'nav.forYou'
                      : id === 'FOLLOWING'
                        ? 'viewer.feedFollowing'
                        : 'viewer.tabTrending',
                  ),
                }))}
                onChange={(next) =>
                  window.history.replaceState(null, '', path(routes.feed(next as FeedMode)))
                }
              />
              <span className="absolute end-1 player-frame:hidden low:end-[max(0.25rem,env(safe-area-inset-right,0px))]">
                <IconButton
                  icon={Search}
                  variant="player"
                  label={t('nav.search')}
                  href={path(routes.search())}
                />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A state in place of the strip. */
function Message({ children }: { children: ReactNode }) {
  return (
    <div className="grid size-full place-items-center overflow-y-auto bg-surface-1 pt-14 player-full:pt-[calc(env(safe-area-inset-top,0px)+5.5rem)] player-frame:rounded-(--vy-radius-lg) low:pt-14">
      {children}
    </div>
  );
}

function Strip({ mode, items, more }: { mode: FeedMode; items: Entry[]; more: (() => void) | undefined }) {
  const { t } = useI18n();
  const settings = usePlayerSettings();
  const [index, setIndex] = useState(() => Math.min(places.get(mode) ?? 0, items.length - 1));
  const current = items[index]!;
  const since = useRef(0);

  const go = useCallback(
    (target: number) => {
      setIndex((old) => {
        if (target < 0 || target >= items.length || target === old) return old;
        places.set(mode, target);
        return target;
      });
    },
    [items.length, mode],
  );

  const onShown = useEffectEvent(() => {
    track('feed_impression', {
      seriesId: current.series.id,
      episodeId: current.episode.id,
      position: index,
      mode,
      feedSessionId: current.page.feedSessionId,
      weightsVersion: current.page.weightsVersion,
    });
    since.current = Date.now();
  });
  const shown = current.episode.id;
  useEffect(() => onShown(), [shown]);

  return (
    <PlayerPager
      label={t('nav.forYou')}
      items={items}
      itemKey={(item) => item.episode.id}
      index={index}
      onIndexChange={(next) => {
        track('feed_swipe', {
          direction: next > index ? 'NEXT' : 'PREVIOUS',
          dwellMs: Date.now() - since.current,
        });
        go(next);
      }}
      onNearEnd={more}
      aside={<Actions key={current.episode.id} item={current} onGone={() => go(index + 1)} />}
      renderItem={(item, slot) => (
        <FeedEpisode
          {...slot}
          item={item}
          settings={settings}
          isLast={item === items.at(-1)}
          onNext={() => go(items.indexOf(item) + 1)}
        />
      )}
    />
  );
}

/** "Not interested" and "Hide this series": rows of a menu. */
function FeedbackRows({ item, onGone, onDone }: { item: Entry; onGone: () => void; onDone?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const feedback = useFeedback();
  const online = useOnline();
  const send = (kind: FeedFeedbackKind) => {
    onDone?.();
    feedback.mutate(
      { seriesId: item.series.id, kind },
      { onSuccess: () => toast.show({ message: t('viewer.feedbackThanks') }) },
    );
    onGone();
  };
  // Each of them writes a choice down: without a network they wait.
  if (!online) return null;
  return (
    <>
      <MenuRow icon={ThumbsDown} label={t('viewer.notInterested')} onClick={() => send('NOT_INTERESTED')} />
      <MenuRow icon={EyeOff} label={t('viewer.hideSeries')} onClick={() => send('HIDE_SERIES')} />
    </>
  );
}

function Actions({
  item,
  onGone,
  menu: withMenu = true,
}: {
  item: Entry;
  onGone: () => void;
  menu?: boolean;
}) {
  const { t, path } = useI18n();
  const { series, episode } = item;
  const [menu, setMenu] = useState(false);
  const like = useLike({ seriesId: series.id, episodeId: episode.id }, item.isLiked);
  const favorite = useFavorite(series.id, item.isFavorite);
  const share = useShare();
  const online = useOnline();
  // The count came with the list, so it has to follow the tap.
  const count = Math.max(0, item.likeCount + (like.on ? 1 : 0) - (item.isLiked ? 1 : 0));

  return (
    <>
      <ActionRail
        series={series}
        like={{ ...like, count }}
        favorite={favorite}
        onShare={() =>
          void share({
            url: path(
              episode.number === null ? routes.series(series) : routes.episode(series, episode.number),
            ),
            title: series.title,
            seriesId: series.id,
            episodeId: episode.id,
          })
        }
      />
      {withMenu && (
        <IconButton
          icon={Ellipsis}
          variant="rail"
          label={t('viewer.moreActions')}
          hasPopup="dialog"
          expanded={menu}
          // Each of its rows writes a choice down.
          disabled={!online}
          onClick={() => setMenu(true)}
        />
      )}
      <Sheet open={menu} onClose={() => setMenu(false)} title={series.title} media>
        <div className="-mx-2 grid">
          <FeedbackRows item={item} onGone={onGone} onDone={() => setMenu(false)} />
        </div>
      </Sheet>
    </>
  );
}

/** The switcher of the bottom bar in the feed: the episodes load on the first tap, a pick opens the episode page. */
function FeedEpisodes({
  open,
  onClose,
  series,
  currentNumber,
}: {
  open: boolean;
  onClose: () => void;
  series: Entry['series'];
  currentNumber: number;
}) {
  const { path } = useI18n();
  const router = useRouter();
  const [asked, setAsked] = useState(open);
  if (open && !asked) setAsked(true);
  const list = useEpisodes(series.id, asked);
  return (
    <EpisodesSheet
      open={open}
      onClose={onClose}
      seriesTitle={series.title}
      episodes={list.data?.items ?? []}
      currentNumber={currentNumber}
      onSelect={(chosen) => {
        track('episode_tile_click', {
          seriesId: series.id,
          episodeId: chosen.id,
          locked: !chosen.access.canWatch,
        });
        onClose();
        router.push(path(routes.episode(series, chosen.number)));
      }}
    />
  );
}

function MenuRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof EyeOff;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-13 items-center gap-4 rounded-control px-2 text-start text-body-lg hover:bg-hover"
    >
      <Icon size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
      {label}
    </button>
  );
}

function useFeedback() {
  return useMutation({
    mutationFn: (body: { seriesId: string; kind: FeedFeedbackKind }) =>
      api.catalog.sendFeedFeedback({ body }),
    onSuccess: (_done, body) => track('feed_feedback', body),
  });
}

function FeedEpisode({
  item,
  settings,
  isLast,
  onNext,
  ...slot
}: PagerSlot & { item: Entry; settings: PlayerSettings; isLast: boolean; onNext: () => void }) {
  const { t, path, format } = useI18n();
  const router = useRouter();
  const calm = useMediaQuery(CALM);
  const online = useOnline();
  const { series, episode, nextEpisodeNumber: next } = item;
  const film = series.contentType === 'FILM';
  const ids = { seriesId: series.id, episodeId: episode.id };
  const like = useLike(ids, item.isLiked);
  const follow = useFollow(series.id, item.isFollowing);
  const feedback = useFeedback();
  const [ended, setEnded] = useState(false);
  if (ended && !slot.active) setEnded(false);
  const [episodes, setEpisodes] = useState(false);

  const seriesPath = path(routes.series(series));
  const nextPath = next === null ? undefined : path(routes.episode(series, next));
  const what = film
    ? t('access.film')
    : episode.number === null
      ? t('player.trailer')
      : t('access.episode', { n: episode.number });
  // The first item of a feed session can be the episode this person left (BR-905): it says so, with the second.
  const resume =
    item.kind === 'CONTINUE' && episode.number !== null && item.resumePositionMs !== null
      ? { number: episode.number, at: item.resumePositionMs }
      : undefined;

  const card = !ended ? undefined : nextPath && next !== null ? (
    <NextEpisodeCard
      number={next}
      title={null}
      still={series.poster}
      auto={settings.autoplay && !calm}
      onNext={(automatic) => {
        if (automatic) track('autoplay_next', { ...ids, cancelled: false });
        else track('next_episode_click', ids);
        router.push(nextPath);
      }}
      onCancel={() => {
        track('autoplay_next', { ...ids, cancelled: true });
        setEnded(false);
      }}
    />
  ) : (
    <TheEndCard
      title={t(film ? 'player.filmEnd' : 'player.seriesEnd')}
      primary={
        isLast
          ? { label: t('player.moreStories'), href: path(routes.discover) }
          : { label: t('viewer.nextStory'), onClick: onNext }
      }
      secondary={{ label: t(film ? 'access.backToFilm' : 'access.backToSeries'), href: seriesPath }}
    />
  );

  return (
    <EpisodeStage
      {...slot}
      series={series}
      episode={{
        id: episode.id,
        number: episode.number,
        title: episode.title,
        still: episode.thumbnail,
        canWatch: item.access.canWatch,
      }}
      // "Episodes 1–N are free" on a locked item without another way in (K-015).
      freeEpisodeCount={item.freeEpisodeCount}
      settings={settings}
      source="feed"
      top={
        <span className="block h-[calc(env(safe-area-inset-top,0px)+4.75rem)] player-frame:h-14 low:h-14" />
      }
      rail={
        <span className="contents player-frame:hidden">
          <Actions item={item} onGone={onNext} menu={false} />
        </span>
      }
      menuExtra={<FeedbackRows item={item} onGone={onNext} />}
      onLike={() => !like.on && like.set(true)}
      onEnded={() => setEnded(true)}
      card={card}
      onDismissLock={() => {
        track('locked_card_dismiss', ids);
        // Without a network the choice cannot be written down; the strip goes on all the same.
        if (online) feedback.mutate({ seriesId: series.id, kind: 'DISMISS_LOCKED' });
        onNext();
      }}
      caption={
        <ReelCaption
          poster={series.poster}
          title={series.title}
          href={seriesPath}
          follow={follow}
          line={
            <span className="inline-flex max-w-full items-center gap-2">
              {resume ? (
                <Link
                  href={path(routes.episode(series, resume.number))}
                  onClick={() => track('continue_card_click', ids)}
                  className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-media-fg hit-area"
                  data-testid="app-feed-continue"
                >
                  <Play size={16} className="shrink-0 fill-current" strokeWidth={0} aria-hidden />
                  <span className="truncate">
                    {film
                      ? t('viewer.continueFilm')
                      : t('viewer.continueAt', { n: resume.number, time: format.duration(resume.at) })}
                  </span>
                </Link>
              ) : (
                <span className="truncate">{what}</span>
              )}
              {series.isAiGenerated && <Badge variant="ai" label={t('common.aiGenerated')} onMedia />}
            </span>
          }
          description={item.caption}
          tags={series.genres}
          facts={{
            // The place in a Top-10 from the ranking of the catalog; nothing is shown without it.
            topRank: item.topRank,
            badges: series.badges,
            access: item.access,
            genre: series.genres[0],
          }}
          extra={
            nextPath && (
              <Link
                href={nextPath}
                onClick={() => track('next_episode_click', ids)}
                className="-mx-1 mt-1 inline-flex min-h-11 items-center gap-1 rounded-control px-1 text-label-lg"
                data-testid="app-next-episode"
              >
                {t('player.next')}
                <ChevronRight size={20} strokeWidth={2} className="flip-rtl" aria-hidden />
              </Link>
            )
          }
        />
      }
      below={
        <>
          <ReelBar
            safe
            label={
              film
                ? t('access.backToFilm')
                : episode.number === null
                  ? t('viewer.allEpisodes')
                  : `${t('player.position', { n: episode.number, total: series.episodeCount })} · ${t('viewer.allEpisodes')}`
            }
            href={film || episode.number === null ? seriesPath : undefined}
            onClick={film || episode.number === null ? undefined : () => setEpisodes(true)}
            testId="app-feed-series"
          />
          {!film && episode.number !== null && (
            <FeedEpisodes
              open={episodes}
              onClose={() => setEpisodes(false)}
              series={series}
              currentNumber={episode.number}
            />
          )}
        </>
      }
    />
  );
}
