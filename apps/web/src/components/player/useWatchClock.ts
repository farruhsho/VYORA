'use client';

import { PLAYBACK_INTERVALS } from '@platform/contracts/dist/playback';
import { useCallback, useRef } from 'react';

export interface WatchReport {
  positionMs: number;
  watchedMs: number;
  final: boolean;
}

/**
 * Counts the time that was really played. A seek, a pause and a stall add nothing. Reports every 10 s of playing, and at
 * once when `stop` is called (BR-761, BR-462).
 */
export function useWatchClock(onReport: (report: WatchReport) => void) {
  const state = useRef({ last: null as number | null, watched: 0, reported: -1 });

  const tick = useCallback(
    (positionMs: number, playing: boolean) => {
      const clock = state.current;
      const step = clock.last === null ? 0 : positionMs - clock.last;
      clock.last = playing ? positionMs : null;
      // `timeupdate` comes about four times a second. A larger or negative step is a seek.
      if (playing && step > 0 && step < 2000) clock.watched += step;
      if (clock.watched >= PLAYBACK_INTERVALS.progress * 1000) {
        onReport({ positionMs: Math.round(positionMs), watchedMs: Math.round(clock.watched), final: false });
        clock.watched = 0;
        clock.reported = Math.round(positionMs);
      }
    },
    [onReport],
  );
  const stop = useCallback(
    (positionMs: number) => {
      const clock = state.current;
      const position = Math.round(positionMs);
      clock.last = null;
      // Nothing happened since the last report: two events in a row (pause, then hidden) send one.
      if (clock.watched < 1 && position === clock.reported) return;
      if (position === 0 && clock.watched < 1) return;
      onReport({ positionMs: position, watchedMs: Math.round(clock.watched), final: true });
      clock.watched = 0;
      clock.reported = position;
    },
    [onReport],
  );
  return { tick, stop };
}
