/**
 * The shots of one prompt as the clip form keeps them (docs/design/ONE_PROMPT.md 1): divided by the rules of `one-prompt.ts`,
 * with the changes of the person, for exactly one text. Pure. The rules are 132 KB, so they are loaded when a text needs them
 * (`useClipTools`), and nothing here imports them as a value.
 */
import type { GenerationSettings } from '@platform/contracts';
import type { ClipPlan, Division, FilmHow } from '@platform/contracts/dist/one-prompt';
import { ONE_PROMPT } from '@platform/contracts/dist/one-prompt-limits';

/** Loaded with `import()`: no file of the first bundle takes a value from it. */
export type OnePromptModule = typeof import('@platform/contracts/dist/one-prompt');
export type ClipTools = OnePromptModule &
  Pick<typeof import('@platform/contracts/dist/minors'), 'minorIn'> &
  Pick<typeof import('@platform/contracts/dist/script-text'), 'secondsOfScript'>;

export async function loadClipTools(): Promise<ClipTools> {
  const [rules, { minorIn }, { secondsOfScript }] = await Promise.all([
    import('@platform/contracts/dist/one-prompt'),
    import('@platform/contracts/dist/minors'),
    import('@platform/contracts/dist/script-text'),
  ]);
  return { ...rules, minorIn, secondsOfScript };
}

/** The one line about his text, the first that is true. */
export type ClipMessage =
  | 'child'
  | 'script'
  | 'too-long'
  | 'who-plays'
  | 'who-speaks'
  | 'squeezed'
  | 'unsure-shots'
  | 'first-frame'
  | 'idle-actor'
  | 'no-photo';

export type ClipHow = FilmHow | 'single';

/** As a shot, a job and a draft keep it. The plan can be anything until `checkPlan` has seen it. */
export interface KeptClip {
  text: string;
  how: ClipHow;
  plan: unknown;
  /** Only in a draft: he said that he wants one clip of this script, so he is not asked again. */
  isHowChosen?: boolean;
}

export interface Clip {
  /** The text that was divided. */
  text: string;
  /** What the rules made of it, without the changes of the person. */
  division: Division;
  /** The cards with his changes. Null: the text is not divided. */
  plan: ClipPlan | null;
  how: ClipHow;
  /** He chose it or changed the cards, so it stays while he goes on typing. */
  isHowChosen: boolean;
  /** The video begins with his photo, so the studio shows nothing before it. */
  startsWithPhoto: boolean;
  /** The last cards of a text that has just now nothing to divide: his changes come back with the sentence. */
  earlier: Clip | null;
}

interface ClipSource {
  prompt: string;
  clip: Clip | KeptClip | null;
  source: 'frames' | 'pictures';
  firstFrame: unknown;
}

/** What a shot or a job says about the text it was made of. */
export const keptClipOf = ({ onePrompt }: GenerationSettings): KeptClip | null => onePrompt ?? null;

/** More than this, or a second sentence, can hold a second moment. */
const SHORT_SENTENCE = 40;
/** A short sentence is one moment, so the rules are not loaded for it. */
export const isWorthDividing = (text: string): boolean =>
  text.trim().length > SHORT_SENTENCE || /[.!?…;\n]\s*[^\s.!?…;]/u.test(text.trim());

/** How his text goes to the model: shot by shot, whole with the cuts of the model, or null for one take. */
export const filmHowOf = ({ plan, how }: Clip): FilmHow | null =>
  plan === null || how === 'single' ? null : how;

export const isDivided = (clip: ClipSource['clip']): clip is Clip => clip !== null && 'division' in clip;

const startsWithPhoto = ({ source, firstFrame }: ClipSource): boolean =>
  source === 'frames' && firstFrame !== null;

/** Cards of a shot, a job or a draft that the rules have not read yet. */
export const isUnread = ({ clip }: Pick<ClipSource, 'clip'>): boolean => clip !== null && !isDivided(clip);

