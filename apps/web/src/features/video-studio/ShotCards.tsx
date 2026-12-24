'use client';

/**
 * «Как это будет снято» (docs/design/ONE_PROMPT.md 1): what the studio made of his text, shown before anything is paid. The
 * usual case needs no press, so the cards are only read: number and seconds first, then what is seen. One card at a time opens
 * in place. The plan is changed by the functions of `one-prompt.ts` alone, and the form keeps it.
 */
import type { ClipPlan, ClipShot, FilmHow, ShotChange } from '@platform/contracts/dist/one-prompt';
import { ONE_PROMPT } from '@platform/contracts/dist/one-prompt-limits';
import { clsx } from 'clsx';
import { ChevronRight, CircleAlert, Info, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import type { ClipMessage, OnePromptModule } from './clipPlan';
import { STOPS, cap, type Casting } from './clipRequest';
import { useStudioI18n } from './messages';
import { ShotCard, ShotFields, WholeFields } from './ShotCard';

export interface ShotCardsProps {
  plan: ClipPlan;
  how: FilmHow;
  message: ClipMessage | null;
  /** The word that «Студия снимает только взрослых» is about. */
  minor: string | null;
  cast: Casting | null;
  tools: Pick<
    OnePromptModule,
    | 'changeShot'
    | 'changesIn'
    | 'isOutsideRewritten'
    | 'peopleOf'
    | 'removeShot'
    | 'showOutside'
    | 'sideOf'
    | 'totalSeconds'
  >;
  /** Cards older than the text: shown grey, not changeable, until the new ones are there. */
  isStale: boolean;
  isDisabled: boolean;
  onChange: (plan: ClipPlan) => void;
  onHow: (how: FilmHow) => void;
  /** Present only after a change of his: «Вернуть как было». */
  onUndo?: () => void;
  /** Whom an actor plays, null for nobody. */
  onPlays: (actor: string, name: string | null) => void;
  /** «Выберите актёра…» */
  onActors: () => void;
}

/** Ids of the contracts package: the shot that the studio adds, and the card with his whole text. */
const STUDIO = 'studio';
const WHOLE = 'whole';
/** More cards than this stand in a box that scrolls by itself, so that the rest of the form stays near. */
const MANY = 6;
/** So many names of a text are offered for a line that nobody says yet. */
const MANY_SPEAKERS = 4;
/** A list of words in one message ends here. */
const MANY_WORDS = 12;

/** Nobody knows who says it: the shot whose speaker is asked for. */
const isUnspoken = ({ line }: ClipShot) => line !== null && line.speaker === null && !line.offScreen;

export function ShotCards({
  plan,
  how,
  message,
  minor,
  cast,
  tools,
  isStale,
  isDisabled,
  onChange,
  onHow,
  onUndo,
  onPlays,
  onActors,
}: ShotCardsProps) {
  const { s } = useStudioI18n();
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const speaker = useRef<HTMLInputElement>(null);
  const about = useRef<HTMLDivElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Pressed buttons disappear here, so each press says where the keyboard goes once the cards are drawn again. */
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);
  useEffect(() => {
    const find = focusNext.current;
    focusNext.current = null;
    find?.()?.focus();
  });
  const cardId = (shotId: string) => `${id}-${shotId}`;
  const goTo = (shotId: string) => {
    focusNext.current = () => document.getElementById(cardId(shotId));
  };

  const isStory = how === 'story';
  const shots = isStory ? plan.shots.filter((shot) => shot.id === STUDIO) : plan.shots;
  // Under new cards the same id can be another sentence, so nothing stays open there.
  const isGone = openId !== WHOLE ? !shots.some((shot) => shot.id === openId) : !isStory;
  if (openId !== null && (isStale || isGone)) setOpenId(null);

  const isLocked = isStale || isDisabled;
  const change = (next: ClipPlan) => {
    if (!isLocked) onChange(next);
  };
  const changeOf = (shotId: string) => (update: ShotChange) => change(tools.changeShot(plan, shotId, update));
  const openCard = (shotId: string) => {
    setOpenId(shotId);
    goTo(shotId);
  };
  const closeCard = (shotId: string) => {
    setOpenId(null);
    goTo(shotId);
  };
  useEffect(() => {
    if (openId)
      document.getElementById(`${id}-${openId}`)?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [id, openId]);

  const remove = (shotId: string) => {
    const next = tools.removeShot(plan, shotId);
    const at = plan.shots.findIndex((shot) => shot.id === shotId);
    setOpenId(null);
    goTo(isStory ? WHOLE : (next.shots[Math.min(at, next.shots.length - 1)]?.id ?? ''));
    change(next);
  };

  const sides = new Set(plan.shots.map((shot) => tools.sideOf(shot.at)));
  const captionOf = (shot: ClipShot) => {
    const size = s(`onePrompt.size.${shot.size}`);
    return sides.size > 1 ? `${size}, ${s(`onePrompt.side.${tools.sideOf(shot.at)}`)}` : size;
  };
  const asked = message === 'who-speaks' ? shots.find(isUnspoken) : undefined;
  const says = (shot: ClipShot, line: Partial<NonNullable<ClipShot['line']>>) => {
    if (shot.line) onChange(tools.changeShot(plan, shot.id, { line: { ...shot.line, ...line } }));
  };
  const brands = [
    ...new Set(tools.changesIn(plan, how).flatMap(({ from, why }) => (why === 'brand' ? [from] : []))),
  ];
  const other = isStory ? 'shots' : 'story';
  const pressed = (press: () => void, next: () => HTMLElement | null) => {
    if (isLocked) return;
    focusNext.current = next;
    press();
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      aria-busy={isStale || undefined}
      className={clsx('grid min-w-0 gap-2 transition-opacity', isLocked && 'opacity-50')}
      data-testid="studio-shots"
      data-how={how}
    >
      <header>
        <h3 id={`${id}-title`} ref={title} tabIndex={-1} className="type-title-sm">
          {s('onePrompt.title')}
        </h3>
        <p className="flex items-center justify-between gap-3 text-caption text-fg-muted">
          {/* One card has its seconds on it, so they are not said twice. */}
          {shots.length + (isStory ? 1 : 0) > 1 && <SumOfShots plan={plan} how={how} tools={tools} />}
          {/* Always at this place, whatever message stands below: there is a way back from both. */}
          <button
            type="button"
            className="ms-auto hit-area text-label-md text-link underline-offset-4 hover:underline"
            aria-disabled={isLocked || undefined}
            onClick={() => {
              if (isLocked) return;
              setOpenId(null);
              onHow(other);
            }}
            data-testid="studio-shots-how"
          >
            {s(`onePrompt.press.${other}`)}
          </button>
        </p>
      </header>
      <div ref={about} aria-live="polite" className="empty:hidden">
        {message && (
          <ClipMessageLine
            message={message}
            minor={minor}
            cast={cast}
            seconds={tools.totalSeconds(plan, 'shots')}
            lost={plan.lost}
            {...(asked?.line
              ? {
                  line: asked.line.words,
                  speakers: tools.peopleOf(plan).slice(0, MANY_SPEAKERS),
                  onSays: (line) =>
                    pressed(
                      () => says(asked, line),
                      () => about.current?.querySelector('button') ?? title.current,
                    ),
                  onSpeaker: () =>
                    pressed(
                      () => setOpenId(asked.id),
                      () => speaker.current,
                    ),
                }
              : {})}
            onFit={() =>
              pressed(
                () => onHow('story'),
                () => title.current,
              )
            }
            onPlays={(actor, name) =>
              pressed(
                () => onPlays(actor, name),
                () => about.current?.querySelector('button') ?? title.current,
              )
            }
            onActors={onActors}
          />
        )}
      </div>
      {brands.length > 0 && (
        <p className="text-caption text-fg-muted" data-testid="studio-shots-brands">
          {s('onePrompt.brands', { n: brands.length, names: brands.join(', ') })}
        </p>
      )}
      {plan.offerOutside && (
        <button
          type="button"
          className="flex min-h-11 items-center justify-center gap-2 rounded-control border border-dashed border-line-strong px-3 text-label-md text-fg-muted hover:bg-hover hover:text-fg"
          aria-disabled={isLocked || undefined}
          onClick={() => {
            if (isLocked) return;
            setOpenId(null);
            goTo(STUDIO);
            onChange(tools.showOutside(plan));
          }}
          data-testid="studio-shots-outside"
        >
          <Plus size={16} aria-hidden />
          {s('onePrompt.showOutside', {
            seconds: tools.showOutside(plan).shots[0]!.seconds,
          })}
        </button>
      )}
      <ol
        aria-labelledby={`${id}-title`}
        className={clsx(
          'grid min-w-0 gap-1.5',
          shots.length > MANY && ['overflow-y-auto', openId ? 'max-h-[75dvh]' : 'max-h-[50dvh]'],
        )}
      >
        {shots.map((shot, index) => {
          const isOpen = openId === shot.id;
          return (
            <ShotCard
              key={shot.id}
              domId={cardId(shot.id)}
              number={index + 1}
              seconds={shot.seconds}
              caption={captionOf(shot)}
              isAdded={shot.id === STUDIO}
              isOpen={isOpen}
              isLocked={isLocked}
              onToggle={() => (isOpen ? closeCard(shot.id) : openCard(shot.id))}
              {...(shot.id === STUDIO && plan.shots.length > 1 ? { onRemove: () => remove(shot.id) } : {})}
              text={isOpen ? null : <ShotText shot={shot} plan={plan} tools={tools} />}
            >
              <ShotFields
                shot={shot}
                // The outside view of the studio has no other side.
                hasSides={shot.id !== STUDIO && (plan.container !== null || sides.size > 1)}
                sideOf={tools.sideOf}
                isLocked={isLocked}
                onChange={changeOf(shot.id)}
                onDone={() => closeCard(shot.id)}
                {...(plan.shots.length > 1 ? { onRemove: () => remove(shot.id) } : {})}
                speakerRef={speaker}
              />
            </ShotCard>
          );
        })}
        {isStory && (
          <ShotCard
            domId={cardId(WHOLE)}
            number={null}
            seconds={plan.wholeSeconds}
            isOpen={openId === WHOLE}
            isLocked={isLocked}
            onToggle={() => (openId === WHOLE ? closeCard(WHOLE) : openCard(WHOLE))}
            text={
              <>
                {s('onePrompt.whole')}
                {openId !== WHOLE && <FoundShots plan={plan} tools={tools} />}
              </>
            }
          >
            <WholeFields
              plan={plan}
              room={ONE_PROMPT.filmSec.max - (shots[0]?.seconds ?? 0)}
              onChange={changeOf(WHOLE)}
              onDone={() => closeCard(WHOLE)}
            />
          </ShotCard>
        )}
      </ol>
      {/* Below the cards: a link that comes after a change must not move them under the finger. */}
      {onUndo && (
        <button
          type="button"
          className="hit-area justify-self-start text-label-md text-link underline-offset-4 hover:underline"
          aria-disabled={isLocked || undefined}
          onClick={() =>
            pressed(
              () => {
                setOpenId(null);
                onUndo();
              },
              () => title.current,
            )
          }
          data-testid="studio-shots-undo"
        >
          {s('onePrompt.undo')}
        </button>
      )}
    </section>
  );
}

type FilmProps = Pick<ShotCardsProps, 'plan' | 'how' | 'tools'>;

/** «3 кадра · 11 с», or the seconds alone when the model makes the shots. */
function SumOfShots({ plan, how, tools }: FilmProps) {
  const { s } = useStudioI18n();
  const seconds = tools.totalSeconds(plan, how);
  return (
    <span aria-live="polite" className="tabular-nums" data-testid="studio-shots-sum">
      {how === 'story'
        ? s('cloud.secondsShort', { n: seconds })
        : s('onePrompt.sum', { n: plan.shots.length, seconds })}
    </span>
  );
}

/** What the studio found in a text that goes out as he wrote it: only to be read, nothing of it can be changed here. */
function FoundShots({ plan, tools }: Pick<ShotCardsProps, 'plan' | 'tools'>) {
  const found = plan.shots.filter(({ id }) => id !== STUDIO);
  if (found.length < 2) return null;
  return (
    <span className="mt-1 grid gap-0.5 text-caption text-fg-muted" data-testid="studio-shots-found">
      {found.slice(0, MANY).map((shot) => (
        <span key={shot.id} className="flex gap-1.5">
          <span aria-hidden>·</span>
          <span className="min-w-0 flex-1">
            <ShotText shot={shot} plan={plan} tools={tools} isShort />
          </span>
        </span>
      ))}
      {found.length > MANY && <span aria-hidden>…</span>}
    </span>
  );
}

/** What is about to be bought, one line for each shot: in the price dialog, where the form is out of sight. */
export function ShotLines({ plan, how, tools }: FilmProps) {
  const { s } = useStudioI18n();
  const shots = how === 'story' ? plan.shots.filter(({ id }) => id === STUDIO) : plan.shots;
  /** He was asked and did not say it: then the model decides, and he pays for that. */
  const open = shots.find(isUnspoken)?.line;
  return (
    <section className="grid gap-1.5 text-body-sm" data-testid="studio-cost-shots">
      <h3 className="text-label-lg">
        <SumOfShots plan={plan} how={how} tools={tools} />
      </h3>
      <ol className="grid max-h-48 gap-1 overflow-y-auto text-fg-muted">
        {shots.map((shot) => (
          <li key={shot.id} className="flex gap-2">
            <span className="shrink-0 tabular-nums">{s('cloud.secondsShort', { n: shot.seconds })}</span>
            <span className="min-w-0 flex-1">
              <ShotText shot={shot} plan={plan} tools={tools} isShort />
            </span>
          </li>
        ))}
        {how === 'story' && <li>{s('onePrompt.whole')}</li>}
      </ol>
      {open && (
        <p dir="auto" className="text-fg-muted" data-testid="studio-cost-voice">
          {s('onePrompt.voiceOpen', { line: shortOf(open.words) })}
        </p>
      )}
    </section>
  );
}

/** What is seen and what is said, in two lines. The rest of a long text is in the opened card. */
function ShotText({
  shot,
  plan,
  tools,
  isShort = false,
}: Pick<ShotCardsProps, 'plan' | 'tools'> & { shot: ClipShot; isShort?: boolean }) {
  const { s } = useStudioI18n();
  const { action, line } = shot;
  // His own words for the outside view are shown, the long description of the studio has a short name.
  const isNamed = shot.id === STUDIO && plan.container !== null && !tools.isOutsideRewritten(plan);
  return (
    <>
      {action && (
        <span dir="auto" className={line || isShort ? 'line-clamp-1' : 'line-clamp-2'}>
          {isNamed ? s(`onePrompt.outside.${plan.container!}`) : action}
        </span>
      )}{' '}
      {line && (
        <span
          dir="auto"
          className={clsx('text-fg-muted', action || isShort ? 'line-clamp-1' : 'line-clamp-2')}
        >
          {line.speaker ? `${line.speaker}: ${line.words}` : `— ${line.words}`}
        </span>
      )}
    </>
  );
}

/** The start of a line, enough to find it again. */
const shortOf = (words: string): string => {
  const clean = words.trim().replace(/[.…]+$/u, '');
  return clean.length <= 40 ? clean : `${clean.slice(0, 40).replace(/\s+\S*$/u, '')}…`;
};

/** The one message about his text, with the presses that solve it. The form shows it alone when there are no cards. */
export function ClipMessageLine({
  message,
  minor = null,
  cast,
  seconds,
  lost = [],
  line = '',
  speakers = [],
  onSays,
  onSpeaker,
  onFit,
  onPlays,
  onActors,
  onScript,
  onAnyway,
}: {
  message: ClipMessage;
  minor?: string | null;
  cast?: Casting | null;
  /** Sum of his shots, for a text that is longer than a clip. */
  seconds?: number;
  /** Words of his that are on no card. */
  lost?: readonly string[];
  /** The words that nobody says yet, and who of the text can say them. */
  line?: string;
  speakers?: readonly string[];
  onSays?: (line: { speaker: string | null; offScreen: boolean }) => void;
  /** Nobody of the text can say it: then the name is typed on the card. */
  onSpeaker?: () => void;
  onFit?: () => void;
  onPlays?: (actor: string, name: string | null) => void;
  onActors?: () => void;
  onScript?: () => void;
  /** «Всё равно снять клип» */
  onAnyway?: () => void;
}) {
  const { s } = useStudioI18n();
  const [noPhoto] = cast?.withoutPhoto ?? [];
  const words =
    message === 'unsure-shots' && lost.length > 0
      ? s('onePrompt.lost', {
          words: `${lost.slice(0, MANY_WORDS).join(' ')}${lost.length > MANY_WORDS ? '…' : ''}`,
        })
      : s(`onePrompt.message.${message}`, {
          actor: (message === 'idle-actor' ? cast?.idle.join(', ') : cast?.asked?.actor) ?? '',
          name: noPhoto ? cap(noPhoto) : '',
          seconds: seconds ?? 0,
          word: minor ?? '',
          line: shortOf(line),
        });
  /** These ask for something, so the words themselves are pressed. */
  let answer: (() => void) | undefined;
  if (message === 'no-photo') answer = onActors;
  if (message === 'who-speaks' && speakers.length === 0) answer = onSpeaker;
  const isAsked = message === 'who-speaks' || message === 'who-plays';
  const isStop = STOPS.has(message) && !isAsked && message !== 'script';
  const Icon = isStop || isAsked ? CircleAlert : Info;
  let presses: ReactNode = null;
  if (message === 'script')
    presses = (
      <>
        {onScript && (
          <Button label={s('onePrompt.press.script')} onClick={onScript} testId="studio-clip-script" />
        )}
        {onAnyway && (
          <Button
            variant="ghost"
            label={s('onePrompt.press.anyway')}
            onClick={onAnyway}
            testId="studio-clip-anyway"
          />
        )}
      </>
    );
  if (message === 'too-long' && onFit)
    presses = (
      <Button
        variant="secondary"
        label={s('onePrompt.press.fit')}
        onClick={onFit}
        testId="studio-shots-fit"
      />
    );
  if (message === 'who-plays' && cast?.asked && onPlays) {
    const { actor, people } = cast.asked;
    presses = [...people, null].map((name) => (
      <Button
        key={name ?? ''}
        variant={name === null ? 'ghost' : 'secondary'}
        label={name === null ? s('onePrompt.press.nobody') : cap(name)}
        onClick={() => onPlays(actor, name)}
        testId="studio-shots-plays"
      />
    ));
  }
  if (message === 'who-speaks' && onSays && speakers.length > 0)
    presses = [...speakers, null].map((speaker) => (
      <Button
        key={speaker ?? ''}
        variant={speaker === null ? 'ghost' : 'secondary'}
        label={speaker === null ? s('onePrompt.press.offScreen') : cap(speaker)}
        onClick={() => onSays({ speaker, offScreen: speaker === null })}
        testId="studio-shots-says"
      />
    ));
  const text = (
    <>
      <Icon size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">{words}</span>
    </>
  );
  return (
    <div
      className={clsx('grid gap-2 text-body-sm', isStop ? 'text-danger' : 'text-fg-muted')}
      data-testid="studio-shots-message"
      data-message={message}
    >
      {answer ? (
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 text-start text-link hover:underline"
          onClick={answer}
          data-testid="studio-shots-answer"
        >
          {text}
          <ChevronRight size={16} aria-hidden className="flip-rtl shrink-0" />
        </button>
      ) : (
        <p className="flex items-start gap-2">{text}</p>
      )}
      {presses && <div className="flex flex-wrap items-center gap-2">{presses}</div>}
    </div>
  );
}
