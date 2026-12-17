'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Below the `md` breakpoint: a phone, upright or not. */
export const PHONE = '(width < 52.5rem)';
export const CALM = '(prefers-reduced-motion: reduce)';

/** False on the server and in the first render of the browser. Use it for behaviour; layout belongs to CSS. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  );
}
