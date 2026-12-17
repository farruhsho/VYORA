'use client';

import type {
  FavoriteListQuery,
  FavoritePage,
  FollowPage,
  HistoryPage,
  PlaybackContinuePage,
} from '@platform/contracts';
import { engagementRoutes } from '@platform/contracts/dist/routes/engagement.routes';
import { playbackRoutes } from '@platform/contracts/dist/routes/playback.routes';
import { useInfiniteQuery, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Locale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';

export const libraryApi = apiFor({ engagement: engagementRoutes, playback: playbackRoutes });
const PAGE = 24;

/** Everything below `LIBRARY_KEY` depends on what was watched or saved. */
export const LIBRARY_KEY = ['library'] as const;

type Page = { items: readonly unknown[]; nextCursor: string | null };
type Load<P extends Page> = (
  query: { locale: Locale['code']; limit: number; cursor?: string },
  signal: AbortSignal,
) => Promise<P>;

/** Stale at once: the person comes back here from the player, and the list has changed by then. */
function useLibraryPages<P extends Page>(key: QueryKey, load: Load<P>, enabled = true) {
  const { locale } = useI18n();
  const { ready } = useSession();
  return useInfiniteQuery({
    queryKey: [...LIBRARY_KEY, ...key, locale.code],
    queryFn: ({ pageParam, signal }) => load({ locale: locale.code, limit: PAGE, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: ready && enabled,
    staleTime: 0,
  });
}

export const useContinueWatching = () =>
  useLibraryPages<PlaybackContinuePage>(['continue'], (query, signal) =>
    libraryApi.playback.listContinueWatching({ query }, { signal }),
  );

export const useHistory = () =>
  useLibraryPages<HistoryPage>(['history'], (query, signal) =>
    libraryApi.playback.listHistory({ query }, { signal }),
  );

export const useFavorites = (sort: FavoriteListQuery['sort']) =>
  useLibraryPages<FavoritePage>(['favorites', sort], (query, signal) =>
    libraryApi.engagement.listFavorites({ query: { ...query, sort } }, { signal }),
  );

export const useFollowing = (enabled: boolean) =>
  useLibraryPages<FollowPage>(
    ['following'],
    (query, signal) => libraryApi.engagement.listFollows({ query }, { signal }),
    enabled,
  );

/** Takes rows out of every cached page of one list. */
export function useForget<T>(key: string, idOf: (item: T) => string) {
  const client = useQueryClient();
  return useCallback(
    (ids: readonly string[]) =>
      client.setQueriesData<InfiniteData<{ items: T[]; nextCursor: string | null }>>(
        { queryKey: [...LIBRARY_KEY, key] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((item) => !ids.includes(idOf(item))),
            })),
          },
      ),
    [client, key, idOf],
  );
}
