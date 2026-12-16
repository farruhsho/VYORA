'use client';

import type { CatalogImage, PlaybackGrant } from '@platform/contracts';
import { Captions, CaptionsOff, Pause, Play, Volume2, VolumeX } from 'lucide-react';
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
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { useI18n } from '@/i18n/provider';
import { createEngine, withToken, type Engine, type PlayerErrorCode } from '@/lib/player/engine';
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
  onMutedChange: (muted: boolean) => void;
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
  /** Action column at the end edge. */
  rail?: ReactNode;
  /** Title, episode and text above the progress bar. */
  caption?: ReactNode;
  /** The first picture of the page. */
  priority?: boolean;
}

const HIDE_AFTER = 3000;
const SPINNER_AFTER = 500;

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
  rail,
  caption,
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
  });

  // A renewal changes the token of the same session: the engine reads it from here, and the video goes on.
  useEffect(() => {
    if (!grant || token.current === grant.token) return;
    token.current = grant.token;
    if (tokenRetries.current > 0) engine.current?.resume();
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
      onMutedChange(true);
      element.play().catch(() => setStatus('paused'));
    });
  }, [onMutedChange]);

  const leave = useEffectEvent(() => {
    const element = video.current;
    if (!element || status === 'poster') return;
    element.pause();
    clock.stop(element.currentTime * 1000);
  });
  useEffect(() => {
    engine.current?.setActive(active);
    if (!active || !ready || covered) return;
    play();
    return () => leave();
  }, [active, ready, covered, play]);

  useEffect(() => {
    engine.current?.setAudio(grant?.audioTracks.find((track) => track.id === audioTrackId));
  }, [audioTrackId, grant]);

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
  const trackRef = useCallback((element: HTMLTrackElement | null) => {
    if (!element) return;
    const { track } = element;
    track.mode = 'hidden';
    const update = () =>
      setCue(
        Array.from(track.activeCues ?? []).map(
          (active) => (active as VTTCue).getCueAsHTML().textContent ?? '',
        ),
      );
    track.addEventListener('cuechange', update);
    return () => {
      track.removeEventListener('cuechange', update);
      setCue([]);
    };
  }, []);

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
  const showChrome = chrome || status !== 'playing';

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused || element.ended) play();
    else element.pause();
  };
  const seek = (milliseconds: number) => {
    const element = video.current;
    if (!element || !grant) return;
    element.currentTime = Math.min(Math.max(0, milliseconds), grant.durationMs) / 1000;
    setPosition(element.currentTime * 1000);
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
    const now = Date.now();
    if (onLike && now - lastTap.current < 300) {
      lastTap.current = 0;
      onLike();
      return;
    }
    lastTap.current = now;
    if (showChrome && status === 'playing') setChrome(false);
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
      data-testid="app-player"
      className="relative size-full overflow-hidden bg-canvas text-media-fg outline-offset-[-2px]! select-none"
    >
      <video
        ref={video}
        muted={muted}
        playsInline
        crossOrigin="anonymous"
        tabIndex={-1}
        aria-hidden
        className="absolute inset-0 size-full object-contain"
        onPlaying={() => {
          tokenRetries.current = 0;
          setStatus('playing');
          wake();
        }}
        onWaiting={() => setStatus((old) => (old === 'playing' || old === 'poster' ? 'buffering' : old))}
        onPause={(event) => {
          const element = event.currentTarget;
          if (element.ended || status === 'poster') return;
          setStatus('paused');
          clock.stop(element.currentTime * 1000);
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
        {subtitles && wanted && (
          <track
            key={subtitles.id}
            ref={trackRef}
            kind="subtitles"
            srcLang={subtitles.languageCode}
            label={subtitles.label}
            src={withToken(subtitles.url, grant?.token ?? '')}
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
          'transition-opacity duration-(--vy-duration-base)',
          !onScreen && 'opacity-0',
        )}
      />

      {slow && status === 'buffering' && onScreen && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Spinner size={40} label={t('player.buffering')} />
        </div>
      )}

      {onScreen && (
        <>
          {(status === 'paused' || status === 'ended' || (status === 'playing' && showChrome)) && (
            <button
              type="button"
              onClick={toggle}
              aria-label={t(status === 'playing' ? 'player.pause' : 'player.play')}
              className="absolute top-1/2 left-1/2 grid size-16 -translate-1/2 animate-vy-fade-in place-items-center rounded-full bg-black/48 text-media-icon hover:bg-black/60"
              data-testid="app-player-toggle"
            >
              {status === 'playing' ? (
                <Pause size={30} className="fill-current" strokeWidth={0} aria-hidden />
              ) : (
                <Play size={30} className="ms-1 fill-current" strokeWidth={0} aria-hidden />
              )}
            </button>
          )}

          {silenced && muted && (
            <button
              type="button"
              onClick={() => onMutedChange(false)}
              className="absolute start-1/2 top-20 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-5 text-label-lg rtl:translate-x-1/2"
              data-testid="app-player-sound"
            >
              <VolumeX size={18} strokeWidth={1.75} aria-hidden />
              {t('player.tapForSound')}
            </button>
          )}

          {cue.length > 0 && (
            <div
              className="pointer-events-none absolute inset-x-4 bottom-(--vy-player-subtitle-bottom-offset) me-16 text-center"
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

          {rail && (
            <div className="absolute end-(--vy-player-rail-inset) bottom-24 flex flex-col items-center gap-3">
              {rail}
            </div>
          )}

          <div className="absolute inset-x-0 bottom-0 px-4 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
            {caption && <div className="me-16 mb-1">{caption}</div>}
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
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
              <span
                className="w-20 text-end text-caption text-media-fg-muted tabular-nums"
                aria-hidden
                dir="ltr"
              >
                {format.duration(position)} / {format.duration(duration)}
              </span>
              {onSubtitleToggle && (grant?.subtitleTracks.length ?? 0) > 0 && (
                <IconButton
                  icon={subtitleTrackId ? Captions : CaptionsOff}
                  size="sm"
                  label={t('player.captions')}
                  selected={Boolean(subtitleTrackId)}
                  selectedClassName="fill-none!"
                  onClick={onSubtitleToggle}
                />
              )}
              <IconButton
                icon={muted ? VolumeX : Volume2}
                size="sm"
                label={t(muted ? 'player.unmute' : 'player.mute')}
                onClick={() => onMutedChange(!muted)}
              />
            </div>
          </div>
        </>
      )}

      {status === 'error' && !covered && (
        <div className="absolute inset-0 grid place-items-center bg-locked">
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
    </section>
  );
}
