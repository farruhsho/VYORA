'use client';

import type { EpisodeDownload } from '@platform/contracts';
import { playbackRoutes } from '@platform/contracts/dist/routes/playback.routes';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { asAction } from '@/features/account/request';
import { apiFor } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';

const api = apiFor({ playback: playbackRoutes });

export interface DownloadOptions {
  /** A published sound from `PlaybackGrant.audioTracks`. Left out: the default sound of the episode. */
  audioTrackId?: string;
}

/**
 * Hands the signed link to the browser as a download. The link is short-lived and carries Content-Disposition, so
 * the file is saved under `fileName` and the page stays where it is.
 */
export function saveFile(
  { url, fileName }: Pick<EpisodeDownload, 'url' | 'fileName'>,
  doc: Document = document,
): void {
  const link = doc.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  doc.body.append(link);
  link.click();
  link.remove();
}

/**
 * VIP download of one episode (playback.createEpisodeDownload). Wire `onDownload` to the download button of the player.
 * Refusals keep their code: `needsPlan` for DOWNLOADS_NOT_IN_PLAN (show the plans), `error` for the rest
 * (DOWNLOAD_LIMIT_REACHED, ENTITLEMENT_REQUIRED, ...), described with `describeError`.
 */
export function useEpisodeDownload({ save = saveFile }: { save?: (link: EpisodeDownload) => void } = {}) {
  // A second tap lands before the button shows that it is busy, and every link counts as one download.
  const running = useRef(false);
  const download = useMutation({
    ...asAction,
    meta: { handlesError: true },
    mutationFn: ({ episodeId, audioTrackId }: { episodeId: string } & DownloadOptions) =>
      api.playback.createEpisodeDownload({
        params: { episodeId },
        body: audioTrackId === undefined ? {} : { audioTrackId },
      }),
    onSuccess: (link) => save(link),
    onSettled: () => {
      running.current = false;
    },
  });
  const { error } = download;
  return {
    onDownload: (episodeId: string, options: DownloadOptions = {}) => {
      if (running.current) return;
      running.current = true;
      download.mutate({ episodeId, ...options });
    },
    /** True from the tap until the browser got the file. The first download of a cut takes a few seconds. */
    busy: download.isPending,
    /** The last link, with `remainingToday`. */
    last: download.data ?? null,
    error,
    needsPlan: error instanceof ApiError && error.is('DOWNLOADS_NOT_IN_PLAN'),
    reset: download.reset,
  };
}
