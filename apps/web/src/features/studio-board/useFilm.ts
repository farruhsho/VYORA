'use client';

/**
 * The film of an episode: its newest state, the requests of the card «Фильм», and the way of a finished film to the video of
 * its episode. Joining is free. The board shows the card twice (for a computer and for a phone), so everything that must
 * exist once stands here.
 */
import type { AiJobSummary, RenderJob, Shot } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { isUnfinished } from '@/features/video-studio/logic';
import { rememberSeenFilm, useSeenFilm } from '@/features/video-studio/remembered';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import {
  actionOf,
  fileOf,
  hasVideo,
  isStatus,
  isUnderWay,
  isVideoOf,
  phaseOf,
  refusalOf,
  refusalWords,
  unchosenOf,
  type FilmRefusal,
  type ListWords,
} from './film';
import { boardKeys, useFilmCounts, useScenes, useScript, useShots } from './hooks';
import { approvedScript, boardStep, filmOf, scriptBoardPlan } from './logic';
import { useScreensI18n } from './messages';
import { approvalNeed } from './ScriptApproval';

const ASK_MS = 2000;
/** The server starts the first film by itself. This long after the last take the board looks for it. */
const FIRST_FILM_MS = 30_000;

/** «2.3 и 4.1». A long list names the first ones and counts the rest. */
export function useList(): ListWords {
  const { x, locale } = useScreensI18n();
  return (parts) => {
    const shown = parts.length > 5 ? [...parts.slice(0, 4), x('film.more', { n: parts.length - 4 })] : parts;
    return new Intl.ListFormat(locale.code, { type: 'conjunction' }).format(shown);
  };
}

/** The newest film of an episode, null when there is none. It is asked for again only while it waits or runs. */
export function useFilmJob(
  episodeId: string,
  enabled: boolean,
  /** True while the first film may appear at any moment. */
  isExpected: () => boolean = () => false,
) {
  return useQuery({
    queryKey: boardKeys.film(episodeId),
    queryFn: async ({ signal }): Promise<RenderJob | null> => {
      const { items } = await api.studio.listRenders(
        { query: { episodeId, kind: ['EPISODE_ASSEMBLY'], limit: 1 } },
        { signal },
      );
      return items[0] ?? null;
    },
    enabled: enabled && Boolean(episodeId),
    refetchInterval: ({ state: { data } }) =>
      isUnderWay(data) || (data === null && isExpected()) ? ASK_MS : false,
  });
}

/**
 * The film that is there still after a newer one was cancelled or failed: its file goes away only when a newer film is
 * finished. The server is not asked while the newest film has something to show itself.
 */
function useEarlierFilm(episodeId: string, newest: RenderJob | null | undefined) {
  return useQuery({
    queryKey: [...boardKeys.film(episodeId), 'earlier', newest?.id],
    queryFn: async ({ signal }): Promise<RenderJob | null> => {
      const { items } = await api.studio.listRenders(
        { query: { episodeId, kind: ['EPISODE_ASSEMBLY'], status: ['SUCCEEDED'], limit: 1 } },
        { signal },
      );
      return items[0] ?? null;
    },
    enabled: newest?.status === 'CANCELLED' || newest?.status === 'FAILED',
  });
}

/**
 * The film as the next step of a series outside of the board: `watch` when it is ready, else `go`. Null while a shot has no
 * take, while the script waits, and for a person who can do nothing about it.
 */
export function useFilmStep(episodeId: string): 'watch' | 'go' | null {
  const { can } = useSession();
  const scenes = useScenes(episodeId).data?.items;
  const shots = useShots(episodeId).data?.items;
  const { counts } = useFilmCounts(episodeId);
  const isAllTaken = counts !== undefined && counts.shots > 0 && counts.takes === counts.shots;
  // Asked for only at the end of the way, not for every series of the page.
  const script = useScript(episodeId, isAllTaken).data;
  const job = useFilmJob(episodeId, isAllTaken).data;
  if (!scenes || !shots || !counts || !script || job === undefined) return null;
  const approved = approvedScript(script);
  const step = boardStep({
    isScriptWaiting: approvalNeed(script) !== null,
    plan: approved ? scriptBoardPlan(approved, scenes, shots) : [],
    film: filmOf(scenes, shots),
    counts,
    mayEdit: can('studio.project.edit'),
    mayGenerate: can('studio.generate'),
  });
  if (step?.kind !== 'film') return null;
  if (actionOf(job) === 'watch') return 'watch';
  return can('studio.generate') ? 'go' : null;
}

