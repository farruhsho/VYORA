'use client';

import type { CatalogImage, ContentRating, PlaybackGrant, PlaybackSubtitleTrack } from '@platform/contracts';
import { Captions, CaptionsOff, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { clsx } from 'clsx';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { RatingMark } from '@/components/media/Rating';
import { OfflineBanner } from '@/components/shell/OfflineBanner';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { useI18n } from '@/i18n/provider';
import { createEngine, withToken, type Engine, type PlayerErrorCode } from '@/lib/player/engine';
import { useOnline } from '@/lib/utils/useOnline';
import { Slider } from './Slider';
import { useWatchClock, type WatchReport } from './useWatchClock';

type Status = 'poster' | 'buffering' | 'playing' | 'paused' | 'ended' | 'error';

/** Everything of a grant the player needs. */
export type PlayerGrant = Pick<
  PlaybackGrant,
  | 'playbackSessionId'
  | 'manifestUrl'
  | 'token'
  | 'startPositionMs'
  | 'durationMs'
  | 'audioTracks'
  | 'subtitleTracks'
>;

/** What happened in the player, for the analytics of the screen. Times in milliseconds. */
export type PlayerEvent =
  | { type: 'start'; startupMs: number }
  | { type: 'pause'; positionMs: number }
  | { type: 'seek'; fromMs: number; toMs: number }
  | { type: 'rebuffer'; durationMs: number }
  | { type: 'error'; code: PlayerErrorCode };

export interface VerticalVideoPlayerProps {
  /** Accessible name of the player: series and episode. */
  title: string;
  poster: CatalogImage | null;
  /** Null until the API gave one: the poster stays, and no media request is made (PLAY-001). */
  grant: PlayerGrant | null;
  /** The item on screen. It plays, every other one is silent. */
  active: boolean;
  /** Loads the first seconds of the next item in advance. */
  preload?: boolean;
  muted: boolean;
  /** `browser`: it refused the sound before the first tap. The person did not choose silence. */
  onMutedChange: (muted: boolean, by?: 'browser') => void;
  audioTrackId?: string | null;
  /** Null = off. */
  subtitleTrackId?: string | null;
  onSubtitleToggle?: () => void;
  /** Every 10 s of playing, and on pause, end, swipe, hidden tab and close. */
  onProgress: (report: WatchReport) => void;
  onEnded?: () => void;
  onError?: (code: PlayerErrorCode) => void;
  /** The media server refused the token. Ask for a new grant; the player starts again when it arrives. */
  onTokenRefreshNeeded?: () => void;
  /** Double tap and the L key. Give the person a visible like button too. */
  onLike?: () => void;
  /** Lies over the video and hides the controls: the locked sheet backdrop, the stream limit, the next episode card. */
  overlay?: ReactNode;
  /** Bar above the picture: back, title, tabs. It stays above an overlay too, so the way out is always there. */
  top?: ReactNode;
  /** Action column at the end edge. */
  rail?: ReactNode;
  /** Title, episode and text above the controls. */
  caption?: ReactNode;
  /** More buttons at the end of the controls row: languages, episodes, full screen. */
  controls?: ReactNode;
  /** Age mark in the corner of the frame (B-08). */
  rating?: ContentRating;
  /** The feed keeps its texts and actions while the video plays. */
  keepChrome?: boolean;
  /** The player is a part of a page: a tap on the picture opens it in full instead of changing the controls. */
  onExpand?: () => void;
  onEvent?: (event: PlayerEvent) => void;
  /** The first picture of the page. */
  priority?: boolean;
}

const HIDE_AFTER = 3000;
const SPINNER_AFTER = 500;
/** The age mark is bright at the start of an episode, then steps back and stays. */
const MARK_LOUD = 6000;

/** Place of "You're offline" when the picture is covered: under the top bar, where the age mark stands otherwise. */
export const OFFLINE_TOP = 'absolute inset-x-3 top-[calc(env(safe-area-inset-top,0px)+3.75rem)]';

/** The layer lets taps through to the picture; only what is drawn on it takes them. */
const fading = 'transition-opacity duration-(--vy-duration-fade) *:pointer-events-auto';
/** Still there for the keyboard and for a screen reader: the focus brings the controls back. */
const HIDDEN = 'opacity-0 *:pointer-events-none!';

/**
 * One 9:16 episode. It plays what a playback grant allows and nothing else. Every gesture has a visible button and a
 * key: Space or K plays, M mutes, C toggles subtitles, arrows left and right seek 5 s, L likes.
 */
export function VerticalVideoPlayer({
  title,
  poster,
  grant,
  active,
  preload = false,
  muted,
  onMutedChange,
  audioTrackId,
  subtitleTrackId,
  onSubtitleToggle,
  onProgress,
  onEnded,
  onError,
  onTokenRefreshNeeded,
  onLike,
  overlay,
  top,
  rail,
  caption,
  controls,
  rating,
  keepChrome,
  onExpand,
  onEvent,
  priority,
}: VerticalVideoPlayerProps) {
  const { t, format } = useI18n();
  const root = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const engine = useRef<Engine>(null);
  const [status, setStatus] = useState<Status>('poster');
  const [failure, setFailure] = useState<PlayerErrorCode | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The video element has its source. `play()` before that is cancelled by the browser when the source arrives. */
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [cue, setCue] = useState<string[]>([]);
  const [chrome, setChrome] = useState(true);
  const [slow, setSlow] = useState(false);
  /** The browser refused the sound. The person did not choose silence, so the way out is offered in words. */
  const [silenced, setSilenced] = useState(false);
  const clock = useWatchClock(onProgress);

  const covered = Boolean(overlay);
  const token = useRef(grant?.token ?? '');
  const tokenRetries = useRef(0);
  const sessionId = grant?.playbackSessionId;
  const wanted = grant !== null && (active || preload);

  const fail = useEffectEvent((code: PlayerErrorCode) => {
    if (code === 'TOKEN' && onTokenRefreshNeeded && tokenRetries.current < 1) {
      tokenRetries.current += 1;
      onTokenRefreshNeeded();
      return;
    }
    setFailure(code);
    setStatus('error');
    onError?.(code);
    onEvent?.({ type: 'error', code });
  });

  // A renewal changes the token of the same session: the engine reads it from here, and the video goes on.
  useEffect(() => {
    if (!grant || token.current === grant.token) return;
    token.current = grant.token;
    if (tokenRetries.current > 0) engine.current?.resume();
    else engine.current?.renew();
  }, [grant]);

  const attach = useEffectEvent((signal: AbortSignal) => {
    const element = video.current;
    if (!element || !grant) return;
    void createEngine({
      video: element,
      manifestUrl: grant.manifestUrl,
      // After an error the video goes on where it stopped.
      startPositionMs: position > 0 ? position : grant.startPositionMs,
      token: () => token.current,
      active,
      onError: (code) => !signal.aborted && fail(code),
    }).then(
      (created) => {
        if (signal.aborted) return created.destroy();
        engine.current = created;
        created.setActive(active);
        created.setAudio(grant.audioTracks.find((track) => track.id === audioTrackId));
        setReady(true);
      },
      () => !signal.aborted && fail('NETWORK'),
    );
  });
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    attach(abort.signal);
    return () => {
      abort.abort();
      engine.current?.destroy();
      engine.current = null;
      setReady(false);
      setStatus('poster');
      setFailure(null);
      setCue([]);
    };
  }, [wanted, sessionId, attempt]);

  const play = useCallback(() => {
    const element = video.current;
    element?.play().catch((error: unknown) => {
      // A swipe or a new source stopped the start: nothing to say.
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') return;
      if (element.muted) {
        setStatus('paused');
        return;
      }
      // Browsers refuse sound before the first tap. Muted playing is allowed, with a button to turn the sound on.
      element.muted = true;
      setSilenced(true);
      onMutedChange(true, 'browser');
      element.play().catch(() => setStatus('paused'));
    });
  }, [onMutedChange]);

  const leave = useEffectEvent(() => {
    const element = video.current;
    if (!element || status === 'poster') return;
    element.pause();
    clock.stop(element.currentTime * 1000);
  });
  const wasCovered = useRef(false);
  useEffect(() => {
    const uncovered = wasCovered.current;
    wasCovered.current = covered;
    engine.current?.setActive(active);
    if (!active || !ready || covered) return;
    // The card over a finished episode was closed: the person decides whether to see it again.
    if (!(uncovered && video.current?.ended)) play();
    return () => leave();
  }, [active, ready, covered, play]);

  /** Moment from which the person waits for the picture: the first start, or a stall in the middle. */
  const waitingSince = useRef<number | null>(null);
  const started = useRef(false);
  useEffect(() => {
    started.current = false;
    waitingSince.current = active && wanted ? performance.now() : null;
  }, [active, wanted, sessionId]);
  const onPlaying = (at: number) => {
    tokenRetries.current = 0;
    setStatus('playing');
    wake();
    const waited = waitingSince.current === null ? null : Math.round(at - waitingSince.current);
    waitingSince.current = null;
    if (!started.current) onEvent?.({ type: 'start', startupMs: waited ?? 0 });
    else if (waited !== null) onEvent?.({ type: 'rebuffer', durationMs: waited });
    started.current = true;
  };

  useEffect(() => {
    engine.current?.setAudio(grant?.audioTracks.find((track) => track.id === audioTrackId));
  }, [audioTrackId, grant]);

  // Without a network the video stops where the loaded part ends (SCREENS V10 Off) and goes on when the network is back.
  const online = useOnline();
  const heldOffline = useRef(false);
  const onOnline = useEffectEvent(() => {
    const held = heldOffline.current;
    heldOffline.current = false;
    if (status === 'error' && failure === 'NETWORK') return setAttempt((n) => n + 1);
    if (!held || !active || covered) return;
    engine.current?.resume();
    play();
  });
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) onOnline();
    wasOnline.current = online;
  }, [online]);

  const onHidden = useEffectEvent(() => {
    const element = video.current;
    if (document.visibilityState === 'hidden' && element && status !== 'poster') {
      clock.stop(element.currentTime * 1000);
    }
  });
  useEffect(() => {
    if (!active) return;
    const listener = () => onHidden();
    document.addEventListener('visibilitychange', listener);
    window.addEventListener('pagehide', listener);
    return () => {
      document.removeEventListener('visibilitychange', listener);
      window.removeEventListener('pagehide', listener);
    };
  }, [active]);

  // The browser parses the WebVTT file; we draw the text, so that it looks like our subtitles everywhere.
  const subtitles = grant?.subtitleTracks.find((track) => track.id === subtitleTrackId);
  useEffect(() => {
    if (status !== 'buffering') return;
    const timer = setTimeout(() => setSlow(true), SPINNER_AFTER);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [status]);

  // The controls leave after 3 s of playing, but never while one of them has the focus or the pointer.
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useCallback(() => {
    setChrome(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const focused = document.activeElement;
      const busy =
        focused !== root.current && root.current?.contains(focused) && focused?.matches(':focus-visible');
      if (!busy) setChrome(false);
    }, HIDE_AFTER);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  const showChrome = keepChrome || chrome || status !== 'playing';

  const seekFrom = useRef<number | null>(null);
  const seekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(seekTimer.current), []);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused || element.ended) play();
    else element.pause();
  };
  const seek = (milliseconds: number) => {
    const element = video.current;
    if (!element || !grant) return;
    seekFrom.current ??= element.currentTime * 1000;
    element.currentTime = Math.min(Math.max(0, milliseconds), grant.durationMs) / 1000;
    setPosition(element.currentTime * 1000);
    // A drag moves many times and is one seek.
    clearTimeout(seekTimer.current);
    seekTimer.current = setTimeout(() => {
      if (seekFrom.current === null) return;
      onEvent?.({ type: 'seek', fromMs: seekFrom.current, toMs: element.currentTime * 1000 });
      seekFrom.current = null;
    }, 600);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || covered) return;
    const onButton = event.target instanceof HTMLElement && event.target.closest('button, a') !== null;
    const actions: Record<string, (() => void) | undefined> = {
      ' ': onButton ? undefined : toggle,
      k: toggle,
      m: () => onMutedChange(!muted),
      c: onSubtitleToggle,
      l: onLike,
      ArrowLeft: () => seek(position - 5000),
      ArrowRight: () => seek(position + 5000),
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    action();
    wake();
  };

  const lastTap = useRef(0);
  const onTap = () => {
    if (onExpand) {
      if (status === 'paused' || status === 'ended') play();
      return onExpand();
    }
    const now = Date.now();
    if (onLike && now - lastTap.current < 300) {
      lastTap.current = 0;
      onLike();
      return;
    }
    lastTap.current = now;
    // The large sign in the middle invites a tap as long as the video stands still.
    if (status === 'paused' || status === 'ended') toggle();
    else if (showChrome && status === 'playing') setChrome(false);
    else wake();
  };

  const duration = grant?.durationMs ?? 0;
  const onScreen = !covered && status !== 'error';

  return (
    <section
      ref={root}
      aria-label={title}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerMove={(event) => event.pointerType === 'mouse' && wake()}
      onFocus={wake}
      data-theme="dark"
      data-surface="media"
      data-status={status}
      data-active={active || undefined}
      data-testid="app-player"
      className="relative size-full overflow-hidden bg-canvas text-media-fg outline-offset-[-2px]! [container-type:size] select-none"
    >
      <video
        ref={video}
        muted={muted}
        playsInline
        crossOrigin="anonymous"
        tabIndex={-1}
        aria-hidden
        // A phone is taller than 9:16: the film fills it, as its poster does. A wider frame shows all of it.
        className="absolute inset-0 size-full object-cover [@container(min-aspect-ratio:5/8)]:object-contain"
        onPlaying={(event) => onPlaying(event.timeStamp)}
        onWaiting={(event) => {
          if (!navigator.onLine && active) {
            // Nothing more can arrive: a pause instead of a spinner without an end.
            heldOffline.current = true;
            waitingSince.current = null;
            event.currentTarget.pause();
            return;
          }
          waitingSince.current ??= performance.now();
          setStatus((old) => (old === 'playing' || old === 'poster' ? 'buffering' : old));
        }}
        onPause={(event) => {
          const element = event.currentTarget;
          if (element.ended || status === 'poster') return;
          setStatus('paused');
          clock.stop(element.currentTime * 1000);
          if (active && !covered) onEvent?.({ type: 'pause', positionMs: element.currentTime * 1000 });
        }}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          const now = element.currentTime * 1000;
          setPosition(now);
          if (element.buffered.length > 0) {
            setBuffered(element.buffered.end(element.buffered.length - 1) * 1000);
          }
          clock.tick(now, active && !element.paused && !element.seeking);
        }}
        onEnded={(event) => {
          setStatus('ended');
          clock.stop(event.currentTarget.currentTime * 1000);
          onEnded?.();
        }}
      >
        {subtitles && grant && wanted && (
          <SubtitleTrack
            key={`${sessionId}-${subtitles.id}`}
            track={subtitles}
            token={grant.token}
            onCue={setCue}
          />
        )}
      </video>

      <div
        aria-hidden
        className={clsx(
          'absolute inset-0 transition-opacity duration-(--vy-duration-fade)',
          status === 'poster' || (status === 'buffering' && position === 0) ? 'opacity-100' : 'opacity-0',
        )}
      >
        <MediaImage image={poster} alt="" sizes="(min-width: 840px) 60vh, 100vw" priority={priority} />
      </div>

      {/* The whole picture is one target for taps. The keyboard and screen readers use the buttons. */}
      <div aria-hidden className="absolute inset-0" onClick={onTap} data-testid="app-player-surface" />

      <div
        aria-hidden
        className={clsx(
          'pointer-events-none absolute inset-x-0 bottom-0 h-(--vy-player-scrim-bottom-height) scrim-bottom',
          'transition-opacity duration-(--vy-duration-fade)',
          !(onScreen && showChrome) && 'opacity-0',
        )}
      />

      {rating && onScreen && (
        <RatingMark rating={rating} quiet={status === 'playing' && position > MARK_LOUD} />
      )}

      {slow && status === 'buffering' && onScreen && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Spinner size={40} label={t('player.buffering')} />
        </div>
      )}

      {onScreen && (status === 'paused' || status === 'ended') && (
        // Only a sign. The button with a name stands in the row below; a tap anywhere on the picture plays.
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 grid size-16 -translate-1/2 animate-vy-fade-in place-items-center rounded-full bg-black/48 text-media-icon"
        >
          {status === 'ended' ? (
            <RotateCcw size={28} strokeWidth={1.75} />
          ) : (
            <Play size={30} className="ms-1 fill-current" strokeWidth={0} />
          )}
        </span>
      )}

      {onScreen && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col px-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1 pb-3">
              {active && <OfflineBanner body={t('player.offlineBody')} className="pointer-events-auto mb-3" />}
              {cue.length > 0 && (
                <div
                  className="text-center"
                  lang={subtitles?.languageCode}
                  dir="auto"
                  data-testid="app-player-cue"
                >
                  {cue.map((line) => (
                    <p key={line}>
                      <span className="box-decoration-clone rounded-(--vy-player-subtitle-radius) bg-(--vy-player-subtitle-bg) px-(--vy-player-subtitle-padding-x) py-(--vy-player-subtitle-padding-y) type-subtitle whitespace-pre-line text-(--vy-player-subtitle-fg)">
                        {line}
                      </span>
                    </p>
                  ))}
                </div>
              )}
              {silenced && muted && (
                <button
                  type="button"
                  onClick={() => onMutedChange(false)}
                  className="pointer-events-auto mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-black/60 px-5 text-label-lg"
                  data-testid="app-player-sound"
                >
                  <VolumeX size={18} strokeWidth={1.75} aria-hidden />
                  {t('player.tapForSound')}
                </button>
              )}
            </div>
            {rail && (
              <div
                className={clsx('flex shrink-0 flex-col items-center gap-1', fading, !showChrome && HIDDEN)}
              >
                {rail}
              </div>
            )}
          </div>

          <div className={clsx(fading, !showChrome && HIDDEN)}>
            {caption && <div className="px-1">{caption}</div>}
            <div className="-mx-1 flex items-center">
              <IconButton
                icon={
                  status === 'playing' || status === 'buffering'
                    ? Pause
                    : status === 'ended'
                      ? RotateCcw
                      : Play
                }
                variant="player"
                label={t(
                  status === 'playing' || status === 'buffering'
                    ? 'player.pause'
                    : status === 'ended'
                      ? 'player.replay'
                      : 'player.play',
                )}
                solid={status !== 'ended'}
                onClick={toggle}
                testId="app-player-toggle"
              />
              <IconButton
                icon={muted ? VolumeX : Volume2}
                variant="player"
                label={t(muted ? 'player.unmute' : 'player.mute')}
                onClick={() => onMutedChange(!muted)}
              />
              <span
                className="px-1 text-body-sm whitespace-nowrap text-media-fg tabular-nums"
                aria-hidden
                dir="ltr"
              >
                {format.duration(position)} / {format.duration(duration)}
              </span>
              <span className="flex-1" />
              {onSubtitleToggle && (grant?.subtitleTracks.length ?? 0) > 0 && (
                <IconButton
                  icon={subtitleTrackId ? Captions : CaptionsOff}
                  variant="player"
                  label={t('player.captions')}
                  selected={Boolean(subtitleTrackId)}
                  selectedClassName="fill-none!"
                  onClick={onSubtitleToggle}
                />
              )}
              {controls}
            </div>
            <div className="pointer-events-auto -mt-3 px-1">
              <Slider
                label={t('player.seek')}
                valueText={t('player.seekValue', {
                  position: format.duration(position),
                  duration: format.duration(duration),
                })}
                value={Math.min(position, duration)}
                max={duration}
                buffered={buffered}
                step={1000}
                onChange={seek}
              />
            </div>
          </div>
        </div>
      )}

      {status === 'error' && !covered && (
        <div className="absolute inset-0 grid place-items-center bg-locked">
          {active && <OfflineBanner body={t('player.offlineBody')} className={OFFLINE_TOP} />}
          <EmptyState
            variant="error"
            title={t('player.errorTitle')}
            body={t(
              failure === 'UNSUPPORTED'
                ? 'player.unsupported'
                : failure === 'DECODE'
                  ? 'player.errorDecode'
                  : failure === 'NOT_FOUND'
                    ? 'player.errorNotFound'
                    : failure === 'TOKEN'
                      ? 'player.errorToken'
                      : 'player.errorNetwork',
            )}
            action={{
              label: t('common.retry'),
              onClick: () => {
                tokenRetries.current = 0;
                if (failure === 'TOKEN') onTokenRefreshNeeded?.();
                setAttempt((n) => n + 1);
              },
            }}
          />
        </div>
      )}
      {overlay && <div className="absolute inset-0">{overlay}</div>}
      {top && (
        <div
          className={clsx(
            'pointer-events-none absolute inset-x-0 top-0 isolate transition-opacity duration-(--vy-duration-fade)',
            !showChrome && onScreen ? 'opacity-0' : '*:pointer-events-auto',
          )}
        >
          <div
            className="pointer-events-none! absolute inset-x-0 top-0 -z-10 h-(--vy-player-scrim-top-height) scrim-top"
            aria-hidden
          />
          {top}
        </div>
      )}
    </section>
  );
}

/**
 * The browser parses the WebVTT file; we draw the text, so that it looks like our subtitles everywhere. The address is
 * taken once per track: a renewed token must not load the same file again in the middle of a line.
 */
function SubtitleTrack({
  track,
  token,
  onCue,
}: {
  track: PlaybackSubtitleTrack;
  token: string;
  onCue: (lines: string[]) => void;
}) {
  const [src] = useState(() => withToken(track.url, token));
  const ref = useCallback(
    (element: HTMLTrackElement | null) => {
      if (!element) return;
      const { track: cues } = element;
      cues.mode = 'hidden';
      const update = () =>
        onCue(
          Array.from(cues.activeCues ?? []).map(
            (active) => (active as VTTCue).getCueAsHTML().textContent ?? '',
          ),
        );
      cues.addEventListener('cuechange', update);
      return () => {
        cues.removeEventListener('cuechange', update);
        onCue([]);
      };
    },
    [onCue],
  );
  return <track ref={ref} kind="subtitles" srcLang={track.languageCode} label={track.label} src={src} />;
}
