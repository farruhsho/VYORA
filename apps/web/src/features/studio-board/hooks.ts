'use client';

/**
 * Data of the studio screens. Every key starts with `video-studio`, so when the shared composer or the takes grid
 * invalidate their cache (after a start, a cancel or a chosen take), the board refreshes too.
 */
import type { Project } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api, keys } from '@/features/video-studio/api';
import { POLL_MS, isUnfinished } from '@/features/video-studio/logic';
import { savesOf } from '@/features/video-studio/shotSaves';
import { useSession } from '@/lib/session/provider';
import { episodeCounts, filmOf, hasTake, sandboxTitle, takeCountsOf, type EpisodeCounts } from './logic';

export const boardKeys = {
  all: ['video-studio', 'screens'] as const,
  projects: () => ['video-studio', 'screens', 'projects'] as const,
  project: (projectId: string) => ['video-studio', 'screens', 'project', projectId] as const,
  episodes: (projectId: string) => ['video-studio', 'screens', 'episodes', projectId] as const,
  pipeline: (episodeId: string) => ['video-studio', 'screens', 'pipeline', episodeId] as const,
  script: (episodeId: string) => ['video-studio', 'screens', 'script', episodeId] as const,
  scenes: (episodeId: string) => ['video-studio', 'screens', 'scenes', episodeId] as const,
  scene: (sceneId: string) => ['video-studio', 'screens', 'scene', sceneId] as const,
  shots: (episodeId: string) => [...keys.shotLists(), episodeId] as const,
  shot: keys.shot,
  episodeJobs: (episodeId: string) => ['video-studio', 'screens', 'episode-jobs', episodeId] as const,
  film: (episodeId: string) => ['video-studio', 'screens', 'film', episodeId] as const,
  episodeMedia: (episodeId: string) => ['video-studio', 'screens', 'episode-media', episodeId] as const,
  sandbox: (userId: string) => ['video-studio', 'screens', 'sandbox', userId] as const,
  gateDecisions: (artifactId: string) => ['video-studio', 'screens', 'gate-decisions', artifactId] as const,
};

export function useProject(projectId: string) {
  return useQuery({
    queryKey: boardKeys.project(projectId),
    queryFn: ({ signal }) => api.studio.getProject({ params: { projectId } }, { signal }),
    enabled: Boolean(projectId),
  });
}

export function useEpisodes(projectId: string, enabled = true) {
  return useQuery({
    queryKey: boardKeys.episodes(projectId),
    queryFn: ({ signal }) =>
      api.studio.listEpisodes({ params: { projectId }, query: { limit: 100 } }, { signal }),
    enabled: enabled && Boolean(projectId),
  });
}

/** The episode with its gates. There is no getEpisode route; the pipeline carries the episode. */
export function usePipeline(episodeId: string) {
  return useQuery({
    queryKey: boardKeys.pipeline(episodeId),
    queryFn: ({ signal }) => api.studio.getPipeline({ params: { episodeId } }, { signal }),
  });
}

export const scriptQuery = (episodeId: string) =>
  queryOptions({
    queryKey: boardKeys.script(episodeId),
    queryFn: ({ signal }) => api.studio.getScript({ params: { episodeId } }, { signal }),
  });

export function useScript(episodeId: string, enabled = true) {
  return useQuery({ ...scriptQuery(episodeId), enabled });
}

export function useScenes(episodeId: string) {
  return useQuery({
    queryKey: boardKeys.scenes(episodeId),
    queryFn: ({ signal }) => api.studio.listScenes({ params: { episodeId } }, { signal }),
    enabled: Boolean(episodeId),
  });
}

export function useScene(sceneId: string | null | undefined) {
  return useQuery({
    queryKey: boardKeys.scene(sceneId ?? ''),
    queryFn: ({ signal }) => api.studio.getScene({ params: { sceneId: sceneId! } }, { signal }),
    enabled: Boolean(sceneId),
  });
}