/** The address of the film that plays. It stands outside of `boardKeys.all`: a new one would start the film from its beginning. */
export function useFilmUrl(assetId: string) {
  return useQuery({
    queryKey: ['studio-film-url', assetId],
    queryFn: ({ signal }) =>
      api.media.createAssetAccessUrl({ params: { assetId }, body: { disposition: 'INLINE' } }, { signal }),
    staleTime: Infinity,
    gcTime: 0,
  });
}

type Press = 'join' | 'retry' | 'cancel' | 'publish';

export interface FilmFailure {
  refusal: FilmRefusal | null;
  message: string;
}

/** What has to be answered before a film becomes the video of its episode. */
export type PublishQuestion = 'takes' | 'replace';

export interface Film {
  /** Undefined until the server has answered. */
  job: RenderJob | null | undefined;
  /** What can be watched: the file of this film, or of the one before it when this one was cancelled or failed. */
  file: string | null;
  /** The film that `file` belongs to when the newest one was cancelled or failed. */
  earlier: RenderJob | null;
  /** This person has opened the newest film. */
  isSeen: boolean;
  loadError: unknown;
  reload: () => void;
  busy: Press | null;
  failure: FilmFailure | null;
  join: () => void;
  retry: () => void;
  cancel: () => void;
  /** «Сделать видео серии» may be pressed. */
  mayPublish: boolean;
  /** The film that can be watched is the video of the episode already, also when the board has other takes since. */
  isEpisodeVideo: boolean;
  publish: () => void;
  question: PublishQuestion | null;
  /** The question «takes» is about these shots: nobody has chosen their take. */
  unchosen: string[];
  answer: (yes: boolean) => void;
}

