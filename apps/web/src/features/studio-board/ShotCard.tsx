'use client';

/**
 * One shot on the board (spec 4): a 9:16 thumbnail (chosen take that loops on hover, else the newest take, else the key
 * frame, else the words about what happens in it, else the request to write them), `1.2 · 2,5 с · camera`, a ⚠ badge for
 * prompt warnings, the status chip and a red outline while its takes wait for a choice. Enter opens the shot; the board moves the focus with the arrow keys.
 */
import type { AiResult, Shot } from '@platform/contracts';
import { AlertTriangle, MoreHorizontal } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { Badge } from '@/components/ui/Badge';
import { useAccessUrl } from '@/features/video-studio/TakeCard';
import { seconds, shotLength, shotWords, type ChipTone, type ShotChip } from './logic';
import { useScreensI18n } from './messages';

const TONE: Record<ChipTone, string> = {
  neutral: 'bg-surface-3 text-fg-muted',
  info: 'bg-info-subtle text-info',
  running: 'bg-info-subtle text-info',
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-danger-subtle text-danger',
};

export interface ShotCardAction {
  id: 'shootTwo' | 'duplicate' | 'delete';
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}

export interface ShotCardProps {
  shot: Shot;
  chip: ShotChip;
  /** The newest finished take when none is chosen. */
  newestTake?: AiResult | null;
  lintCount: number;
  /** Takes are there and none of them is chosen. */
  waits?: boolean;
  active?: boolean;
  isTest?: boolean;
  actions?: readonly ShotCardAction[];
  onOpen: () => void;
  onKeyNav?: (event: KeyboardEvent<HTMLElement>) => void;
  cardRef?: Ref<HTMLButtonElement>;
}

/** The box that cuts what goes over its edge: the row of a scene, or the page. */
function scrollerOf(element: HTMLElement): HTMLElement {
  let box = element.parentElement;
  while (box && getComputedStyle(box).overflowX === 'visible') box = box.parentElement;
  return box ?? document.documentElement;
}

