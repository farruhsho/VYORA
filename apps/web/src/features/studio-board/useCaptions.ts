'use client';

/** The subtitles of the film that the card «Фильм» shows. Reading and saving them is free. */
import type { CaptionLine } from '@platform/contracts/dist/captions';
import type { EpisodeCaptions } from '@platform/contracts/dist/captions-schema';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { captionsRoutes } from '@platform/contracts/dist/routes/captions.routes';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { apiFor } from '@/lib/api/client';
import { describeError } from '@/lib/api/errors';
import { useCaptionsI18n } from './captionsMessages';
import { refusalOf } from './film';

const api = apiFor({ captions: captionsRoutes });

/** Refusals that opening the window anew ends: another film, or lines that another window has saved. */
const CHANGED: ReadonlySet<string | undefined> = new Set(['NO_FILM', 'FILM_CHANGED', 'LINES_CHANGED']);

/** `file`: the film that is shown. Another one has other lines. */
const keyOf = (episodeId: string, file: string | null) => ['studio-captions', episodeId, file] as const;

export function useCaptions({
  episodeId,
  file,
  isEpisodeVideo,
  enabled,
}: {
  episodeId: string;
  file: string | null;
  /** The film has become the video of the episode: from then on the server says something else about viewers. */
  isEpisodeVideo: boolean;
  enabled: boolean;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: keyOf(episodeId, file),
    queryFn: ({ signal }) => api.captions.getEpisodeCaptions({ params: { episodeId } }, { signal }),
    enabled: enabled && file !== null,
  });
  const wasEpisodeVideo = useRef(isEpisodeVideo);
  useEffect(() => {
    if (wasEpisodeVideo.current === isEpisodeVideo) return;
    wasEpisodeVideo.current = isEpisodeVideo;
    void client.invalidateQueries({ queryKey: keyOf(episodeId, file) });
  }, [client, episodeId, file, isEpisodeVideo]);
  return query;
}

/** «Готово». Two quick presses are one request. */
export function useSaveCaptions(
  { episodeId, renderId, savedAt }: EpisodeCaptions,
  file: string,
  onSaved: () => void,
) {
  const { c, t } = useCaptionsI18n();
  const toast = useToast();
  const client = useQueryClient();
  const running = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (lines: CaptionLine[]) => {
    if (running.current || !renderId) return;
    running.current = true;
    setIsSaving(true);
    setError(null);
    const queryKey = keyOf(episodeId, file);
    try {
      const saved = await api.captions.saveEpisodeCaptions({
        params: { episodeId },
        body: { renderId, savedAt, lines },
        idempotencyKey: newIdempotencyKey(),
      });
      await client.cancelQueries({ queryKey });
      client.setQueryData<EpisodeCaptions>(queryKey, saved);
      // The corrected words count in the other films of the episode too, when he comes back to one of them.
      client.removeQueries({ queryKey: ['studio-captions', episodeId], type: 'inactive' });
      toast.show({ variant: 'success', message: c('saved') });
      onSaved();
    } catch (caught) {
      const isChanged = CHANGED.has(refusalOf(caught)?.code);
      setError(isChanged ? c('changed') : describeError(t, caught).message);
      if (isChanged) void client.invalidateQueries({ queryKey });
    } finally {
      running.current = false;
      setIsSaving(false);
    }
  };
  return { save: (lines: CaptionLine[]) => void save(lines), isSaving, error };
}
