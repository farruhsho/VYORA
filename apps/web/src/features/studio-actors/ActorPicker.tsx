'use client';

/**
 * «Актёры в кадре»: the small round portraits of a series, tap to choose. For the composer and the board; the page «Актёры»
 * makes them. The chosen actors go into the prompt through `actorPrompt`.
 */
import { Check } from 'lucide-react';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/Button';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { describeError } from '@/lib/api/errors';
import { ActorFace } from './ActorFace';
import type { Actor } from './api';
import { useActorsI18n } from './messages';
import { pickActors, useActors } from './useActors';

export interface ActorPickerProps {
  projectId: string;
  /** Ids in the order of the choice. */
  selected: readonly string[];
  /** The new choice, and the same people with their pictures, ready for `actorPrompt`. */
  onChange: (ids: string[], actors: Actor[]) => void;
  /** The most people in one take. */
  max?: number;
}

export function ActorPicker({ projectId, selected, onChange, max }: ActorPickerProps) {
  const { a, t } = useActorsI18n();
  const { actors, isPending, error, refetch } = useActors(projectId);
  const page = `/studio/p/${projectId}/actors`;

  if (isPending)
    return (
      <LoadingRegion className="flex gap-3">
        {[0, 1, 2].map((n) => (
          <Skeleton key={n} className="size-16 rounded-full" />
        ))}
      </LoadingRegion>
    );
  if (error && actors.length === 0)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-body-sm text-danger">
        {describeError(t, error).message}
        <Button size="sm" variant="ghost" label={t('common.retry')} onClick={() => void refetch()} />
      </div>
    );
  if (actors.length === 0)
    return (
      <Button size="sm" variant="secondary" label={a('picker.create')} href={page} testId="actors-create" />
    );

  const chosen = pickActors(actors, selected);
  const full = max !== undefined && chosen.length >= max;
  const toggle = (actor: Actor) => {
    const next = chosen.some(({ id }) => id === actor.id)
      ? chosen.filter(({ id }) => id !== actor.id)
      : [...chosen, actor];
    onChange(
      next.map(({ id }) => id),
      next,
    );
  };

  return (
    <div className="grid gap-2" data-testid="actors-picker">
      <div role="group" aria-label={a('picker.label')} className="flex flex-wrap items-start gap-3">
        {actors.map((actor) => {
          const isChosen = chosen.includes(actor);
          const hasPhoto = actor.mainReferences.length > 0;
          return (
            <button
              key={actor.id}
              type="button"
              aria-pressed={isChosen}
              // A chosen person can always be taken out, also when the photo is gone or the limit is reached.
              disabled={!isChosen && (!hasPhoto || full)}
              onClick={() => toggle(actor)}
              className="grid w-18 justify-items-center gap-1 rounded-control text-caption focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
            >
              <span className="relative">
                <ActorFace
                  actor={actor}
                  className={clsx(
                    'size-16 rounded-full border-2',
                    isChosen ? 'border-accent' : 'border-transparent',
                  )}
                />
                {isChosen && (
                  <span
                    aria-hidden
                    className="absolute -end-0.5 -bottom-0.5 grid size-6 place-items-center rounded-full bg-accent text-fg-on-accent"
                  >
                    <Check size={16} strokeWidth={2.5} />
                  </span>
                )}
              </span>
              <span className="w-full truncate text-center" dir="auto">
                {actor.name}
              </span>
              {!hasPhoto && <span className="text-fg-muted">{a('picker.noPhoto')}</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-caption text-fg-muted">
        {full && <span role="status">{a('picker.max', { max })}</span>}
        <Button size="sm" variant="link" label={a('picker.all')} href={page} />
      </div>
    </div>
  );
}