/** The cards belong to the text and the photo that are in the form. */
export const isClipFresh = (values: ClipSource): boolean =>
  isDivided(values.clip) &&
  values.clip.text === values.prompt.trim() &&
  values.clip.startsWithPhoto === startsWithPhoto(values);

/** The form with the text of its last cards, for as long as the new ones are not there. */
export const withTextOfCards = <T extends ClipSource>(values: T): T | null =>
  isDivided(values.clip) ? { ...values, prompt: values.clip.text } : null;

/** A video that begins with his photo has no view of the studio before it, and offers none. */
function fitted(plan: ClipPlan, firstFrame: boolean, tools: ClipTools): ClipPlan {
  const cards = tools.filmOf(plan, { firstFrame });
  return firstFrame && cards.offerOutside ? { ...cards, offerOutside: false } : cards;
}
const cardsOf = (division: Division, firstFrame: boolean, tools: ClipTools): ClipPlan | null =>
  division.kind === 'film' ? fitted(division.plan, firstFrame, tools) : null;

/**
 * A shot of the board is one planned moment. Elsewhere a doubtful plan goes out as his whole text, and so does one whose cards
 * are longer than a clip: the model fits his text into 45 seconds, and nobody has to throw ten cards away.
 */
const startOf = (plan: ClipPlan | null, isShot: boolean): ClipHow =>
  plan === null || isShot ? 'single' : plan.sure && !plan.notes.includes('too-long') ? 'shots' : 'story';

const hasChangedShots = ({ shots, removed }: ClipPlan): boolean =>
  removed.length > 0 || shots.some(({ edited }) => edited);
/** Seconds that he gave to the card with his whole text. Without them its length goes with the cards. */
const ownWholeSeconds = ({ plan, division }: Pick<Clip, 'plan' | 'division'>): number | null =>
  plan?.ownLength && division.kind === 'film' && plan.wholeSeconds !== division.plan.wholeSeconds
    ? plan.wholeSeconds
    : null;

/** He changed something on the cards, so «Вернуть как было» has something to do. */
export const isClipChanged = (clip: Pick<Clip, 'plan' | 'division'>): boolean =>
  clip.plan !== null && (hasChangedShots(clip.plan) || ownWholeSeconds(clip) !== null);

/** The cards after a change of his. */
export const withCards = (clip: Clip, plan: ClipPlan, tools: ClipTools): Clip => ({
  ...clip,
  plan: fitted(plan, clip.startsWithPhoto, tools),
  isHowChosen: true,
});
/** The cards as the rules made them. Who plays whom is no change of a card. */
export function withoutChanges(clip: Clip, tools: ClipTools): Clip {
  const cards = cardsOf(clip.division, clip.startsWithPhoto, tools);
  return { ...clip, plan: cards && { ...cards, cast: clip.plan?.cast ?? cards.cast } };
}
/** He said whom an actor plays. Null: nobody. */
export const withPlayer = (clip: Clip, actor: string, name: string | null, tools: ClipTools): Clip =>
  clip.plan ? { ...clip, plan: tools.playedBy(clip.plan, actor, name) } : clip;
/** What he said about anybody else is forgotten, so whoever comes back is asked for again. */
export function withPlayersOf(clip: Clip, actors: readonly string[], tools: ClipTools): Clip {
  const plan = clip.plan && tools.castWithin(clip.plan, actors);
  return plan === clip.plan ? clip : { ...clip, plan };
}
/** One more look at whom this actor plays. */
export const askedAgain = (clip: Clip, actor: string, tools: ClipTools): Clip =>
  withPlayersOf(clip, clip.plan?.cast.map((own) => own.actor).filter((own) => own !== actor) ?? [], tools);
export const filmedAs = (clip: Clip, how: ClipHow): Clip => ({ ...clip, how, isHowChosen: true });

