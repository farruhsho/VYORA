'use client';

/**
 * The pictures that the free model of this machine draws for an actor: the button, the places that fill one after another,
 * and the choice. A tap on a picture makes it the photo of the actor.
 */
import type { AiJobSummary } from '@platform/contracts';
import { clsx } from 'clsx';
import { Check, Sparkles } from 'lucide-react';
import { useState, type Ref } from 'react';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { isBeingMade, type FrameRef } from '@/features/video-studio/logic';
import { failureOfRound, isDrawing, waitOf, type Choice, type DrawnKind, type Drawing } from './drawing';
import { useActorsI18n } from './messages';

/** One place: a picture to choose, the one that is being drawn, or an empty one. */
function Place({
  kind,
  job,
  picture,
  number,
  isPicked,
  onPick,
  onBroken,
}: {
  kind: DrawnKind;
  job: AiJobSummary;
  picture: FrameRef | null | undefined;
  number: number;
  isPicked: boolean;
  onPick: (frame: FrameRef) => void;
  onBroken: () => void;
}) {
  const { a } = useActorsI18n();
  const [broken, setBroken] = useState<string | null>(null);
  const shape = clsx('w-full rounded-frame', kind === 'face' ? 'aspect-[832/1216]' : 'aspect-[9/16]');
  if (!picture) {
    const isOnItsWay = picture === undefined || job.status === 'RUNNING' || job.status === 'SUBMITTING';
    return isOnItsWay ? (
      <span className="relative block">
        <span aria-hidden className={clsx('block animate-vy-skeleton bg-surface-1', shape)} />
        <span className="absolute inset-0 grid place-items-center">
          <Spinner size={24} />
        </span>
      </span>
    ) : (
      <span aria-hidden className={clsx('block border border-dashed border-line bg-surface-1', shape)} />
    );
  }
  const url = picture.thumbnailUrl;
  return (
    <button
      type="button"
      aria-pressed={isPicked}
      aria-label={a('draw.pick', { kind, n: number })}
      onClick={() => onPick(picture)}
      className={clsx(
        'relative block overflow-hidden bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        shape,
        isPicked && 'ring-2 ring-accent',
      )}
    >
      {url && url !== broken && (
        // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, never optimised by Next
        <img
          src={url}
          alt=""
          className="size-full object-cover"
          onError={() => {
            setBroken(url);
            // Once: a link that was read again and does not load either stays empty.
            if (broken === null) onBroken();
          }}
        />
      )}
      {isPicked && (
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-accent py-1 text-label-md text-fg-on-accent">
          <Check size={16} strokeWidth={2} aria-hidden />
          {a('draw.picked')}
        </span>
      )}
    </button>
  );
}

export interface DrawPanelProps {
  kind: DrawnKind;
  /** How many pictures one press gives. */
  count: number;
  drawing: Drawing;
  /** The pictures that are shown. Nothing in it: only the button. */
  choice: Choice;
  /** The main photo of the group. */
  picked: string | null;
  onPick: (frame: FrameRef) => void;
  onDraw: () => void;
  /** The one bright button of the dialog. */
  isNext: boolean;
  /** The other pictures of the actor are being drawn: no second order meanwhile. */
  isHeld: boolean;
  /** The order is on its way. */
  isOrdering: boolean;
  /** Why the last press gave nothing, in one line. */
  problem: string | null;
  buttonRef?: Ref<HTMLButtonElement>;
}

export function DrawPanel({
  kind,
  count,
  drawing,
  choice: { round, earlier },
  picked,
  onPick,
  onDraw,
  isNext,
  isHeld,
  isOrdering,
  problem,
  buttonRef,
}: DrawPanelProps) {
  const { a } = useActorsI18n();
  const [isStopping, setStopping] = useState(false);
  const { state } = drawing;
  const isRunning = round !== null && isDrawing(round);
  const jobs = [...(round?.jobs ?? []), ...earlier];
  const places = jobs.flatMap((job, index) => {
    const picture = job.status === 'SUCCEEDED' ? drawing.pictureOf(job.id) : null;
    // A place that stays empty is nothing to look at once the round is over.
    const isEmptyOnItsWay = isRunning && index < round.jobs.length;
    return isEmptyOnItsWay || picture !== null ? [{ job, picture, number: index + 1 }] : [];
  });
  const ready = places.filter(({ picture }) => picture).length;
  const isAsked =
    isStopping || Boolean(round?.jobs.some((job) => job.cancelRequestedAt && isBeingMade(job.status)));

  const isClosed = state === 'off' || state === 'missing' || state === 'silent';

  const lineOf = (): string => {
    // At the face the line below says it already.
    if (problem && !(isClosed && kind === 'face')) return problem;
    if (round && isRunning) {
      if (isAsked) return a('draw.stopping');
      const why = waitOf(round);
      if (why) return a('draw.wait', { why });
      const over = round.jobs.filter(({ status }) => !isBeingMade(status)).length;
      return a('draw.progress', { n: Math.min(over + 1, round.jobs.length), total: round.jobs.length });
    }
    const why = round && failureOfRound(round);
    // «Выключилась» and «выключена» one below the other say the same.
    if (why && !(isClosed && (kind === 'face' || why === 'off'))) return a('draw.failed', { why });
    if (ready > 0 && !places.some(({ picture }) => picture?.assetId === picked))
      return a('draw.choose', { kind });
    return '';
  };
  const stop = async () => {
    setStopping(true);
    // A picture that could not be stopped is still in its place, with the same button.
    await drawing.cancel(round!).catch(() => undefined);
    setStopping(false);
  };

  if (state === 'none' && jobs.length === 0) return null;
  const line = lineOf();
  return (
    <div className="grid gap-3" data-testid={`actor-draw-${kind}`}>
      {/* Above the pictures: on a phone they reach below the screen. It stays there, so a change of it is read out. */}
      <div className={clsx('flex items-center justify-between gap-3', !line && 'sr-only')}>
        <p role="status" className="text-body-md">
          {line}
        </p>
        {isRunning && (
          <Button size="sm" label={a('draw.cancel')} disabled={isAsked} onClick={() => void stop()} />
        )}
      </div>
      {places.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {places.map(({ job, picture, number }) => (
            <li key={job.id}>
              <Place
                kind={kind}
                job={job}
                picture={picture}
                number={number}
                isPicked={picked !== null && picture?.assetId === picked}
                onPick={onPick}
                onBroken={() => drawing.readAgain(job.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {isRunning || isHeld ? null : state === 'loading' ? (
        <Skeleton className="h-11" />
      ) : state === 'ready' ? (
        <div className="grid sm:justify-items-start">
          <Button
            ref={buttonRef}
            // With faces to choose from, a tap on one of them is the next step.
            variant={isNext && ready === 0 ? 'primary' : 'secondary'}
            iconStart={Sparkles}
            label={
              ready > 0
                ? a('draw.more', { n: count })
                : a(kind === 'face' ? 'draw.faces' : 'draw.body', { n: count })
            }
            trailing={<span className="text-label-md opacity-80">{a('draw.free')}</span>}
            loading={isOrdering}
            disabled={!drawing.isKnown}
            onClick={onDraw}
          />
        </div>
      ) : (
        // Said once, at the face.
        isClosed &&
        kind === 'face' && (
          <p
            className="flex flex-wrap items-center gap-x-3 text-body-sm text-fg-muted"
            data-testid="actor-draw-off"
          >
            {a('draw.off', { why: state })}
            <Button variant="link" label={a('draw.check')} onClick={drawing.recheck} />
          </p>
        )
      )}
    </div>
  );
}
