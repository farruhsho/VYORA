'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasPermission, type PermissionName } from '@platform/contracts/dist/permissions';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import type { Me } from '@platform/contracts';
import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useToast } from '@/components/ui/Toast';
import { isAccountPath, isStaffPath } from '@/config/areas';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { ApiError, describeError } from '@/lib/api/errors';
import { forgetTabDrafts } from '@/lib/utils/storage';
import { onSessionEnd } from './events';

const api = apiFor({ auth: authRoutes, users: usersRoutes });

type Person = { kind: 'user'; me: Me } | { kind: 'guest' };

export interface Session {
  /** `loading` until the server confirmed the account or opened a guest session. */
  status: 'loading' | 'user' | 'guest' | 'error';
  me: Me | null;
  /** True once calls of guests and accounts can be made. Pass it to `enabled` of a query. */
  ready: boolean;
  /** Why there is no session yet. Show it with `retry`: a query that waits for `ready` would load without end. */
  error: unknown;
  retry: () => void;
  /** Hides a control. The API refuses the action on its own. */
  can: (permission: PermissionName | readonly PermissionName[]) => boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);
export const SESSION_KEY = ['session'] as const;

export interface SessionProviderProps {
  hasSession: boolean;
  hasGuest: boolean;
  /** Viewer pages open a guest session (GUEST-001). Studio and Admin never do. */
  allowGuest: boolean;
  /** Known from the server render of a guarded page. */
  initialMe?: Me;
  children: ReactNode;
}

export function SessionProvider({
  hasSession,
  hasGuest,
  allowGuest,
  initialMe,
  children,
}: SessionProviderProps) {
  const { t, locale, path } = useI18n();
  const toast = useToast();
  const client = useQueryClient();

  const opening = useRef<Promise<unknown>>(null);
  /** Once per page, also when the first request and the end of a session ask for it together. */
  const openGuest = useCallback(async () => {
    if (!allowGuest || hasGuest) return;
    opening.current ??= api.auth
      .createGuestSession({
        body: { uiLocale: locale.code, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      })
      .catch((error: unknown) => {
        opening.current = null;
        throw error;
      });
    await opening.current;
  }, [allowGuest, hasGuest, locale.code]);

  const query = useQuery<Person>({
    queryKey: SESSION_KEY,
    staleTime: 5 * 60_000,
    initialData: initialMe ? { kind: 'user', me: initialMe } : undefined,
    queryFn: async ({ signal }) => {
      if (hasSession) {
        try {
          return { kind: 'user', me: await api.users.getMe(undefined, { signal }) };
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
        }
      }
      await openGuest();
      return { kind: 'guest' };
    },
  });

  useEffect(
    () =>
      onSessionEnd((reason) => {
        const asGuest = () => client.setQueryData<Person>(SESSION_KEY, { kind: 'guest' });
        // The person goes on watching as a guest, and for that a guest session has to exist first.
        openGuest().then(asGuest, asGuest);
        const { pathname, search } = window.location;
        if (isStaffPath(pathname) || isAccountPath(splitLocale(pathname).path)) {
          window.location.assign(`${path('/login')}?next=${encodeURIComponent(pathname + search)}`);
        } else {
          toast.show({ message: describeError(t, reason).message });
        }
      }),
    [client, openGuest, path, t, toast],
  );

  const signOut = useCallback(async () => {
    await api.auth.logout();
    forgetTabDrafts();
    // A full load drops every cached answer of the old session.
    window.location.assign(path('/'));
  }, [path]);

  const person = query.data;
  const { refetch, isError, error } = query;
  const value = useMemo<Session>(() => {
    const me = person?.kind === 'user' ? person.me : null;
    return {
      status: person ? person.kind : isError ? 'error' : 'loading',
      me,
      ready: person !== undefined,
      error: person ? null : error,
      retry: () => void refetch(),
      can: (permission) => me !== null && hasPermission(me.permissions, permission),
      signOut,
    };
  }, [person, isError, error, refetch, signOut]);

  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): Session {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession needs a SessionProvider');
  return value;
}