const sentencesOf = (text: string, plan: ClipPlan | null): string[] =>
  (plan ? [...plan.shots.map(({ src }) => src), ...plan.removed] : [text]).filter(Boolean);
/** One sentence is still there: he goes on writing. Otherwise it is another story, and nothing of the old one counts. */
function isSameStory(before: Clip, text: string, plan: ClipPlan | null): boolean {
  const now = sentencesOf(text, plan);
  return (
    sentencesOf(before.text, before.plan).some((sentence) => text.includes(sentence)) ||
    now.some((sentence) => before.text.includes(sentence))
  );
}

/** What he changed on the old cards, on the new ones. */
function withChangesOf(old: Clip | null, cards: ClipPlan, firstFrame: boolean, tools: ClipTools): ClipPlan {
  if (!old?.plan) return cards;
  const kept = tools.keepChanges(old.plan, cards);
  const plan = hasChangedShots(kept) ? fitted(kept, firstFrame, tools) : { ...cards, cast: kept.cast };
  const seconds = ownWholeSeconds(old);
  return seconds === null ? plan : tools.changeShot(plan, 'whole', { seconds });
}

/** Read from a shot, a job or a draft. A plan that does not fit its text any more is made again. */
function checked(kept: KeptClip, firstFrame: boolean, isShot: boolean, tools: ClipTools): Clip {
  const { text, how } = kept;
  const rules = tools.divide(text);
  const own =
    kept.plan !== null && tools.checkPlan(kept.plan, text).length === 0 ? (kept.plan as ClipPlan) : null;
  const division: Division = own && rules.kind !== 'film' ? { kind: 'film', plan: own } : rules;
  const cards = cardsOf(division, firstFrame, tools);
  const plan = own ? fitted(own, firstFrame, tools) : cards;
  return {
    text,
    division,
    plan,
    how,
    isHowChosen:
      cards === null
        ? division.kind === 'script' && kept.isHowChosen === true
        : how !== startOf(cards, isShot) || isClipChanged({ plan, division }),
    startsWithPhoto: firstFrame,
    earlier: null,
  };
}

/**
 * The cards of the text that is in the form now. They are the ones it has, as long as the text and the photo are the same;
 * otherwise the text is divided again, with what he changed as long as the sentence is there.
 */
export function clipOf(values: ClipSource, tools: ClipTools, isShot: boolean): Clip {
  const { clip } = values;
  const text = values.prompt.trim();
  const firstFrame = startsWithPhoto(values);
  const before = clip === null || isDivided(clip) ? clip : checked(clip, firstFrame, isShot, tools);
  if (before?.text === text && before.startsWithPhoto === firstFrame) return before;

  const division = before?.text === text ? before.division : tools.divide(text);
  const cards = cardsOf(division, firstFrame, tools);
  const same = before && isSameStory(before, text, cards) ? before : null;
  const lastCards = same?.plan ? same : (same?.earlier ?? null);
  // «Всё равно снять клип» was said about the script, not about what he made of it.
  const isHowChosen = same !== null && same.isHowChosen && !(same.division.kind === 'script' && cards);
  return {
    text,
    division,
    plan: cards && withChangesOf(lastCards, cards, firstFrame, tools),
    how: isHowChosen ? same.how : startOf(cards, isShot),
    isHowChosen,
    startsWithPhoto: firstFrame,
    earlier: cards ? null : lastCards,
  };
}

/**
 * What a shot and a job keep, so that text, cards and changes come back. Undefined: what was sent can be read as it is. Too
 * many shots stop the take, but the save of a shot must not fail on them.
 */
export function onePromptOf(text: string, sent: string, clip: Clip | null): GenerationSettings['onePrompt'] {
  if (sent === text || !text || text.length > ONE_PROMPT.maxTextChars) return undefined;
  const how = clip && filmHowOf(clip);
  const plan = how && clip.plan && clip.plan.shots.length <= ONE_PROMPT.maxShots ? clip.plan : null;
  return { text, how: how ?? 'single', plan };
}
