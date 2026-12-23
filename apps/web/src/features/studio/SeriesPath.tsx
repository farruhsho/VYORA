'use client';

/**
 * «1 Актёры → 2 Сценарий → 3 Съёмка» (docs/design/SIMPLE_UI.md): the way of a series on its pages, each step a link with its
 * state. Actors come first, but no step ever waits for another one: the rules of the script and of money stand where they
 * are used.
 */
import { Check } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import type { StudioEpisode } from '@platform/contracts';
import { useActors } from '@/features/studio-actors/useActors';
import { useEpisodes, useFilmShots, useProject } from '@/features/studio-board/hooks';
import { currentEpisode, isSandboxTitle } from '@/features/studio-board/logic';
import { useScreensI18n } from '@/features/studio-board/messages';

type StepId = 'actors' | 'script' | 'shoot';

interface PathStep {
  id: StepId;
  /** Null while there is nothing to open. */
  href: string | null;
  /** Null while it is not known. */
  note: string | null;
  isDone: boolean;
}

export interface SeriesPathProps {
  projectId: string;
  /** The episode of the board; without it the episode in work. */
  episode?: StudioEpisode | null;
  /** The step of the open page. */
  current?: StepId;
}

export function SeriesPath({ projectId, episode: opened, current }: SeriesPathProps) {
  const { x } = useScreensI18n();
  const project = useProject(projectId).data;
  const episodes = useEpisodes(projectId).data?.items;
  const { data: actors } = useActors(projectId);
  const episode = opened ?? (project && episodes ? currentEpisode(project, episodes) : null);
  const { shots } = useFilmShots(episode?.id ?? '');
  // The generator keeps its frames in a project of its own, which is no series.
  if (!project || isSandboxTitle(project.title)) return null;

  const page = `/studio/p/${projectId}`;
  const board = episode && `${page}/episodes/${episode.id}`;
  const taken = shots?.filter((shot) => shot.selectedTake !== null).length;
  /** On the page of one episode everybody knows which one it is. */
  const ofEpisode = (note: string) =>
    !opened && episode && (episodes?.length ?? 0) > 1
      ? x('path.ofEpisode', { n: episode.episodeNumber, note })
      : note;

  const steps: PathStep[] = [
    {
      id: 'actors',
      href: `${page}/actors`,
      note: !actors
        ? null
        : actors.length === 0
          ? x('path.noActors')
          : actors.some(({ mainReferences }) => mainReferences.length === 0)
            ? x('path.noPhotos')
            : x('path.actorCount', { n: actors.length }),
      isDone: Boolean(actors?.length && actors.every(({ mainReferences }) => mainReferences.length > 0)),
    },
    {
      id: 'script',
      href: `${board ?? page}?script=1`,
      note: episode
        ? ofEpisode(x(`project.scriptStatus.${episode.scriptStatus ?? 'none'}`))
        : episodes
          ? x('project.scriptStatus.none')
          : null,
      isDone: episode?.scriptStatus === 'APPROVED',
    },
    {
      id: 'shoot',
      href: board,
      note: shots?.length
        ? ofEpisode(x('home.shot', { done: taken ?? 0, total: shots.length }))
        : shots || (episodes && !episode)
          ? x('project.progressNone')
          : null,
      isDone: Boolean(shots?.length) && taken === shots?.length,
    },
  ];

  return (
    <nav aria-label={x('path.label')} data-testid="series-path">
      <ol className="grid grid-cols-3 gap-2">
        {steps.map(({ id, href, note, isDone }, index) => {
          const isCurrent = id === current;
          const className = clsx(
            'flex h-full min-h-14 flex-col gap-x-2.5 gap-y-1 rounded-card border p-2 sm:flex-row sm:items-center sm:px-3',
            isCurrent ? 'border-accent bg-surface-1' : 'border-line-subtle',
            href && 'hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus',
          );
          const content = (
            <>
              <span
                aria-hidden
                className={clsx(
                  'grid size-7 shrink-0 place-items-center rounded-full text-label-md tabular-nums',
                  isDone ? 'bg-success-subtle text-success' : 'border border-line-input text-fg-muted',
                )}
              >
                {isDone ? <Check size={16} strokeWidth={2.25} /> : index + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-label-lg">{x(`path.${id}`)}</span>{' '}
                <span className="block text-caption text-fg-muted">{note ?? '…'}</span>
              </span>
            </>
          );
          return (
            <li key={id}>
              {href ? (
                <Link
                  href={href}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={className}
                  data-testid={`path-${id}`}
                >
                  {content}
                </Link>
              ) : (
                <div className={className} data-testid={`path-${id}`}>
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
