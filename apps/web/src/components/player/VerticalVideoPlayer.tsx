'use client';

import type { CatalogImage, ContentRating, PlaybackGrant, PlaybackSubtitleTrack } from '@platform/contracts';
import {
  Captions,
  CaptionsOff,
  FastForward,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { AGE_MARK_TIMING, RatingMark } from '@/components/media/Rating';
import { OfflineBanner } from '@/components/shell/OfflineBanner';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { useI18n } from '@/i18n/provider';
import { createEngine, withToken, type Engine, type PlayerErrorCode } from '@/lib/player/engine';
import { useOnline } from '@/lib/utils/useOnline';
import { Slider } from './Slider';
import { Watermark } from './Watermark';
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

/** What a screen may ask of the video element itself. */
export interface PlayerHandle {
  /** A small window over other apps. False when the browser has none or refused it. */
  pictureInPicture(): Promise<boolean>;
}

/** The browser offers a small window for a video (`document.pictureInPictureEnabled`). */
export const canPictureInPicture = (): boolean =>
  typeof document !== 'undefined' && document.pictureInPictureEnabled === true;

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
  /** Double tap and the L key. It only ever adds a like. Give the person a visible like button too. */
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
  /**
   * What is playing, usually the episode id: the age mark starts over when it changes. A new playback session of the
   * same episode (a renewed grant, a session started again after another device or a swipe) keeps the mark where it is.
   * Without it, every new playback session counts as another episode.
   */
  markKey?: string;
  /** The player is a part of a page: a tap on the picture opens it in full instead of changing the controls. */
  onExpand?: () => void;
  onEvent?: (event: PlayerEvent) => void;
  /** The first picture of the page. */
  priority?: boolean;
  /** Speed: 1 is normal. */
  playbackRate?: number;
  /** Highest rendition the person chose, null = automatic. */
  maxHeight?: number | null;
  /** 2x held by the gesture at the edge: a finger held there, then a drag up or down. */
  rateLocked?: boolean;
  onRateLockChange?: (locked: boolean) => void;
  handle?: Ref<PlayerHandle>;
}

const HIDE_AFTER = 2500;
/**
 * Whether the text and the buttons over the film are wanted: one answer for every film of the strip. Who sees the film
 * alone and swipes on sees the next one alone too, until a tap (founder, 2026-12-22). A new screen starts with them.
 */
const bars = (() => {
  let wanted = true;
  const players = new Set<() => void>();
  return {
    shown: () => wanted,
    shownOnServer: () => true,
    set(next: boolean) {
      if (wanted === next) return;
      wanted = next;
      for (const update of players) update();
    },
    subscribe(update: () => void) {
      players.add(update);
      return () => {
        players.delete(update);
        if (players.size === 0) wanted = true;
      };
    },
  };
})();
/** Sent by a bar outside of the frame (the bar of episodes below it): a tap there brings the hidden bars back too. */
export const PLAYER_WAKE_EVENT = 'app-player-wake';
/** A finger that stays this long pauses while it is held, as in a feed of short videos, and is not a tap. */
const HOLD_AFTER = 250;
/** A second tap this soon is a double tap: a single tap waits this long, so a like never pauses the film too. */
const DOUBLE_TAP = 250;
/** A finger that moved farther swipes the strip: no tap, no hold. */
const SLOP = 10;
/** The outer quarter of the picture at each side: a held finger there plays at 2x instead of pausing. */
const EDGE = 0.25;
/** A held finger at the edge that moves this far up or down locks 2x, or ends a locked 2x. */
const LOCK_AFTER = 40;
const FAST = 2;
/** Length of the heart and of the play sign, as in their keyframes in globals.css. */
const HEART_MS = 820;
const SIGN_MS = 600;
const SPINNER_AFTER = 500;

/** Place of "You're offline" when the picture is covered: under the top bar, where the age mark stands otherwise. */
export const OFFLINE_TOP = 'absolute inset-x-3 top-[calc(env(safe-area-inset-top,0px)+5.5rem)]';

/** The layer lets taps through to the picture; only what is drawn on it takes them. */
const fading = 'transition-opacity duration-(--vy-duration-fade) *:pointer-events-auto';
/** Still there for the keyboard and for a screen reader: the focus brings the controls back. */
const HIDDEN = 'opacity-0 *:pointer-events-none!';

