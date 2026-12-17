'use client';

import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from '@/lib/utils/storage';

/** Only a time is kept, never the date of birth that was typed (BR-1401). */
const KEY = 'app_signup_paused_until';
const DAY = 24 * 60 * 60 * 1000;
const listeners = new Set<() => void>();

export function rememberRefusal(now = Date.now()): void {
  writeStorage(KEY, String(now + DAY));
  for (const listener of listeners) listener();
}

const isPaused = (): boolean => Number(readStorage(KEY) ?? 0) > Date.now();

/** After a refusal the form stays closed on this device for a day, so that trying other dates is pointless. */
export function useRefused(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isPaused,
    () => false,
  );
}
