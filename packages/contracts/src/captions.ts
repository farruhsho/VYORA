/**
 * Subtitles of a film from the words of its script. Pure functions, shared by the server, which keeps the lines and writes
 * the file, and by the screen, which shows and moves them. Nothing here listens to the film: when a line stands is a guess
 * from the shot it belongs to, and a person looks at it once. Design: docs/design/VIDEO_STUDIO_SPEC.md, section 9.12.
 *
 * A line knows only when it starts. It ends with its shot, before the next line, or after 7 seconds, whatever comes first.
 * So moving a line there and back changes nothing, and no two lines are ever on the picture together.
 */

export const CAPTION = {
  /** Longest row. A phone held upright shows no more in letters that people can read. */
  maxRowChars: 38,
  /** From here on two short rows are easier to read than one long one. */
  oneRowChars: 32,
  minMs: 1000,
  maxMs: 7000,
  /** Between two lines, and between a line and the cut. Without it the eye takes two lines for one. */
  gapMs: 80,
  /** One press of «Раньше» or «Позже». */
  stepMs: 500,
  maxTextChars: 300,
  maxLines: 600,
} as const;

/** One shot of the film: when it is on the picture and what is said in it, in the order of the script. */
export interface CaptionShot {
  shotId: string;
  startMs: number;
  endMs: number;
  speeches: readonly string[];
}
export interface CaptionLine {
  shotId: string;
  /** The words of the script. They never change, so a corrected line is found again in a new film. */
  said: string;
  /** What viewers read. */
  text: string;
  /** From the start of its shot. */
  atMs: number;
  isRemoved: boolean;
}
/** A line on the picture. */
export interface CaptionCue {
  /** Its place in the list of lines. */
  index: number;
  startMs: number;
  endMs: number;
  rows: string[];
}
/** TOO_FAST: nobody can read it in its time. TOO_LONG: it needs more than two rows. */
export type CaptionMark = 'TOO_FAST' | 'TOO_LONG';

type Window = Pick<CaptionShot, 'shotId' | 'startMs' | 'endMs'>;

// ---- the words of a script ------------------------------------------------------------------------------

/** «(тихо)», «[шёпотом]» */
const BRACKETS = String.raw`(?:\([^()]*\)|\[[^[\]]*\])`;
/** The colon behind a name, and not the one of a time: «в 9:30». */
const COLON = String.raw`\s*(?!(?<=\d):\d\d(?!\d)):`;
/** The point of «Dr. Smith» and «А. Петров» ends no sentence. */
const SHORT = String.raw`(?<!\p{L})(?:\p{Lu}|Dr|Mr|Mrs|Ms|St|Prof|Проф)`;
const NAME = String.raw`\p{Lu}(?:[\p{L}\d '’№#/&→-]|(?<=${SHORT})\.){0,59}?`;
/** What stands behind a name: «(тихо) (плачет)», «, шёпотом, себе; первая фраза ровно». */
const ASIDE = String.raw`(?=[([,;])(?:${BRACKETS}|[^:.!?…«»"“”„()[\]])*`;
/** «диспетчер (за кадром)», «шёпотом, себе»: spoken words start with a capital letter. */
const SMALL = String.raw`(?=\p{Ll})(?:${BRACKETS}|[^:.!?…«»"“”„()[\]]){1,80}`;
const NUMBER = String.raw`(?:\d{1,2}[.)]\s*)?`;
const SPEAKER = new RegExp(`^${NUMBER}(?:${NAME}(?:${ASIDE})?|${SMALL})${COLON}\\s*(.*)$`, 'su');

const QUOTES: Readonly<Record<string, string>> = { '«': '»', '“': '”', '„': '“”', '"': '"' };
const STARTS_WITH_NAME = new RegExp(String.raw`^[\s.,;!?…]*${NUMBER}\p{Lu}`, 'u');
/** «Инга: «…»», or a quote that starts the field. */
const OPENS_SPEECH = new RegExp(`(?:^|:)\\s*(?:${BRACKETS}\\s*)*[—–-]?\\s*$`, 'u');

