/**
 * Who is in the picture of a shot, read from its texts. Every chosen face is paid for and changes the video, so a name counts
 * only where the text shows the person: not in a spoken line, in the sound or in the notes for the cut, not for a voice on the
 * phone. When the text leaves a doubt, nobody is chosen and the person stands in `maybe`, for a short line to the reader.
 *
 * The text for the model is read first: it says what the model is asked to draw. The description of the scene is asked when the
 * text for the model names nobody.
 */
import { nameFinder } from './names';
import { BODY, ON_THE_PHONE, has, statementsOf, type Sight, type Statement } from './sights';

export interface ShotCast<A> {
  inPicture: A[];
  /** Named where it is not clear whether the picture shows them. */
  maybe: A[];
}

// ---- The parts of a text ----------------------------------------------------

const OPENING = /^(?:начало|opening(?: state)?|start)$/iu;
const PICTURE = /^(?:действи[ея]|что происходит|в кадре|action|in (?:the )?frame)$/iu;
const NOT_PICTURE =
  /^(?:реплик[аи]|диалог|звук|голос(?: за кадром)?|закадровый голос|музыка|шум|камера|план|ракурс|свет|монтаж|титр|конец|если не вышло|место|время|локация|стиль|setting|location|dialogue|line|audio|sound|voice(?:[- ]?over)?|music|camera|light(?:ing)?|style|mood|editing|edit|cut|end|negative)$/iu;
