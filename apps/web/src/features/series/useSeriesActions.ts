'use client';

import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { engagementRoutes } from '@platform/contracts/dist/routes/engagement.routes';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { authPaths } from '@/features/auth/addresses';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { copyText } from '@/lib/clipboard';
import { useSession } from '@/lib/session/provider';
import { useOnline } from '@/lib/utils/useOnline';

const api = apiFor({ catalog: catalogRoutes, engagement: engagementRoutes });

/** What this person has with the series: saved, followed, and where to go on. */
export function useSeriesState(seriesId: string, enabled = true) {
  const { ready } = useSession();
  return useQuery({
    queryKey: ['series', 'state', seriesId],
    queryFn: ({ signal }) => api.catalog.getSeriesViewerState({ params: { seriesId } }, { signal }),
    enabled: ready && enabled,
  });
}

export interface Toggle {
  on: boolean;
  /** False while nobody told this page the state yet: the button is an action then, not a switch. */
  known: boolean;
  /** Without a network nothing can be saved, so the switch waits (SCREENS 0.2 Off). */
  disabled: boolean;
  set: (on: boolean) => void;
}

/**
 * A switch that answers at once and goes back when the server refuses. The state lives in the cache, so every button for
 * the same thing shows the same. Quick taps are sent one after another. `onSaved` runs with the answer of the server.
 */
function useToggle(
  key: readonly string[],
  initial: boolean | undefined,
  send: (on: boolean) => Promise<boolean>,
  onSaved?: (on: boolean) => void,
): Toggle {
  const client = useQueryClient();
  const online = useOnline();
  const { data } = useQuery<boolean | null>({ queryKey: key, queryFn: skipToken });
  const value = data !== undefined ? data : (initial ?? null);
  const { mutate } = useMutation({
    scope: { id: key.join(':') },
    mutationFn: send,
    onMutate: (next: boolean) => {
      client.setQueryData(key, next);
      return { before: value };
    },
    onSuccess: (saved) => {
      client.setQueryData(key, saved);
      onSaved?.(saved);
    },
    onError: (_error, _next, context) => client.setQueryData(key, context?.before ?? null),
  });
  return {
    on: value === true,
    known: value !== null,
    disabled: !online,
    set: (next) => {
      if (online) mutate(next);
    },
  };
}

export function useFavorite(seriesId: string, initial?: boolean): Toggle {
  const { t } = useI18n();
  const toast = useToast();
  return useToggle(
    ['favorite', seriesId],
    initial,
    async (on) => {
      const call = on ? api.engagement.addFavorite : api.engagement.removeFavorite;
      const { isFavorite } = await call({ params: { seriesId } });
      return isFavorite;
    },
    (on) => {
      track('favorite_toggle', { seriesId, on });
      toast.show({ message: t(on ? 'viewer.saved' : 'viewer.unsaved') });
    },
  );
}

/**
 * Following needs an account. With `onNeedsSignIn` a guest's tap calls it, so the page can say why and stay where it is;
 * without it a guest goes to the sign-in page and comes back here.
 */
export function useFollow(seriesId: string, initial?: boolean, onNeedsSignIn?: () => void): Toggle {
  const { status } = useSession();
  const { path } = useI18n();
  const router = useRouter();
  const toggle = useToggle(
    ['follow', seriesId],
    initial,
    async (on) => {
      if (!on) {
        await api.engagement.unfollowSeries({ params: { seriesId } });
        return false;
      }
      // Nobody sends notifications yet, so none are promised.
      await api.engagement.followSeries({ params: { seriesId }, body: { notifyNewEpisodes: false } });
      return true;
    },
    (on) => track('follow_toggle', { seriesId, on, notify: false }),
  );
  const guest = status !== 'user';
  return {
    on: !guest && toggle.on,
    known: guest || toggle.known,
    disabled: toggle.disabled,
    set: (on) => {
      if (guest && onNeedsSignIn) {
        onNeedsSignIn();
        return;
      }
      if (guest) {
        const { pathname, search } = window.location;
        router.push(path(authPaths.login(pathname + search, 'follow')));
        return;
      }
      toggle.set(on);
    },
  };
}

/** Without `initial` the state is not known until the first answer: a tap likes, and the answer says what is true. */
export function useLike(
  { seriesId, episodeId }: { seriesId: string; episodeId: string },
  initial?: boolean,
): Toggle {
  return useToggle(
    ['like', episodeId],
    initial,
    async (on) => {
      const call = on ? api.engagement.likeEpisode : api.engagement.unlikeEpisode;
      const { isLiked } = await call({ params: { episodeId } });
      return isLiked;
    },
    (on) => track('like_toggle', { seriesId, episodeId, on }),
  );
}

/** The share sheet of the system on a phone, otherwise the link goes to the clipboard. */
export function useShare() {
  const { t } = useI18n();
  const toast = useToast();
  return async (target: { url: string; title: string; seriesId: string; episodeId?: string }) => {
    const { title, seriesId, episodeId } = target;
    const url = new URL(target.url, window.location.origin).href;
    const native = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
    const event = { seriesId, episodeId, target: native ? 'system' : 'link' };
    track('share_initiated', event);
    try {
      if (native) await navigator.share({ title, url });
      else await copyText(url);
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast.show({ variant: 'error', message: t('viewer.shareFailed', { url: readable(url) }) });
      return;
    }
    track('share_completed', event);
    if (!native) toast.show({ variant: 'success', message: t('viewer.linkCopied') });
  };
}

/** The address as people read it: Cyrillic, not percent signs. */
function readable(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
