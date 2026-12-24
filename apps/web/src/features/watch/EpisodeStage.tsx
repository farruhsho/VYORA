'use client';

import type { AccessResult, CatalogImage, SeriesCard } from '@platform/contracts';
import { playbackRoutes } from '@platform/contracts/dist/routes/playback.routes';
import { useQuery } from '@tanstack/react-query';
import { Ellipsis, Settings2 } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { LockedEpisodeSheet } from '@/components/media/LockedEpisodeSheet';
import type { PagerSlot } from '@/components/player/PlayerPager';
import { StreamLimit } from '@/components/player/StreamLimit';
import {
  canPictureInPicture,
  OFFLINE_TOP,
  PLAYER_WAKE_EVENT,
  VerticalVideoPlayer,
  type PlayerEvent,
  type PlayerHandle,
} from '@/components/player/VerticalVideoPlayer';
import { OfflineBanner } from '@/components/shell/OfflineBanner';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { ApiError, describeError } from '@/lib/api/errors';
import { useEpisodeDownload } from '@/features/downloads/useEpisodeDownload';
import { usePlayback } from '@/lib/player/usePlayback';
import { useSession } from '@/lib/session/provider';
import { PlayerMenu } from './PlayerMenu';
import type { PlayerSettings } from './usePlayerSettings';

const api = apiFor({ playback: playbackRoutes });
const noChange = () => () => {};

/** The player asked for a token and the server said no: the resolver explains why, in the sheet of the episode. */
const REFUSALS = [
  'ENTITLEMENT_REQUIRED',
  'NOT_PUBLISHED',
  'GEO_BLOCKED',
  'RATING_RESTRICTED',
  'ACCOUNT_RESTRICTED',
] as const;

export interface StageEpisode {
  id: string;
  /** Null for a trailer. */
  number: number | null;
  title: string | null;
  still: CatalogImage | null;
  /** What a list said about the right to watch. Undefined: not known yet, so the resolver is asked first. */
  canWatch: boolean | undefined;
}

export interface EpisodeStageProps extends PagerSlot {
  series: Pick<SeriesCard, 'id' | 'slug' | 'title' | 'poster' | 'rating' | 'contentType'>;
  episode: StageEpisode;
  freeEpisodeCount?: number;
  settings: PlayerSettings;
  /** Where the person watches: for the statistics. */
  source: 'feed' | 'series';
  top: ReactNode;
  rail?: ReactNode;
  caption: ReactNode;
  controls?: ReactNode;
  /**
   * Bar under the picture on a phone, as the comment field of a feed of short videos: the main action of the episode.
   * The picture ends above it, so nothing of the film lies under it.
   */
  below?: ReactNode;
  onExpand?: () => void;
  onLike?: () => void;
  onEnded?: () => void;
  /** Card over the last picture: the next episode, the end of the series. */
  card?: ReactNode;
  /** "Not now" in the feed goes on to the next item. */
  onDismissLock?: () => void;
  onAccess?: (access: AccessResult) => void;
  /** Rows the screen adds at the end of the "more" menu of the player. */
  menuExtra?: ReactNode;
  /** See PlayerMenu: wired to nothing until the backend has its download route. */
  onDownload?: (episodeId: string) => void;
}

/**
 * One episode in the strip of the feed or of a series: it asks for the right to watch, plays, and shows the reason when
 * it may not. Without a right no media is requested at all.
 */