/** «…» of a card. The focus goes into the open menu, the arrow keys move in it, and it comes back to the button. */
function ShotMenu({ label, actions }: { label: string; actions: readonly ShotCardAction[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** The scene scrolls sideways, so a menu that is wider than the room before its button would be cut there. */
  const [hasNoRoom, setHasNoRoom] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const edge = scrollerOf(button.current!).getBoundingClientRect().left;
    setHasNoRoom(button.current!.getBoundingClientRect().right - list.current!.offsetWidth < edge);
    // The last card of the window: «Удалить» would open under its edge.
    list.current!.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [open]);
  const items = () => [
    ...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
  ];
  const leave = () => {
    button.current?.focus();
    setOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === 'Tab') return setOpen(false);
    if (event.key === 'Escape') {
      event.stopPropagation();
      // The panel or dialog around it stays open.
      event.preventDefault();
      return leave();
    }
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined || all.length === 0) return;
    event.preventDefault();
    all[(to + all.length) % all.length]!.focus();
  };
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    // An open menu lies over the button of the next card.
    <div ref={box} className={clsx('absolute end-1 top-1', open ? 'z-20' : 'z-10')} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className="hit-area grid size-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-focus"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((now) => !now)}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && (
        <ul
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          className={clsx(
            'absolute mt-1 grid min-w-44 scroll-mb-4 gap-0.5 rounded-control border border-line bg-surface-2 p-1 shadow-e3',
            hasNoRoom ? 'start-0' : 'end-0',
          )}
        >
          {actions.map((action) => (
            <li key={action.id} role="none">
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={action.disabled}
                className={clsx(
                  'flex min-h-9 w-full items-center rounded-control px-3 text-start text-label-lg hover:bg-hover disabled:opacity-50',
                  action.id === 'delete' && 'text-danger',
                )}
                onClick={() => {
                  leave();
                  action.onSelect();
                }}
              >
                {action.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ShotCard({
  shot,
  chip,
  newestTake,
  lintCount,
  waits = false,
  active,
  isTest,
  actions = [],
  onOpen,
  onKeyNav,
  cardRef,
}: ShotCardProps) {
  const { x, locale } = useScreensI18n();
  const [hover, setHover] = useState(false);
  const chosen = shot.selectedTake?.result ?? null;
  const take = chosen ?? newestTake ?? null;
  const key = shot.references.find((ref) => ref.kind === 'FIRST_FRAME')?.asset ?? null;
  const takeAsset = take?.asset ?? null;
  const loops = Boolean(chosen && takeAsset?.kind === 'VIDEO');
  const clip = useAccessUrl(takeAsset?.id, hover && loops);
  const thumb = takeAsset?.thumbnailUrl ?? key?.thumbnailUrl ?? null;
  const number = `${shot.sceneNumber}.${shot.shotNumber}`;
  const words = shotWords(shot);
  const status = x(chip.key, chip.values);
  const test = isTest || Boolean(takeAsset?.isTest);

  return (
    <article
      className={clsx(
        'relative grid w-[8.75rem] shrink-0 gap-1.5 rounded-card border-2 p-1',
        waits ? 'border-danger' : 'border-line-subtle',
        active && 'outline-2 outline-offset-2 outline-accent',
      )}
      data-testid="board-shot-card"
      data-shot={shot.id}
      data-gap={waits || undefined}
      data-status={chip.key}
    >
      <button
        ref={cardRef}
        type="button"
        // The clip appears while the hand is already pressing. A press that lets go over another element than it began on is
        // no click, so neither the picture nor the clip takes the press: the button does.
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-frame bg-surface-2 text-start focus-visible:outline-2 focus-visible:outline-focus [&_img]:pointer-events-none [&_video]:pointer-events-none"
        aria-label={`${x('shot.label', { n: number })} · ${status}${waits ? ` · ${x('shot.gap')}` : ''}`}
        onClick={onOpen}
        onKeyDown={onKeyNav}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        data-shot-button={shot.id}
      >
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed media thumbnail
          <img src={thumb} alt="" className="size-full object-cover" />
        ) : (
          <span className="grid size-full place-items-center p-2 text-center text-caption text-fg-muted">
            <span className="line-clamp-6 wrap-break-word hyphens-auto" dir="auto">
              {words || x('shot.noWords')}
            </span>
          </span>
        )}
        {hover && loops && clip.data && (
          <video
            src={clip.data.url}
            className="absolute inset-0 size-full object-cover"
            autoPlay
            muted
            loop
            playsInline
            aria-hidden
          />
        )}
        <span className="absolute inset-x-1 bottom-1 flex flex-wrap gap-1">
          {test && <Badge variant="danger" label={x('common.test')} onMedia />}
          {lintCount > 0 && (
            <span title={x('shot.lint')}>
              <Badge variant="warning" icon={AlertTriangle} label={String(lintCount)} onMedia />
            </span>
          )}
        </span>
      </button>
      {actions.length > 0 && <ShotMenu label={x('shot.menu', { n: number })} actions={actions} />}
      <span className="flex flex-wrap items-center gap-x-1 text-caption text-fg-muted">
        <span className="text-label-md text-fg tabular-nums">{number}</span>
        <span aria-hidden>·</span>
        <span className="tabular-nums">
          {x('shot.duration', { sec: seconds(shotLength(shot), locale.code) })}
        </span>
        {shot.cameraMovement && (
          <span className="truncate rounded-chip bg-surface-3 px-1.5" dir="auto">
            {shot.cameraMovement}
          </span>
        )}
      </span>
      <span
        className={clsx('inline-flex min-h-6 items-center rounded-chip px-2 text-label-sm', TONE[chip.tone])}
        data-testid="board-shot-status"
      >
        {status}
      </span>
    </article>
  );
}
