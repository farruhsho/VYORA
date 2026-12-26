'use client';

/**
 * Reject reasons of takes («Брак…», spec 3.2). `ai.rateResult` is not built yet (U-10), so the reasons live only in this
 * browser tab's sessionStorage, until «Переснять» puts them into the order of the new take.
 */
import { useSyncExternalStore } from 'react';
import type { RejectTag } from '@platform/contracts/dist/video-studio';

export interface RejectNote {
  tags: RejectTag[];
  note: string;
  at: string;
}

/** Something that a new take can do better: «Другое» alone says nothing. */
export const canReshoot = ({ tags, note }: Pick<RejectNote, 'tags' | 'note'>): boolean =>
  note.trim() !== '' || tags.some((tag) => tag !== 'other');

const PREFIX = 'video-studio.reject.';
let version = 0;
const EVENT = 'video-studio:reject';
/** Marks that the browser refuses to keep (private mode, no space): they hold until the page is closed. */
const unsaved = new Map<string, RejectNote>();

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readReject(resultId: string): RejectNote | null {
  const kept = unsaved.get(resultId);
  if (kept) return kept;
  try {
    const raw = storage()?.getItem(PREFIX + resultId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RejectNote;
    return Array.isArray(parsed.tags) && typeof parsed.note === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeReject(resultId: string, note: RejectNote | null): void {
  unsaved.delete(resultId);
  try {
    const store = storage();
    if (note) {
      if (!store) throw new Error('no storage');
      store.setItem(PREFIX + resultId, JSON.stringify(note));
    } else store?.removeItem(PREFIX + resultId);
  } catch {
    if (note) unsaved.set(resultId, note);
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