/** Every shot of the episode, polled every 3 s while one of them is being shot. */
export function useShots(episodeId: string) {
  return useQuery({
    queryKey: boardKeys.shots(episodeId),
    queryFn: ({ signal }) => api.studio.listShots({ params: { episodeId }, query: {} }, { signal }),
    enabled: Boolean(episodeId),
    refetchInterval: (query) =>
      (query.state.data?.items ?? []).some(
        (shot) => shot.status === 'GENERATING' || (shot.activeJob && isUnfinished(shot.activeJob.status)),
      )
        ? POLL_MS
        : false,
  });
}

/**
 * The counts of the film, so «Снято 2 из 16» is the same number on every screen. Undefined while they load, or when they
 * cannot.
 */
export function useFilmCounts(episodeId: string): { counts: EpisodeCounts | undefined; isPending: boolean } {
  const scenes = useScenes(episodeId);
  const shots = useShots(episodeId);
  const film = scenes.data && shots.data && filmOf(scenes.data.items, shots.data.items);
  // The status of a shot says that it has a take, except while it is being shot once more or is out of date.
  const isUnsure = film?.shots.some(
    (shot) => !hasTake(shot) && (shot.status === 'GENERATING' || shot.status === 'STALE'),
  );
  const jobs = useEpisodeJobs(episodeId, isUnsure === true).data?.items;
  return {
    counts: film && episodeCounts(film.scenes, film.shots, takeCountsOf(jobs ?? [])),
    isPending: scenes.isPending || shots.isPending,
  };
}

/**
 * One shot, always asked again when a screen opens it (`isFetchedAfterMount`): the clip form starts from it, and a take is
 * paid for by what the form shows. A save that is still on its way comes first.
 */
export function useShot(shotId: string | null | undefined) {
  return useQuery({
    queryKey: boardKeys.shot(shotId ?? ''),
    queryFn: async ({ signal }) => {
      await savesOf(shotId!);
      return api.studio.getShot({ params: { shotId: shotId! } }, { signal });
    },
    enabled: Boolean(shotId),
    refetchOnMount: 'always',
  });
}

/** The generation jobs of an episode: take counts, the newest take per shot and a foreign GPU lock. */
export function useEpisodeJobs(episodeId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: boardKeys.episodeJobs(episodeId),
    queryFn: ({ signal }) =>
      api.ai.listJobs({ query: { episodeId, limit: 100, sort: '-queuedAt' } }, { signal }),
    refetchInterval: (query) =>
      (query.state.data?.items ?? []).some((job) => isUnfinished(job.status)) ? POLL_MS : false,
  });
}

async function findSandbox(
  userId: string,
  signal: AbortSignal,
): Promise<{ id: string; title: string } | null> {
  const title = sandboxTitle(userId);
  const found = await api.studio.listProjects({ query: { q: title, ownerId: userId, limit: 5 } }, { signal });
  const own = found.items.find((project) => project.title.toLowerCase() === title);
  return own ? { id: own.id, title: own.title } : null;
}

/** The sandbox project when there is one already: a page that only looks at the clips makes nothing. */
export function useFoundSandbox(isWanted: boolean) {
  const userId = useSession().me?.id ?? '';
  return useQuery({
    queryKey: [...boardKeys.sandbox(userId), 'found'],
    enabled: isWanted && Boolean(userId),
    queryFn: ({ signal }) => findSandbox(userId, signal),
  });
}

/**
 * The person's sandbox project («Песочница»), found by its reserved title or created on first use (README of
 * studio/story). The server answers a second create with the existing project, so two tabs never make two.
 */
export function useSandboxProject() {
  const { me, can } = useSession();
  const userId = me?.id ?? '';
  const mayCreate = can('studio.project.create');
  return useQuery({
    queryKey: boardKeys.sandbox(userId),
    enabled: Boolean(userId),
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<{ id: string; title: string } | null> => {
      const own = await findSandbox(userId, signal);
      if (own || !mayCreate) return own;
      const created: Project = await api.studio.createProject({
        body: { title: sandboxTitle(userId), originalLanguageCode: 'ru', publishable: false },
        idempotencyKey: newIdempotencyKey(),
      });
      return { id: created.id, title: created.title };
    },
  });
}
