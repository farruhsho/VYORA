'use client';

/** What the line about an actor does not say yet, asked one thing at a time. A tap writes the words into the line. */
import {
  nextLookQuestion,
  type ActorLook,
  type ActorSex,
  type LookQuestion,
} from '@platform/contracts/dist/casting-faces';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { ageOf } from './look';
import { useActorsI18n, type ActorsKey, type ActorsText } from './messages';

const AGES = [25, 30, 35, 45];
const CHOICES: Readonly<Record<Exclude<LookQuestion, 'sex' | 'age'>, readonly ActorsKey[]>> = {
  hair: ['ask.hair.dark', 'ask.hair.fair', 'ask.hair.other', 'ask.hair.short'],
  build: ['ask.build.slim', 'ask.build.fit', 'ask.build.strong'],
  presence: [
    'ask.presence.dangerous',
    'ask.presence.cold',
    'ask.presence.bold',
    'ask.presence.warm',
    'ask.presence.secret',
  ],
};

/** The words of the chips: they stand on the button and go into the line as they are. */
export function lookChoices(a: ActorsText, question: LookQuestion, sex: ActorSex | null): string[] {
  if (question === 'sex') return [a('ask.sex.woman'), a('ask.sex.man')];
  if (question === 'age') return AGES.map((n) => a('ask.age.years', { n }));
  return CHOICES[question].map((key) => a(key, { sex: sex ?? 'WOMAN' }));
}

/** «Женщина» + «30 лет» = «Женщина, 30 лет». */
export const withWords = (line: string, words: string): string => {
  const before = line.replace(/[\s,.;]+$/u, '');
  return before ? `${before}, ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
};

const CHIP =
  'inline-flex min-h-11 items-center justify-center rounded-chip border border-(--vy-chip-border) bg-(--vy-chip-bg) px-3 text-label-md text-(--vy-chip-fg) hover:bg-(--vy-chip-bg-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export function LookQuestions({
  line,
  look,
  onChange,
  next,
}: {
  line: string;
  /** What `readActorLook` finds in the line. */
  look: ActorLook;
  onChange: (line: string) => void;
  /** Gets the focus after the last answer. */
  next: RefObject<HTMLButtonElement | null>;
}) {
  const { a } = useActorsI18n();
  const id = useId();
  const [skipped, setSkipped] = useState<readonly LookQuestion[]>([]);
  const group = useRef<HTMLDivElement>(null);
  const isAnswered = useRef(false);
  const question = nextLookQuestion(look, ageOf(line), skipped);
  // The pressed chip is gone, and the focus with it.
  useEffect(() => {
    if (!isAnswered.current) return;
    isAnswered.current = false;
    (group.current?.querySelector('button') ?? next.current)?.focus();
  }, [question, next]);

  if (!question) return null;
  return (
    <div
      ref={group}
      role="group"
      aria-labelledby={id}
      className="flex flex-wrap items-center gap-2"
      data-testid="actor-ask"
    >
      <span id={id} className="basis-full text-label-md">
        {a(`ask.${question}`)}
      </span>
      {lookChoices(a, question, look.sex).map((words) => (
        <button
          key={words}
          type="button"
          className={CHIP}
          onClick={() => {
            isAnswered.current = true;
            onChange(withWords(line, words));
          }}
        >
          {words}
        </button>
      ))}
      {question !== 'sex' && question !== 'age' && (
        <button
          type="button"
          className="min-h-11 rounded-control px-2 text-label-md text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
          onClick={() => {
            isAnswered.current = true;
            setSkipped([...skipped, question]);
          }}
        >
          {a('ask.skip')}
        </button>
      )}
    </div>
  );
}
