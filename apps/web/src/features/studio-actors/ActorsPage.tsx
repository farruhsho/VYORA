'use client';

/** «Актёры» at /studio/p/[projectId]/actors: who plays in the series. The first step, before scenes and shots. */
import { ArrowLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { SeriesPath } from '@/features/studio/SeriesPath';
import { useEpisodes, useProject } from '@/features/studio-board/hooks';
import { currentEpisode, isSandboxTitle } from '@/features/studio-board/logic';
import { useSession } from '@/lib/session/provider';
import { ActorDialog } from './ActorDialog';
import { ActorFace } from './ActorFace';
import type { Actor } from './api';
import { useDrawnFaces } from './drawing';
import { useActorsI18n, type ActorsKey } from './messages';
import { bodyOf, faceOf } from './prompt';
import { useActors } from './useActors';

/** One thing at a time: what this actor needs next. */
function missingOf(actor: Actor, drawn: 'drawing' | 'ready' | undefined): ActorsKey | null {
  const [face, body] = [faceOf(actor), bodyOf(actor)];
  if (!face && drawn) return drawn === 'ready' ? 'missing.choose' : 'missing.drawing';
  if (!face && !body) return 'missing.all';
  if (!face) return 'missing.face';
  return body ? null : 'missing.body';
}

function CardContent({
  actor,
  mayEdit,
  drawn,
}: {
  actor: Actor;
  mayEdit: boolean;
  /** Four faces of this actor are being drawn, or wait for a choice. */
  drawn?: 'drawing' | 'ready' | undefined;
}) {
  const { a } = useActorsI18n();
  const missing = mayEdit ? missingOf(actor, drawn) : null;
  return (
    <>
      <ActorFace actor={actor} className="aspect-[3/4] w-full" />
      <span className="grid gap-0.5 p-3">
        <span className="truncate type-title-sm" dir="auto">
          {actor.name}
        </span>
        {actor.description && (
          <span className="truncate text-body-sm text-fg-muted" dir="auto">
            {actor.description}
          </span>
        )}
        {missing && <span className="text-body-sm text-link">{a(missing)}</span>}
      </span>
    </>
  );
}

const CARD = 'block w-full overflow-hidden rounded-card border border-line-subtle bg-surface-1 text-start';

export function ActorsPage({ projectId }: { projectId: string }) {
  const { a } = useActorsI18n();
  const { can } = useSession();
  const { actors, isPending, error, refetch } = useActors(projectId);
  const project = useProject(projectId).data;
  const episodes = useEpisodes(projectId).data?.items;
  /** Closed, a new actor, or one of the list. */
  const [open, setOpen] = useState<Actor | 'new' | null>(null);
  const mayEdit = can('studio.project.edit');
  const drawn = useDrawnFaces(projectId, mayEdit && actors.some((actor) => !faceOf(actor)));
  const isSandbox = project ? isSandboxTitle(project.title) : false;
  const create = { label: a('new'), iconStart: Plus, onClick: () => setOpen('new'), testId: 'actors-new' };
  const page = `/studio/p/${projectId}`;
  const episode = project && episodes ? currentEpisode(project, episodes) : null;
  /** Somebody plays in the series, so the work goes on with the script or at the board. */
  const next =
    actors.length > 0 && project && episodes && !isSandbox
      ? {
          label: a(episode?.scriptStatus === 'APPROVED' ? 'toShooting' : 'toScript'),
          href: episode ? `${page}/episodes/${episode.id}` : `${page}?script=1`,
        }
      : null;

  return (
    <div className="grid content-start">
      <div className="mb-2">
        <Button
          size="sm"
          variant="link"
          iconStart={ArrowLeft}
          label={isSandbox ? a('toGenerator') : a('toSeries')}
          href={isSandbox ? '/studio/generate' : page}
        />
      </div>
      <PageHeader
        title={a('title')}
        body={a('help')}
        actions={
          actors.length > 0 ? (
            <>
              {mayEdit && <Button variant={next ? 'secondary' : 'primary'} {...create} />}
              {next && <Button variant="primary" {...next} testId="actors-next" />}
            </>
          ) : undefined
        }
      />
      <div className="mb-4">
        <SeriesPath projectId={projectId} current="actors" />
      </div>
      {isPending ? (
        <LoadingRegion className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="aspect-[3/4] rounded-card" />
          ))}
        </LoadingRegion>
      ) : error && actors.length === 0 ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : actors.length === 0 ? (
        <EmptyState
          title={a('empty.title')}
          body={a(mayEdit ? 'empty.body' : 'empty.readOnly')}
          action={mayEdit ? create : undefined}
        />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" data-testid="actors-list">
          {actors.map((actor) => (
            <li key={actor.id}>
              {mayEdit ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  className={`${CARD} hover:border-line focus-visible:outline-2 focus-visible:outline-focus`}
                  onClick={() => setOpen(actor)}
                >
                  <CardContent actor={actor} mayEdit drawn={drawn.get(actor.id)} />
                </button>
              ) : (
                <div className={CARD}>
                  <CardContent actor={actor} mayEdit={false} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <ActorDialog
          projectId={projectId}
          actor={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
