'use client';

import type { PlaybackGrant, ProgressBatchResult } from '@platform/contracts';
import { PLAYBACK_INTERVALS } from '@platform/contracts/dist/playback';
import { playbackRoutes } from '@platform/contracts/dist/routes/playback.routes';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { apiFor } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { ProgressQueue } from './progress';

const api = apiFor({ playback: playbackRoutes });

/** Renew this long before the token ends, so a slow network still has time. */
const RENEW_BEFORE_MS = 60_000;
const RETRY_AFTER_MS = 5000;

/** No network, a rate limit or a restart of the API: says nothing about the right to watch. */
const isPassing = (error: unknown): error is ApiError =>
  error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);

export interface PlaybackReport {
  positionMs: number;
  /** Time really played since the last report. */
  watchedMs: number;
  audioLanguage?: string;
  /** Paused, finished, hidden or closed: send now. */
  final: boolean;
}

export interface Playback {
  grant: PlaybackGrant | null;
  /** ENTITLEMENT_REQUIRED: show the unlock sheet. STREAM_LIMIT: offer to stop the other streams. */
  error: unknown;
  report: (report: PlaybackReport) => void;
  /** Asks again: after an unlock, or after "stop other streams". */
  retry: () => void;
  /** A new token for the running session, at once: the media server refused the old one. */
  renew: () => void;
  stopOtherStreams: () => Promise<void>;
}

export interface UsePlaybackOptions {
  episodeId: string;
  /** False for an episode outside of the window [-1, +1] around the current one. */
  enabled: boolean;
  /** The episode on screen. Only this one holds a stream and sends heartbeats. */
  active: boolean;
  dataSaver?: boolean;
  /** `autoUnlocks` of the answer opened the next episode: tell the person what it cost (BR-215). */
  onProgressResult?: (result: ProgressBatchResult) => void;
}

/** The server side of one playing episode: grant, renewal, heartbeat, progress and the end of the session. */
export function usePlayback({
  episodeId,
  enabled,
  active,
  dataSaver,
  onProgressResult,
}: UsePlaybackOptions): Playback {
  const [grant, setGrant] = useState<PlaybackGrant | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const onResult = useRef(onProgressResult);
  const queue = useRef<ProgressQueue>(null);
  const renewNow = useRef<(() => void) | null>(null);
  /** Opens a new session when the server ended the running one. */
  const startOver = useRef<(() => void) | null>(null);
  const heartbeatOf = useRef<string>(undefined);
  useEffect(() => {
    onResult.current = onProgressResult;
  }, [onProgressResult]);

  const request = useEffectEvent((playbackSessionId: string | undefined, signal: AbortSignal) =>
    api.playback.createPlaybackToken(
      {
        params: { episodeId },
        body: { playbackSessionId, networkMode: dataSaver ? 'DATA_SAVER' : 'UNKNOWN' },
      },
      { signal },
    ),
  );

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    let sessionId: string | undefined;
    let timer: ReturnType<typeof setTimeout>;

    const run = async () => {
      clearTimeout(timer);
      try {
        const next = await request(sessionId, abort.signal);
        sessionId = next.playbackSessionId;
        setGrant(next);
        setError(null);
        const wait = new Date(next.expiresAt).getTime() - Date.now() - RENEW_BEFORE_MS;
        timer = setTimeout(run, Math.max(5000, wait));
      } catch (failure) {
        if (abort.signal.aborted) return;
        // A renewal that fails for a moment leaves the running video alone; the player reports it if it stops.
        if (sessionId && isPassing(failure)) {
          timer = setTimeout(run, Math.max(RETRY_AFTER_MS, (failure.retryAfterSeconds ?? 0) * 1000));
          return;
        }
        setGrant(null);
        setError(failure);
      }
    };
    void run();
    renewNow.current = () => void run();
    startOver.current = () => {
      sessionId = undefined;
      void run();
    };

    return () => {
      abort.abort();
      renewNow.current = null;
      startOver.current = null;
      clearTimeout(timer);
      setGrant(null);
      setError(null);
      if (sessionId) {
        void queue.current?.flush(true);
        // Frees the stream for another device. The lease ends by itself when this does not arrive.
        void api.playback
          .endPlaybackSession({ params: { playbackSessionId: sessionId } }, { init: { keepalive: true } })
          .catch(() => {});
      }
    };
  }, [episodeId, enabled, attempt]);

  const sessionId = grant?.playbackSessionId;
  useEffect(() => {
    if (!active || !sessionId) return;
    const beat = () => {
      api.playback.sendHeartbeat({ body: { playbackSessionId: sessionId } }).catch((failure: unknown) => {
        // Either the next episode on this device ended the session, or another device did. A new grant tells which: it
        // is refused with STREAM_LIMIT only while the other device really plays.
        if (failure instanceof ApiError && failure.is('STREAM_LIMIT')) startOver.current?.();
      });
    };
    // The person swiped back. The heartbeat of the episode in between has ended this session (ARCHITECTURE 10.2): find
    // out now and not in the middle of the scene.
    if (heartbeatOf.current === sessionId) beat();
    heartbeatOf.current = sessionId;
    const timer = setInterval(beat, PLAYBACK_INTERVALS.heartbeat * 1000);
    return () => clearInterval(timer);
  }, [active, sessionId]);

  const report = useCallback(
    ({ final, ...event }: PlaybackReport) => {
      queue.current ??= new ProgressQueue(
        (body, { keepalive }) => api.playback.reportProgress({ body }, { init: { keepalive } }),
        (result) => onResult.current?.(result),
      );
      queue.current.add({ ...event, episodeId, playbackSessionId: sessionId });
      if (final) void queue.current.flush(document.visibilityState === 'hidden');
    },
    [episodeId, sessionId],
  );
  return {
    grant,
    error,
    report,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    renew: useCallback(() => renewNow.current?.(), []),
    stopOtherStreams: useCallback(async () => {
      await api.playback.stopOtherStreams();
      setAttempt((n) => n + 1);
    }, []),
  };
}
