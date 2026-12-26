'use client';

/** One scene of the list: its time, its prompt, how it begins, how far it is, and its video. */
import type { ShootScene } from '@platform/contracts';
import { clsx } from 'clsx';
import { CornerDownRight, Pencil, Play } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox, Switch } from '@/components/ui/Choice';
import { Spinner } from '@/components/ui/Spinner';
import { useNow } from '@/features/video-studio/TakeCard';
import { clock } from '@/features/video-studio/logic';
import type { ListRow } from './list';
import { useShootI18n } from './messages';
import { PromptEditor } from './PromptEditor';

const VARIANT: Record<ShootScene['state'], BadgeVariant> = {
  NO_PROMPT: 'warning',
  READY: 'neutral',
  WAITING: 'neutral',
  PREPARING: 'info',
  SHOOTING: 'info',
  DONE: 'success',
  FAILED: 'danger',
};
/** Longer than five lines of a phone the prompt is folded, so several scenes stand on the screen together. */
const LONG_PROMPT = 130;

const seconds = (milliseconds: number) => clock(Math.round(milliseconds / 1000));

export function sceneAnchor(shotId: string): string {
  return `scene-${shotId}`;
}

function StateBadge({ scene }: { scene: ShootScene }) {
  const { h } = useShootI18n();
  const { state, shootingSince } = scene;
  const now = useNow(state === 'SHOOTING', 1000);
  const time = shootingSince ? clock((now - Date.parse(shootingSince)) / 1000) : '';
  return <Badge variant={VARIANT[state]} label={h(`state.${state}`, { time })} />;
}

function Picture({ row, onPlay }: { row: ListRow; onPlay: () => void }) {
  const { h } = useShootI18n();
  const { scene, number } = row;
  const isMaking = scene.state === 'SHOOTING' || scene.state === 'PREPARING';
  const image = (isMaking ? scene.firstFrame : scene.take?.asset)?.thumbnailUrl ?? null;
  const picture = image && (
    // eslint-disable-next-line @next/next/no-img-element -- a signed address of our own storage
    <img src={image} alt="" className={clsx('size-full object-cover', isMaking && 'opacity-40')} />
  );
  const frame = 'relative block aspect-[9/16] w-full overflow-hidden rounded-frame bg-surface-2';
  if (scene.take && !isMaking) {
    return (
      <button
        type="button"
        className={clsx(frame, 'focus-visible:outline-2 focus-visible:outline-focus')}
        aria-label={h('play', { n: number })}
        aria-haspopup="dialog"
        onClick={onPlay}
        data-testid="shoot-play"
      >
        {picture}
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-10 place-items-center rounded-full bg-base/70 text-fg">
            <Play size={20} aria-hidden />
          </span>
        </span>
      </button>
    );
  }
  return (
    <div className={frame}>
      {picture}
      <span className="absolute inset-0 grid place-items-center text-headline-sm text-fg-muted">
        {isMaking ? <Spinner size={28} /> : <span aria-hidden>{number}</span>}
      </span>
    </div>
  );
}

/** What the scene begins with: what it was shot from, or what it will be shot from. */
function Beginning({ row, showsPlan }: { row: ListRow; showsPlan: boolean }) {
  const { h, names } = useShootI18n();
  const { scene, number, continues, cast, maybe, isPicked } = row;
  const isPast = scene.state === 'DONE' && !isPicked;
  const people = names(cast.map(({ name }) => name));
  let text: string;
  if (scene.firstFrame && !isPicked) text = h('from.frame', { n: number - 1 });
  else if (isPast || !showsPlan || scene.state === 'NO_PROMPT') return null;
  else if (scene.state === 'WAITING' || scene.state === 'PREPARING' || scene.state === 'SHOOTING')
    return null;
  else if (continues) text = h('from.frame', { n: number - 1 });
  else if (number === 1) text = people ? h('from.firstWith', { names: people }) : h('from.first');
  else text = people ? h('from.anewWith', { names: people }) : h('from.anew');
  return (
    <div className="grid gap-0.5 text-caption text-fg-muted">
      <p className="flex items-center gap-1.5">
        {scene.firstFrame?.thumbnailUrl && !isPicked ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed address of our own storage
          <img
            src={scene.firstFrame.thumbnailUrl}
            alt={h('frame.alt', { n: number })}
            className="h-9 w-5 shrink-0 rounded-badge object-cover"
          />
        ) : (
          <CornerDownRight size={14} className="shrink-0" aria-hidden />
        )}
        <span dir="auto">{text}</span>
      </p>
      {!continues && isPicked && maybe.length > 0 && (
        <p dir="auto">{h('from.maybe', { names: names(maybe.map(({ name }) => name)) })}</p>
      )}
    </div>
  );
}

