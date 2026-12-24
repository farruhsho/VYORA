'use client';

/**
 * One card of «Как это будет снято» (docs/design/ONE_PROMPT.md 1): closed it is read at a glance, pressed it is a small form in
 * the same place. Every change is in the plan at once, because the button with the price can be pressed at any moment;
 * «Готово» only closes the card.
 */
import type { ClipPlan, ClipShot, ShotChange } from '@platform/contracts/dist/one-prompt';
import { ONE_PROMPT } from '@platform/contracts/dist/one-prompt-limits';
import { clsx } from 'clsx';
import { ChevronDown, X } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ChoiceChips } from './ChoiceChips';
import { useStudioI18n } from './messages';

type Side = NonNullable<ShotChange['side']>;

/** Lengths of a shot, and of the whole text that the model divides. */
const SHOT_SECONDS: readonly number[] = [2, 3, 4, 5, 6, 8, 10];
const WHOLE_SECONDS: readonly number[] = [5, 10, 15, 20, 30];
/** Room for "the old man with the umbrella". */
const MAX_NAME = 60;
/** The counter of a text appears when the end is this near. */
const NEAR_END = 60;
/** The button with the price lies over the end of the page: a card that is opened or reached with Tab stops above it. */
const ABOVE_THE_BUTTON = 'scroll-mt-4 scroll-mb-36';

export function ShotCard({
  domId,
  number,
  seconds,
  caption,
  isAdded = false,
  isOpen,
  isLocked,
  onToggle,
  onRemove,
  text,
  children,
}: {
  /** Id of the button of the card: the focus comes back to it. */
  domId: string;
  /** Null: this card is the whole text, not one shot. */
  number: number | null;
  seconds: number;
  caption?: string;
  /** The studio put this shot in, not he. */
  isAdded?: boolean;
  isOpen: boolean;
  isLocked: boolean;
  onToggle: () => void;
  /** Takes the closed card away with one press: for the one that he did not write. */
  onRemove?: () => void;
  /** What is seen, and what is said. */
  text: ReactNode;
  /** The fields of the opened card. */
  children: ReactNode;
}) {
  const { s, format } = useStudioI18n();
  const part = (name: string) => `${domId}-${name}`;
  return (
    <li
      className={clsx(
        'relative min-w-0 rounded-control border',
        ABOVE_THE_BUTTON,
        isOpen ? 'border-line bg-surface-2' : 'border-line-subtle bg-surface-1',
      )}
      data-testid="studio-shot"
    >
      <button
        type="button"
        id={domId}
        className={clsx(
          'grid min-h-11 w-full content-center gap-1 rounded-control px-3 py-2.5 text-start focus-visible:-outline-offset-2',
          ABOVE_THE_BUTTON,
          !isLocked && 'hover:bg-hover',
        )}
        aria-expanded={isOpen}
        aria-controls={isOpen ? part('form') : undefined}
        aria-disabled={isLocked || undefined}
        // Heard as «Кадр 3, 3 секунды», where the eye reads «3 · 3 с».
        aria-labelledby={['name', 'caption', 'text'].map(part).join(' ')}
        onClick={() => {
          if (!isLocked) onToggle();
        }}
      >
        <span id={part('name')} className="sr-only">
          {number === null
            ? s('onePrompt.name.whole', { seconds })
            : s('onePrompt.name.shot', { n: number, seconds })}
        </span>
        <span className="flex items-start gap-2">
          <span className="shrink-0 text-label-md font-semibold whitespace-nowrap tabular-nums">
            {number !== null && `${format.number(number)} · `}
            {s('cloud.secondsShort', { n: seconds })}
          </span>
          <span
            id={part('caption')}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 pt-px text-caption text-fg-muted"
          >
            {caption}
            {isAdded && <Badge label={s('onePrompt.added')} />}
          </span>
          {onRemove && !isOpen ? (
            <span className="w-8 shrink-0" />
          ) : (
            <ChevronDown
              size={16}
              aria-hidden
              className={clsx('shrink-0 text-fg-subtle', isOpen && 'rotate-180')}
            />
          )}
        </span>
        <span id={part('text')} className="text-body-sm break-words empty:hidden">
          {text}
        </span>
      </button>
      {onRemove && !isOpen && (
        <span className="absolute end-0 top-0">
          <IconButton
            icon={X}
            label={s('onePrompt.remove')}
            disabled={isLocked}
            onClick={onRemove}
            testId="studio-shot-take-away"
          />
        </span>
      )}
      {isOpen && (
        <div id={part('form')} className="grid gap-4 px-3 pt-1 pb-3" data-testid="studio-shot-form">
          {children}
        </div>
      )}
    </li>
  );
}

