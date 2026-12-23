'use client';

/**
 * What the clip form remembers on this computer: which model a person used last, and which parts of the form are open. Ids and
 * yes or no only, never a word of a prompt, a price or a key.
 */
import type { StudioMode } from '@platform/contracts/dist/video-studio';
import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from '@/lib/utils/storage';

const OPEN = 'video-studio.open.';
const modelKey = (userId: string, mode: StudioMode) => `video-studio.model.${userId}.${mode}`;

const listeners = new Set<() => void>();
/** Choices that the browser refuses to keep (private mode): they hold until the page is closed. */
const unsaved = new Map<string, string>();

const read = (key: string): string | null => unsaved.get(key) ?? readStorage(key);
function save(key: string, value: string): void {
  writeStorage(key, value);
  if (readStorage(key) === value) unsaved.delete(key);
  else unsaved.set(key, value);
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Whether a part of the form is open. The server knows nothing of it, so the first picture of the page has it closed. */
export function useRememberedOpen(name: string): [open: boolean, setOpen: (open: boolean) => void] {
  const key = OPEN + name;
  const open = useSyncExternalStore(
    subscribe,
    () => read(key) === '1',
    () => false,
  );
  return [open, (next) => save(key, next ? '1' : '0')];
}

/** Per person, because two people can share a computer, and per mode: a video and a frame are made by different models. */
export const lastModelOf = (userId: string | undefined, mode: StudioMode): string | null =>
  userId ? read(modelKey(userId, mode)) : null;

export function rememberModel(userId: string | undefined, mode: StudioMode, modelId: string): void {
  if (userId) save(modelKey(userId, mode), modelId);
}