export function useFilm({
  episodeId,
  shots,
  jobs,
  enabled,
  isAllTaken,
  isWatching,
}: {
  episodeId: string;
  /** The shots of the film. */
  shots: readonly Shot[];
  /** The generation jobs of the episode, undefined while they load. */
  jobs: readonly AiJobSummary[] | undefined;
  /** False while there is nothing that could be joined. */
  enabled: boolean;
  isAllTaken: boolean;
  /** The film is open over the page. */
  isWatching: boolean;
}): Film {
  const { x, t } = useScreensI18n();
  const { can, me } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const list = useList();

  // ---- its state ---------------------------------------------------------------------------------------

  const lookUntil = useRef(0);
  const statuses = useRef<Map<string, AiJobSummary['status']> | null>(null);
  const isExpected = useCallback(() => Date.now() < lookUntil.current, []);
  const query = useFilmJob(episodeId, enabled, isExpected);
  const job = query.data;
  const earlier = useEarlierFilm(episodeId, job).data ?? null;
  const assetId = fileOf(job ?? null);
  const file = assetId ?? fileOf(earlier);
  const seen = useSeenFilm(me?.id, episodeId);
  useEffect(() => {
    if (isWatching && file !== null) rememberSeenFilm(me?.id, episodeId, file);
  }, [isWatching, file, me?.id, episodeId]);
  const look = useCallback(() => {
    lookUntil.current = Date.now() + FIRST_FILM_MS;
    void client.invalidateQueries({ queryKey: boardKeys.film(episodeId) });
  }, [client, episodeId]);
  useEffect(() => {
    if (isAllTaken) look();
  }, [isAllTaken, look]);
  useEffect(() => {
    if (!jobs) return;
    const before = statuses.current;
    statuses.current = new Map(jobs.map(({ id, status }) => [id, status]));
    if (!before) return;
    const wasOver = (id: string) => before.has(id) && !isUnfinished(before.get(id)!);
    if (jobs.some(({ id, status }) => !isUnfinished(status) && !wasOver(id))) look();
  }, [jobs, look]);

  // ---- requests ----------------------------------------------------------------------------------------

  const running = useRef(false);
  const [busy, setBusy] = useState<Press | null>(null);
  /** A message is about the film that it was said of, and about its takes: when the person has mended them it is over. */
  const stamp = `${job?.id}:${job?.status}:${job?.film?.isOutdated}`;
  const takesStamp = shots.map(({ selectedTake }) => selectedTake?.result.id ?? '').join();
  const [failure, setFailure] = useState<(FilmFailure & { stamp: string; takesStamp: string | null }) | null>(
    null,
  );

  /** One request at a time. `call` answers with a message when it stopped at something that a person can mend. */
  const run = async (press: Press, call: () => Promise<string | void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(press);
    setFailure(null);
    // «Сделать видео серии» chooses takes itself.
    const about = { stamp, takesStamp: press === 'publish' ? null : takesStamp };
    try {
      const message = await call();
      if (message) setFailure({ ...about, refusal: null, message });
    } catch (caught) {
      const refusal = refusalOf(caught);
      if (refusal && isStatus(refusal)) {
        await client.invalidateQueries({ queryKey: boardKeys.film(episodeId) });
      } else {
        const words = refusal && refusalWords(refusal, list);
        setFailure({
          ...about,
          refusal,
          message: words ? x(words.key, words.values) : describeError(t, caught).message,
        });
      }
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  /** The answer is newer than a question that is still on its way. */
  const keep = async (answer: RenderJob) => {
    await client.cancelQueries({ queryKey: boardKeys.film(episodeId) });
    client.setQueryData<RenderJob | null>(boardKeys.film(episodeId), answer);
  };

  const join = () =>
    void run('join', async () =>
      keep(
        await api.studio.createRender({
          params: { episodeId },
          body: { kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW' },
          idempotencyKey: newIdempotencyKey(),
        }),
      ),
    );
  const retry = () =>
    void run('retry', async () => {
      if (!job) return;
      await keep(
        await api.studio.retryRender({
          params: { renderId: job.id },
          idempotencyKey: newIdempotencyKey(),
        }),
      );
    });
  const cancel = () =>
    void run('cancel', async () => {
      if (job) await keep(await api.studio.cancelRender({ params: { renderId: job.id } }));
    });

  // ---- the video of the episode --------------------------------------------------------------------------

  const unchosen = job?.film ? unchosenOf(job.film, shots) : [];
  const media = useQuery({
    queryKey: boardKeys.episodeMedia(episodeId),
    queryFn: ({ signal }) => api.media.getEpisodeMedia({ params: { episodeId } }, { signal }),
    enabled: can('content.edit') && file !== null,
  });
  // The film stays the video of the episode when the board has other takes by now.
  const isEpisodeVideo = file !== null && media.data !== undefined && isVideoOf(media.data, file);
  const mayPublish =
    can('content.edit') &&
    phaseOf(job ?? null) === 'ready' &&
    job?.film?.canBeEpisodeVideo === true &&
    !job.film.isOutdated &&
    !isEpisodeVideo &&
    (unchosen.length === 0 || can('studio.project.edit'));
  /** The yes is about the film of the question, not about one that took its place meanwhile. */
  const [asked, setAsked] = useState<{
    question: PublishQuestion;
    assetId: string;
    unchosen: typeof unchosen;
  } | null>(null);

  /** Chooses the takes that the film shows. Answers with the shot at which it stopped. */
  const choose = async (takes: typeof unchosen): Promise<string | null> => {
    try {
      for (const { shot, number, resultId } of takes) {
        try {
          await api.studio.selectTake({ params: { shotId: shot.id, resultId } });
        } catch (caught) {
          return `${x('panel.title', { n: number })}: ${describeError(t, caught).message}`;
        }
      }
      return null;
    } finally {
      void client.invalidateQueries({ queryKey: boardKeys.all });
    }
  };
  const setVideo = async (file: string) => {
    await api.media.setEpisodeSource({
      params: { episodeId },
      body: { assetId: file },
      idempotencyKey: newIdempotencyKey(),
    });
    toast.show({ variant: 'success', message: x('film.publishDone') });
    void client.invalidateQueries({ queryKey: boardKeys.episodeMedia(episodeId) });
  };
  /** What stands there now, not when the page was opened. */
  const setVideoOrAsk = async (file: string) => {
    const { data, error } = await media.refetch();
    if (error || !data) throw error;
    if (hasVideo(data)) setAsked({ question: 'replace', assetId: file, unchosen: [] });
    else await setVideo(file);
  };
  const publish = () => {
    if (!assetId) return;
    if (unchosen.length > 0) setAsked({ question: 'takes', assetId, unchosen });
    else void run('publish', () => setVideoOrAsk(assetId));
  };
  const answer = (yes: boolean) => {
    setAsked(null);
    if (!yes || !asked) return;
    if (asked.question === 'replace') void run('publish', () => setVideo(asked.assetId));
    else
      void run('publish', async () => {
        const stopped = await choose(asked.unchosen);
        if (stopped) return stopped;
        await setVideoOrAsk(asked.assetId);
      });
  };

  return {
    job,
    file,
    earlier,
    isSeen: assetId !== null && seen === assetId,
    loadError: job === undefined ? query.error : null,
    reload: () => void query.refetch(),
    busy,
    failure:
      failure?.stamp === stamp && (failure.takesStamp === null || failure.takesStamp === takesStamp)
        ? failure
        : null,
    join,
    retry,
    cancel,
    mayPublish,
    isEpisodeVideo,
    publish,
    question: asked?.question ?? null,
    unchosen: asked?.unchosen.map(({ number }) => number) ?? [],
    answer,
  };
}
