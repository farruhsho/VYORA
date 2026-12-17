'use client';

import { useSyncExternalStore } from 'react';

/**
 * Options of every request that a person sends with a button. `always`: without a network the answer is our error text
 * at once. The default of the library would wait in silence and send the form whenever the connection comes back.
 */
export const asForm = { networkMode: 'always', meta: { handlesError: true } } as const;

/** The same, with the error as a toast: for switches and small actions that have no place for a text of their own. */
export const asAction = { networkMode: 'always' } as const;

const subscribe = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

/** False only when the browser is sure that there is no network. */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
