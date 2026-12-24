'use client';

/**
 * «Актёры» of the clip form, directly under the text: who plays in the take. Their photos and the lines about them go to
 * HappyWan only; the text of the person stays as it was written. A video cannot start with a photo and show chosen actors at
 * the same time, so the first choice turns the photo into one of the pictures, and taking everybody out turns it back.
 */
import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { ActorPicker } from '@/features/studio-actors/ActorPicker';
import { cap, type Casting } from './clipRequest';
import { actorPartOf, withSource, MAX_PICTURES } from './cloud';
import type { CloudSectionProps } from './CloudSections';
import { useStudioI18n } from './messages';

/** An actor has a photo of the face and one of the full height. */
const PHOTOS_OF_ONE = 2;

export function ActorsRow({
  projectId,
  values,
  onChange,
  cloud,
  gone = [],
  unchosen = [],
  roles = [],
  onAskRole,
}: CloudSectionProps & {
  projectId: string;
  /** Null while the list of models is on its way. */
  cloud: boolean | null;
  /** Names of people who were chosen here and are not in the series any more. */
  gone?: readonly string[];
  /** Names of heroes whom the text names and nobody has chosen. */
  unchosen?: readonly string[];
  /** Who of them plays somebody of the text with another name. */
  roles?: Casting['roles'];
  /** «Тимур · Олег» is pressed: he wants to say it again. */
  onAskRole?: (actor: string) => void;
}) {
  const { s } = useStudioI18n();
  const id = useId();
  /** The photo that started the video until somebody was chosen. */
  const [moved, setMoved] = useState<string | null>(null);
  const { leftOut } = actorPartOf(values);
  const isChosen = values.actors.length > 0;
  const note = !isChosen
    ? null
    : values.pictures.some(({ assetId }) => assetId === moved)
      ? 'actors.photoMoved'
      : values.firstFrame || values.lastFrame
        ? 'actors.framesOff'
        : null;

  return (
    <section aria-labelledby={id} className="grid gap-2" data-testid="studio-actors">
      <h3 id={id} className="type-title-sm">
        {s('actors.title')}
      </h3>
      {cloud === null ? (
        <Skeleton className="h-16 rounded-control" />
      ) : cloud ? (
        <ActorPicker
          projectId={projectId}
          selected={values.actors.flatMap((actor) => actor.id ?? [])}
          max={Math.max(1, Math.floor((MAX_PICTURES - values.pictures.length) / PHOTOS_OF_ONE))}
          onChange={(_ids, actors) => {
            if (actors.length === 0) {
              onChange((now) => ({
                ...(now.pictures.every(({ assetId }) => assetId === moved) ? withSource(now, 'frames') : {}),
                actors: [],
              }));
              return;
            }
            if (values.source === 'frames') {
              setMoved(withSource(values, 'pictures').pictures?.[0]?.assetId ?? null);
            }
            onChange((now) => ({ ...withSource(now, 'pictures'), actors }));
          }}
        />
      ) : (
        <p className="text-caption text-fg-muted">{s('actors.onlyCloud')}</p>
      )}
      {cloud && roles.length > 0 && (
        <ul className="flex flex-wrap gap-x-4" data-testid="studio-actors-roles">
          {roles.map(({ actor, name, isSaid }) => {
            const played = name === null ? s('actors.roleNobody') : cap(name);
            const words = s('actors.role', { actor, name: played });
            return (
              <li key={actor} className="text-body-sm" dir="auto">
                {isSaid && onAskRole ? (
                  <button
                    type="button"
                    className="flex min-h-11 items-center gap-1 text-link hover:underline"
                    aria-label={s('actors.roleAsk', { actor, name: played })}
                    onClick={() => onAskRole(actor)}
                  >
                    {words}
                    <ChevronRight size={16} aria-hidden className="flip-rtl shrink-0" />
                  </button>
                ) : (
                  <span className="flex min-h-11 items-center text-fg-muted">{words}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {cloud && gone.length > 0 && (
        <p role="alert" className="text-caption text-danger" data-testid="studio-actors-gone">
          {s('actors.gone', { names: gone.join(', ') })}
        </p>
      )}
      {cloud && unchosen.length > 0 && (
        <p className="text-caption text-fg-muted" data-testid="studio-actors-unchosen">
          {s('actors.unchosen', { names: unchosen.join(', '), n: unchosen.length })}
        </p>
      )}
      {cloud && note && (
        <p role="status" className="text-caption text-fg-muted">
          {s(note)}
        </p>
      )}
      {cloud && leftOut.length > 0 && (
        <p role="alert" className="text-caption text-danger" data-testid="studio-actors-left-out">
          {s('actors.leftOut', { names: leftOut.join(', '), max: MAX_PICTURES })}
        </p>
      )}
    </section>
  );
}
