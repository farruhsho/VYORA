'use client';

/**
 * «Создать сериал»: the project, its episode, the draft and the frozen version of the script, in four requests. What was
 * made is remembered, so after an error the same button goes on where it stopped. A request whose answer was lost is sent
 * again with the same body and the same idempotency key, so nothing is made twice.
 */
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import { textFromScreenplay } from '@platform/contracts/dist/script-text';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/features/video-studio/api';
import { boardKeys } from '@/features/studio-board/hooks';
import { isTransient } from '@/lib/api/errors';
import type { ImportedScript } from './scriptImport';

/** The draft of the episode is not ours: somebody else writes there. */
export class EpisodeTaken extends Error {
  override readonly name = 'EpisodeTaken';
}

export interface SeriesPlace {
  projectId: string;
  episodeId: string;
}
/** An episode for a series that exists. */
export interface ExistingSeries {
  id: string;
  nextEpisodeNumber: number;
}

type Content = ImportedScript['content'];
const wordsOf = (content: Parameters<typeof textFromScreenplay>[0]) => textFromScreenplay(content, 'ru');

type Step = 'project' | 'episode' | 'version';

export function useSeriesFromScript(series?: ExistingSeries) {
  const client = useQueryClient();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  /** The title was sent and is stored, or may be after a lost answer: it cannot change here any more. */
  const [isTitleFixed, setTitleFixed] = useState(false);
  const made = useRef<{
    projectId?: string;
    episodeId?: string;
    draft?: { words: string; revision: number };
  }>({});
  /** Requests without an answer. */
  const open = useRef(new Map<Step, { body: unknown; key: string }>());

  const once = async <B, T>(step: Step, body: B, send: (body: B, key: string) => Promise<T>): Promise<T> => {
    const known = open.current.get(step) as { body: B; key: string } | undefined;
    const request = known ?? { body, key: newIdempotencyKey() };
    open.current.set(step, request);
    try {
      const answer = await send(request.body, request.key);
      open.current.delete(step);
      return answer;
    } catch (caught) {
      // A refusal is an answer: the next press may send something else.
      if (!isTransient(caught)) open.current.delete(step);
      throw caught;
    }
  };

  const projectOf = async (title: string, script: ImportedScript): Promise<string> => {
    if (series) return series.id;
    if (made.current.projectId) return made.current.projectId;
    const body = {
      title,
      ...(script.logline ? { logline: script.logline } : {}),
      originalLanguageCode: /[а-яё]/i.test(wordsOf(script.content)) ? 'ru' : 'en',
      targetEpisodeDurationSec: Math.min(Math.max(script.seconds, 10), 1800),
    };
    const { id } = await once('project', body, (own, idempotencyKey) =>
      api.studio.createProject({ body: own, idempotencyKey }),
    );
    made.current.projectId = id;
    return id;
  };

  const episodeOf = async (projectId: string, title: string): Promise<string> => {
    if (made.current.episodeId) return made.current.episodeId;
    const body = {
      episodes: [{ episodeNumber: series?.nextEpisodeNumber ?? 1, ...(series && title ? { title } : {}) }],
    };
    const { items } = await once('episode', body, (own, idempotencyKey) =>
      api.studio.createEpisodes({ params: { projectId }, body: own, idempotencyKey }),
    );
    made.current.episodeId = items[0]!.id;
    return items[0]!.id;
  };

  const draftOf = async (episodeId: string, content: Content): Promise<number> => {
    const words = wordsOf(content);
    const last = made.current.draft;
    if (last?.words === words) return last.revision;
    const save = async (from: number) => {
      const { revision } = await api.studio.saveScriptDraft({
        params: { episodeId },
        body: { content, revision: from },
      });
      return revision;
    };
    let revision: number;
    try {
      revision = await save(last?.revision ?? 0);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.code === 'VERSION_CONFLICT')) throw caught;
      const { draft, current } = await api.studio.getScript({ params: { episodeId } });
      // An earlier answer was lost: the draft is there already in our words, or it became a version.
      if (draft && wordsOf(draft.content) === words) revision = draft.revision;
      else if (!draft && current && wordsOf(current.content) === last?.words) revision = await save(0);
      else throw new EpisodeTaken();
    }
    open.current.delete('version');
    made.current.draft = { words, revision };
    return revision;
  };

  /** Throws the refusal of the API. Null: a press while the first one still runs. */
  const create = async (title: string, script: ImportedScript): Promise<SeriesPlace | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    try {
      const projectId = await projectOf(title, script);
      const episodeId = await episodeOf(projectId, title);
      const revision = await draftOf(episodeId, script.content);
      await once('version', { revision }, (body, idempotencyKey) =>
        api.studio.createScriptVersion({ params: { episodeId }, body, idempotencyKey }),
      );
      return { projectId, episodeId };
    } finally {
      const step: Step = series ? 'episode' : 'project';
      if (made.current[series ? 'episodeId' : 'projectId'] || open.current.has(step)) setTitleFixed(true);
      void client.invalidateQueries({ queryKey: ['studio', 'projects'] });
      void client.invalidateQueries({ queryKey: boardKeys.all });
      running.current = false;
      setBusy(false);
    }
  };

  return { create, busy, isTitleFixed };
}
