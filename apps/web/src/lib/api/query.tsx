'use client';

import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { describeError, isTransient, ReauthCancelled } from './errors';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /** The screen shows this error itself (a form, a dialog): no toast. */
      handlesError?: boolean;
    };
  }
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const toast = useToast();
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 10 * 60_000,
            // Without a network a request fails at once and the screen says so, instead of waiting without a word.
            networkMode: 'always',
            refetchOnReconnect: true,
            retry: (failures, error) => failures < 2 && isTransient(error) && navigator.onLine !== false,
            retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000) * (0.75 + Math.random() / 2),
          },
          /*
           * A repeated write needs the same idempotency key. The caller decides, never the library. Without a network a
           * write fails at once and is taken back with a toast: paused, it would look done and be lost with the tab.
           */
          mutations: { retry: false, networkMode: 'always' },
        },
        mutationCache: new MutationCache({
          onError: (error, _variables, _context, mutation) => {
            if (mutation.meta?.handlesError || error instanceof ReauthCancelled) return;
            const { message, reference } = describeError(t, error);
            toast.show({ variant: 'error', message: reference ? `${message} ${reference}` : message });
          },
        }),
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