const NO_WORDS =
  /^(?:(?:без|нет)\s+(?:слов|реплик\p{L}*|речи|диалог\p{L}*|текста)(?![\p{L}]).*|(?:слов|реплик|диалога)\s+нет|(?:no\s+(?:words|lines?|dialogue|speech)|(?:nobody|no\s+one)\s+(?:speaks|talks))(?![\p{L}]).*|нет|молч(?:а|ит|ат|ание)|тишина|silent|silence|none|[-—–])?[.\s]*$/isu;
/** «Инга молчит, смотрит на воду.», «Никто не говорит.»: the author says that there are no words. */
const NOBODY_SPEAKS = new RegExp(
  [
    String.raw`^(?!(?:Он[аио]?|Кто|Что|Я|Ты|Мы|Вы)(?!\p{L}))\p{Lu}[\p{L}-]*(?:(?:,|\s+и)?\s+\p{Lu}[\p{L}-]*)*\s+(?:молч(?:ит|ат)(?!\p{L})|(?:is|are|stays?)\s+silent(?!\p{L})|says?\s+nothing(?!\p{L}))[^«»"“”„:!?]*$`,
    String.raw`^(?:[Оо]н[аи]?|[Оо]ба|[Оо]бе)\s+молч(?:ит|ат)[.…\s]*$`,
    String.raw`^\p{L}+\s+(?:ничего\s+)?не\s+говор(?:ит|ят)(?:\s+ни\s+слова)?\s*(?:[.,;(—–-][^«»"“”„:!?]*)?$`,
  ].join('|'),
  'u',
);
/** The same behind a name: «Инга: молчит». In small letters, for «Инга: Нет» are her words. */
const SAYS_NOTHING =
  /^(?:молч(?:ит|ат|а)(?!\p{L})|без\s+(?:слов|реплик\p{L}*|речи)\s*(?:[.,;(—–-]|$))[^«»"“”„!?]*$/u;

/** Never a person, whatever stands behind the colon: words on the picture, and what a speaker says to do. */
const NO_PERSON =
  /^(?:на|под|над|во?(?!\s+(?:трубк|телефон|динамик|наушник|рац|эфир))|надпис[ьи]|вывеск[аи]|табличк[аи]|плакат|экран|текст|подпись|сообщени[ея]|смс|sms|чат|записка|письмо|заголовок|титр\p{L}*|субтитр\p{L}*|перевод|пауза|помни|запомни|знай|скажи|слушай|послушай|смотри|en|ru|sign|screen|text|remember)(?!\p{L})/iu;
/** Notes of the author. With a quote behind it such a word may be a person: «Герой: «Стой!»». */
const NOTE =
  /^(?:примечани[ея]|заметк[аи]|комментари[йи]|важно|внимание|нельзя|тон|голос$|интонаци[яи]|манера|эмоци[яи]|настроение|атмосфера|длительность|длина|время|хронометраж|персонажи?|геро[йи]|акт[её]ры?|модель|стиль|переход|склейка|крупность|кадр|фон|цвет|палитра|движение|ритм|темп|тишина|итог|вывод|смысл|задача|подтекст|правило|условие|адрес|пароль|номер|код|вопрос|ответ|notes?|tone|mood|emotion|duration|style|transition|important|question|answer)(?!\p{L})/iu;
const isPerson = (name: string, isQuoted: boolean): boolean =>
  !NO_PERSON.test(name) && (isQuoted || !NOTE.test(name));

/** «Глеб», «ГОЛОС 2», «Инга и Глеб», «Голос за кадром» */
const SHORT_NAME = String.raw`\p{Lu}[\p{L}’'-]*(?:\s+(?:\p{Lu}[\p{L}’'-]*|и|№?\s*\d{1,2})){0,3}(?:,?\s+(?:за\s+кадром|ш[её]потом|тихо|громко|(?:из|по)\s+\p{Ll}+))?`;
/** The next speaker in `masked` words: «Ты где? Глеб: Тут.» */
const NEXT_TURN = new RegExp(
  String.raw`(?:(?<=[.!?…_])(?<!${SHORT}\.)\s*[/|;]?|[/|;])\s+(?=${NUMBER}(${SHORT_NAME})[\s_]*${COLON}\s*(\S))`,
  'gu',
);
/** A line of its own: «Глеб, тихо: да», «Диспетчер (за кадром): «Лифт пуст»». */
const PLAIN_REPLY = new RegExp(
  String.raw`^${NUMBER}(${SHORT_NAME})(?:(?=\s*[([,])(?:${BRACKETS}|[^:.!?…\p{Lu}()[\]]){0,60})?${COLON}\s*\S`,
  'u',
);
const QUOTED_REPLY = new RegExp(
  String.raw`^${NUMBER}(\p{L}(?:${BRACKETS}|[^:.!?…«»"“”„()[\]]){0,79})${COLON}\s*(?:${BRACKETS}\s*)*[—–-]?\s*[«"“„]`,
  'u',
);

/**
 * The words of one field «Реплика», without the name of the speaker and without directions. One entry for each speech:
 * «ГЛЕБ (тихо; пауза перед «утонул»): «Ты сказала им, что я утонул?»» gives only the question.
 */
export function speechesOf(field: string): string[] {
  const own = field
    .replace(/\s+(?:·\s+)?EN\s*:.*$/su, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const [first = '', ...others] = turnsOf(own);
  // «Инга шепчет. Глеб: «Тише.»»: beside words in quotes a sentence without them is a direction.
  const isDirection = others.some(hasQuote) && !hasQuote(first) && !SPEAKER.test(first);
  return [...(isDirection ? [] : speechesOfTurn(first)), ...others.flatMap(speechesOfTurn)];
}

function speechesOfTurn(own: string): string[] {
  const words = SPEAKER.exec(own)?.[1];
  // «Он сказал: «не приезжай»» is a whole sentence with a quote in it. A direction starts with a small letter.
  const isSentence = words !== undefined && /^[—–-]?\s*[\p{Lu}\d…]/u.test(words);
  const quoted = isSentence ? [] : quotedSpeeches(own);
  if (quoted.length > 0) return quoted.map(spokenOnly).filter(Boolean);
  const isSilent =
    words === undefined ? NO_WORDS.test(own) || NOBODY_SPEAKS.test(own) : SAYS_NOTHING.test(words);
  return isSilent ? [] : [spokenOnly(words ?? own)].filter(Boolean);
}

/** The text cut in front of every speaker who follows another one. */
function turnsOf(text: string): string[] {
  const turns: string[] = [];
  let from = 0;
  // «Помни: он опасен» is one sentence, unless this author writes every line in small letters: «Инга: ты где? Глеб: тут.»
  const isSmall = /^\p{Ll}/u.test(SPEAKER.exec(text)?.[1] ?? '');
  for (const { 0: gap, 1: name, 2: next, index } of masked(text).matchAll(NEXT_TURN)) {
    if (!isPerson(name!, next === '_') || (!isSmall && /\p{Ll}/u.test(next!))) continue;
    turns.push(text.slice(from, index));
    from = index + gap.length;
  }
  return [...turns, text.slice(from)];
}

/** As long as before, with everything in quotes and brackets covered, so a search finds nothing there. */
function masked(text: string): string {
  const covered = text.replace(/«[^«»]*»|“[^“”]*”|„[^“”„]*[“”]|"[^"]*"|\([^()]*\)|\[[^[\]]*\]/gu, (part) =>
    '_'.repeat(part.length),
  );
  return covered === text ? text : masked(covered);
}
const hasQuote = (text: string): boolean => /[«"“„]/u.test(text);

/**
 * A line below «Реплика:» that goes on with the talk: «— Это я.», «Глеб (за кадром): «Это я.»». Anything else there is
 * action.
 */
export function isReply(line: string): boolean {
  if (/^[—–-]\s*[^\s—–-]/u.test(line)) return true;
  const quoted = QUOTED_REPLY.exec(line)?.[1];
  const name = quoted ?? PLAIN_REPLY.exec(line)?.[1];
  return name !== undefined && isPerson(name, quoted !== undefined);
}

/** What stands in quotes behind a colon, or alone. Quotes inside a direction name a word and are nobody's speech. */
function quotedSpeeches(text: string): string[] {
  const speeches: string[] = [];
  let behind = 0;
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    if (char === '(' || char === '[') depth += 1;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    const closing = depth === 0 ? QUOTES[char] : undefined;
    if (closing === undefined) continue;
    const end = endOfQuote(text, at, closing);
    const words = text.slice(at + 1, end);
    const lead = text.slice(behind, at);
    if (OPENS_SPEECH.test(lead) && (behind === 0 || lead.includes(':'))) speeches.push(words);
    else if (speeches.length > 0 && goesOn(lead, text.slice(end + 1)))
      speeches.push(`${speeches.pop()!} ${words}`);
    else {
      // Its letters belong to the direction, and so does what follows.
      at = end;
      continue;
    }
    at = end;
    behind = end + 1;
  }
  return speeches;
}

/**
 * Two quotes of one speaker: «Это его время.» Пауза. «А его нет.» Not «Уходи.» / “Leave.”, which is a translation, and not a
 * word that the direction of the next speaker names: «Кто там?» Глеб, нажим на «я»: «Это я.»
 */
function goesOn(lead: string, after: string): boolean {
  if (lead.includes(':') || /^[\s.,;]*[/|=]/u.test(lead)) return false;
  const direction = /^([^:]*):/u.exec(masked(after))?.[1];
  if (direction === undefined || /(?:^|[.!?…)\]—–-])\s*$/u.test(lead)) return true;
  return STARTS_WITH_NAME.test(direction);
}

