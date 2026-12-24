'use client';

import { useQuery, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ReauthCancelled } from '@/lib/api/errors';
import { useReauth } from './useReauth';

type Options<T> = Omit<UseQueryOptions<T>, 'queryFn' | 'refetchOnWindowFocus' | 'refetchOnReconnect'> & {
  queryFn: (context: { signal: AbortSignal }) => Promise<T>;
};

/** The window was closed without a password, and there is nothing to show yet: `ErrorState` asks again. */
export const waitsForPassword = ({ data, error }: Pick<UseQueryResult, 'data' | 'error'>): boolean =>
  data === undefined && error instanceof ReauthCancelled;

/**
 * `useQuery` for what the API shows only after a fresh password (a route with a sensitive permission). When the API asks,
 * the window for the password opens by itself, and the answer fills the page: the screen has to render `dialog` in every
 * state, loading too. The page does not load again on its own when the tab comes back, so the window never opens unasked.
 */
export function useConfirmedQuery<T>({ queryFn, ...options }: Options<T>): {
  query: UseQueryResult<T>;
  dialog: ReactNode;
} {
  const { confirmed, dialog } = useReauth();
  const query = useQuery<T>({
    ...options,
    queryFn: ({ signal }) => confirmed(() => queryFn({ signal })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return { query, dialog };
}