export function SceneCard({
  row,
  mayEdit,
  mayChoose,
  showsPlan,
  isCurrent,
  onPlay,
  onPick,
  onCarry,
  onUnsaved,
}: {
  row: ListRow;
  mayEdit: boolean;
  /** The list can be changed: nothing is being shot, and the person may start takes. */
  mayChoose: boolean;
  /** How a scene that is not shot yet will begin is known. */
  showsPlan: boolean;
  isCurrent: boolean;
  onPlay: () => void;
  onPick: (isPicked: boolean) => void;
  onCarry: (continues: boolean) => void;
  onUnsaved: (isUnsaved: boolean) => void;
}) {
  const { h } = useShootI18n();
  const { scene, number, words } = row;
  const [isWhole, setIsWhole] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const id = useId();
  const isLong = words.length > LONG_PROMPT || words.split('\n').length > 5;
  // Its words are on the way to the seller already.
  const mayEditNow = mayEdit && scene.state !== 'PREPARING' && scene.state !== 'SHOOTING';
  return (
    <li
      id={sceneAnchor(scene.shotId)}
      className={clsx(
        'grid scroll-mt-24 grid-cols-[6rem_minmax(0,1fr)] content-start gap-3 rounded-card border bg-surface-1 p-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]',
        isCurrent ? 'border-accent' : 'border-line-subtle',
      )}
      aria-labelledby={`${id}-title`}
      aria-current={isCurrent ? 'step' : undefined}
      data-testid="shoot-scene"
      data-state={scene.state}
    >
      <Picture row={row} onPlay={onPlay} />
      <div className="grid min-w-0 content-start gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 id={`${id}-title`} className="type-title-sm">
            {h('scene', { n: number })}
          </h2>
          <span className="text-body-sm text-fg-muted tabular-nums">
            {seconds(scene.startsAtMs)}–{seconds(scene.startsAtMs + scene.durationMs)}
          </span>
          <StateBadge scene={scene} />
        </div>
        <p className="truncate text-caption text-fg-muted" dir="auto">
          {[scene.heading, h('onBoard', { number: `${scene.sceneNumber}.${scene.shotNumber}` })]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {scene.error && (
          <p className="text-body-sm text-danger" dir="auto">
            {scene.error}
          </p>
        )}
        {isEditing ? (
          <PromptEditor
            scene={scene}
            number={number}
            words={words}
            onUnsaved={onUnsaved}
            onClose={() => setIsEditing(false)}
          />
        ) : (
          <>
            {words && (
              <p
                id={`${id}-prompt`}
                className={clsx(
                  'text-body-sm break-words whitespace-pre-wrap',
                  isLong && !isWhole && 'line-clamp-5',
                )}
                dir="auto"
                data-testid="shoot-prompt"
              >
                {words}
              </p>
            )}
            <div className="flex flex-wrap gap-x-4">
              {isLong && (
                <Button
                  variant="link"
                  size="sm"
                  label={h(isWhole ? 'prompt.less' : 'prompt.more')}
                  onClick={() => setIsWhole(!isWhole)}
                  describedBy={`${id}-title`}
                />
              )}
              {mayEditNow && (
                <Button
                  variant="link"
                  size="sm"
                  iconStart={Pencil}
                  label={h(words ? 'prompt.edit' : 'prompt.write')}
                  onClick={() => setIsEditing(true)}
                  describedBy={`${id}-title`}
                  testId="shoot-edit"
                />
              )}
            </div>
          </>
        )}
        <Beginning row={row} showsPlan={showsPlan} />
        {mayChoose && row.mayPick && (
          <div className="grid gap-1 border-t border-line-subtle pt-2">
            <Checkbox
              checked={row.isPicked}
              onChange={onPick}
              label={h(scene.take ? 'pick.again' : 'pick')}
              testId="shoot-pick"
            />
            {row.isPicked && row.mayContinue && (
              <Switch
                checked={row.continues}
                onChange={onCarry}
                label={h('carry.one', { n: number - 1 })}
                testId="shoot-carry"
              />
            )}
          </div>
        )}
      </div>
    </li>
  );
}