/** The end of the text when a quote is never closed. */
function endOfQuote(text: string, from: number, closing: string): number {
  const opening = text[from]!;
  let open = 1;
  for (let at = from + 1; at < text.length; at += 1) {
    if (closing.includes(text[at]!)) open -= 1;
    else if (text[at] === opening) open += 1;
    if (open === 0) return at;
  }
  return text.length;
}

/** Without «(шёпотом)» and «[смеётся]», and without marks around the words. Empty when nothing can be said aloud. */
function spokenOnly(words: string): string {
  const clean = captionText(words.replace(/\([^()]*\)|\[[^[\]]*\]/gu, ' '))
    .replace(/\s+(?=[,.!?…;:])/gu, '')
    .replace(/^[\s,;:.—–-]+(?=[\p{L}\d«"“„])/u, '');
  const whole = /^[«"“„]([^«»"“”„]+)[»"”“]\.?$/u.exec(clean)?.[1] ?? clean;
  return /[\p{L}\d]/u.test(whole) ? whole.trim() : '';
}

/** One line of plain words: the signs of tags and times would break the file or vanish in a player. */
export const captionText = (text: string): string =>
  text
    .replace(/[<>{}\p{Cc}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

// ---- rows and pieces ------------------------------------------------------------------------------------

/** Words that belong to what follows, so a row never ends with them. */
const LEANS_ON_NEXT =
  /(?:^|\s)(?:в|во|на|с|со|к|ко|о|об|у|из|от|до|по|за|под|над|при|про|для|без|через|перед|не|ни|и|а|но|или|что|чтобы|как|когда|если|a|an|the|of|to|in|on|at|for|with|from|by|and|or|but|that|if|my|your|his|her|our|their)$/iu;
/** Words that start a thought, so a row may start with them. */
const STARTS_THOUGHT =
  /^(?:и|а|но|или|что|чтобы|как|когда|если|потому|где|кто|который|которая|которое|которые|and|or|but|that|if|because|when|where|who|which)(?![\p{L}])/iu;

/** How bad it is to break here, in letters: 0 is behind the end of a sentence. */
function costOf(before: string, after: string): number {
  if (/[.!?…]["»”]?$/u.test(before)) return 0;
  // A Russian row never starts with a dash.
  if (/^[—–-]/u.test(after)) return 40;
  if (/[,;:—–]["»”]?$/u.test(before)) return 4;
  if (LEANS_ON_NEXT.test(before)) return 24;
  return STARTS_THOUGHT.test(after) ? 8 : 14;
}

/**
 * The best place to break near `target`, as [before, after]. `fits` refuses a place. `weight`: how much a good place counts
 * beside a near one. Null: there is none.
 */
function breakNear(
  text: string,
  target: number,
  fits: (before: string, after: string) => boolean,
  weight = 1,
): [string, string] | null {
  let best: { cost: number; parts: [string, string] } | null = null;
  for (const { index } of text.matchAll(/ /gu)) {
    const parts: [string, string] = [text.slice(0, index), text.slice(index + 1)];
    if (!fits(...parts)) continue;
    const cost = weight * costOf(...parts) + Math.abs(index - target);
    if (!best || cost < best.cost) best = { cost, parts };
  }
  return best?.parts ?? null;
}

const fitsRow = (text: string) => text.length <= CAPTION.maxRowChars;

/** One row, or two of about the same length. More than two when a person wrote more than two can hold. */
export function rowsOf(text: string): string[] {
  const line = captionText(text);
  if (line.length <= CAPTION.oneRowChars) return line === '' ? [] : [line];
  const two = breakNear(line, line.length / 2, (before, after) => fitsRow(before) && fitsRow(after));
  if (two) return two;
  if (fitsRow(line)) return [line];
  const first = breakNear(line, CAPTION.maxRowChars, fitsRow);
  // A word that is longer than a row stays whole.
  const [row, rest] = first ?? /^(\S+)\s(.*)$/u.exec(line)?.slice(1) ?? [line, ''];
  return [row!, ...rowsOf(rest!)];
}

/** A long speech as several lines, each with at most two rows, cut where a sentence or a thought ends. */
export function piecesOf(speech: string): string[] {
  const words = captionText(speech);
  if (rowsOf(words).length <= 2) return words === '' ? [] : [words];
  const count = Math.ceil(words.length / (CAPTION.maxRowChars * 2 - 6));
  const target = words.length / Math.max(2, count);
  const cut = breakNear(words, target, (before) => rowsOf(before).length <= 2, 3);
  return cut ? [cut[0], ...piecesOf(cut[1])] : [words];
}

// ---- the place in time ----------------------------------------------------------------------------------

const lengthOf = ({ startMs, endMs }: Window) => endMs - startMs;
/** A line keeps this distance to the cuts, as long as a second of the shot is left for it. */
const edgeOf = (shot: Window) =>
  Math.floor(Math.min(CAPTION.gapMs, Math.max(0, (lengthOf(shot) - CAPTION.minMs) / 2)));
const wordCount = (text: string) => Math.max(1, text.split(' ').length);

/** Lines that viewers see. An empty one is as good as a removed one. */
const isShown = ({ text, isRemoved }: CaptionLine) => !isRemoved && captionText(text) !== '';
/** Lines that hold their place. An empty one does, because new words may be typed into it. */
const hasPlace = ({ isRemoved }: CaptionLine) => !isRemoved;

/** The lines of a script in the shots of its film: a line covers its shot, several share it by the number of their words. */
export function linesOf(shots: readonly CaptionShot[]): CaptionLine[] {
  return shots.flatMap((shot) => {
    const pieces = shot.speeches.flatMap(piecesOf);
    const places = placesIn(shot, pieces.map(wordCount));
    return pieces.map((said, index) => ({
      shotId: shot.shotId,
      said,
      text: said,
      atMs: places[index]!,
      isRemoved: false,
    }));
  });
}

function placesIn(shot: Window, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const edge = edgeOf(shot);
  const window = lengthOf(shot) - 2 * edge;
  const gap = Math.min(CAPTION.gapMs, window / (weights.length * 5));
  const gaps = gap * (weights.length - 1);
  const spans = shares(window - gaps, weights).map((span) => Math.min(span, CAPTION.maxMs));
  // In a long shot nobody knows when the words come, so they stand in its middle.
  let at = edge + (window - gaps - sum(spans)) / 2;
  return spans.map((span) => {
    const place = Math.round(at);
    at += span + gap;
    return place;
  });
}

/** By weight, and at least a second for everybody while there is enough for that. */
function shares(total: number, weights: readonly number[]): number[] {
  const { minMs } = CAPTION;
  if (total <= weights.length * minMs) return weights.map(() => total / weights.length);
  const small = new Set<number>();
  for (;;) {
    const left = total - small.size * minMs;
    const weight = sum(weights.filter((_, index) => !small.has(index)));
    const spans = weights.map((own, index) => (small.has(index) ? minMs : (left * own) / weight));
    const tooSmall = spans.flatMap((span, index) => (span < minMs ? [index] : []));
    if (tooSmall.length === 0) return spans;
    for (const index of tooSmall) small.add(index);
  }
}
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** What stands on the picture, in the order of the film. */
export function cuesOf(shots: readonly Window[], lines: readonly CaptionLine[]): CaptionCue[] {
  return shots.flatMap((shot) => {
    const own = lines.flatMap((line, index) =>
      line.shotId === shot.shotId && isShown(line) ? [{ line, index }] : [],
    );
    const lastMs = lengthOf(shot) - edgeOf(shot);
    return own.map(({ line, index }, place): CaptionCue => {
      const next = own[place + 1]?.line.atMs;
      const endMs =
        next === undefined ? lastMs : next - Math.min(CAPTION.gapMs, Math.floor((next - line.atMs) / 5));
      return {
        index,
        startMs: shot.startMs + line.atMs,
        endMs: shot.startMs + Math.min(endMs, line.atMs + CAPTION.maxMs),
        rows: rowsOf(line.text),
      };
    });
  });
}

export function markOf({ rows, startMs, endMs }: CaptionCue, maxReadingCps: number): CaptionMark | null {
  if (rows.length > 2) return 'TOO_LONG';
  // The same letters as the check of the finished track counts.
  const letters = [...rows.join(' ')].length;
  const lengthMs = endMs - startMs;
  // Places are whole milliseconds, so a full second may lack one.
  const isShort = lengthMs < CAPTION.minMs - 2;
  return isShort || (letters * 1000) / lengthMs > maxReadingCps ? 'TOO_FAST' : null;
}

// ---- what a person changes ------------------------------------------------------------------------------

/** Where a line may start. It stays in its shot and in its order, and it and its neighbour keep a second. */
function roomOf(
  shots: readonly Window[],
  lines: readonly CaptionLine[],
  index: number,
): { from: number; to: number } | null {
  const line = lines[index]!;
  const shot = shots.find(({ shotId }) => shotId === line.shotId);
  if (!shot) return null;
  const others = (part: readonly CaptionLine[]) =>
    part.filter((other) => other.shotId === line.shotId && hasPlace(other));
  const before = others(lines.slice(0, index)).at(-1);
  const after = others(lines.slice(index + 1))[0];
  const needed = CAPTION.minMs + CAPTION.gapMs;
  const edge = edgeOf(shot);
  const from = before ? before.atMs + needed : edge;
  const to = Math.min(
    lengthOf(shot) - edge - CAPTION.minMs,
    after ? after.atMs - needed : Number.POSITIVE_INFINITY,
  );
  return from <= to ? { from, to } : null;
}

const withLine = (lines: readonly CaptionLine[], index: number, change: Partial<CaptionLine>) =>
  lines.map((line, at) => (at === index ? { ...line, ...change } : line));

/** The lines with one of them a little earlier or later. Null when it has no room there. */
export function movedLine(
  shots: readonly Window[],
  lines: readonly CaptionLine[],
  index: number,
  direction: -1 | 1,
): CaptionLine[] | null {
  const room = roomOf(shots, lines, index);
  const { atMs } = lines[index]!;
  if (!room) return null;
  const wanted = Math.min(room.to, Math.max(room.from, atMs + direction * CAPTION.stepMs));
  return (wanted - atMs) * direction > 0 ? withLine(lines, index, { atMs: wanted }) : null;
}

/** A removed line comes back. When its neighbours stand in its place now, the lines of the shot share it anew. */
export function returnedLine(
  shots: readonly Window[],
  lines: readonly CaptionLine[],
  index: number,
): CaptionLine[] {
  const { shotId, atMs, text, said } = lines[index]!;
  const back = withLine(lines, index, { isRemoved: false, text: captionText(text) || said });
  const room = roomOf(shots, back, index);
  if (room) return withLine(back, index, { atMs: Math.min(room.to, Math.max(room.from, atMs)) });
  const shot = shots.find((own) => own.shotId === shotId);
  if (!shot) return back;
  const own = back.flatMap((line, at) => (line.shotId === shotId && hasPlace(line) ? [at] : []));
  const places = placesIn(
    shot,
    own.map((at) => wordCount(captionText(back[at]!.text))),
  );
  return back.map((line, at) => (own.includes(at) ? { ...line, atMs: places[own.indexOf(at)]! } : line));
}

/** False for lines that nobody could have made on the screen: outside of their shot, or in another order. */
export function areInPlace(shots: readonly Window[], lines: readonly CaptionLine[]): boolean {
  return shots.every((shot) => {
    const own = lines.filter((line) => line.shotId === shot.shotId && isShown(line));
    const lastMs = lengthOf(shot) - edgeOf(shot);
    return own.every(({ atMs }, place) => {
      const next = own[place + 1]?.atMs ?? lastMs;
      return atMs >= 0 && atMs < next && next <= lastMs;
    });
  });
}

/**
 * The lines of a new film with what a person corrected in the lines of the film before. Corrected words stay wherever the
 * line of the script is the same. Its place in time and a removal are about one take, so they stay only with that take.
 */
export function withCorrections(
  fresh: readonly CaptionLine[],
  old: readonly CaptionLine[],
  isSameTake: (shotId: string) => boolean,
): CaptionLine[] {
  const left = new Set(old);
  const find = (line: CaptionLine, isOwnShot: boolean): CaptionLine | undefined => {
    for (const other of left) {
      if (other.said !== line.said || (isOwnShot && other.shotId !== line.shotId)) continue;
      left.delete(other);
      return other;
    }
    return undefined;
  };
  const inShot = fresh.map((line) => find(line, true));
  const found = fresh.map((line, index) => inShot[index] ?? find(line, false));
  const keepsPlace = (shotId: string) =>
    isSameTake(shotId) &&
    fresh.every((line, index) => line.shotId !== shotId || inShot[index] !== undefined) &&
    ![...left].some((line) => line.shotId === shotId);
  return fresh.map((line, index) => {
    const before = found[index];
    if (!before) return line;
    if (!keepsPlace(line.shotId)) return { ...line, text: before.text };
    return { ...line, text: before.text, atMs: before.atMs, isRemoved: before.isRemoved };
  });
}

// ---- the file -------------------------------------------------------------------------------------------

/** SubRip, UTF-8: the one format that video editors, players on a computer and YouTube all open. */
export const srtOf = (cues: readonly CaptionCue[]): string =>
  cues
    .map(({ startMs, endMs, rows }, index) =>
      [index + 1, `${srtTime(startMs)} --> ${srtTime(endMs)}`, ...rows, ''].join('\r\n'),
    )
    .join('\r\n');

function srtTime(ms: number): string {
  const part = (value: number, digits = 2) => String(Math.floor(value)).padStart(digits, '0');
  return `${part(ms / 3_600_000)}:${part((ms / 60_000) % 60)}:${part((ms / 1000) % 60)},${part(ms % 1000, 3)}`;
}
