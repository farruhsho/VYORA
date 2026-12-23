'use client';

/**
 * Reject reasons of takes («Брак…», spec 3.2). `ai.rateResult` is not built yet (U-10), so the reasons live only in this
 * browser tab's sessionStorage and the screen says «не сохраняется на сервере». Nothing here reaches the server.
 */
import { useSyncExternalStore } from 'react';
import type { RejectTag } from '@platform/contracts/dist/video-studio';

export interface RejectNote {
  tags: RejectTag[];
  note: string;
  at: string;
}

const PREFIX = 'video-studio.reject.';
let version = 0;
const EVENT = 'video-studio:reject';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readReject(resultId: string): RejectNote | null {
  const raw = storage()?.getItem(PREFIX + resultId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RejectNote;
    return Array.isArray(parsed.tags) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeReject(resultId: string, note: RejectNote | null): void {
  const store = storage();
  if (!store) return;
  try {
    if (note) store.setItem(PREFIX + resultId, JSON.stringify(note));
    else store.removeItem(PREFIX + resultId);
  } catch {
    // A full or blocked storage loses the note; it was never saved anywhere else either.
  }
  version += 1;
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (listener: () => void) => {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
};

/** Re-renders when a reject note changes; read the notes with `readReject`. */
export function useRejectVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}
