'use client';

import type {
  AdminEpisodeDetail,
  AdminSeriesDetail,
  AdminUpdateEpisodeRequest,
  AdminUpdateSeriesRequest,
} from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';

const api = apiFor({ admin: adminRoutes });

/**
 * Editing a series or an episode in the panel (K-011). Every save names the `version` of the detail the form was loaded
 * from as `expectedVersion`; when somebody else saved in between, the server refuses with VERSION_CONFLICT and changes
 * nothing. The form then says so and offers to load the other person's version: it never retries by itself, because
 * that would overwrite their change.
 */
export const contentKeys = {
  series: (seriesId: string) => ['admin', 'content', 'series', seriesId] as const,
  episode: (episodeId: string) => ['admin', 'content', 'episode', episodeId] as const,
};

export type SeriesChanges = Omit<AdminUpdateSeriesRequest, 'expectedVersion'>;
export type EpisodeChanges = Omit<AdminUpdateEpisodeRequest, 'expectedVersion'>;

export const isVersionConflict = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.is('VERSION_CONFLICT');

export function useSeriesDetail(seriesId: string) {
  return useQuery({
    queryKey: contentKeys.series(seriesId),
    queryFn: ({ signal }) => api.admin.getSeries({ params: { seriesId } }, { signal }),
  });
}

export function useEpisodeDetail(episodeId: string) {
  return useQuery({
    queryKey: contentKeys.episode(episodeId),
    queryFn: ({ signal }) => api.admin.getEpisode({ params: { episodeId } }, { signal }),
  });
}

/** What an edit form needs: `save` with the version it loaded, the conflict, and `reload` for the other version. */
export interface VersionedEdit<Changes> {
  save: (changes: Changes) => void;
  saving: boolean;
  /** A failure other than the conflict, for the form's own error banner. */
  error: Error | null;
  conflict: boolean;
  /** Loads the version that won and leaves the conflict; the form shows that version and the person edits again. */
  reload: () => Promise<void>;
  reloading: boolean;
}

function useVersionedEdit<Detail extends { version: number }, Changes>(
  key: readonly unknown[],
  loaded: Detail | undefined,
  send: (changes: Changes, expectedVersion: number) => Promise<Detail>,
): VersionedEdit<Changes> {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (changes: Changes) => {
      if (!loaded) throw new Error('The detail is not loaded yet');
      return send(changes, loaded.version);
    },
    // The answer is the saved detail with its new version: the next save names that one.
    onSuccess: (saved) => client.setQueryData(key, saved),
  });
  const reload = useMutation({
    mutationFn: () => client.refetchQueries({ queryKey: key, exact: true }),
    onSuccess: () => mutation.reset(),
  });
  const conflict = isVersionConflict(mutation.error);
  return {
    save: (changes) => mutation.mutate(changes),
    saving: mutation.isPending,
    error: conflict ? null : mutation.error,
    conflict,
    reload: () => reload.mutateAsync(),
    reloading: reload.isPending,
  };
}

export function useSeriesEdit(seriesId: string, loaded: AdminSeriesDetail | undefined) {
  return useVersionedEdit<AdminSeriesDetail, SeriesChanges>(
    contentKeys.series(seriesId),
    loaded,
    (changes, expectedVersion) =>
      api.admin.updateSeries({ params: { seriesId }, body: { ...changes, expectedVersion } }),
  );
}

export function useEpisodeEdit(episodeId: string, loaded: AdminEpisodeDetail | undefined) {
  return useVersionedEdit<AdminEpisodeDetail, EpisodeChanges>(
    contentKeys.episode(episodeId),
    loaded,
    (changes, expectedVersion) =>
      api.admin.updateEpisode({ params: { episodeId }, body: { ...changes, expectedVersion } }),
  );
}

/** The conflict in words, with the way out: load the version that was saved meanwhile. */
export function VersionConflict({
  edit,
}: {
  edit: Pick<VersionedEdit<unknown>, 'conflict' | 'reload' | 'reloading'>;
}) {
  const { t } = useI18n();
  if (!edit.conflict) return null;
  return (
    <div className="grid gap-3" data-testid="app-version-conflict">
      <Banner variant="warning" body={t('errors.VERSION_CONFLICT')} />
      <div>
        <Button
          label={t('staff.loadTheirVersion')}
          loading={edit.reloading}
          onClick={() => void edit.reload()}
          testId="app-version-reload"
        />
      </div>
    </div>
  );
}