/** One length out of a few. A length that is none of them keeps a chip of its own, so the row shows what will be shot. */
function SecondsChips({
  options,
  value,
  onChange,
}: {
  options: readonly number[];
  value: number;
  onChange: (seconds: number) => void;
}) {
  const { s, format } = useStudioI18n();
  return (
    <ChoiceChips
      inOneRow
      legend={s('onePrompt.seconds')}
      value={String(value)}
      onChange={(seconds) => onChange(Number(seconds))}
      options={[...new Set([...options, value])]
        .sort((a, b) => a - b)
        .map((n) => ({ value: String(n), label: format.number(n), testId: `studio-shot-seconds-${n}` }))}
    />
  );
}

const counterOf = (text: string, max: number) =>
  text.length > max - NEAR_END ? { counter: { current: text.length, max } } : {};

export function ShotFields({
  shot,
  hasSides,
  sideOf,
  isLocked,
  onChange,
  onDone,
  onRemove,
  speakerRef,
}: {
  shot: ClipShot;
  /** The camera can stand inside or outside. */
  hasSides: boolean;
  sideOf: (at: ClipShot['at']) => Side;
  isLocked: boolean;
  onChange: (change: ShotChange) => void;
  onDone: () => void;
  /** Without it this is the last card, which stays. */
  onRemove?: () => void;
  speakerRef: Ref<HTMLInputElement>;
}) {
  const { s } = useStudioI18n();
  /** The shot as the card was opened. The plan trims its texts, so what is being typed stands here. */
  const [opened] = useState(shot);
  const [action, setAction] = useState(shot.action);
  const [line, setLine] = useState(shot.line);
  /** Stays under the finger, also when the last shot of the other side has just been turned around. */
  const [hasCamera] = useState(hasSides);

  const write = (nextAction: string, nextLine: ClipShot['line']) => {
    setAction(nextAction);
    setLine(nextLine);
    // A shot without a word is no shot: until there is one, it stays as the card was opened.
    const isEmpty = !nextAction.trim() && !nextLine?.words.trim();
    onChange(
      isEmpty
        ? { action: opened.action, line: opened.line }
        : {
            action: nextAction,
            line: nextLine && { ...nextLine, speaker: nextLine.speaker?.trim() || null },
          },
    );
  };
  const { maxActionChars, maxLineChars } = ONE_PROMPT;

  return (
    <>
      <FormField label={s('onePrompt.seen')} {...counterOf(action, maxActionChars)}>
        <Input
          multiline
          value={action}
          readOnly={isLocked}
          maxLength={maxActionChars}
          onChange={(text) => write(text, line)}
          testId="studio-shot-action"
        />
      </FormField>
      <SecondsChips
        options={SHOT_SECONDS}
        value={shot.seconds}
        onChange={(seconds) => onChange({ seconds })}
      />
      {hasCamera && (
        <ChoiceChips
          legend={s('onePrompt.camera')}
          value={sideOf(shot.at)}
          onChange={(side) => onChange({ side: side === 'outside' ? 'outside' : 'inside' })}
          options={(['outside', 'inside'] as const).map((side) => ({
            value: side,
            label: s(`onePrompt.camera.${side}`),
            testId: `studio-shot-camera-${side}`,
          }))}
        />
      )}
      {line && (
        <>
          <FormField label={s('onePrompt.line')} {...counterOf(line.words, maxLineChars)}>
            <Input
              multiline
              value={line.words}
              readOnly={isLocked}
              maxLength={maxLineChars}
              onChange={(words) => write(action, { ...line, words })}
              testId="studio-shot-line"
            />
          </FormField>
          <FormField label={s('onePrompt.speaker')}>
            <Input
              ref={speakerRef}
              value={line.speaker ?? ''}
              readOnly={isLocked}
              maxLength={MAX_NAME}
              onChange={(speaker) => write(action, { ...line, speaker })}
              testId="studio-shot-speaker"
            />
          </FormField>
        </>
      )}
      <Ending onDone={onDone} isLocked={isLocked} {...(onRemove ? { onRemove } : {})} />
    </>
  );
}

/** The card with his whole text: the model makes the shots, so only the length of all of them can be chosen. */
export function WholeFields({
  plan,
  room,
  onChange,
  onDone,
}: {
  plan: ClipPlan;
  /** Seconds that the clip has left for his text. */
  room: number;
  onChange: (change: ShotChange) => void;
  onDone: () => void;
}) {
  return (
    <>
      <SecondsChips
        options={[...WHOLE_SECONDS, room]}
        value={plan.wholeSeconds}
        onChange={(seconds) => onChange({ seconds })}
      />
      <Ending onDone={onDone} />
    </>
  );
}

function Ending({
  onDone,
  onRemove,
  isLocked = false,
}: {
  onDone: () => void;
  onRemove?: () => void;
  isLocked?: boolean;
}) {
  const { s } = useStudioI18n();
  return (
    <div className="flex flex-wrap gap-2">
      <Button label={s('onePrompt.done')} onClick={onDone} testId="studio-shot-done" />
      {onRemove && (
        <Button
          variant="ghost"
          label={s('onePrompt.remove')}
          disabled={isLocked}
          onClick={onRemove}
          testId="studio-shot-remove"
        />
      )}
    </div>
  );
}