interface Burst {
  id: number;
  x: number;
  y: number;
  /** Each heart leans a little: several quick taps look like a burst and not like one stamp. */
  tilt: number;
}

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
  markKey,
  onExpand,
  onEvent,
  priority,
  playbackRate = 1,
  maxHeight = null,
  rateLocked = false,
  onRateLockChange,
  handle,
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
  const chrome = useSyncExternalStore(bars.subscribe, bars.shown, bars.shownOnServer);
  /**
   * The showing of the age mark (B-08, `AGE_MARK_TIMING`): positions between which it stands, and whether it has left.
   * Null: the episode has not played yet, and the mark stands from its first frame. A new episode starts over.
   */
  const [mark, setMark] = useState<{ from: number; until: number; over: boolean } | null>(null);
  const markFor = markKey ?? grant?.playbackSessionId;
  const [markOf, setMarkOf] = useState(markFor);
  if (markOf !== markFor) {
    setMarkOf(markFor);
    setMark(null);
  }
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
        created.setMaxHeight(maxHeight);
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
    if (mark === null) {
      const from = (video.current?.currentTime ?? 0) * 1000;
      setMark({ from, until: from + AGE_MARK_TIMING.firstMs, over: false });
    }
    setStatus('playing');
    // A film that starts under hidden bars leaves them hidden.
    if (bars.shown()) wake();
    const waited = waitingSince.current === null ? null : Math.round(at - waitingSince.current);
    waitingSince.current = null;
    if (!started.current) onEvent?.({ type: 'start', startupMs: waited ?? 0 });
    else if (waited !== null) onEvent?.({ type: 'rebuffer', durationMs: waited });
    started.current = true;
  };

  useEffect(() => {
    engine.current?.setAudio(grant?.audioTracks.find((track) => track.id === audioTrackId));
  }, [audioTrackId, grant]);
  useEffect(() => {
    engine.current?.setMaxHeight(maxHeight);
  }, [maxHeight]);
  useImperativeHandle(
    handle,
    () => ({
      async pictureInPicture() {
        const element = video.current;
        if (!element || !canPictureInPicture()) return false;
        try {
          if (document.pictureInPictureElement === element) await document.exitPictureInPicture();
          else await element.requestPictureInPicture();
          return true;
        } catch {
          return false;
        }
      },
    }),
    [],
  );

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

  // Everything over the film leaves after 2.5 s of playing (founder, 2026-12-20), but never while one of the controls
  // has the focus.
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useCallback(() => {
    bars.set(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const focused = document.activeElement;
      const busy =
        focused !== root.current && root.current?.contains(focused) && focused?.matches(':focus-visible');
      if (!busy) bars.set(false);
    }, HIDE_AFTER);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  /** The row of controls: while the film stands, or for 2.5 s after a tap, a key, the mouse or the first start. */
  const stands = status !== 'playing' && status !== 'buffering' && status !== 'poster';
  const showControls = chrome || stands;
  /**
   * The film plays alone: the bars, the text and the action column are gone, only the hairline of time and the
   * subtitles stay. A tap brings everything back and does nothing else; the next tap pauses, as before. Its neighbours in
   * the strip follow, so nothing flashes up during a swipe.
   */
  const bare = !showControls && !overlay;
  // The bars of the screen outside of the frame (the tabs of the feed, the bar of episodes) follow through the page.
  useEffect(() => {
    if (!bare || !active) return;
    const root = document.documentElement;
    root.dataset.chrome = 'hidden';
    const wakeUp = () => wake();
    window.addEventListener(PLAYER_WAKE_EVENT, wakeUp);
    return () => {
      delete root.dataset.chrome;
      window.removeEventListener(PLAYER_WAKE_EVENT, wakeUp);
    };
  }, [bare, active, wake]);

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

  // ---- gestures on the picture: tap pauses, double tap likes, a held finger pauses while it stays ----
  // Pointer events, so a finger and a mouse behave the same. The surface lets the browser pan vertically: a swipe is the
  // scroll of the strip, and the browser cancels the pointer when it takes it over.
  const gesture = useRef<{ id: number; x: number; y: number; moved: boolean; edge: boolean } | null>(null);
  /** A finger held at the edge: 2x while it stays. `switched`: this finger already locked or ended a locked 2x. */
  const fastHold = useRef<{ switched: boolean } | null>(null);
  const [fast, setFast] = useState<'off' | 'held' | 'locked' | 'unlocked'>('off');
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastTap = useRef(-Infinity);
  const holding = useRef(false);
  const resumeAfterHold = useRef(false);
  const [held, setHeld] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [hearts, setHearts] = useState<Burst[]>([]);
  const [sign, setSign] = useState<number | null>(null);
  const effects = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = (run: () => void, ms: number) => {
    const timer = setTimeout(() => {
      effects.current.delete(timer);
      run();
    }, ms);
    effects.current.add(timer);
  };
  useEffect(
    () => () => {
      clearTimeout(holdTimer.current);
      clearTimeout(tapTimer.current);
      for (const timer of effects.current) clearTimeout(timer);
    },
    [],
  );

  const endFast = () => {
    const hold = fastHold.current;
    if (!hold) return false;
    fastHold.current = null;
    // A finger that locked or ended 2x leaves its word a moment longer.
    if (hold.switched) later(() => setFast((now) => (fastHold.current ? now : 'off')), SIGN_MS * 2);
    else setFast('off');
    return true;
  };
  const release = () => {
    clearTimeout(holdTimer.current);
    if (endFast()) return;
    if (!holding.current) return;
    holding.current = false;
    setHeld(false);
    if (resumeAfterHold.current) play();
    resumeAfterHold.current = false;
  };
  // A swipe to the next item while a finger holds this one: it must not stay paused and bare.
  useEffect(() => {
    if (active || !holding.current) return;
    holding.current = false;
    resumeAfterHold.current = false;
    setHeld(false);
  }, [active]);

  /** Place of the finger in the frame. jsdom has no coordinates: the middle then. */
  const spot = (event: PointerEvent<HTMLElement>) => {
    const box = root.current?.getBoundingClientRect();
    const x = event.clientX - (box?.left ?? 0);
    const y = event.clientY - (box?.top ?? 0);
    const finite = Number.isFinite(x) && Number.isFinite(y) && box !== undefined && box.width > 0;
    return finite ? { x, y } : { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 };
  };

  const single = () => {
    const element = video.current;
    if (!element) return;
    if (bare) return wake();
    const resumes = element.paused || element.ended;
    toggle();
    if (resumes) wake();
    // A pause shows the large play sign while it lasts; a start only flashes the sign and lets the film be.
    if (resumes) {
      const id = Date.now();
      setSign(id);
      later(() => setSign((current) => (current === id ? null : current)), SIGN_MS);
    }
  };
  const burst = (at: { x: number; y: number }) => {
    const heart = { ...at, id: Date.now() + Math.random(), tilt: Math.round(Math.random() * 30 - 15) };
    setHearts((old) => [...old, heart]);
    later(() => setHearts((old) => old.filter((item) => item !== heart)), HEART_MS);
  };

  const onTap = (event: PointerEvent<HTMLElement>) => {
    if (onExpand) {
      if (status === 'paused' || status === 'ended') play();
      return onExpand();
    }
    const now = Date.now();
    if (onLike && now - lastTap.current < DOUBLE_TAP) {
      // Every further quick tap is one more heart; the like itself is only ever added.
      clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      lastTap.current = now;
      burst(spot(event));
      onLike();
      return;
    }
    lastTap.current = now;
    if (!onLike) return single();
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      tapTimer.current = undefined;
      single();
    }, DOUBLE_TAP);
  };

  const onSurfaceDown = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const box = root.current?.getBoundingClientRect();
    const across = box && box.width > 0 ? (event.clientX - box.left) / box.width : 0.5;
    const edge = across < EDGE || across > 1 - EDGE;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, edge };
    if (onExpand) return;
    const surface = event.currentTarget;
    const pointerId = event.pointerId;
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      if (!gesture.current || gesture.current.moved) return;
      // A tap that waited for its double is forgotten: this finger holds.
      clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      const element = video.current;
      if (gesture.current.edge && element && !element.paused && !element.ended) {
        // The edge speeds the film up instead of pausing it. The finger now belongs to the picture: its drag up or down
        // locks the speed and does not move the strip (see the touchmove listener).
        fastHold.current = { switched: false };
        setFast('held');
        try {
          surface.setPointerCapture(pointerId);
        } catch {
          // A pointer that has already ended.
        }
        return;
      }
      holding.current = true;
      resumeAfterHold.current = Boolean(element && !element.paused && !element.ended);
      if (resumeAfterHold.current) element?.pause();
      setHeld(true);
    }, HOLD_AFTER);
  };
  const onSurfaceMove = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId || current.moved) return;
    const hold = fastHold.current;
    if (hold) {
      if (!hold.switched && Math.abs(event.clientY - current.y) >= LOCK_AFTER) {
        hold.switched = true;
        const locking = !rateLocked;
        onRateLockChange?.(locking);
        setFast(locking ? 'locked' : 'unlocked');
        navigator.vibrate?.(locking ? 20 : 10);
      }
      return;
    }
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) <= SLOP) return;
    current.moved = true;
    release();
  };
  const onSurfaceUp = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    gesture.current = null;
    clearTimeout(holdTimer.current);
    if (holding.current || fastHold.current) return release();
    if (!current || current.id !== event.pointerId || current.moved) return;
    onTap(event);
  };
  const onSurfaceCancel = () => {
    gesture.current = null;
    release();
  };
  // Once a finger at the edge holds, the browser must not take its drag for the scroll of the strip. Only a listener
  // that is not passive can say so, and only while the touch has not started a scroll: the hold starts before that.
  const surfaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const stop = (event: TouchEvent) => {
      if (fastHold.current && event.cancelable) event.preventDefault();
    };
    surface.addEventListener('touchmove', stop, { passive: false });
    return () => surface.removeEventListener('touchmove', stop);
  }, []);
  /** Speed of the element: 2x while a finger holds the edge or while 2x is locked, else the chosen one. */
  const rate = fast === 'held' || rateLocked ? FAST : playbackRate;
  // A new source puts the speed back to 1: it is set again whenever the element starts.
  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate, ready, status]);

  const duration = grant?.durationMs ?? 0;
  const onScreen = !covered && status !== 'error';
  /** A held finger or a drag of the time: nothing but the film. */
  const quiet = held || scrubbing;

  return (
    <section
      ref={root}
      aria-label={title}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerMove={(event) => event.pointerType === 'mouse' && wake()}
      onFocus={(event) => event.target.matches(':focus-visible') && wake()}
      data-theme="dark"
      data-surface="media"
      data-status={status}
      data-active={active || undefined}
      data-testid="app-player"
      data-bare={bare || undefined}
      className="media-compact relative size-full overflow-hidden bg-canvas text-media-fg outline-offset-[-2px]! [container-type:size] select-none"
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
          // A new source (a renewed token, a resume on Safari's own HLS) puts the time at 0 until it seeks back to where
          // it was: that is not the episode starting over, so the mark waits for a settled picture.
          const settled = !element.seeking && element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
          if (mark !== null && settled) {
            if (
              now < AGE_MARK_TIMING.restartBelowMs &&
              (mark.over || mark.from >= AGE_MARK_TIMING.restartBelowMs)
            ) {
              // The same episode starts over (a replay, a return after its end): the age mark stands again for a while.
              setMark({ from: now, until: now + AGE_MARK_TIMING.againMs, over: false });
            } else if (!mark.over && (now >= mark.until || now < mark.from)) {
              // Its time is up, or the time was moved out of it: it leaves and stays away.
              setMark({ ...mark, over: true });
            }
          }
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

      {/* The whole picture is one target for gestures. The keyboard and screen readers use the buttons. */}
      <div
        aria-hidden
        className="absolute inset-0 touch-pan-y [-webkit-touch-callout:none]"
        onPointerDown={onSurfaceDown}
        onPointerMove={onSurfaceMove}
        onPointerUp={onSurfaceUp}
        onPointerCancel={onSurfaceCancel}
        // A long press is a pause, not the menu of the browser for the picture.
        onContextMenu={(event) => event.preventDefault()}
        data-testid="app-player-surface"
        data-held={held || undefined}
        data-fast={fast === 'off' ? undefined : fast}
        ref={surfaceRef}
      />

      {fast !== 'off' && onScreen && (
        <span
          role="status"
          className="pointer-events-none absolute start-1/2 top-[calc(env(safe-area-inset-top,0px)+5.5rem)] inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/56 px-3 py-1.5 text-label-md font-semibold text-media-fg motion-safe:animate-vy-fade-in rtl:translate-x-1/2"
          data-testid="app-player-fast"
        >
          {fast === 'unlocked' ? null : (
            <FastForward size={14} className="fill-current" strokeWidth={0} aria-hidden />
          )}
          {t(
            fast === 'held'
              ? 'player.speedFast'
              : fast === 'locked'
                ? 'player.speedLocked'
                : 'player.speedBack',
          )}
        </span>
      )}

      <div
        aria-hidden
        className={clsx(
          'pointer-events-none absolute inset-x-0 bottom-0 h-(--vy-player-scrim-bottom-height) scrim-bottom',
          'transition-opacity duration-(--vy-duration-fade)',
          !(onScreen && !quiet && !bare) && 'opacity-0',
        )}
      />

      {rating && onScreen && (
        // Only at the start: it does not come back on a pause, a tap or with the controls.
        <RatingMark rating={rating} shown={mark === null || !mark.over} />
      )}

      {slow && status === 'buffering' && onScreen && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Spinner size={40} label={t('player.buffering')} />
        </div>
      )}

      {onScreen && !quiet && (status === 'paused' || status === 'ended') && (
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
      {onScreen && sign !== null && status !== 'paused' && status !== 'ended' && (
        <span
          key={sign}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2"
          data-testid="app-player-tap-sign"
        >
          <span className="grid size-16 animate-tap-sign place-items-center rounded-full bg-black/48 text-media-icon motion-reduce:animate-fade-out-late">
            <Play size={30} className="ms-1 fill-current" strokeWidth={0} />
          </span>
        </span>
      )}
      {hearts.map((heart) => (
        <span
          key={heart.id}
          aria-hidden
          className="pointer-events-none absolute -translate-1/2"
          style={{ left: heart.x, top: heart.y, '--app-heart-tilt': `${heart.tilt}deg` } as CSSProperties}
          data-testid="app-player-heart"
        >
          <Heart
            size={96}
            strokeWidth={0}
            className="animate-heart-burst fill-like drop-shadow-[0_4px_16px_rgb(0_0_0/0.35)] motion-reduce:animate-fade-out-late"
          />
        </span>
      ))}

      {onScreen && (
        // The bottom of the frame, as in a feed of short videos: the text at the start and the action column at the end
        // stand side by side, so the text never runs under the column; the controls and the hairline of time below both.
        // In a low window (a phone held sideways) the film stands in the middle: the text keeps to the free side of it, the
        // actions stand in rows of three on the other, below the age mark, and the subtitles stay under the film.
        // `--app-player-inset-bottom`: a screen whose frame already ends above the tab bar and the home indicator sets 0.
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col pb-[var(--app-player-inset-bottom,env(safe-area-inset-bottom,0px))]">
          <div className="flex items-end gap-2 ps-[max(0.75rem,env(safe-area-inset-left,0px))] pe-[max(0.25rem,env(safe-area-inset-right,0px))]">
            <div className="min-w-0 flex-1">
              {active && (
                <OfflineBanner body={t('player.offlineBody')} className="pointer-events-auto mb-3" />
              )}
              {cue.length > 0 && (
                // As wide at the start as the action column is at the end: the lines stand in the middle of the film.
                <div
                  className={clsx(
                    'mb-1.5 text-center low:ps-40 low:*:mx-auto low:*:max-w-[66cqw]',
                    rail ? 'ps-14' : 'px-6',
                  )}
                  lang={subtitles?.languageCode}
                  dir="auto"
                  data-testid="app-player-cue"
                >
                  {cue.map((text, index) => (
                    <p
                      key={index}
                      className="cue-size type-subtitle text-balance whitespace-pre-line text-(--vy-player-subtitle-fg) text-outline"
                    >
                      {cueLines(text)}
                    </p>
                  ))}
                </div>
              )}
              {silenced && muted && !quiet && (
                <button
                  type="button"
                  onClick={() => onMutedChange(false)}
                  className="pointer-events-auto mb-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-black/60 px-4 text-label-lg"
                  data-testid="app-player-sound"
                >
                  <VolumeX size={18} strokeWidth={1.75} aria-hidden />
                  {t('player.tapForSound')}
                </button>
              )}
              {caption && (
                // The text gives its place back when the bars leave, so the subtitles slide down to the bottom of the film.
                // A held finger only clears the picture: nothing moves.
                <div
                  className={clsx(
                    'grid transition-[grid-template-rows] duration-(--vy-duration-base) ease-standard',
                    bare ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]',
                  )}
                >
                  <div
                    className={clsx(
                      'min-h-0 min-w-0 low:max-w-[max(16rem,calc(50cqw-28.125cqh-1.5rem))]',
                      fading,
                      bare && 'overflow-hidden',
                      (quiet || bare) && HIDDEN,
                    )}
                    data-testid="app-player-caption"
                  >
                    {caption}
                  </div>
                </div>
              )}
            </div>
            {rail && (
              <div
                className={clsx(
                  'flex w-14 shrink-0 flex-col items-center gap-2 pb-1 low:w-40 low:flex-row low:flex-wrap low:items-start low:justify-end low:gap-1',
                  fading,
                  (quiet || bare) && HIDDEN,
                )}
                data-testid="app-player-rail"
              >
                {rail}
              </div>
            )}
          </div>

          {/* Our faint mark, in a line of its own between the text and the controls: it never lies on the caption, the
              action column, the subtitles or the time, and it stays when they leave. */}
          <div aria-hidden className="pointer-events-none flex justify-center pt-0.5 pb-1.5">
            <Watermark />
          </div>

          {/* The controls fold away while the film plays, as in a feed of short videos, and unfold under the text on a
              pause, a key or a mouse; the text slides down to make room instead of lying under them. */}
          <div
            className={clsx(
              'grid transition-[grid-template-rows] duration-(--vy-duration-base) ease-standard',
              showControls && !quiet ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            )}
            data-testid="app-player-controls"
          >
            <div
              className={clsx(
                'flex min-h-0 items-center overflow-hidden ps-[max(0.25rem,env(safe-area-inset-left,0px))] pe-[max(0.25rem,env(safe-area-inset-right,0px))]',
                fading,
                (!showControls || quiet) && HIDDEN,
              )}
            >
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
                className="px-1 text-body-sm whitespace-nowrap text-media-fg tabular-nums [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]"
                aria-hidden
                dir="ltr"
              >
                {/* "0:00 / 0:00" before the grant looked stuck. */}
                {duration > 0 ? `${format.duration(position)} / ${format.duration(duration)}` : '–:–'}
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
          </div>
          {/* The hairline of time lies on the bottom edge of the film and stays while it plays; a held finger clears the
              whole picture. Its touch area reaches up from the edge. */}
          <div
            className={clsx(
              'pointer-events-auto -mb-3.5 transition-opacity duration-(--vy-duration-fade)',
              held && 'pointer-events-none opacity-0',
            )}
          >
            <Slider
              variant="edge"
              label={t('player.seek')}
              valueText={t('player.seekValue', {
                position: format.duration(position),
                duration: format.duration(duration),
              })}
              preview={`${format.duration(position)} / ${format.duration(duration)}`}
              value={Math.min(position, duration)}
              max={duration}
              buffered={buffered}
              step={1000}
              onChange={seek}
              onScrub={(next) => {
                setScrubbing(next);
                if (!next) wake();
              }}
            />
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
            (quiet || bare) && onScreen ? 'opacity-0' : '*:pointer-events-auto',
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
 * The line breaks of a file are made for a wide film. Here the text breaks by itself into even lines; only the lines of
 * two speakers, which start with a dash, stay apart.
 */
const cueLines = (text: string): string => text.replace(/\s*\n\s*(?![-–—\s])/g, ' ');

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