/** «Голос Романа: Вера, вернись»: he speaks to her, and the picture shows neither. */
const VOICE_OF = /^(?:голос|voice of|the voice of)\s|['’]s voice(?:\s|$)/iu;
/** «Инга шепчет: Матвей, возьми трубку»: what follows is said, also without quotation marks. */
const SAID = new RegExp(
  `(${has('(?:про|за|от)?говор\\p{L}*|сказал\\p{L}*|(?:про)?шепч\\p{L}*|(?:про)?шепт\\p{L}*|крич\\p{L}*|отвеча\\p{L}*|ответил\\p{L}*|спрашива\\p{L}*|спросил\\p{L}*|бормоч\\p{L}*|произнос\\p{L}*|sa(?:ys?|id)|whispers?|shouts?|asks?|answers?|replies|mutters?').source}[^:.!?\\n]{0,40}):\\s*(?=[^"«„“\\s])[^.!?…\\n]*`,
  'giu',
);
/** The size of the shot says nothing about a label: «Крупно: Инга плачет». */
const SIZE =
  /^(?:крупно|(?:очень )?крупный план|средний план|общий план|деталь|close-?up|wide(?: shot)?|insert)$/iu;
const SPOKEN = /"[^"\n]*"|«[^»\n]*(?:»|$)|„[^“”\n]*(?:[“”]|$)|“[^”\n]*(?:”|$)/gmu;
const HEADING = /^(?:инт|нат|экст|int|ext)(?:\.|\s*\/)/iu;
/** The importer writes these about a speaker whom the line before has already named. */
const FORMULA = /(?<!\p{L})Only [^.\n]*? lips move\.|[^.\n"]+ says nothing else\./gu;

interface Parts {
  /** How the picture begins, when the text says it on a line of its own. */
  opening: string[];
  /** What the picture shows. */
  action: string[];
  /** Who speaks, without the words, and other lines beside the picture. */
  notes: string[];
  /** The text says itself which of its lines are the picture. */
  isLabelled: boolean;
}

function partsOf(text: string, isHero: (words: string) => boolean): Parts {
  const opening: string[] = [];
  const picture: string[] = [];
  const plain: string[] = [];
  const speakers: string[] = [];
  let isLabelled = false;
  /** Where the next lines without a label belong: a label or a name may stand alone above its text. */
  let open: string[] | null = null;
  const nowhere: string[] = [];
  for (const line of text
    .replace(SAID, '$1.')
    .replace(SPOKEN, ' ')
    .replace(FORMULA, ' ')
    .split('\n')
    .map((one) => one.trim())) {
    const [, head = '', rest = ''] = /^([^:.!?]{1,60}):\s*(.*)$/u.exec(line) ?? [];
    const label = head.trim();
    const name = (label || line).replace(/\(.*?\)/gu, '').trim();
    const isCapitals = /\p{L}{2}/u.test(name) && name === name.toUpperCase();
    const into = (place: string[]) => {
      if (rest) place.push(rest);
      open = rest ? null : place;
    };
    if (!line) open = null;
    else if (OPENING.test(label) || PICTURE.test(label)) {
      isLabelled = true;
      into(OPENING.test(label) ? opening : picture);
    } else if (VOICE_OF.test(label)) {
      speakers.push(label);
      open = rest ? null : nowhere;
    } else if (NOT_PICTURE.test(label))
      into(/^(?:реплик|диалог|dialogue|line)/iu.test(label) ? speakers : nowhere);
    else if (SIZE.test(label)) plain.push(rest);
    else if (label ? isCapitals || isHero(name) : isCapitals && isHero(name)) {
      // «ИНГА (тихо): слова», or the name alone above the words.
      speakers.push(label || line);
      open = rest ? null : nowhere;
    } else if (HEADING.test(line) || /^[-—–]\s/u.test(line)) open = null;
    else (open ?? plain).push(line);
  }
  return isLabelled
    ? { opening, action: picture, notes: [...speakers, ...plain], isLabelled }
    : { opening, action: plain, notes: speakers, isLabelled };
}

// ---- The shot ---------------------------------------------------------------

/** A title such as «07 · Матвей отвечает» is no statement about the picture. */
const TITLE = /^\s*\d{1,3}\s*(?:·([^\n]*))?(?:\n|$)/u;
const ACTS = has('she|he|they|он[аи]?');
/** Somebody is there, with or without a name. */
const SOMEBODY = has('she|he|they|her|his|him|them|their|он[аи]?|е[её]|его|ей|ему|ней|нему|их|им|себ[яе]');
/** A person with looks of their own, whom the series may not know: then the text for the model has said who is there. */
const DESCRIBES = /(?:^|\n)\s*\p{Lu}[\p{L} -]* is an? [^.\n]*?(?:year-old|woman|man|girl|boy)/u;
const NOBODY_ELSE = has('no other people|nobody else|никого больше|больше никого|других людей нет');
/** «Inga is a 29-year-old woman…», «Инга, 29 лет»: the text says how the person looks, so the picture shows the person. */
const LOOKS =
  /^\s*(?:is\s+an?\s[^.]*?(?:year-old|woman|man|girl|boy)|[,(—–]\s*(?:an?\s+)?\d{2}(?!\d)|[—–]\s*[^.]*?(?:женщина|мужчина|девушка|парень))/iu;

const sentencesOf = (lines: readonly string[]): string[] =>
  lines
    .flatMap((line) => line.split(/(?<=[.!?…])\s+/u))
    // «Слышно, как Инга плачет» is one statement.
    .map((sentence) => sentence.replace(/слышно,(?=\s+как)/giu, 'слышно '));

type Verdict = 'in' | 'maybe' | 'absent';

interface Told<A> extends Statement<A> {
  /** The text says how these people look. */
  looks: boolean;
  /** Stands before the action of a shot in which nobody is. */
  isPrelude: boolean;
}

export function castOfShot<A extends { name: string }>(
  { description, prompt }: { description: string; prompt: string },
  actors: readonly A[],
): ShotCast<A> {
  const finder = nameFinder(actors);
  /** Somebody whose name stands somewhere without a doubt, so «Слава» at the start of a sentence is he as well. */
  const certain = new Set(
    `${description}\n${prompt}`
      .split('\n')
      .flatMap((line) => finder(line))
      .flatMap(({ people, isDoubtful }) => (isDoubtful ? [] : people)),
  );
  const isWord = ({ people, isDoubtful }: ReturnType<typeof finder>[number]) =>
    isDoubtful && !people.some((person) => certain.has(person));
  const isHero = (text: string) => {
    const [first, ...more] = finder(text);
    return first !== undefined && more.length === 0 && first.start === 0 && first.end === text.length;
  };

  /** What a text says about each person. In the description a speaker alone is never enough. */
  const read = ({ opening, action, notes }: Parts, speakerCounts: boolean): Map<A, Verdict> => {
    const isEmpty =
      action.length > 0 &&
      !action.some(
        (line) =>
          finder(line).length > 0 ||
          SOMEBODY.test(line) ||
          (line.match(/\p{L}+/gu) ?? []).some((word) => BODY.test(word)),
      );
    const tell = (lines: readonly string[], isPrelude = false): Told<A>[] =>
      sentencesOf(lines).flatMap((sentence) =>
        statementsOf(sentence, finder(sentence)).map((one) => ({
          ...one,
          looks: one.sight === 'seen' && LOOKS.test(sentence.slice(one.end)),
          isPrelude,
        })),
      );
    const told = [...tell(opening, isEmpty), ...tell(action)];
    const peopleOf = (some: readonly Told<A>[]) =>
      new Set(some.flatMap(({ mentions }) => mentions.flatMap(({ people }) => people)));
    const hasHero = told.some(({ sight, is }) => sight === 'seen' && is.has('acts'));
    const alone = peopleOf(told.filter(({ is }) => is.has('alone')));
    const callers = peopleOf(told.filter(({ is }) => is.has('dials')));

    const inAction = new Map<A, Set<Sight>>();
    const inNotes = new Map<A, Set<Sight>>();
    const described = new Set<A>();
    const note = (into: Map<A, Set<Sight>>, person: A, sight: Sight) =>
      into.set(person, (into.get(person) ?? new Set()).add(sight));
    for (const { mentions, sight, is, looks, isPrelude } of told)
      for (const mention of mentions)
        for (const person of mention.people) {
          const isAlone = mention.people.length === 1;
          if (isAlone && looks) described.add(person);
          const isElsewhere =
            // Somebody else is alone there, or has nobody in front of the phone but the hero.
            (alone.size > 0 && !alone.has(person) && !is.has('moves')) ||
            (is.has('silent') && [...callers].some((caller) => caller !== person)) ||
            (is.has('leans') && !hasHero) ||
            (isPrelude && is.has('before'));
          const isUnclear = !isAlone || isWord(mention) || isElsewhere;
          note(inAction, person, sight === 'seen' && isUnclear ? 'unsure' : sight);
        }
    for (const sentence of sentencesOf(notes))
      statementsOf(sentence, finder(sentence)).forEach(({ mentions, sight, end }, index) => {
        const looks = sight === 'seen' && LOOKS.test(sentence.slice(end));
        for (const { people } of mentions)
          for (const person of people) {
            if (people.length === 1 && looks) described.add(person);
            const isUnclear =
              people.length > 1 || (!looks && (index > 0 || !speakerCounts || ON_THE_PHONE.test(sentence)));
            note(inNotes, person, sight === 'seen' && isUnclear ? 'unsure' : sight);
          }
      });
    const isEverybody = described.size > 0 && NOBODY_ELSE.test(notes.join(' '));
    const verdicts = new Map<A, Verdict>();
    for (const person of actors) {
      const shown = inAction.get(person) ?? new Set();
      const said = inNotes.get(person) ?? new Set();
      if (shown.size + said.size === 0) continue;
      const isBeside = (sight: Sight) => shown.has(sight) || said.has(sight);
      const verdict = ((): Verdict => {
        if (described.has(person)) return 'in';
        // Whoever speaks out of the phone is hardly in the same picture.
        if (shown.has('seen')) return shown.has('out') || said.has('remote') || isEverybody ? 'maybe' : 'in';
        if (shown.has('likeness')) return 'maybe';
        if (isBeside('out') || isBeside('heard') || isBeside('remote')) return 'absent';
        return said.has('seen') && !isEverybody ? 'in' : 'maybe';
      })();
      verdicts.set(person, verdict);
    }
    return verdicts;
  };

  const model = partsOf(prompt, isHero);
  const verdicts = read(model, true);
  const isNamed = () => [...verdicts.values()].includes('in');
  // A text that says which of its lines are the picture is complete, unless it only says «she».
  const isComplete =
    DESCRIBES.test(prompt) || (model.isLabelled && !ACTS.test([...model.opening, ...model.action].join(' ')));
  if (!isNamed() && !isComplete) {
    for (const [person, verdict] of read(partsOf(description.replace(TITLE, ''), isHero), false))
      if (verdicts.get(person) !== 'absent') verdicts.set(person, verdict);
    // Who «he» is may stand in the title only: «Матвей гасит золото». That is a hint and no statement about the picture.
    if (!isNamed())
      for (const { people, case: which } of finder(TITLE.exec(description)?.[1] ?? ''))
        for (const person of people)
          if (which === 'nominative' && !verdicts.has(person)) verdicts.set(person, 'maybe');
  }

  const who = (verdict: Verdict) => actors.filter((person) => verdicts.get(person) === verdict);
  return { inPicture: who('in'), maybe: who('maybe') };
}