export function EpisodeStage({
  series,
  episode,
  freeEpisodeCount,
  settings,
  source,
  active,
  preload,
  top,
  rail,
  caption,
  controls,
  below,
  onExpand,
  onLike,
  onEnded,
  card,
  onDismissLock,
  onAccess,
  menuExtra,
  onDownload,
}: EpisodeStageProps) {
  const { t, path } = useI18n();
  const { ready, status, error: sessionError, retry: retrySession } = useSession();
  const toast = useToast();
  const download = useEpisodeDownload();
  const downloadError = download.error;
  useEffect(() => {
    if (!downloadError) return;
    toast.show({ message: describeError(t, downloadError).message });
    download.reset();
  }, [downloadError, download, t, toast]);
  const film = series.contentType === 'FILM';
  const near = active || (preload && !settings.dataSaver);

  /** An episode that was on screen keeps its grant while it is a neighbour, so swiping back starts at once. */
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);
  const [refused, setRefused] = useState(false);

  const access = useQuery({
    queryKey: ['playback', 'access', episode.id],
    queryFn: ({ signal }) => api.playback.getEpisodeAccess({ params: { episodeId: episode.id } }, { signal }),
    enabled: ready && near && (refused || episode.canWatch !== true),
  });
  const decision = access.data?.decision.status;
  const allowed = episode.canWatch === true || decision === 'ALLOW';

  const playback = usePlayback({
    episodeId: episode.id,
    enabled: ready && allowed && (near || seen),
    active,
    dataSaver: settings.dataSaver,
  });
  const { grant, error } = playback;
  const code = error instanceof ApiError ? error.code : undefined;
  if (REFUSALS.some((refusal) => refusal === code) && !refused) setRefused(true);

  // An unlock in this path turns the decision to ALLOW while the stage still holds the refusal of the grant: ask again,
  // once for each fresh answer of the server, so a server that still refuses does not cause a loop.
  const stale =
    refused && decision === 'ALLOW' && code !== undefined && REFUSALS.some((refusal) => refusal === code);
  const retriedFor = useRef<number>(0);
  const { retry: retryGrant } = playback;
  useEffect(() => {
    if (!stale || retriedFor.current === access.dataUpdatedAt) return;
    retriedFor.current = access.dataUpdatedAt;
    retryGrant();
  }, [stale, retryGrant, access.dataUpdatedAt]);
  // The fresh grant after that unlock: the refusal is over, so the stage forgets it. Otherwise it would keep asking the
  // resolver for an episode the list already allows, and a later refusal of the grant could not be told from this one.
  if (refused && decision === 'ALLOW' && grant !== null && code === undefined) setRefused(false);

  const [open, setOpen] = useState(true);
  const locked = decision !== 'ALLOW' && (refused || episode.canWatch === false || decision !== undefined);

  // ---- languages: what the person picked in this visit, else what the server picked ----
  const chosenAudio = grant?.audioTracks.find((item) => item.languageCode === settings.audio);
  const audioTrackId = chosenAudio?.id ?? grant?.selectedAudioTrackId ?? null;
  const chosenSubtitles = grant?.subtitleTracks.find((item) => item.languageCode === settings.subtitles);
  const subtitleTrackId =
    settings.subtitles === null ? null : (chosenSubtitles?.id ?? grant?.selectedSubtitleTrackId ?? null);
  const audioLanguage = grant?.audioTracks.find((item) => item.id === audioTrackId)?.languageCode;
  const subtitleLanguage =
    grant?.subtitleTracks.find((item) => item.id === subtitleTrackId)?.languageCode ?? null;

  const lastSubtitles = useRef<string>(undefined);
  useEffect(() => {
    if (subtitleLanguage) lastSubtitles.current = subtitleLanguage;
  }, [subtitleLanguage]);
  const changeSubtitles = (id: string | null) => {
    const language = grant?.subtitleTracks.find((item) => item.id === id)?.languageCode ?? null;
    settings.setSubtitles(language);
    track('subtitle_change', { episodeId: episode.id, language });
  };
  const toggleSubtitles = () => {
    if (subtitleTrackId) return changeSubtitles(null);
    const tracks = grant?.subtitleTracks ?? [];
    const page = document.documentElement.lang;
    const next =
      tracks.find((item) => item.languageCode === lastSubtitles.current) ??
      tracks.find((item) => item.languageCode.split('-')[0] === page.split('-')[0]) ??
      tracks[0];
    if (next) changeSubtitles(next.id);
  };
  const changeAudio = (id: string) => {
    const language = grant?.audioTracks.find((item) => item.id === id)?.languageCode;
    if (!language) return;
    settings.setAudio(language);
    track('audio_track_change', { episodeId: episode.id, language });
  };

  // The chosen language does not exist here: say so once, instead of playing another one without a word.
  const missing =
    grant && settings.audio && !chosenAudio ? settings.audio : (grant?.missingAudioLanguage ?? undefined);
  const sayMissing = useEffectEvent((language: string) => {
    const name = localeFromCode(language)?.endonym ?? language;
    toast.show({ message: t('player.missingAudio', { language: name }) });
  });
  useEffect(() => {
    if (active && missing) sayMissing(missing);
  }, [active, missing]);

  // ---- statistics ----
  const ids = { seriesId: series.id, episodeId: episode.id };
  const onEvent = (event: PlayerEvent) => {
    const { episodeId } = ids;
    switch (event.type) {
      case 'start':
        if (!grant || !audioLanguage) return;
        return track('playback_start', {
          ...ids,
          playbackSessionId: grant.playbackSessionId,
          accessSource: grant.accessSource,
          audioLanguage,
          subtitleLanguage,
          maxHeight: grant.maxHeight,
          startupMs: event.startupMs,
        });
      case 'pause':
        return track('playback_pause', { episodeId, positionS: event.positionMs / 1000 });
      case 'seek':
        return track('playback_seek', { episodeId, fromS: event.fromMs / 1000, toS: event.toMs / 1000 });
      case 'rebuffer':
        return track('rebuffer', { episodeId, durationMs: event.durationMs });
      case 'error':
        return track('playback_error', { episodeId, code: event.code });
    }
  };
  const result = access.data;
  const onLockSeen = useEffectEvent((answer: AccessResult) => {
    onAccess?.(answer);
    const { decision: verdict, spendableCoins } = answer;
    if (verdict.status !== 'LOCKED' && verdict.status !== 'LOCKED_PREMIUM') return;
    const price = verdict.offers.find((offer) => offer.type === 'COINS')?.price;
    track('locked_episode_view', {
      ...ids,
      status: verdict.status,
      offers: verdict.offers.map((offer) => offer.type),
      balanceVsPrice:
        price === undefined || !spendableCoins ? 'NONE' : spendableCoins < price ? 'BELOW' : 'ENOUGH',
      source,
    });
  });
  useEffect(() => {
    if (active && result) onLockSeen(result);
  }, [active, result]);

  // ---- the "more" menu: speed, dub, subtitles, quality, download, share, small window, feedback ----
  const [menu, setMenu] = useState(false);
  const handle = useRef<PlayerHandle>(null);
  // Known only in the browser: the server and the first render offer no small window.
  const pip = useSyncExternalStore(noChange, canPictureInPicture, () => false);
  const shareUrl = path(
    film || episode.number === null ? routes.series(series) : routes.episode(series, episode.number),
  );
  const menuButton = (
    <IconButton
      icon={Ellipsis}
      variant="rail"
      // Not "Settings": the sliders of the control bar have that name, and this menu also shares and sends feedback.
      label={t('player.more')}
      hasPopup="dialog"
      expanded={menu}
      onClick={() => setMenu(true)}
      testId="app-player-menu-open"
    />
  );

  const failed = status === 'error' ? sessionError : !locked ? (error ?? access.error) : null;
  const overlay = locked ? (
    <LockedEpisodeSheet
      cover={episode.still ?? series.poster}
      open={open && active}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onDismissLock?.();
      }}
      episodeNumber={film ? null : episode.number}
      title={episode.title ?? (film ? series.title : null)}
      freeEpisodeCount={freeEpisodeCount}
      access={result}
      error={access.error}
      onRetry={() => void access.refetch()}
      seriesHref={path(routes.series(series))}
    />
  ) : code === 'STREAM_LIMIT' && status === 'user' ? (
    <StreamLimit onStopOthers={playback.stopOtherStreams} />
  ) : failed ? (
    <div className="relative grid size-full place-items-center bg-locked">
      {active && <OfflineBanner body={t('player.offlineBody')} className={OFFLINE_TOP} />}
      <ErrorState
        error={failed}
        onRetry={() => {
          if (status === 'error') retrySession();
          else if (error) playback.retry();
          else void access.refetch();
        }}
      />
    </div>
  ) : (
    card
  );

  const player = (
    <VerticalVideoPlayer
      title={t('player.label', {
        title: series.title,
        episode:
          episode.number === null || film
            ? t(film ? 'access.film' : 'player.trailer')
            : t('access.episode', { n: episode.number }),
      })}
      poster={episode.still ?? series.poster}
      grant={locked ? null : grant}
      active={active}
      preload={preload && !settings.dataSaver}
      muted={settings.muted}
      onMutedChange={settings.setMuted}
      audioTrackId={audioTrackId}
      subtitleTrackId={subtitleTrackId}
      onSubtitleToggle={toggleSubtitles}
      onProgress={({ positionMs, watchedMs, final }) =>
        playback.report({ positionMs, watchedMs, audioLanguage, final })
      }
      onEnded={onEnded}
      onTokenRefreshNeeded={playback.renew}
      onLike={onLike}
      overlay={overlay || undefined}
      top={top}
      rail={
        rail ? (
          <>
            {rail}
            <span className="contents player-frame:hidden">{menuButton}</span>
          </>
        ) : undefined
      }
      caption={caption}
      controls={
        <>
          <IconButton
            icon={Settings2}
            variant="player"
            label={t('player.settings')}
            onClick={() => setMenu(true)}
            hasPopup="dialog"
            testId="app-player-settings"
          />
          {controls}
        </>
      }
      playbackRate={settings.rate}
      rateLocked={settings.rateLocked}
      onRateLockChange={settings.setRateLocked}
      maxHeight={settings.maxHeight}
      handle={handle}
      rating={series.rating}
      markKey={episode.id}
      onExpand={onExpand}
      onEvent={onEvent}
      priority={active}
    />
  );

  return (
    <>
      {below ? (
        <div className="flex size-full flex-col">
          {/* The bar below keeps the home indicator free: the player adds nothing at its bottom. A low window has no room
              for the bar. */}
          <div className="relative min-h-0 flex-1 player-full:[--app-player-inset-bottom:0px] low:[--app-player-inset-bottom:env(safe-area-inset-bottom,0px)]">
            {player}
          </div>
          {/* It leaves with the bars over the film; a tap on its place brings them back and does nothing else. */}
          <div
            className="transition-opacity duration-(--vy-duration-fade) in-data-[chrome=hidden]:opacity-0 player-frame:hidden low:hidden"
            onClickCapture={(event) => {
              if (document.documentElement.dataset.chrome !== 'hidden') return;
              event.preventDefault();
              event.stopPropagation();
              window.dispatchEvent(new Event(PLAYER_WAKE_EVENT));
            }}
          >
            {below}
          </div>
        </div>
      ) : (
        player
      )}
      <PlayerMenu
        open={menu && active}
        onClose={() => setMenu(false)}
        grant={locked ? null : grant}
        episodeId={episode.id}
        shareTitle={series.title}
        shareUrl={shareUrl}
        rate={settings.rate}
        rateLocked={settings.rateLocked}
        onRateChange={settings.setRate}
        audioTrackId={audioTrackId}
        onAudioChange={changeAudio}
        subtitleTrackId={subtitleTrackId}
        onSubtitleChange={changeSubtitles}
        maxHeight={settings.maxHeight}
        onMaxHeightChange={settings.setMaxHeight}
        autoplay={settings.autoplay}
        onAutoplayChange={settings.setAutoplay}
        onPictureInPicture={
          pip && grant && !locked ? () => void handle.current?.pictureInPicture() : undefined
        }
        onDownload={onDownload ?? ((id) => download.onDownload(id, audioTrackId ? { audioTrackId } : {}))}
        extra={menuExtra}
      />
    </>
  );
}
