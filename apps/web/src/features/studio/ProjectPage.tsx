'use client';

/**
 * «Сериал» at /studio/p/[projectId] (spec 2): the three steps of a series, the episode grid with a progress bar (shots with
 * a chosen take of all shots), «Серия из сценария» and each episode's «Сценарий» (draft → version; the board checks it).
 * `?script=1` opens the import of a script.
 */
import type { StudioEpisode } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { PageHeader } from '@/components/shell/StaffShell';
import { api } from '@/features/video-studio/api';
import { boardKeys, useEpisodes, useFilmCounts, useProject } from '@/features/studio-board/hooks';
import { currentEpisode } from '@/features/studio-board/logic';
import { useScreensI18n } from '@/features/studio-board/messages';
import { useUrlParam } from '@/features/studio-board/useUrlParam';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { ScriptEditor } from './ScriptEditor';
import { SeriesFromScript } from './SeriesFromScript';
import { SeriesPath } from './SeriesPath';

function EpisodeCard({
  projectId,
  episode,
  isNext,
  onScript,
}: {
  projectId: string;
  episode: StudioEpisode;
  /** The episode in work: its board is the next step of this page. */
  isNext: boolean;
  onScript: () => void;
}) {
  const { x } = useScreensI18n();
  const { counts } = useFilmCounts(episode.id);
  const total = counts?.shots ?? 0;
  const done = counts?.selected ?? 0;
  const title = episode.title ?? x('project.episodeTitle', { n: episode.episodeNumber });
  return (
    <article
      className="grid content-start gap-3 rounded-card border border-line-subtle bg-surface-1 p-4"
      data-testid="project-episode"
      aria-labelledby={`episode-${episode.id}`}
    >
      <h2 id={`episode-${episode.id}`} className="type-title-sm" dir="auto">
        {title}
      </h2>
      <span>
        <Badge
          variant={episode.scriptStatus === 'APPROVED' ? 'success' : 'neutral'}
          label={`${x('project.script')}: ${x(episode.scriptStatus ? `project.scriptStatus.${episode.scriptStatus}` : 'project.scriptStatus.none')}`}
        />
      </span>
      {total > 0 ? (
        <div className="grid gap-1">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-label={x('project.progress', { done, total })}
            className="h-2 overflow-hidden rounded-full bg-surface-3"
          >
            <div className="h-full bg-success" style={{ width: `${Math.round((done / total) * 100)}%` }} />
          </div>
          <span className="text-caption text-fg-muted">{x('project.progress', { done, total })}</span>
        </div>
      ) : (
        <span className="text-caption text-fg-muted">{x('project.progressNone')}</span>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          iconStart={FileText}
          label={x('project.script')}
          onClick={onScript}
        />
        <Button
          size="sm"
          variant={isNext ? 'primary' : 'secondary'}
          label={x('project.openBoard')}
          href={`/studio/p/${projectId}/episodes/${episode.id}`}
        />
      </div>
    </article>
  );
}

export function ProjectPage({ projectId }: { projectId: string }) {
  const { x, t } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const router = useRouter();
  const project = useProject(projectId);
  const episodes = useEpisodes(projectId);
  const [scriptOf, setScriptOf] = useState<StudioEpisode | null>(null);
  const [importing, setImporting] = useUrlParam('script');
  const [busy, setBusy] = useState(false);
  const pendingKey = useRef<{ n: number; key: string } | null>(null);
  const items = [...(episodes.data?.items ?? [])].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const nextNumber = (items.at(-1)?.episodeNumber ?? 0) + 1;
  const mayEdit = can('studio.project.edit');

  const newEpisode = async () => {
    setBusy(true);
    if (pendingKey.current?.n !== nextNumber)
      pendingKey.current = { n: nextNumber, key: newIdempotencyKey() };
    try {
      await api.studio.createEpisodes({
        params: { projectId },
        body: { episodes: [{ episodeNumber: nextNumber }] },
        idempotencyKey: pendingKey.current.key,
      });
      toast.show({ variant: 'success', message: x('project.episodeCreated', { n: nextNumber }) });
      void client.invalidateQueries({ queryKey: boardKeys.all });
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusy(false);
    }
  };

  if (project.isError) return <ErrorState error={project.error} onRetry={() => void project.refetch()} />;
  if (!project.data || episodes.isPending) {
    return (
      <LoadingRegion className="grid gap-3">
        <span className="sr-only">{x('project.loading')}</span>
        <Skeleton shape="title" />
        <Skeleton shape="stat" />
      </LoadingRegion>
    );
  }

  const inWork = currentEpisode(project.data, items);
  const actions = mayEdit && (
    <>
      <Button
        variant="ghost"
        iconStart={Plus}
        label={x('project.newEpisode')}
        loading={busy}
        onClick={() => void newEpisode()}
        testId="project-new-episode"
      />
      {/* An empty page has this button in its middle. */}
      {items.length > 0 && (
        <Button
          iconStart={FileText}
          label={x('project.fromScript')}
          onClick={() => setImporting('1')}
          testId="project-from-script"
        />
      )}
    </>
  );

  return (
    <div className="grid gap-4" data-testid="project-page">
      <PageHeader
        title={project.data.title}
        {...(project.data.logline ? { body: project.data.logline, bodyVisible: true } : {})}
        actions={actions}
      />
      <SeriesPath projectId={projectId} />
      {episodes.isError ? (
        <ErrorState error={episodes.error} onRetry={() => void episodes.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          variant="first-use"
          level={2}
          title={x('project.empty')}
          body={x('project.emptyBody')}
          {...(mayEdit
            ? { action: { label: x('project.fromScript'), onClick: () => setImporting('1') } }
            : {})}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((episode) => (
            <EpisodeCard
              key={episode.id}
              projectId={projectId}
              episode={episode}
              isNext={episode.id === inWork?.id}
              onScript={() => setScriptOf(episode)}
            />
          ))}
        </div>
      )}
      {scriptOf && (
        <ScriptEditor
          episode={scriptOf}
          onClose={() => setScriptOf(null)}
          onCheck={() => {
            setScriptOf(null);
            router.push(`/studio/p/${projectId}/episodes/${scriptOf.id}`);
          }}
        />
      )}
      {importing && mayEdit && (
        <SeriesFromScript
          series={{ id: projectId, nextEpisodeNumber: nextNumber }}
          onClose={() => setImporting(null)}
        />
      )}
    </div>
  );
}
