/**
 * One free prompt, divided into the shots of one clip with cuts. Fixed rules, no AI: the same text gives the same answer.
 *
 *     divide(text)            the shots, or why there are none
 *     composeClip(plan, …)    the text the video model gets
 *
 * The rules are made to doubt. A wrong plan that calls itself sure costs a paid clip, a doubtful one costs nothing: then the
 * model gets the whole text as he wrote it. So a plan is `sure` only when every word has its place (`lost`), every verb is in
 * a shot and the side of the camera follows from his words. Design and the seven laws: docs/design/ONE_PROMPT.md, section 2.
 *
 * How it works: the text becomes words with their place in the original, so that every shot knows his own sentence (`src`);
 * brands and the like are exchanged on the way; verbs decide what is an event, everything else is the setup.
 */
import { mentionsMinor } from './minors';
import { ONE_PROMPT } from './one-prompt-limits';
import { type Brand, BRANDS, EN, EN_PAST, NAMES, NEGATIVE, RU, SOUNDS } from './one-prompt-words';
import type { VerbClass, WordLists, WordTag } from './one-prompt-words';
import { isPromptByRule } from './script-text';

export { ONE_PROMPT };

export type ShotSize = 'wide' | 'medium' | 'close' | 'detail';
export type CameraMove = 'push' | 'pull' | 'pan' | 'tilt' | 'follow' | 'orbit' | 'still';
export type Container = 'car' | 'train' | 'bus' | 'plane' | 'ship' | 'house' | 'building';
/** Where the camera stands. `*.outside` and `open.*` are outside, everything else is inside. */
export type CameraPlace =
  | 'car.outside'
  | 'car.front_passenger'
  | 'car.driver'
  | 'car.seat'
  | 'ride.outside'
  | 'ride.inside'
  | 'building.outside'
  | 'house.outside'
  | 'room.wide'
  | 'room.eye'
  | 'room.two'
  | 'room.face'
  | 'room.table'
  | 'open.wide'
  | 'open.eye'
  | 'open.follow'
  | 'open.face'
  | 'open.detail';
export type ClipNote =
  'too-long' | 'who-speaks' | 'unsure' | 'past' | 'real-name' | 'brand' | 'screen-text' | 'glass' | 'age';

export interface ClipShot {
  /** 's1', 's2'…; 'studio' for the shot the studio added. */
  id: string;
  /** His words the shot comes from; '' for 'studio'. */
  src: string;
  seconds: number;
  size: ShotSize;
  at: CameraPlace;
  move: CameraMove | null;
  /** His own words about the camera, where a movement alone would not say enough. */
  cameraWords: string | null;
  action: string;
  person: string | null;
  line: { speaker: string | null; offScreen: boolean; words: string; manner: string | null } | null;
  sounds: string[];
  join: 'start' | 'cut' | 'sound' | 'movement' | 'look';
  edited: boolean;
  /** What is seen or said on the card is his now, not only its seconds or its side: the whole text says it like that too. */
  retold?: boolean | undefined;
}

export interface ClipPlan {
  v: 1;
  madeBy: 'rules' | 'model';
  language: 'en' | 'ru';
  sure: boolean;
  notes: ClipNote[];
  shots: ClipShot[];
  /** Length of the card «Весь ваш текст». It goes with the cards until he sets it himself. */
  wholeSeconds: number;
  ownLength?: boolean | undefined;
  shared: {
    style: string[];
    place: string[];
    light: string[];
    people: { name: string; look: string }[];
    placeKnown: boolean;
    crowd: boolean;
    music: boolean;
  };
  container: Container | null;
  /** The place is known and its outside is not: «Показать снаружи». */
  offerOutside: boolean;
  /** Out of his negative prompt: positive words, and short lines. */
  keep: string[];
  never: string[];
  /** His text after the replacements, without the negative tail. */
  story: string;
  changed: { from: string; to: string; why: ClipNote }[];
  /** His words that are in no shot, no setup and no list. */
  lost: string[];
  /** `src` of the shots he took out; '' is the studio's. */
  removed: string[];
  /** Whom an actor plays, where he said it himself. Null: nobody of the text. */
  cast: { actor: string; name: string | null }[];
}

export type Division = { kind: 'film'; plan: ClipPlan } | { kind: 'one' | 'script' | 'long-text' | 'empty' };

type Lang = 'en' | 'ru';
type Side = 'inside' | 'outside';

/** Every composed text begins like this, so that it is never divided a second time. */
const HEADER = 'A live-action film scene';

const uniq = <T>(list: readonly T[]): T[] => [...new Set(list)];
const cap = (text: string): string =>
  text.replace(/^([^\p{L}\p{N}]*)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase());
/** ANNA is Anna; TJ stays. */
const inSmall = (name: string): string =>
  /^\p{Lu}{3,}$/u.test(name) ? name[0]! + name.slice(1).toLowerCase() : name;
const tidy = (text: string): string =>
  text
    .replace(/\s+/gu, ' ')
    .replace(/\s+([,.;!?…])/gu, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/gu, '$1')
    .replace(/[,;:]\s*\.(?=\s|$)/gu, '.')
    .replace(/^[\s,.;:!?…—–-]+|[\s,;:—–-]+$/gu, '')
    .trim();
const setOf = (...lines: string[]): ReadonlySet<string> => new Set(lines.join(' ').split(/\s+/u));
/** Whole words only: `\b` does not know Cyrillic letters. */
const whole = (alternatives: string, flags = 'iu'): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, flags);

// ---- the word lists, ready to be asked --------------------------------------------------------------------

interface VerbForm {
  base: string;
  form: 's' | 'base' | 'ing' | 'past';
  classes: readonly VerbClass[];
}
interface Lexicon {
  exact: Map<string, WordTag[]>;
  stems: Map<string, WordTag[]>;
  phrases: { words: string[]; tag: WordTag }[];
  /** English: every form. Russian: stems. */
  verbs: Map<string, VerbForm>;
  asked: Map<string, ReadonlySet<WordTag>>;
}

const plain = (word: string): string => word.toLowerCase().replace(/ё/gu, 'е').replace(/’/gu, "'");

const IRREGULAR_ING: Readonly<Record<string, string>> = {
  lie: 'lying',
  die: 'dying',
  tie: 'tying',
  be: 'being',
};
/** sit, run, stop: one vowel and one consonant at the end are doubled. */
const doubles = (verb: string) =>
  /^(?:[^aeiou]*[aeiou][^aeiouwxy]|.*(?:begin|admit|forget|quit|unzip|unplug|snuggl))$/u.test(verb) &&
  verb.length > 2;
const ingOf = (verb: string): string =>
  IRREGULAR_ING[verb] ??
  (doubles(verb)
    ? `${verb}${verb.at(-1)}ing`
    : /[^eoy]e$/u.test(verb)
      ? `${verb.slice(0, -1)}ing`
      : `${verb}ing`);
const thirdOf = (verb: string): string =>
  verb === 'be'
    ? 'is'
    : verb === 'have'
      ? 'has'
      : /(?:s|sh|ch|x|z|o)$/u.test(verb)
        ? `${verb}es`
        : /[^aeiou]y$/u.test(verb)
          ? `${verb.slice(0, -1)}ies`
          : `${verb}s`;
const pastOf = (verb: string): string =>
  verb.endsWith('e')
    ? `${verb}d`
    : /[^aeiou]y$/u.test(verb)
      ? `${verb.slice(0, -1)}ied`
      : doubles(verb)
        ? `${verb}${verb.at(-1)}ed`
        : `${verb}ed`;

function lexiconOf(lists: WordLists, lang: Lang): Lexicon {
  const lexicon: Lexicon = {
    exact: new Map(),
    stems: new Map(),
    phrases: [],
    verbs: new Map(),
    asked: new Map(),
  };
  const add = (map: Map<string, WordTag[]>, word: string, tag: WordTag) =>
    map.set(word, [...(map.get(word) ?? []), tag]);
  for (const [tag, list] of Object.entries(lists.tags) as [WordTag, string][])
    for (const entry of list.split(' ')) {
      const word = plain(entry);
      if (word.includes('_')) lexicon.phrases.push({ words: word.split('_'), tag });
      else if (word.endsWith('*')) add(lexicon.stems, word.slice(0, -1), tag);
      else add(lexicon.exact, word, tag);
    }
  const classes = new Map<string, VerbClass[]>();
  for (const [cls, list] of Object.entries(lists.verbs) as [VerbClass, string][])
    for (const verb of list.split(' ')) classes.set(verb, [...(classes.get(verb) ?? []), cls]);
  for (const [base, own] of classes) {
    if (lang === 'ru') {
      lexicon.verbs.set(plain(base), { base, form: 'base', classes: own });
      continue;
    }
    const forms: [VerbForm['form'], string][] = [
      ['past', pastOf(base)],
      ['ing', ingOf(base)],
      ['base', base],
      ['s', thirdOf(base)],
    ];
    for (const [form, word] of forms)
      if (form === 's' || !lexicon.verbs.has(word)) lexicon.verbs.set(word, { base, form, classes: own });
  }
  if (lang === 'en')
    for (const pair of EN_PAST.split(' ')) {
      const [past = '', base = ''] = pair.split(':');
      const own = classes.get(base) ?? ['OTHER'];
      if (past === base) continue;
      lexicon.verbs.set(past, { base, form: 'past', classes: own });
    }
  return lexicon;
}
const LEXICON: Record<Lang, Lexicon> = { en: lexiconOf(EN, 'en'), ru: lexiconOf(RU, 'ru') };

/** Words that say by their form what they are: «9:16», «35mm», "27-year-old", "2am". */
const SHAPES: readonly [RegExp, WordTag][] = [
  [/^\d{1,3}-?(?:year|yo|летн)/u, 'look'],
  [/^\d{2,3}-?(?:mm|мм)$/u, 'style'],
  [/^\d{1,2}(?::\d{2})?(?:am|pm)$/u, 'time'],
  [/^\d{1,2}[:xх]\d{1,2}$/u, 'format'],
  [/^\d{1,2}(?:s|sec|с|сек)$/u, 'format'],
  [/^(?:\d{3,4}p|\d{1,2}[kк]|\d{2,3}fps)$/u, 'quality'],
  [/-(?:haired|eyed|skinned|dressed)$/u, 'look'],
];

function tagsOf(word: string, lang: Lang): ReadonlySet<WordTag> {
  const lexicon = LEXICON[lang];
  const known = lexicon.asked.get(word);
  if (known) return known;
  const tags = new Set<WordTag>(lexicon.exact.get(word));
  for (let n = 2; n <= word.length; n += 1)
    for (const tag of lexicon.stems.get(word.slice(0, n)) ?? []) tags.add(tag);
  for (const [shape, tag] of SHAPES) if (shape.test(word)) tags.add(tag);
  if (lang === 'en' && tags.size === 0) {
    // "watchmaker's", "envelopes", "rain-soaked": the word behind the ending
    const inner = /'s$/u.test(word)
      ? word.slice(0, -2)
      : word.includes('-')
        ? word.slice(word.lastIndexOf('-') + 1)
        : /[^s]es$/u.test(word) && lexicon.exact.has(word.slice(0, -2))
          ? word.slice(0, -2)
          : /[^su']s$/u.test(word)
            ? word.slice(0, -1)
            : '';
    if (inner.length > 2) for (const tag of tagsOf(inner, lang)) if (tag !== 'adverb') tags.add(tag);
  }
  // The words of strangers must not fill the memory of the server.
  if (lexicon.asked.size > 5_000) lexicon.asked.clear();
  lexicon.asked.set(word, tags);
  return tags;
}

/** The verb of a Russian word: the longest stem that fits, with everything the shorter ones can mean. */
function russianStem(word: string): VerbForm | null {
  const hits: VerbForm[] = [];
  for (let n = Math.min(word.length, 14); n >= 3 || (n === 2 && hits.length === 0); n -= 1) {
    const hit = LEXICON.ru.verbs.get(word.slice(0, n));
    if (hit) hits.push(hit);
  }
  return hits[0] ? { ...hits[0], classes: uniq(hits.flatMap(({ classes }) => classes)) } : null;
}

// ---- language, and Russian in Latin letters ----------------------------------------------------------------

/** Longest group first. */
const LATIN: readonly (readonly [string, string])[] = (
  "lsk:льск zhenshin:женщин zhenschin:женщин podezzh:подъезж obezzh:объезж otezzh:отъезж shch:щ tsya:тся t'sya:ться b'e:бъе d'e:дъе z'e:зъе b'ya:бъя yya:ыя ii:ий zh:ж kh:х ch:ч " +
  "sh:ш yu:ю ya:я yo:ё yye:ые uye:уе aye:ае oye:ое eye:ее iye:ие tsia:циа pianin:пианин ts:ц yi:ый yy:ый yj:ый iy:ий ij:ий ey:ей ay:ай oy:ой uy:уй ia:я iu:ю ju:ю ja:я ei:ей oi:ой ':ь a:а b:б " +
  'v:в w:в g:г d:д e:е z:з i:и j:й k:к l:л m:м n:н o:о p:п r:р s:с t:т u:у f:ф h:х c:ц q:к x:кс y:ы'
)
  .split(' ')
  .map((pair) => [pair.slice(0, pair.indexOf(':')), pair.slice(pair.indexOf(':') + 1)] as const);
const SOFT_SIGN: ReadonlyMap<string, string> = new Map(
  (
    'noch:ночь dozhd:дождь den:день dver:дверь krov:кровь lyubov:любовь zhizn:жизнь ochen:очень teper:теперь ' +
    'ogon:огонь ten:тень osen:осень ploshchad:площадь smert:смерть bol:боль opyat:опять pust:пусть vsyo:всё ' +
    'postel:постель mebel:мебель doch:дочь mat:мать rul:руль medlenno:медленно paren:парень voditel:водитель ' +
    'platye:платье sidenye:сиденье schastye:счастье oruzhiye:оружие korabl:корабль avtomobil:автомобиль okhrannik:охранник komnata:комната uchitel:учитель ' +
    'bolshe:больше menshe:меньше dalshe:дальше bolshoy:большой bolshaya:большая tolko:только skolko:сколько stolko:столько silno:сильно bolno:больно ' +
    'spalnya:спальня spalne:спальне bolnitsa:больница bolnitse:больнице palto:пальто pismo:письмо malenkiy:маленький malenkaya:маленькая konechno:конечно ' +
    'pomoch:помочь pyat:пять shest:шесть desyat:десять nochyu:ночью nachalnik:начальник kolco:кольцо koltso:кольцо ekran:экран etazh:этаж pyot:пьёт pyet:пьёт'
  )
    .split(' ')
    .map((pair) => pair.split(':') as [string, string]),
);
const STAYS_LATIN = setOf(
  'cinematic photorealistic realistic neon netflix hbo iphone bmw mercedes audi lexus tesla ferrari porsche rolex',
  'instagram whatsapp telegram tiktok nike gucci prada 4k 8k hd',
);
function toCyrillic(text: string): string {
  return text.replace(/[A-Za-z][A-Za-z']*/gu, (word) => {
    const low = word.toLowerCase();
    if (STAYS_LATIN.has(low)) return word;
    const isCapital = word[0] !== low[0];
    let out = SOFT_SIGN.get(low) ?? '';
    for (let i = 0; !SOFT_SIGN.has(low) && i < low.length;) {
      const next = low[i + 2] ?? '';
      const [from, to] = LATIN.find(
        ([group]) =>
          low.startsWith(group, i) &&
          !(/^[aeou][yi]$|^iy$/u.test(group) && /[aouey]|t$/u.test(next)) &&
          !(/^[aeo]i$/u.test(group) && i + 2 < low.length),
      ) ?? [low[i]!, low[i]!];
      out += to;
      i += from.length;
    }
    out = out.replace(/([еёи])ш$/u, '$1шь');
    return isCapital ? cap(out) : out;
  });
}

const LATIN_RUSSIAN = whole(
  'i|on|ona|oni|na|v|vo|s|so|iz|k|ko|po|ne|eto|chto|kak|ego|ee|ej|noch|noc|den|dozhd|sneg|devushka|muzhchina|zhenshchina|zhenshina|paren|starik|kino|svet|dom|mashina|mashine|plan|krupnyi|krupnyj|krupny|stoit|sidit|idet|idyot|vidit|smotrit|govorit|glaza|dver|okno|ulitsa|gorod|kuhnya|kuhnia|realistichno|vnutri|potom|chernaya|chernyi|krasivaya|vyhodit|vykhodit|zahodit|otkryvaet|telefon|vecher|utro',
  'giu',
);
const ENGLISH = whole('the|a|an|of|and|in|on|is|with|his|her|at|to|from|he|she|looks|by', 'giu');
function languageOf(text: string): 'en' | 'ru' | 'ru-latin' {
  const cyrillic = text.match(/[а-яё]/giu)?.length ?? 0;
  const latin = text.match(/[a-z]/giu)?.length ?? 0;
  if (cyrillic > (cyrillic + latin) * 0.3) return 'ru';
  const russian = text.match(LATIN_RUSSIAN)?.length ?? 0;
  const english = text.match(ENGLISH)?.length ?? 0;
  return (russian >= 3 && russian > english) || isRussianInLatin(text) ? 'ru-latin' : 'en';
}
/** More words that are Russian once they stand in Cyrillic than words that are English. */
function isRussianInLatin(text: string): boolean {
  const words = (text.match(/[a-z]{3,}/giu) ?? []).slice(0, 60).map((word) => word.toLowerCase());
  const isEnglish = (word: string) =>
    tagsOf(word, 'en').size > 0 || LEXICON.en.verbs.has(word) || isFunctionWord(word, 'en');
  const isRussian = (word: string) => {
    const own = toCyrillic(word);
    return tagsOf(own, 'ru').size > 0 || russianStem(own) !== null;
  };
  const english = words.filter(isEnglish).length;
  const russian = words.filter((word) => !isEnglish(word) && isRussian(word)).length;
  return russian >= 4 && russian > english * 2;
}

// ---- the text as it is divided -----------------------------------------------------------------------------

interface Prepared {
  /** His words: no preset markers, no Markdown, Russian in Cyrillic. Every `src` is a part of it. */
  text: string;
  lang: Lang;
  /** The words of the presets, by their marker. */
  presets: { marker: string; text: string }[];
}
/** Copied from a web page: the tags go, a paragraph becomes a line. "a < b" stays. */
const HTML_BLOCK =
  /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|table|section|article|blockquote|hr)(?:\s[^<>]*)?\/?>/giu;
const HTML_REST =
  /<(script|style)(?:\s[^<>]*)?>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/giu;
const HTML_SIGNS: readonly (readonly [RegExp, string])[] = [
  [/&nbsp;/giu, ' '],
  [/&(?:quot|ldquo|rdquo);/giu, '"'],
  [/&(?:#0?39|apos|rsquo|lsquo);/giu, "'"],
  [/&laquo;/giu, '«'],
  [/&raquo;/giu, '»'],
  [/&(?:mdash|ndash);/giu, '—'],
  [/&(?:lt|gt);/giu, ' '],
  [/&amp;/giu, '&'],
];
const withoutHtml = (text: string): string => {
  if (!/<\/?[a-z]|&[a-z#0-9]+;/iu.test(text)) return text;
  const own = text.replace(HTML_REST, (tag) => (tag.search(HTML_BLOCK) === 0 ? '\n' : ' '));
  return HTML_SIGNS.reduce((out, [sign, by]) => out.replace(sign, by), own);
};
/** Signs no database and no provider takes: control characters and halves of an emoji. */
const readable = (text: string): string =>
  text
    .replace(/\r\n?|[\u0085\u2028\u2029]/gu, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, ' ')
    .replace(/\p{Surrogate}/gu, '');

/** The last word of a line that cannot be its end. */
const OPEN_END =
  /(?:^|[^\p{L}])(?:the|an?|of|at|in|on|to|with|from|and|or|his|her|their|в|на|под|с|и|к|у|от|из|за|не|по|о|об|над|перед)$/iu;
const FIELD = /^\p{L}[\p{L} ]{0,30}(?: ?[:—–]| -) /u;

/** A text copied from a mail or a PDF breaks its lines in the middle of a sentence. */
function unwrapped(text: string): string {
  // Lower case at the start of a line tells something only when his sentences begin with capitals.
  const isFlowing =
    /[.!?…] \p{Lu}/u.test(text) && !/[.!?…] \p{Ll}/u.test(text) && /^\P{L}*\p{Lu}/u.test(text);
  return text.split('\n').reduce((out, line, i) => {
    if (i === 0) return line;
    const isOpen = OPEN_END.test(out) || (isFlowing && /[\p{L}\p{N},]$/u.test(out) && /^\p{Ll}/u.test(line));
    return `${out}${isOpen && /^[\p{L}\p{N}]/u.test(line) && !FIELD.test(line) ? ' ' : '\n'}${line}`;
  }, '');
}

function prepare(raw: string): Prepared {
  const presets: Prepared['presets'] = [];
  const own = withoutHtml(readable(raw))
    .normalize('NFC')
    .replace(/⟦([a-z]+)⟧([\s\S]*?)⟦\/\1⟧/gu, (_, marker: string, text: string) => {
      presets.push({ marker, text: tidy(text) });
      return ' ';
    })
    .replace(/⟦\/?[a-z]+⟧/gu, ' ')
    // private characters stand for quotes and changes further down
    .replace(/[\uE000-\uF8FF\u200B-\u200F\uFEFF]/gu, '')
    .replace(/\*\*|__|```/gu, '')
    // a list from a chat: "1️⃣ …", "🎬 …"
    .replace(/(\d)\uFE0F?\u20E3/gu, '$1.')
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
    .replace(/^[^\S\n]*(?:#{1,6}|>|[*•▪●])[^\S\n]+/gmu, '')
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/gu, '\n')
    .trim();
  const language = languageOf(own);
  const flowing = unwrapped(own);
  return {
    text: language === 'ru-latin' ? toCyrillic(flowing) : flowing,
    lang: language === 'en' ? 'en' : 'ru',
    presets,
  };
}

/** One word or one mark. `from` and `to` are its place in the prepared text, also for a word that was exchanged. */
interface Token {
  text: string;
  low: string;
  from: number;
  to: number;
  gap: '' | ' ' | '\n';
  kind: 'word' | 'mark' | 'line';
  tags: ReadonlySet<WordTag>;
  /** Index of the spoken line. */
  line: number;
  /** Where the last word of the spoken line ends, behind the words of the author. */
  until?: number;
}
const TOKEN =
  /(?<gap>\s*)(?:(?<word>\d+(?:[:.,]\d+)+(?:am|pm)?|(?:Mr|Mrs|Ms|Dr|St|a\.m|p\.m)\.|[\p{L}\p{N}]+(?:['’‑-][\p{L}\p{N}]+)*)|(?<mark>\S))/gu;

interface Edit {
  from: number;
  to: number;
  text: string;
  why: ClipNote | null;
  line?: number;
  /** Spoken as the end of the line before it: his whole text keeps the words. */
  isSpoken?: boolean;
  /** Where that end stands. */
  until?: number;
}
const endOf = ({ to, until = to }: Token): number => Math.max(to, until);
function tokensOf(text: string, edits: readonly Edit[], lang: Lang): Token[] {
  const out: Token[] = [];
  const read = (part: string, at: number | null, edit?: Edit) => {
    for (const { groups = {}, index } of part.matchAll(TOKEN)) {
      const own = groups.word ?? groups.mark ?? '';
      const gap = groups.gap ?? '';
      const start = at === null ? edit!.from : at + index + gap.length;
      const isFirst = edit !== undefined && index === 0;
      out.push({
        text: own,
        // «всё» is no person, «все» is
        low: /^всё$/iu.test(own) ? 'всё' : plain(own),
        from: start,
        to: at === null ? edit!.to : start + own.length,
        gap: isFirst ? gapBefore(text, edit.from) : gap.includes('\n') ? '\n' : gap ? ' ' : '',
        kind: groups.word === undefined ? 'mark' : 'word',
        tags: groups.word === undefined || /^всё$/iu.test(own) ? NO_TAGS : tagsOf(plain(own), lang),
        line: -1,
      });
    }
  };
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    read(text.slice(at, edit.from), at);
    if (edit.line !== undefined)
      out.push({
        text: '',
        low: '',
        from: edit.from,
        to: edit.to,
        gap: gapBefore(text, edit.from),
        kind: 'line',
        tags: NO_TAGS,
        line: edit.line,
        ...(edit.until === undefined ? {} : { until: edit.until }),
      });
    else read(edit.text, null, edit);
    at = edit.to;
  }
  read(text.slice(at), at);
  tagPhrases(out, lang);
  retag(out);
  return out;
}
/** Words that take the verb without an ending: "does he know", "makes him run", "so that he can". */
const BEFORE_BASE =
  /^(?:do|does|did|don't|doesn't|didn't|let|lets|make|makes|made|help|helps|see|sees|hear|hears|watch|watches|to|and|or|if|that)$/u;
/**
 * "girl find old phone, she pick up, he say nothing": English as a Russian speaker writes it. The endings come back, so
 * that every event is found, and the plan is never sure.
 */
function mendVerbs(tokens: readonly Token[]): boolean {
  const { verbs } = LEXICON.en;
  const isBare = (token: Token | undefined) => {
    const form = token?.kind === 'word' ? verbs.get(token.low) : undefined;
    return form?.form === 'base' && !/^(?:be|do)$/u.test(form.base);
  };
  const isOneOf = (token: Token) =>
    /^(?:he|she)$/u.test(token.low) ||
    NAME_SETS.any.has(token.low) ||
    (is(token, 'person') && !is(token, 'crowd') && !isMany(token.low, 'en') && !/'s$/u.test(token.low)) ||
    /^(?:phone|car|door)$/u.test(token.low);
  const found = tokens.flatMap((token, k) => {
    if (!isOneOf(token)) return [];
    const before = tokens[k - 1]?.low ?? '';
    let at = k + 1;
    while (tokens[at]?.kind === 'word' && is(tokens[at], 'adverb') && !isBare(tokens[at])) at += 1;
    const isOwn =
      isBare(tokens[at]) &&
      tokens[at]!.gap === ' ' &&
      !BEFORE_BASE.test(before) &&
      !EN_WORDS.modal.has(before);
    return isOwn ? [{ verb: tokens[at]!, isPronoun: /^(?:he|she)$/u.test(token.low) }] : [];
  });
  // "he put", "she let": that is the past as well
  const sure = found.filter(
    ({ verb }) =>
      !/^(?:put|hit|cut|let|set|shut|quit|beat|read|cast|burst|spread|hurt|bet|split)$/u.test(verb.low),
  );
  const pronouns = sure.filter(({ isPronoun }) => isPronoun).length;
  if (pronouns < 2 && !(pronouns === 1 && sure.length > 1) && sure.length < 3) return false;
  for (const { verb } of found) {
    // "she pick up and hear his voice"
    const own = tokens.slice(tokens.indexOf(verb) + 1);
    const end = own.findIndex(({ kind }) => kind !== 'word');
    const also = own
      .slice(0, end < 0 ? undefined : end)
      .filter((token, k, all) => all[k - 1]?.low === 'and' && isBare(token));
    for (const word of [verb, ...also]) {
      const low = thirdOf(word.low);
      Object.assign(word, { text: isUpper(word) ? cap(low) : low, low, tags: tagsOf(low, 'en') });
    }
  }
  return true;
}
/** Words whose neighbours tell what they are. */
function retag(out: readonly Token[]): void {
  const ride = (['plane', 'ship'] as const).find((tag) =>
    out.some((token) => is(token, tag) && !RIDE_ROOM.test(token.low)),
  );
  let hasSteps = false;
  for (const [at, token] of out.entries()) {
    // «друг на друга», «друг с другом»: nobody's friend
    if (token.low === 'друг') {
      const same = out.slice(at + 1, at + 3).find(({ low }) => /^друг[аеу]?(?:ом)?$/u.test(low));
      if (same) for (const word of [token, same]) word.tags = NO_TAGS;
    }
    retagThing(token, out[at - 1], out[at + 1]);
    retagPlace(token, out[at - 1], out[at + 1]);
    // «салон белого внедорожника»
    const isAdjective = ({ kind, low, tags }: Token) =>
      kind === 'word' && RU_ADJECTIVE.test(low) && !tags.has('car');
    const owner = out.slice(at + 1, at + 4).find((next) => !isAdjective(next));
    if (/^салон/u.test(token.low) && is(owner, 'car', 'bus', 'train', 'plane'))
      token.tags = new Set(['inside']);
    if (isWindowSeen(out, at)) token.tags = new Set([...token.tags, 'view' as const]);
    // "the cabin of a private jet", «каюта»: a room, and the vehicle around it stays the place
    if (token.low === 'cabin' && ride) token.tags = new Set([ride, 'room']);
    // "courthouse steps", "the same steps": stairs in the open, not the sound of feet
    const before = token.low === 'steps' ? out[at - 1] : undefined;
    const isStairs =
      is(before, 'building') || /^(?:front|stone|marble|concrete|entrance)$/u.test(before?.low ?? '');
    if (isStairs || (hasSteps && /^(?:the|same|those)$/u.test(before?.low ?? ''))) {
      token.tags = new Set([...token.tags, 'open' as const]);
      hasSteps = true;
    }
  }
}
const without = (token: Token, tag: WordTag): Set<WordTag> =>
  new Set([...token.tags].filter((own) => own !== tag));

/** Words that mean another thing next to this neighbour. */
function retagThing(token: Token, before: Token | undefined, after: Token | undefined): void {
  const { low } = token;
  const previous = before?.low ?? '';
  const following = after?.kind === 'word' ? after.low : '';
  const isOpenEnd = after?.kind === 'word' && after.gap === ' ';
  // "a paper plane", «игрушечная машинка»
  const isToy =
    /^(?:paper|toy|model|miniature|lego|игрушечн\p{L}*|бумажн\p{L}*)$/u.test(previous) && token.gap === ' ';
  if (isToy && is(token, 'car', 'plane', 'train', 'ship', 'house', 'bus', 'vehicle'))
    token.tags = new Set(['small']);
  // "the back seat", "light rain": no part of a body, no light
  if (
    low === 'back' &&
    /^(?:seat|seats|row|of|door|doors|room|yard|window|alley|entrance|stage)$/u.test(following)
  )
    token.tags = without(token, 'part');
  const isPale =
    is(after, 'weather', 'clothes') ||
    /^(?:stubble|breeze|beard|makeup|brown|blue|grey|gray|green|blond|blonde|pink)$/u.test(following);
  if (low === 'light' && isPale) token.tags = without(token, 'light');
  // «шторм» begins like «шторы», «фотография» like «фотограф»
  if (/^шторм/u.test(low)) token.tags = new Set(['weather']);
  if (/^фотографи/u.test(low)) token.tags = without(token, 'person');
  // "a glass cable car", "a paper lantern": what it is made of
  const isMade =
    is(after, 'thing', 'car', 'building', 'room') ||
    /^(?:cable|elevator|lift|door|wall|roof|floor|bridge|box|house|bird|birds|boat|plane)$/u.test(following);
  if (/^(?:glass|paper)$/u.test(low) && isOpenEnd && isMade) token.tags = without(token, 'small');
  // "one of the men", "the older one"; not "one window"
  const isSomebody =
    following === 'of' ||
    is(before, 'adj') ||
    /^(?:the|this|that|another|other)$|(?:er|est)$/u.test(previous);
  if (low === 'one' && isSomebody) token.tags = new Set([...token.tags, 'person' as const]);
  // "3 AM"
  if (/^(?:am|pm|a\.m|p\.m)\.?$/u.test(low) && /^\d/u.test(previous)) token.tags = new Set(['time']);
  if (low === 'temples' && /^(?:gr[ae]y|silver|white|gr[ae]ying|his|her)$/u.test(previous))
    token.tags = new Set(['look']);
}

/** Rooms and vehicles that are named by two words. */
function retagPlace(token: Token, before: Token | undefined, after: Token | undefined): void {
  const { low } = token;
  const previous = before?.low ?? '';
  if (/^(?:cockpit|compartment|купе$|кают)/u.test(low) && previous !== 'glove')
    token.tags = new Set([...token.tags, 'room' as const]);
  if (/^лайнер/u.test(low) && /^(?:круизн|океанск|морск)/u.test(previous)) token.tags = new Set(['ship']);
  if (low === 'police' && is(after, 'car')) token.tags = new Set(['adj']);
  // "a perfectly flat sea"
  const isQuality = after?.kind === 'word' && after.gap === ' ' && !isFunctionWord(after.low, 'en');
  if (low === 'flat' && isQuality) token.tags = without(token, 'room');
  // "a wedding reception" is a party, no hall
  if (low === 'reception' && /^(?:wedding|evening|private)$/u.test(previous)) token.tags = new Set(['crowd']);
  // "the general pours wine", "General Tarrik"; "a general mood" is no person
  const isRank =
    low === 'general' &&
    (previous === 'the' || isUpper(token)) &&
    isUpper(after) !== LEXICON.en.verbs.has(after?.low ?? '');
  if (isRank) token.tags = new Set(['person', 'male']);
  // «кабина грузовика», "the cab of a truck": he sits in it
  if ((/^кабин/u.test(low) && is(after, 'car')) || (low === 'cab' && after?.low === 'of'))
    token.tags = new Set(['inside']);
  // «Рабочий поднимает лом», but «рабочий стол»
  const isRole =
    ADJECTIVE_ROLE.test(low) &&
    !(after?.kind === 'word' && isRuNoun(after) && russianStem(after.low) === null);
  if (isRole) token.tags = new Set(['person', /ая$/u.test(low) ? 'female' : 'male']);
  // «незнакомый мужчина», «больной старик»: one person, and the first word is his quality
  const isQualityOf =
    is(token, 'person') && RU_ADJECTIVE.test(low) && after?.gap === ' ' && is(after, 'person');
  if (isQualityOf || /^незнаком(?:ый|ая|ое|ые|ого|ой|ому|ым|ом|ую|ых|ыми)$/u.test(low))
    token.tags = new Set(['adj']);
  // «парикмахерская», «пекарня»: the place, not the hairdresser and the baker
  if (/^(?:парикмахерск|пекарн|учительск)/u.test(low)) token.tags = without(token, 'person');
  // "a crowded subway car"
  if (/^(?:car|cars|вагон\p{L}*)$/u.test(low) && is(before, 'train')) token.tags = new Set(['train', 'big']);
}

/** "stars behind the oval windows": seen from inside. */
function isWindowSeen(out: readonly Token[], at: number): boolean {
  if (!/^(?:windows?|portholes?)$/u.test(out[at]!.low)) return false;
  const near = out.slice(Math.max(0, at - 4), at);
  const from = near.findIndex(({ low }) => /^(?:behind|beyond|outside)$/u.test(low));
  const between = from < 0 ? [] : near.slice(from + 1);
  return (
    between.length > 0 &&
    between.slice(1).every(({ kind, low }) => kind === 'word' && !isFunctionWord(low, 'en'))
  );
}
const RIDE_ROOM = /^(?:cabin|cockpit|кают)/u;
const NO_TAGS: ReadonlySet<WordTag> = new Set();
const gapBefore = (text: string, at: number): Token['gap'] =>
  /\n\s*$/u.test(text.slice(0, at)) ? '\n' : /\s$/u.test(text.slice(0, at)) ? ' ' : '';

function tagPhrases(tokens: Token[], lang: Lang): void {
  const fits = (token: Token | undefined, word: string) =>
    token !== undefined &&
    (word.endsWith('*') ? token.low.startsWith(word.slice(0, -1)) : token.low === word);
  for (let i = 0; i < tokens.length - 1; i += 1)
    for (const { words, tag } of LEXICON[lang].phrases)
      if (words.every((word, n) => fits(tokens[i + n], word)))
        // "old man": only the last word is the person
        for (let n = tag === 'person' ? words.length - 1 : 0; n < words.length; n += 1)
          tokens[i + n]!.tags = new Set([...tokens[i + n]!.tags, tag]);
}

const is = (token: Token | undefined, ...tags: WordTag[]): boolean =>
  token !== undefined && tags.some((tag) => token.tags.has(tag));
const has = (tokens: readonly Token[], ...tags: WordTag[]): boolean =>
  tokens.some((token) => is(token, ...tags));
const wordsIn = (tokens: readonly Token[]): Token[] => tokens.filter(({ kind }) => kind === 'word');
const showOf = (tokens: readonly Token[]): string =>
  tidy(tokens.map(({ text, gap }, i) => (i > 0 && gap ? ' ' : '') + text).join(''));
const isUpperText = (text: string): boolean => /^\p{Lu}/u.test(text);
const isUpper = (token: Token | undefined): boolean => token !== undefined && isUpperText(token.text);

// ---- what is taken out or exchanged before the division --------------------------------------------------------

const SAY: Record<Lang, string> = {
  en: 'says?|said|asks?|asked|whispers?|whispered|shouts?|shouted|answers?|answered|replies|replied|screams?|screamed|murmurs?|tells|told|yells?|yelled|mutters?|adds|continues|begs|calls out|speaks|cries out|reads (?:it )?(?:aloud|out loud)',
  ru: 'говорит|говорят|говорю|спрашивает|отвечает|шепчет|кричит|произносит|бормочет|шипит|сказал|сказала|спросил|спросила|ответил|ответила|прошептал|прошептала|крикнул|крикнула|добавляет|повторяет|умоляет|просит|зовет|зовёт|восклицает|объявляет|продолжает|читает вслух',
};
const SAYS: Record<Lang, RegExp> = { en: whole(SAY.en), ru: whole(SAY.ru) };

const NEGATIVE_LABEL =
  /(?:^|[\s.;,(])[*_]*(?:(?:negative(?: prompts?)?|негатив\p{L}*(?: промп?т\p{L}*)?|avoid|exclude|do not (?:show|include)|избегать|исключить|не показывать)[*_ ]*:|(?:negative prompts?|негативн\p{L}* промп?т\p{L}*)[*_ ]*\n)[\s*_]*/iu;

/** What a label at the start of a line or sentence says about the words behind it. */
type LabelKind =
  | 'place'
  | 'people'
  /** Clothes, hair, face of somebody who is named elsewhere. */
  | 'looks'
  | 'story'
  /** The story in one sentence: it is told again below. */
  | 'summary'
  | 'camera'
  | 'light'
  | 'style'
  | 'sound'
  | 'line'
  /** A voice nobody in the picture has. */
  | 'voice'
  /** Letters on the screen. */
  | 'written'
  | 'format'
  | 'title'
  /** A label no list has. */
  | 'other';
const LABELS: readonly (readonly [LabelKind, string])[] = [
  [
    'written',
    'on-?screen text|screen text|text (?:overlays?|on (?:the )?screen)|title cards?|captions?|subtitles?|super(?:imposed text)?|текст (?:на экране|в кадре)|титр\\p{L}*|надпис[ьи](?: на экране)?|субтитры',
  ],
  [
    'voice',
    'voice-?over|v\\.?o\\.?|narrat(?:or|ion)|off-?screen voice|голос за кадром|закадровый (?:голос|текст)|диктор|рассказчик',
  ],
  [
    'looks',
    'appearance|wardrobe|outfits?|clothing|clothes|costumes?|hair(?:style)?|age|physical (?:description|appearance)|внешность|внешний вид|одежда|костюмы?|причёска|прическа|возраст',
  ],
  [
    'place',
    'scenes?|settings?|(?:scene )?location|place|time(?: of day)?|environment|background|weather|opening scene|setting and time|where|when|сцена|место(?: действия)?|локация|обстановка|время(?: суток| действия)?|окружение|фон|погода|где|когда',
  ],
  [
    'people',
    'characters?|persons?|(?:hero|heroine|protagonist|subject|cast|actor|actress)s?|(?:male |female )?leads?|people|who|name|имя|геро(?:й|и|иня|ини)|персонаж\\p{L}*|действующие лица|актёры|актеры|в ролях|кто',
  ],
  [
    'summary',
    'logline|premise|concept|idea|summary|synopsis|логлайн|идея|замысел|концепция|краткое содержание|синопсис',
  ],
  [
    'story',
    'actions?|plot|story|sequence(?: of events)?|timeline|narrative|storyline|beats?|storyboard|shot list|what happens|events?|visuals?|description|scenario|video|prompt|hook|twist|climax|opening|beginning|start|middle|ending|end|finale?|cliffhanger|действи[ея]|сюжет|что происходит|события|история|описание|сценарий|промп?т|видео|начало|завязка|кульминация|развязка|финал|концовка',
  ],
  [
    'camera',
    'camera(?: movements?| motion| work| angles?| style)?|cinematography|shots?|framing|composition|lens|angles?|движение камеры|камера|съ[её]мка|ракурс\\p{L}*|план\\p{L}*|объектив|композиция',
  ],
  ['light', 'light(?:ing)?|свет|освещение'],
  [
    'style',
    'style|mood|look|atmosphere|tone|genre|theme|colou?rs?(?: palette| grading)?|palette|quality|aesthetics?|vibe|emotions?|keywords|tags|effects|vfx|editing|pacing|transitions?|стиль|настроение|атмосфера|жанр|цвет\\p{L}*|качество|эстетика|тон|эмоции|монтаж|темп|эффекты|ключевые слова',
  ],
  ['sound', 'audio|sounds?|soundscape|music|sfx|звук\\p{L}*|музыка|аудио|озвучка'],
  ['line', 'dialogues?|lines?|speech|реплик\\p{L}*|диалог\\p{L}*|речь'],
  [
    'format',
    'technical|specs?|specifications?|(?:each|every) (?:shot|scene|clip)|runtime|кажд\\p{L}+ (?:кадр|сцена|план)|параметры|format|aspect(?: ratio)?|duration|length|resolution|ratio|frame rate|fps|platform|language|формат|длительность|хронометраж|разрешение|соотношение сторон|платформа|язык',
  ],
  ['title', 'title|project|episode|series|название|заголовок|серия|сериал|проект'],
];
/** "Main prompt:", "Camera direction:", «Визуальный стиль:»: the word in the middle decides. */
const LABEL_BEFORE =
  '(?:(?:main|story|core|overall|total|general|additional|extra|key|visual|technical|dialogue|voice|acting|final|short|full|film|video|color|background|ambient|главн\\p{L}*|основн\\p{L}*|общ\\p{L}*|дополнительн\\p{L}*|визуальн\\p{L}*) (?!shot|scene|план|сцен))?';
const LABEL_AFTER =
  '(?: (?:keywords|list|breakdown|overview|details|notes?|directions?|descriptions?|instructions?|settings|references?|design|setup|plan|type|and [\\p{L}]+|и [\\p{L}]+))?';
const labelRule = (words: string): string => `${LABEL_BEFORE}(?:${words})${LABEL_AFTER}`;
const LABEL_WORDS = labelRule(LABELS.map(([, words]) => words).join('|'));
const LABEL_END = '\\s*(?:\\d{1,2}\\s*)?(?:\\([^()]{1,30}\\)\\s*)?:';
const LABEL_RULES = LABELS.map(
  ([kind, words]) => [kind, new RegExp(`^${labelRule(words)}${LABEL_END}`, 'iu')] as const,
);
const wordsOfLabel = (...kinds: LabelKind[]): string =>
  LABELS.flatMap(([kind, words]) => (kinds.includes(kind) ? [words] : [])).join('|');
const NEXT_LABEL = new RegExp(`\\n\\s*\\n|(?<=[\\s.;,])${LABEL_WORDS}\\s*:`, 'iu');
const labelKind = (head: string): LabelKind | null =>
  LABEL_RULES.find(([, rule]) => rule.test(head))?.[0] ?? null;

const REQUEST: Record<Lang, RegExp> = {
  en: /^(?:hi[,!. ]+|hello[,!. ]+)?(?:please |can you |could you )?(?:make|create|generate|i want|i need|i would like|give me|produce|film|shoot)(?: me)?(?: to see)?(?: an?| the| this)?((?: [\p{L}\p{N}:-]+){0,5}?) (?:video|clip|scene|film|movie|trailer|short|reel)(?: \([^()\n]{1,30}\))?(?: for (?:my|our|his|her|a|an|the) [^.:,\n]{1,60}(?=[.:\n]))?(?:,? (?:of |for |about )?\d{1,3}[\s-]*(?:s|sec\p{L}*|min\p{L}*)(?: long)?(?!\p{L}))?(?:,? (?:of|where|in which|about|with|showing|that shows))?(?=[\s:,.])[:,.]?\s*/iu,
  ru: /^(?:привет[,!. ]+)?(?:пожалуйста,? )?(?:сделай|сними|создай|нуж(?:ен|н[оаы])|хочу|сгенерируй|придумай|снять|сделать|создать)(?:те)?(?: мне)?((?: [\p{L}\p{N}:-]+){0,4}?) (?:видео|ролик|клип|сцену|сцена|фильм|кино|видос|рилс)(?: \([^()\n]{1,30}\))?(?: для [^.:,\n]{1,60}(?=[.:\n]))?(?:,? (?:на |в |длиной(?: в)? |около |примерно )*\d{1,3}\s*(?:с|сек\p{L}*|мин\p{L}*)(?!\p{L}))?(?:,? (?:где|как|в котором|в которой|про то,? как|о том,? как|про|с))?(?=[\s:,.])[:,.]?\s*/iu,
};
/** «looks like X», «похож на X»: a real face is asked for. */
const LIKENESS =
  /\s*,?\s*(?:(?:who )?(?:looks?|looking) (?:just |exactly |a bit )?like|resembling|similar to|played by) \p{Lu}\p{L}+(?: \p{Lu}[\p{L}-]+)*|\s*,?\s*(?:(?:очень |внешне )?похож\p{L}* на|в роли которо\p{L}+|как две капли воды похож\p{L}* на) \p{Lu}\p{L}+(?: \p{Lu}[\p{L}-]+)*/gu;
const MESSAGE: Record<Lang, RegExp> = {
  en: /(?<![\p{L}])(?:an?|the|new)\s(?:\p{L}+\s)?(?:message|text message|text|notification|sms)\s(?:appears?|pops? up|comes in|arrives|lights up|shows up|flashes)(?:\son\s(?:the|his|her)\s(?:phone\s|smartphone\s|lock\s)?(?:screen|phone|display))?(?![\p{L}])/giu,
  ru: /(?<![\p{L}])(?:на экране (?:телефона )?)?(?:появляется|приходит|высвечивается|всплывает) (?:\p{L}+ ){0,2}(?:сообщение|смс|уведомление|текст)(?: на (?:экране|экран|телефоне|телефон)(?: телефона)?)?(?![\p{L}])/giu,
};
const MESSAGE_LIGHT: Record<Lang, string> = {
  en: 'the screen lights up with a new message',
  ru: 'экран загорается, пришло новое сообщение',
};
const CALL_LIGHT: Record<Lang, string> = { en: 'the screen lights up', ru: 'экран загорается' };
const GLASS: Record<Lang, RegExp> = {
  en: /((?:his|her|their) eyes),? reflected in (?:the )?(?:glass|window)/giu,
  ru: /(?:(?:его|е[её]) )?глаз\p{L}*,? отраж[её]нн\p{L}* в (?:стекле|окне)/giu,
};

interface Quote {
  from: number;
  to: number;
  words: string;
  /** `written`: letters on a screen or on paper; they are not spoken and the model cannot write them. */
  kind: 'line' | 'written';
  /** The person before the colon in «Вера: …», "MAX: …". */
  speaker: string | null;
  /** "Anna: I called you. Nobody answered.": the next sentence may be hers as well. */
  isOpenEnd?: boolean;
}
interface Taken {
  text: string;
  edits: Edit[];
  quotes: Quote[];
  changed: ClipPlan['changed'];
  keep: string[];
  never: string[];
  /** Style words of the request itself: "make a cinematic video …". */
  asked: string;
  /** Seconds he wants for the whole film. */
  wished: { min: number; max: number; from: number; to: number } | null;
  story: string;
  /** The text with everything that was taken out or exchanged blanked. */
  open: string;
  /** Nobody can tell which words behind a dash are spoken. */
  isUnclear: boolean;
  /** «сначала покажи пустую улицу»: pictures he asks for himself, the first of them at the start of the film. */
  shown: Shown[];
}
interface Shown {
  /** Where he begins to ask for it. */
  start: number;
  from: number;
  to: number;
  /** «Видим …» */
  lead: string;
  isFirst: boolean;
}

const FORBIDS =
  /^(?:(?:and|or|и|или)\s+)?(?:(?:no|not|without(?: any)?|avoid|(?:do not|don['’]t|never) (?:show|include|add)|без|нет|не (?:показывать|нужно|надо)|никаки?х?)\s+)?/iu;
/** Nobody at all is wanted in the picture. */
const NO_PEOPLE = /^No (?:people|persons?|humans?|faces?)$/iu;
/** A list of things that must not appear: what the model can be told instead. What no rule knows is told as he wrote it. */
function negativeOf(items: readonly string[]): { keep: string[]; never: string[] } {
  const keep: string[] = [];
  const never: string[] = [];
  const russian: string[] = [];
  for (const item of items) {
    const own = item
      .replace(FORBIDS, '')
      .replace(/[)\]*_"»]+$/u, '')
      .trim();
    if (!/\p{L}/u.test(own)) continue;
    const rule = NEGATIVE.find(({ is: words }) => new RegExp(`(?<!\\p{L})(?:${words})`, 'iu').test(own));
    if (rule?.keep) keep.push(rule.keep);
    if (rule?.never) never.push(rule.never);
    if (rule) continue;
    if (/\p{Script=Cyrillic}/u.test(own)) russian.push(own);
    else never.push(`No ${lower(own)}`);
  }
  if (russian.length > 0) never.push(`Not in the picture: ${uniq(russian).join(', ')}`);
  const isEmpty =
    never.some((line) => NO_PEOPLE.test(line)) || russian.some((own) => /^(?:люд|лиц)/iu.test(own));
  return {
    keep: uniq(keep.map((line) => (isEmpty ? line.replace(' of real people', '') : line))),
    never: uniq(never),
  };
}
/** Where the negative prompt stands, label included, and what it lists. */
function negativeIn(text: string): { from: number; to: number; items: string[] } | null {
  const label = NEGATIVE_LABEL.exec(text);
  if (!label) return null;
  const from = label.index + /^[\s.;,(]?/u.exec(label[0])![0].length;
  const start = label.index + label[0].length;
  const rest = text.slice(start);
  const length = NEXT_LABEL.exec(rest)?.index ?? rest.length;
  const items = rest
    .slice(0, length)
    .split(/[,;.\n]/u)
    .map((item) => item.trim())
    .filter(Boolean);
  return { from, to: start + length, items };
}

const SPAN = '(?<from>\\d{1,3})(?:\\s*(?:-|–|—|to|or|до|или)\\s*(?<to>\\d{1,3}))?';
const UNIT =
  '\\s*-?\\s*(?<unit>s|secs?|seconds?|min|minutes?|с|сек|секунд\\p{L}*|мин|минут\\p{L}*)(?![\\p{L}\\p{N}])';
const FILM =
  '(?:video|clip|film|movie|reel|short|trailer|teaser|видео|ролик\\p{L}*|клип\\p{L}*|фильм\\p{L}*|рилс\\p{L}*|трейлер\\p{L}*)';
/** The words of a request, before the story begins. */
const REQUEST_WORDS =
  '(?:hi|hello|please|can|could|you|make|create|generate|film|shoot|i|want|need|me|an?|the|video|clip|reel|vertical(?:ly)?|for|of|in|about|around|привет|здравствуйте|пожалуйста|сделай(?:те)?|сними(?:те)?|создай(?:те)?|снять|сделать|создать|нужн[оаы]|нужен|надо|хочу|мне|видео|ролик|клип|вертикальн\\p{L}+|на|в|длиной|около|примерно)(?!\\p{L})[\\s,]*';
/** Nothing but such words and a length: it is said to the studio, and the story begins behind it. */
const ONLY_REQUEST = new RegExp(
  `^(?:${REQUEST_WORDS})*(?:\\d{1,3}(?:\\s*[-–—]\\s*\\d{1,3})?\\s*-?\\s*(?:s|secs?|seconds?|с|сек|секунд\\p{L}*|мин|минут\\p{L}*|min|minutes?)(?!\\p{L})[\\s,]*)(?:${REQUEST_WORDS})*[:.—–-]+\\s*`,
  'iu',
);
const REQUEST_AND_LENGTH = new RegExp(
  `^(?:${REQUEST_WORDS})*\\d{1,3}\\s*(?:s|secs?|seconds?|с|сек|секунд\\p{L}*)(?!\\p{L})[\\s,]*(?:${REQUEST_WORDS})*(?<=,\\s*)(?=\\p{L})`,
  'iu',
);
/** The same with a comma behind it, when a sentence of its own follows: «Снимите, пожалуйста, 15 секунд, повар режет лук». */
function requestBefore(open: string, lang: Lang): string {
  const head = REQUEST_AND_LENGTH.exec(open)?.[0] ?? '';
  if (!/(?<!\p{L})(?:сними|сделай|создай|снять|сделать|создать|make|create|generate|film|shoot)/iu.test(head))
    return '';
  const next = open.slice(head.length).split(/[.,!?…;:\n]/u)[0]!;
  if (/^(?:как|пока|когда|где|что|how|while|when|where|that)(?!\p{L})/iu.test(next)) return '';
  const { verbs } = verbsOf(tokensOf(next, [], lang), { lang, names: new Set(), isPast: false });
  return verbs.some(({ isIng, under, subject }) => !isIng && !under && subject.at >= 0) ? head : '';
}
/** "Duration: 15-18 seconds", "a 20 second video", «ролик на 20 секунд», «Длина 12 секунд». Never the length of one shot. */
const LENGTHS: readonly RegExp[] = [
  `(?<!(?:each|every|per|one|shot|scene|clip|кажд\\p{L}+|кадр\\p{L}*|сцен\\p{L}*) )(?:(?:total |overall |video |clip |film |общая )?(?:length|duration|runtime|running time|длина|длительность|продолжительность|хронометраж))(?: of (?:the )?${FILM}| ${FILM})?\\s*(?::|=|-|—|is|must be|should be)?\\s*(?:about|around|approx\\.?|approximately|up to|max\\.?|~|около|примерно|до)?\\s*${SPAN}${UNIT}`,
  `(?<![\\p{L}\\p{N}])${SPAN}${UNIT}(?: long)?(?: \\p{L}+){0,3} ${FILM}(?!\\p{L})`,
  `(?<!\\p{L})${FILM}(?: (?:of|for|на|в|длиной(?: в)?|about|около|примерно))?,?\\s*\\(?${SPAN}${UNIT}`,
  `(?<!\\p{L})(?:make it|keep it|total(?: of)?|всего|итого)\\s*:?\\s*${SPAN}${UNIT}`,
  // «Снимите, пожалуйста, 15 секунд: …», "15 seconds, vertical. …"
  `(?<=^(?:${REQUEST_WORDS})*)${SPAN}${UNIT}(?=\\s*[,.:;—–\\n-]|\\s+(?:вертикальн|vertical))`,
].map((rule) => new RegExp(rule, 'iu'));
function wishedSeconds(open: string): Taken['wished'] {
  const hit = LENGTHS.map((rule) => rule.exec(open)).find((found) => found !== null);
  if (!hit) return null;
  const { from: least = '', to: most = least, unit = '' } = hit.groups ?? {};
  const [a = 0, b = 0] = [least, most].map((text) =>
    clamp(Number(text) * (/^[mм]/iu.test(unit) ? 60 : 1), ONE_PROMPT.filmSec.min, ONE_PROMPT.filmSec.max),
  );
  return { min: Math.min(a, b), max: Math.max(a, b), from: hit.index, to: hit.index + hit[0].length };
}

function takeOut({ text, lang }: Prepared): Taken {
  const out: Taken = {
    text,
    edits: [],
    quotes: [],
    changed: [],
    keep: [],
    never: [],
    asked: '',
    wished: null,
    story: '',
    open: '',
    isUnclear: false,
    shown: [],
  };
  // Taken parts are blanked with the same number of characters, so every place in the text stays true.
  let open = text;
  const blank = (from: number, to: number) => {
    open = open.slice(0, from) + '\uE000'.repeat(to - from) + open.slice(to);
  };
  const edit: TakeEdit = (from, to, by, why, { line, shown = by, isSpoken = false } = {}) => {
    if (to <= from) return;
    out.edits.push({ from, to, text: by, why, isSpoken, ...(line === undefined ? {} : { line }) });
    if (why) out.changed.push({ from: tidy(text.slice(from, to)), to: shown, why });
    blank(from, to);
  };

  const negative = negativeIn(text);
  if (negative) {
    edit(negative.from, negative.to, '', null);
    Object.assign(out, negativeOf(negative.items));
  }
  out.wished = wishedSeconds(open);
  // «Снимите пожалуйста 15 секунд: повар режет лук»: the length stands on the card, and the story begins with the cook
  const asked = ONLY_REQUEST.exec(open)?.[0] ?? requestBefore(open, lang);
  if (asked.length < open.trimEnd().length) edit(0, asked.length, '', null);
  const request = REQUEST[lang].exec(open);
  // The name of the film is not filmed; it stays only where his whole text goes out.
  const heading = request ? 0 : headingOf(open, lang);
  edit(0, heading, '', 'screen-text');
  for (const hit of open.matchAll(TITLE_LINE)) edit(hit.index, hit.index + hit[0].length, '', 'screen-text');
  takeQuotes(out, () => open, edit, lang);
  for (const hit of open.matchAll(LIKENESS)) edit(hit.index, hit.index + hit[0].length, '', 'real-name');
  exchangeBrands(() => open, edit, lang);
  // Only these and the negative prompt are changed when his whole text goes to the model.
  const isInStory = ({ why }: { why: ClipNote | null }) => why !== 'screen-text';
  out.story = storyOf(text, out.edits.filter(isInStory));
  if (request) {
    // "Make a dark Netflix video about …" is no picture: the qualities go into the look, the rest only into the whole text
    const [{ length }, own = ''] = request;
    const start = request[0].indexOf(own);
    const inside = out.edits.filter(({ to }) => to <= length);
    const words = inside
      .filter(({ from, to }) => from >= start && to <= start + own.length)
      .map((item) => ({ ...item, from: item.from - start, to: item.to - start }));
    out.asked = storyOf(own, words)
      .replace(/\d+[\s-]*(?:s|sec\p{L}*|min\p{L}*|секунд\p{L}*|минут\p{L}*)(?!\p{L})/giu, '')
      .trim();
    out.edits = out.edits.filter((item) => !inside.includes(item));
    edit(0, length, '', null);
  }
  takeShown(out, () => open, edit);
  // "Total length 20 seconds." is no picture
  if (out.wished) {
    const { from, to } = out.wished;
    const isAlone =
      /(?:^|[.!?…\n\uE000])\s*$/u.test(open.slice(0, from)) && /^\s*(?:[.!?…\n]|$)/u.test(open.slice(to));
    if (isAlone) edit(from, to, '', null);
  }
  for (const hit of open.matchAll(MESSAGE[lang])) {
    const starts = /(?:^|[.!?…\n]\s*)$/u.test(open.slice(0, hit.index));
    const light = MESSAGE_LIGHT[lang];
    edit(hit.index, hit.index + hit[0].length, starts ? cap(light) : light, 'screen-text', { shown: light });
  }
  const phone = lang === 'en' ? /phone|screen/iu.test(text) : /телефон|смартфон|экран|айфон/iu.test(text);
  for (const hit of open.matchAll(GLASS[lang])) {
    const by =
      lang === 'en'
        ? `${hit[1]}, ${phone ? 'the light of the phone screen is reflected in them' : 'reflected in the window beside, seen from inside'}`
        : `глазам, ${phone ? 'в них отражается свет экрана телефона' : 'отражённым в окне рядом, снято изнутри'}`;
    edit(hit.index, hit.index + hit[0].length, by, 'glass');
  }
  // A sign of a child stops this rule: the words stay as they are, and the check of the studio refuses the text.
  if (lang === 'en' && !mentionsMinor(text))
    for (const hit of open.matchAll(/(?<![\p{L}-])(girl|guy)(s?)(?![\p{L}-])/giu)) {
      const isGirl = hit[1]!.toLowerCase() === 'girl';
      const by = isGirl ? (hit[2] ? 'women' : 'woman') : hit[2] ? 'men' : 'man';
      const own = isUpperText(hit[0]) ? cap(by) : by;
      edit(hit.index, hit.index + hit[0].length, own, 'age', { shown: `adult ${by}` });
    }
  out.open = open;
  return out;
}

/** "But first show an empty street", «Сначала покажи море на закате», «Начни с крупного плана глаз», «Сначала видно море». */
const SHOW_FIRST =
  /(?<=^|[.!?…\n\uE000]\s*|(?<comma>,)\s*)(?<head>(?:(?:но|а|и|but|and)\s+)?(?:(?:сначала|сперва|для начала|в (?:самом )?начале(?: (?:видео|фильма|клипа|ролика))?|first|at first|at the (?:start|beginning)|in the beginning|to begin with),?\s+(?:(?:надо |нужно )?(?<see>покажи(?:те)?|показать|показываем|мы видим|видим|show(?: us)?|we see|you see)|(?<seen>видно|видн[аы]|виден))|(?<start>начни(?:те)?|начать|начинаем|(?:start|begin|open)(?: the (?:video|film|clip))?)\s+(?:с|со|with|on)))\s+(?!,|как(?!\p{L})|how(?!\p{L})|that(?!\p{L}))(?<what>[^.!?…\n\uE000]+)/giu;
/** The same later on: «Потом покажи город сверху», «Покажи пустую улицу», "Then show the city", «А в конце видим море». */
const SHOW_LATER =
  /(?<=^|[.!?…\n\uE000]\s*|(?<comma>,)\s*)(?<head>(?:(?:но|а|и|but|and)\s+)?(?:(?:потом|затем|после этого|дальше|далее|then|after that|next|(?:в (?:самом )?конце|под конец|в финале|finally|at the end|in the end)(?: (?:видео|фильма|клипа|ролика|of the (?:video|film|clip)))?),?\s+(?:(?:надо |нужно )?(?<see>покажи(?:те)?|показать|показываем|мы видим|видим|show(?: us)?|we see|you see)|(?<seen>видно|видн[аы]|виден))|(?<!^\s*)(?<plain>покажи(?:те)?|show(?: us)?)))\s+(?!,|как(?!\p{L})|how(?!\p{L})|that(?!\p{L}))(?<what>[^.!?…\n\uE000]+)/giu;
const NEXT_SHOWN =
  /(?<end>,?\s+|,\s*)(?:(?:а|и|and)\s+)?(?:потом|затем|после(?: этого)?|then|after that)\s+(?:(?:покажи(?:те)?|show)\s+)?/iu;
/** Ends of what he wants to see: «, а в конце крупно кольцо». */
const SHOWN_ENDS = /,\s*(?:(?:а|и|но|and|but)\s+)?(?:в конце|под конец|at the end|finally)(?!\p{L})/iu;
/** «Сначала покажи, как девушка бежит»: at the start of the text it is simply the first event. */
const SHOW_HOW =
  /^\s*(?:(?:сначала|сперва|в (?:самом )?начале|first),?\s+)?(?:покажи(?:те)?|показать|show(?: us)?),?\s+(?:как|how)\s+/iu;
function takeShown(out: Taken, open: () => string, edit: TakeEdit): void {
  const how = SHOW_HOW.exec(open())?.[0];
  if (how) edit(0, how.length - 1, '', null);
  const text = open();
  const hit = how ? undefined : [...text.matchAll(SHOW_FIRST)][0];
  // «Сначала девушка плачет»: the first event is the first one without this word too
  const word = hit || how ? undefined : /^\s*(?:сначала|сперва),?\s+(?=\p{L})/iu.exec(text)?.[0];
  if (word) edit(0, word.length - 1, '', null);
  if (hit) takeAsked(hit, true, out, text, edit);
  // the places stay true: what was taken is blanked, and nothing is moved
  for (const later of open().matchAll(SHOW_LATER)) takeAsked(later, false, out, text, edit);
}
/** The words of one such request go, and what he wants to see becomes a sentence of its own. */
function takeAsked(
  hit: RegExpMatchArray & { index: number },
  isOpening: boolean,
  out: Taken,
  text: string,
  edit: TakeEdit,
): void {
  const { comma, head = '', see, plain: bare, start, what = '' } = hit.groups ?? {};
  const lang: Lang = /\p{Script=Cyrillic}/u.test(head) ? 'ru' : 'en';
  /** «девушка бежит по мосту»: an event, and it is read like any other. */
  const isEvent = (words: string): boolean => {
    const tokens = tokensOf(words.split(',')[0]!, [], lang);
    const { verbs } = verbsOf(tokens, { lang, names: new Set(), isPast: false });
    return verbs.some(({ isIng, subject }) => !isIng && subject.kind !== 'none');
  };
  const from = hit.index + head.length + /^\s*/u.exec(hit[0].slice(head.length))![0].length;
  const own = what.slice(0, SHOWN_ENDS.exec(what)?.index ?? what.length);
  const lead = lang === 'en' ? '' : see || bare ? 'Видим' : start ? 'Видео начинается с' : 'Видно';
  let at = from;
  let begin = hit.index;
  let rest = own;
  let isFirst = true;
  const count = out.shown.length;
  while (rest.trim()) {
    const next = NEXT_SHOWN.exec(rest);
    const words = next ? rest.slice(0, next.index) : rest;
    if (isEvent(words)) break;
    out.shown.push({
      start: begin,
      from: at,
      to: at + words.length,
      lead: isFirst || !start ? lead : 'Видим',
      isFirst: isFirst && isOpening,
    });
    if (!next) {
      at += words.length;
      break;
    }
    const to = at + next.index + next[0].length;
    // the space stays, so that a sentence can begin behind it
    edit(at + next.index, at + next.index + 1, '.', null);
    edit(at + next.index + 1, to - 1, '', null);
    rest = rest.slice(next.index + next[0].length);
    [at, begin] = [to, to];
    isFirst = false;
  }
  if (out.shown.length === count) return;
  if (comma) edit(text.lastIndexOf(',', hit.index), text.lastIndexOf(',', hit.index) + 1, '.', null);
  edit(hit.index, from - 1, '', null);
  // «…, а в конце крупно кольцо»: a sentence of its own
  if (text[at] === ',') edit(at, at + 1, '.', null);
}

/** Length of a first line like «Промпт для видео «Последний рейс»», "Vertical video prompt - Dead Calm". */
function headingOf(text: string, lang: Lang): number {
  const line = /^[^\n]{3,120}(?=\n)/u.exec(text)?.[0].trimEnd() ?? '';
  if (/[.!?…:;,]$/u.test(line) || labelKind(line.slice(0, line.indexOf(':') + 1))) return 0;
  const tokens = tokensOf(line.replace(/["«“„][^"»”]*["»”]?/gu, ' '), [], lang);
  const isAboutFilm = tokens.some(({ low }) => HEADING.test(low));
  const isPrompt = tokens.some(({ low }) => /^(?:prompts?|промп?т)/u.test(low));
  const tellsMore = has(tokens, 'person', 'light', 'weather', 'time', 'open', 'room', 'building', 'house');
  const { verbs } = verbsOf(tokens, { lang, names: new Set(), isPast: false });
  const isStory = verbs.some(({ isIng }) => !isIng) || (tellsMore && !isPrompt);
  return isAboutFilm && !isStory && tokens.length <= 14 ? line.length : 0;
}
const TITLE_LINE = new RegExp(
  `(?<=^|\\n)[^\\S\\n]*${labelRule(wordsOfLabel('title'))}[^\\S\\n]*:[^\\n.!?\\uE000]{1,80}(?=\\n|$)`,
  'giu',
);
const HEADING =
  /^(?:prompts?|video|clip|reel|film|movie|short|trailer|teaser|episode|series|title|промп?т|видео|ролик|клип|фильм|трейлер|тизер|серия|эпизод|сериал)$/u;

/** The text with these changes and nothing else, line breaks included. */
function storyOf(text: string, edits: readonly Edit[]): string {
  let out = '';
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    if (edit.line !== undefined || edit.isSpoken) continue;
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return (out + text.slice(at))
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ +([,.;!?])/gu, '$1')
    .replace(/,\s*(?=[.!?])/gu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/^[\s,.;:]+/u, '')
    .trim();
}

type TakeEdit = (
  from: number,
  to: number,
  by: string,
  why: ClipNote | null,
  more?: { line?: number; shown?: string; isSpoken?: boolean },
) => void;

/**
 * «…», “…”, „…“, "…" and '…'. A single mark is an apostrophe as well ("It's Tom's key"), so it opens only before a word
 * and closes behind a mark: 'It's Tom's key, isn't it?'
 */
const PAIRS =
  /«([^«»]{1,600})»|“([^“”]{1,600})”|„([^„“”]{1,600})[“”]|"([^"\n]{1,600})"|(?<=^|[\s(:—–])['‘](?=\p{L})((?:[^'‘’"\n\uE000]|['’](?=[\p{L}\s])){1,300}?[.!?…,])['’](?![\p{L}\p{N}])/gu;
/** The same without a mark at the end: says 'no way' */
const SINGLE = /(?<=^|[\s(:—–])['‘](?=\p{L})((?:[^'‘’"\n\uE000]|['’](?=\p{L})){1,300})['’](?![\p{L}\p{N}])/gu;
/** "Voice-over: I never came back.", «Реплика: Вера: Уходи»: a line without quotation marks. */
const LABELLED_LINE = new RegExp(
  `(?<=(?:^|\\n)[^\\S\\n]*(?:${labelRule(wordsOfLabel('line', 'voice'))})[^\\S\\n]*:[^\\S\\n]*)(?<head>(?<who>[\\p{L}-]{2,20})(?: ?\\([^()\\n]{1,30}\\))?: ?)?(?<words>[^\\n"«“„\\uE000]{2,300})(?=\\n|$)`,
  'giu',
);
const NO_LINE = /^(?:none|no|nobody|silen|without|нет|без|никто|молч)/iu;

const innerSpeech = (lang: Lang): RegExp =>
  new RegExp(
    `^([^—–]{2,300}?)(\\s*[—–-]\\s+[^—–.!?]{0,40}?${whole(SAY[lang]).source}[^—–!?]{0,40}?)\\s*[.,]?\\s*[—–-]\\s+(.{2,300})$`,
    'iu',
  );
function takeQuotes(out: Taken, open: () => string, edit: TakeEdit, lang: Lang): void {
  const speak: Speak = (from, to, words, speaker = null, isOpenEnd = false) => {
    out.quotes.push({ from, to, words: words.trim(), kind: 'line', speaker, isOpenEnd });
    edit(from, to, '', null, { line: out.quotes.length - 1 });
  };
  takeDashes(out, open, edit, lang);
  for (const { index, 0: all, groups = {} } of open().matchAll(LABELLED_LINE)) {
    const words = groups.words ?? '';
    // "Voice-over: soft female voice, slow" tells how it sounds
    const isSpoken =
      /[.!?…]$/u.test(words) && !/voice|accent|tone|голос|акцент|тон(?!\p{L})|интонац/iu.test(words);
    if (!isSpoken || NO_LINE.test(words) || SAYS[lang].test(words)) continue;
    speak(index + (groups.head ?? '').length, index + all.length, words, groups.who ?? null);
  }
  takeNamedLines(open, speak, lang);
  const isWords = ({ index }: { index: number }) =>
    /(?:^|[\s:])$/u.test(open().slice(0, index)) &&
    new RegExp(
      `(?:${SAYS[lang].source}|${TYPED}|(?<!\\p{L})(?:text|message|sms|sign|note|word)s?(?!\\p{L}))[^.!?\\n]{0,40}$`,
      'iu',
    ).test(open().slice(Math.max(0, index - 80), index));
  for (const hit of [...open().matchAll(PAIRS), ...[...open().matchAll(SINGLE)].filter(isWords)]) {
    const inner = hit.slice(1).join('').trim();
    const from = hit.index;
    // a pair inside another one, or found by both rules
    if (!inner || open()[from] === '\uE000') continue;
    const to = from + hit[0].length;
    const quote = readQuote(open(), from, to, inner, lang);
    if (quote.kind === 'name') continue;
    if (quote.kind === 'written') {
      written(open(), edit, { from, to, inner, onScreen: quote.onScreen }, lang);
      continue;
    }
    // «Я ваш начальник, — говорит он, — и вы опоздали»: his own words stand in the middle
    const split = innerSpeech(lang).exec(inner);
    if (split) {
      const start = from + open().slice(from, to).indexOf(inner);
      const [, first = '', author = '', second = ''] = split;
      speak(from, start + first.length, `${first} ${second}`.replace(/\s+/gu, ' '));
      edit(start + first.length + author.length, to, '', null, { isSpoken: true });
    } else speak(from, to, inner, quote.speaker);
  }
  for (const { index, 0: all, groups = {} } of open().matchAll(MESSAGE_WORDS)) {
    const inner = groups.words ?? '';
    const to = index + all.length;
    written(open(), edit, { from: to - inner.length, to, inner, onScreen: true }, lang);
  }
}
type Speak = (from: number, to: number, words: string, speaker?: string | null, isOpenEnd?: boolean) => void;

/** Where a dash changes from the words to the author, or back: «Уходи, — говорит он. — Сейчас же.» */
const DASH_TURN = /(?<mark>[.,!?…:;])["»”]?[^\S\n]+[—–-][^\S\n]+/gu;
/** A dash that can open the words of somebody: at the start of a line, or behind a sentence. */
const DASH_OPENS = /(?:^[^\S\n]*|[.!?…:][^\S\n]+)(?<dash>[—–-])[^\S\n]+(?=[«"“„…]?[\p{L}\d])/gu;
/** Said to somebody, also without «ты»: "Wait.", «Уходи.» */
const CALL =
  /^(?:(?:\p{L}+, )?(?:стой|беги|иди|уйди|уходи|молчи|замолчи|смотри|посмотри|слушай|послушай|подожди|садись|прости|извини|помоги|возьми|дай|отдай|скажи|верь|поверь|останься|вставай|отпусти|пусти|открой|закрой|забудь|звони|позвони|держи|держись|береги|живи|давай|пойд[её]м|поехали|хватит|спасибо|пожалуйста|алло|привет|пока|прощай|здравствуй|добрый|ладно|хорошо|конечно|никогда|правда|ничего)(?:те)?|(?:wait|stop|please|sorry|hello|hi|hey|goodbye|leave|run|go|come|listen|look|shut|never|okay|ok|fine|thanks|thank))(?!\p{L})/iu;
const isTalk = (text: string): boolean => TALK.test(text) || CALL.test(text.trim());
/**
 * «Девушка роняет бокал.» behind the words of somebody is the story again: a person of the third kind does something now.
 * Null when somebody is spoken to; what nobody can tell is not clear.
 */
function toldIn(sentence: string, lang: Lang): { isPicture: boolean; isClear: boolean } | null {
  if (isTalk(sentence)) return null;
  const tokens = tokensOf(sentence, [], lang);
  const { verbs } = verbsOf(tokens, { lang, names: new Set(), isPast: false });
  const verb = verbs.find(({ isIng }) => !isIng);
  const word = verb ? wordAt(tokens, verb.at) : '';
  const isNow = lang === 'ru' ? /[еиуюая]т(?:ся)?$/u.test(word) : LEXICON.en.verbs.get(word)?.form === 's';
  const isSomebody = (token: Token | undefined) =>
    token !== undefined && (is(token, 'person') || NAME_SETS.any.has(token.low));
  const doer = verb && tokens[verb.subject.at];
  const isClear = isNow && isSomebody(doer) && !PRONOUNS.test(doer!.low);
  // "He is dead." may be spoken, "The train leaves." as well; most of the time they are not
  const [first] = tokens;
  return { isPicture: isNow || isSomebody(first) || PRONOUNS.test(first?.low ?? ''), isClear };
}
/** How much of these words is spoken. The first sentence is; the others as long as somebody is spoken to. */
function spokenIn(words: string, lang: Lang): { length: number; isClear: boolean } {
  let length = 0;
  let isClear = true;
  for (const [k, sentence] of words.split(/(?<=[.!?…]["»”]?)(?=\s)/u).entries()) {
    const told = k === 0 ? null : toldIn(sentence, lang);
    if (told && !told.isClear) isClear = false;
    if (told?.isPicture) break;
    length += sentence.length;
  }
  return { length, isClear };
}

/**
 * «— Ты опоздал, — врёт она и отводит глаза. — Садись.» Behind «, — », «? — » and «! — » the author tells, whatever his
 * verb is; only a new dash gives the word back to somebody.
 */
function takeDashes(out: Taken, open: () => string, edit: TakeEdit, lang: Lang): void {
  let start = 0;
  for (const line of open().split('\n')) {
    takeDashesOf(line, start, out, edit, lang);
    start += line.length + 1;
  }
}
/** The shot of this line holds the words up to here. */
function goesOnTo({ edits, quotes }: Taken, quote: Quote, until: number): void {
  for (const own of edits) if (own.line === quotes.indexOf(quote)) own.until = until;
}
function takeDashesOf(line: string, start: number, out: Taken, edit: TakeEdit, lang: Lang): void {
  const turns = [...line.matchAll(DASH_TURN)].map((hit) => ({
    mark: hit.groups!.mark!,
    from: hit.index + 1,
    to: hit.index + hit[0].length,
  }));
  /** The author goes on in small letters: «— Стойте! — вбегает девушка». */
  const isAuthorAt = ({ mark, to }: (typeof turns)[number]): boolean => {
    const rest = line.slice(to);
    if (mark === ',' || /^\p{Ll}/u.test(rest)) return true;
    const [sentence = ''] = rest.split(/(?<=[.!?…,])\s/u);
    return toldIn(sentence, lang)?.isClear === true;
  };
  let at = 0;
  /** The line whose author has just spoken, when nothing else has happened since. */
  let own: { quote: Quote; isSame: boolean } | null = null;
  for (const hit of line.matchAll(DASH_OPENS)) {
    const dash = hit.index + hit[0].indexOf(hit.groups!.dash!);
    if (dash < at) continue;
    const from = hit.index + hit[0].length;
    const isFirst = line.slice(0, dash).trim() === '';
    const turn = turns.find(({ from: place }) => place > from);
    const end = turn ? turn.from : line.length;
    const words = line.slice(from, end);
    if (words.includes('\uE000') || !/\p{L}/u.test(words)) continue;
    const author = turn && isAuthorAt(turn) ? turn : null;
    const { length, isClear } = spokenIn(words, lang);
    const [head = ''] = words.split(/(?<=[.!?…])\s/u);
    // «- Кот прыгает»: a hyphen is a list, unless an author stands behind it
    const isHyphen = hit.groups!.dash === '-' && !author && own === null;
    if (isHyphen) continue;
    const isSpoken =
      author !== null || own !== null || isTalk(head) || (isFirst && !toldIn(head, lang)?.isClear);
    if (!isSpoken) {
      out.isUnclear = true;
      continue;
    }
    if (!isClear || (!author && own === null && !isTalk(head))) out.isUnclear = true;
    const isWhole = length === words.length;
    const to = isWhole && author ? author.to : from + length;
    const text = words.slice(0, length).trim();
    if (own?.isSame && !author) {
      // «— Привет, — говорит он. — Ты меня не узнала?»: one voice, unless the first words ask for an answer
      own.quote.words = `${own.quote.words.replace(/,$/u, '.')} ${text}`;
      edit(start + dash, start + to, '', null, { isSpoken: true });
      goesOnTo(out, own.quote, start + to);
    } else {
      const quote: Quote = { from: start + dash, to: start + to, words: text, kind: 'line', speaker: null };
      out.quotes.push(quote);
      edit(quote.from, quote.to, '', null, { line: out.quotes.length - 1 });
      own = null;
      if (author && isWhole) {
        const next = turns.find(({ from: place }) => place > author.to);
        const told = line.slice(author.to, next?.from ?? line.length);
        const isOnly = !/[.!?…]\s+\S/u.test(told);
        own = { quote, isSame: next?.mark === ',' || (isOnly && !/\?$/u.test(text)) };
        at = author.to;
        // «, — говорит он, — и вы опоздали»: this dash opens words as well, though no sentence ends before it
        if (next?.mark === ',') {
          const rest = line.slice(next.to);
          const after = turns.find(({ from: place }) => place > next.to);
          const more = rest.slice(0, after ? after.from - next.to : undefined);
          const spoken = spokenIn(more, lang);
          if (!spoken.isClear) out.isUnclear = true;
          quote.words = `${quote.words} ${more.slice(0, spoken.length).trim()}`;
          // his comma becomes the end of the sentence
          edit(start + next.from - 1, start + next.to + spoken.length, '.', null, { isSpoken: true });
          goesOnTo(out, quote, start + next.to + spoken.length);
          at = next.to + spoken.length;
          own = null;
        }
        continue;
      }
    }
    own = null;
    at = to;
  }
}

/** «Тимур: На работе.», "ANNA (quietly): Where were you?": a line without quotation marks. */
const NAMED_HEAD = /(?<=(?:^|\n|[.!?…]\s)\s*)(\p{Lu}[\p{L}-]{1,20})(?: ?\([^()\n]{1,30}\))? ?:[^\S\n]+/gu;
const NAMED_WORDS = /(?:^|[.!?…;]\s)\p{Lu}[\p{L}-]{1,20}(?: ?\([^()\n]{1,30}\))?: \S/u;
/** Somebody talks to somebody: "you", «я», a question, a cry. */
const TALK =
  /[?!]|(?<![\p{L}'])(?:i|i['’]m|i['’]ll|i['’]ve|me|my|we|us|our|you|your|you['’]re|yes|no|я|мы|ты|вы|мне|меня|мной|нам|нас|тебя|тебе|тобой|вас|вам|мой|моя|мою|моё|мое|мои|моего|моей|твой|твоя|твою|твоё|твое|твои|твоего|твоей|ваш\p{L}*|наш\p{L}*|да|нет)(?!\p{L})/iu;
function takeNamedLines(open: () => string, speak: Speak, lang: Lang): void {
  const text = open();
  const heads = [...text.matchAll(NAMED_HEAD)].map((hit) => ({
    who: hit[1]!,
    from: hit.index + hit[0].length,
    at: hit.index,
  }));
  const lines = heads.flatMap(({ who, from }, k) => {
    const [token] = tokensOf(who, [], lang);
    const isSomebody =
      NAME_SETS.any.has(token!.low) ||
      is(token, 'person') ||
      new RegExp(`(?<!\\p{L})${who}(?!\\p{L}|(?: ?\\([^()\\n]*\\))? ?:)`, 'iu').test(text);
    const end = Math.min(
      ...[text.indexOf('\n', from), heads[k + 1]?.at ?? -1, text.length].filter((at) => at >= from),
    );
    const words = text.slice(from, end);
    // "Anna: 30, red dress" tells how she looks
    const isLook = !/^\p{Lu}/u.test(words) || /^[^.!?]*\d/u.test(words) || isLookOnly(words, lang);
    return isSomebody && labelKind(who) === null && !isLook && !/["«“„\uE000]/u.test(words)
      ? [{ who, from, words }]
      : [];
  });
  if (!lines.some(({ words }) => TALK.test(words.split(/(?<=[.!?…])\s/u, 1)[0]!))) return;
  for (const { who, from, words } of lines) {
    // «Анна: Ты опоздал. Марк уходит.»: her words end where nobody is spoken to any more
    const sentences = words.trimEnd().split(/(?<=[.!?…])(?=\s)/u);
    const more = sentences.slice(1).findIndex((sentence) => !TALK.test(sentence));
    const spoken = (more < 0 ? sentences : sentences.slice(0, more + 1)).join('');
    const next = more < 0 ? undefined : tokensOf(sentences[more + 1]!, [], lang)[0];
    const isTold = !next || is(next, 'person') || NAME_SETS.any.has(next.low) || PRONOUNS.test(next.low);
    speak(from, from + spoken.length, spoken, who, !isTold);
  }
}
const isLookOnly = (words: string, lang: Lang): boolean => {
  const [first = ''] = words.split(/[.!?…]/u);
  return has(tokensOf(first, [], lang), 'clothes', 'look') && !TALK.test(words);
};

/** "She types 'I miss you'" */
const TYPED =
  '(?<!\\p{L})(?:types?|writes?|texts|scribbles|печата\\p{L}*|пиш[еу]т|набира\\p{L}*|нажима\\p{L}*)(?!\\p{L})';
/** What stands in quotation marks: spoken words, letters on paper or a screen, or only a name. */
function readQuote(
  open: string,
  from: number,
  to: number,
  inner: string,
  lang: Lang,
): { kind: 'line'; speaker: string | null } | { kind: 'written'; onScreen: boolean } | { kind: 'name' } {
  const before = open
    .slice(Math.max(0, from - 70), from)
    .split(/[.!?…\n]/u)
    .at(-1)!;
  if (labelKind(before.trim()) === 'written') return { kind: 'name' };
  const after = open.slice(to, to + 50);
  const speaker =
    /(?:^|[\s,])(\p{Lu}[\p{L}-]+)(?:\s*\([^()]*\))?(?: (?:says|asks|answers|whispers|replies|shouts))?:\s*$/u.exec(
      before,
    )?.[1] ?? null;
  const near = wordsIn(tokensOf(before, [], lang)).slice(-6);
  const lastOf = (test: (token: Token) => boolean) =>
    near.reduce((last, token, k) => (test(token) ? k : last), -1);
  const writing = lastOf((token) => is(token, 'writing'));
  const somebody = lastOf((token) => is(token, 'person') || NAME_SETS.any.has(token.low));
  // "He types "I love you"", «пишет на салфетке: «Прости»»: letters, not speech
  const isTyped = speaker === null && new RegExp(`${TYPED}[^.!?]{0,30}$`, 'iu').test(before);
  // «Телефон загорается: «Вернись»»: letters, although no message is named
  const hasPhone = near.some(({ low }) => /^(?:phone|smartphone|телефон)/u.test(low));
  // «на стекле проступают буквы: «Я тоже»»
  const isLetters =
    near.some(({ low }) => /^(?:letters|words|букв|слова$)/u.test(low)) && /:\s*$/u.test(before);
  const isShown = near.some(({ low }) =>
    /^(?:light|buzz|vibrat|show|read|flash|display|загора|вибрир|показыва|мига)/u.test(low),
  );
  // "picks up the letter and reads aloud: …": now it is speech
  const isAloud =
    // "reads the verdict: "Not guilty.""
    /(?<!\p{L})(?:reads?|reading|announces?|чита\p{L}+|зачитыва\p{L}+|оглаша\p{L}+|объявля\p{L}+)\s+(?:the |a )?(?:verdict|sentence|names?|decision|приговор|вердикт|решение|имя|имена)\s*[:,]?\s*$/iu.test(
      before,
    ) ||
    /(?<!\p{L})(?:aloud|out loud|вслух)\s*[:,]?\s*$/iu.test(before) ||
    // "records a voice message: …"
    /(?<!\p{L})(?:voice ?(?:mail|messages?|note)|голосов\p{L}+ (?:сообщени|почт)\p{L}*|voicemail)(?!\p{L})/iu.test(
      before,
    );
  const isWriting = writing >= 0 && writing > somebody;
  if (!isAloud && (isWriting || (hasPhone && isShown) || isTyped || isLetters))
    return { kind: 'written', onScreen: hasPhone || near.some((token) => is(token, 'screen')) };
  const says = SAYS[lang].source;
  const isSaid =
    speaker !== null ||
    new RegExp(`^\\s*[,.]?\\s*[—–-]?\\s*(?:[\\p{L}'’]+\\s+){0,4}?${says}`, 'iu').test(after) ||
    new RegExp(`${says}[^.!?]{0,40}$`, 'iu').test(before);
  // «клуб «Аврора»», "a film called "Drive"": a name, not a line
  const isShort = !isSaid && !/[.!?…]/u.test(inner) && inner.split(/\s+/u).length <= 4;
  // «стоит красная «Нива»», "the "Aurora" sinks": nobody speaks, and no colon or comma stands before
  const isInside = /\p{L}\s*$/u.test(before) && /^\p{Lu}/u.test(inner) && inner.length <= 30;
  const isCalled = near
    .slice(-3)
    .some(
      (token) =>
        is(token, 'building', 'open', 'ship', 'film', 'room') ||
        /^(?:called|named|titled|nicknamed|название|назв)/u.test(token.low),
    );
  return isShort && (isInside || isCalled) ? { kind: 'name' } : { kind: 'line', speaker };
}
/** "a message from an unknown number: Don't get off", «приходит сообщение: я не приеду» */
const MESSAGE_WORDS =
  /(?<!\p{L})(?:message|text|sms|notification|сообщение|смс|уведомление)(?!\p{L})[^.:!?\n"«“\uE000]{0,50}: (?<words>[^"«“\n.!?\uE000]{2,160}[.!?…]?)/giu;

/** Letters are never asked for: a message becomes light on the screen, words on paper are only left out. */
function written(
  open: string,
  edit: TakeEdit,
  quote: { from: number; to: number; inner: string; onScreen: boolean },
  lang: Lang,
): void {
  const start =
    Math.max(...[',', '.', '!', '?', '\n', ';'].map((mark) => open.lastIndexOf(mark, quote.from - 1))) + 1;
  const clause = open.slice(start, quote.from);
  const ending =
    lang === 'en'
      ? /\s*(?:(?:that |which )?(?:says?|said|reads?|reading|saying|shows?|appears?)|with the (?:words?|text|message)|:)*\s*$/iu.exec(
          clause,
        )!
      : /\s*(?:(?:на котор\p{L}+ )?(?:написано|гласит|читается|появляется|высвечивается)|с (?:текстом|надписью|словами)|:|—)*\s*$/iu.exec(
          clause,
        )!;
  const rest = clause.slice(0, ending.index);
  const verbs = LEXICON[lang].verbs;
  const isEvent = wordsIn(tokensOf(rest, [], lang)).some(({ low }) =>
    lang === 'en'
      ? /^(?:s|past)$/u.test(verbs.get(low)?.form ?? '')
      : /(?:[еи]т|[уюая]т)(?:ся)?$|(?:л|ла|ло|ли)(?:сь|ся)?$/u.test(low) && russianStem(low) !== null,
  );
  // a name on the screen of a ringing phone is no message
  const isCall =
    quote.inner.split(/\s+/u).length <= 3 &&
    /(?<!\p{L})(?:ring|call|звон)\p{L}*[^.!?\n]*$/iu.test(open.slice(0, quote.from));
  const light = (isCall ? CALL_LIGHT : MESSAGE_LIGHT)[lang];
  // "a lipstick message", "a message on the wall"
  const isByHand =
    /(?<!\p{L})(?:lipstick|mirror|wall|chalk|blood|paper|napkin|carved|scratched|помад|зеркал|стен|мелом|кровью|бумаг|салфетк|записк)/iu.test(
      clause,
    );
  if (quote.onScreen && !isEvent && !isByHand) {
    const gap = /^\s*(?:(?:and|и)\s+)?/iu.exec(clause)![0].length;
    const starts = /(?:^|[.!?…\n]\s*)$/u.test(open.slice(0, start + gap));
    const stop = /[.!?…]$/u.test(quote.inner) && /^\s+\p{Lu}/u.test(open.slice(quote.to)) ? '.' : '';
    edit(start + gap, quote.to, (starts ? cap(light) : light) + stop, 'screen-text', { shown: light });
  } else {
    // «На зеркале помадой написано: «Беги»»: without the word nothing is left to see
    const isBare =
      !isEvent &&
      /^\s*(?:on|across|in|на|по|в|во)(?!\p{L})/iu.test(rest) &&
      !tokensOf(rest, [], lang).some((token) => is(token, 'writing', 'person'));
    const shown = isBare ? (lang === 'en' ? 'written words' : 'надпись') : '';
    const gap = isBare ? /^\s*/u.exec(ending[0])![0].length : 0;
    edit(
      start + ending.index + gap,
      quote.to,
      `${shown}${/[.!?]$/u.test(quote.inner) ? '.' : ''}`,
      'screen-text',
      { shown },
    );
  }
}

// Brands. Russian ones take the case of the word they replace, otherwise the sentence breaks.
type Case = 'nom' | 'gen' | 'dat' | 'acc' | 'ins' | 'pre';
const DECLINED: Readonly<Record<string, Record<Case, string>>> = {
  машина: { nom: 'машина', gen: 'машины', dat: 'машине', acc: 'машину', ins: 'машиной', pre: 'машине' },
  автомобиль: {
    nom: 'автомобиль',
    gen: 'автомобиля',
    dat: 'автомобилю',
    acc: 'автомобиль',
    ins: 'автомобилем',
    pre: 'автомобиле',
  },
  газировка: {
    nom: 'газировка',
    gen: 'газировки',
    dat: 'газировке',
    acc: 'газировку',
    ins: 'газировкой',
    pre: 'газировке',
  },
  кофейня: {
    nom: 'кофейня',
    gen: 'кофейни',
    dat: 'кофейне',
    acc: 'кофейню',
    ins: 'кофейней',
    pre: 'кофейне',
  },
  закусочная: {
    nom: 'закусочная',
    gen: 'закусочной',
    dat: 'закусочной',
    acc: 'закусочную',
    ins: 'закусочной',
    pre: 'закусочной',
  },
  'онлайн-сериал': {
    nom: 'онлайн-сериал',
    gen: 'онлайн-сериала',
    dat: 'онлайн-сериалу',
    acc: 'онлайн-сериал',
    ins: 'онлайн-сериалом',
    pre: 'онлайн-сериале',
  },
};
const SHE_ENDINGS: Record<Case, string> = {
  nom: 'ая',
  gen: 'ой',
  dat: 'ой',
  acc: 'ую',
  ins: 'ой',
  pre: 'ой',
};
const HE_ENDINGS: Record<Case, string> = {
  nom: 'ый',
  gen: 'ого',
  dat: 'ому',
  acc: 'ый',
  ins: 'ым',
  pre: 'ом',
};
const MANY_ENDINGS: Record<Case, string> = {
  nom: 'ые',
  gen: 'ых',
  dat: 'ым',
  acc: 'ые',
  ins: 'ыми',
  pre: 'ых',
};
/** дорогым, электрическый: not after these letters. */
const withEnding = (stem: string, ending: string): string =>
  stem === 'дорог' && ending === 'ый'
    ? 'дорогой'
    : stem + (/[гкхжшчщ]$/u.test(stem) ? ending.replace(/^ы/u, 'и') : ending);
const CASE_OF: readonly (readonly [Case, string])[] = [
  ['pre', 'в|во|на|о|об|при'],
  ['gen', 'из|от|у|возле|около|до|мимо|без|вокруг|напротив|для|стиле|эстетике|уровне|качестве|типа'],
  ['dat', 'к|ко|по'],
  ['ins', 'с|со|за|перед|под|над|рядом с'],
];
/** The makes with a Russian ending: мерседес, мерседеса, мерседесы. */
const HE_MAKE =
  /^«?(?:мерседес|лексус|майбах|роллс-ройс|кадиллак|гелендваген|гелик|москвич|уазик|жигул)(\p{L}*)»?$/iu;
const SHE_MAKE = /^«?(?:тесл|нив|лад|волг)(\p{L}*)»?$/iu;
const HE_CASES: Readonly<Record<string, Case>> = { а: 'gen', у: 'dat', ом: 'ins', ем: 'ins', е: 'pre' };
const SHE_CASES: Readonly<Record<string, Case>> = { ы: 'gen', и: 'gen', е: 'pre', у: 'acc', ой: 'ins' };
const MANY_CASES: Readonly<Record<string, Case>> = {
  ы: 'nom',
  и: 'nom',
  ов: 'gen',
  ей: 'gen',
  ам: 'dat',
  ям: 'dat',
  ами: 'ins',
  ями: 'ins',
  ах: 'pre',
  ях: 'pre',
};
/** The case of the words he uses it in: from its own ending, from the adjective, from the words before it. */
function caseOfBrand(word: string, text: string): Case {
  const before = text.replace(/(?<!\p{L})(?:его|её|ее|их)\s+$/iu, '');
  const he = HE_CASES[HE_MAKE.exec(word)?.[1] ?? ''];
  const she = SHE_CASES[SHE_MAKE.exec(word)?.[1] ?? ''];
  if (he ?? she) return (he ?? she)!;
  const isInto =
    /(?:садит|сел|сели|села|влеза|залеза|прыга|запрыг|смотр|гляд|уставил)\p{L}*\s+(?:\p{L}+\s+)?(?:в|на)\s+(?:\p{L}+\s+)?$/iu.test(
      before,
    );
  if (isInto) return 'acc';
  // «окна BMW», «за рулём BMW»
  if (
    /(?<!\p{L})(?:рул|капот|салон|сидень|двер|окн|окон|стекл|багажник|крыш|фар|колес|колёс|бампер|кузов|ключ|экран)\p{L}*\s+$/iu.test(
      before,
    )
  )
    return 'gen';
  const [, prep = '', adjective = ''] =
    /(\p{L}+)?\s*(\p{L}+(?:ый|ий|ой|ая|яя|ое|ую|юю|ого|его|ому|ему|ым|им|ом|ем))?\s*$/iu.exec(before) ?? [];
  const byPrep = CASE_OF.find(([, words]) => whole(words).test(prep))?.[0];
  if (byPrep) return byPrep;
  const byAdjective = (
    [
      ['acc', /(?:ую|юю)$/iu],
      ['gen', /(?:ого|его|ой)$/iu],
      ['dat', /(?:ому|ему)$/iu],
      ['ins', /(?:ым|им)$/iu],
      ['pre', /(?:ом|ем)$/iu],
    ] as const
  ).find(([, ending]) => ending.test(adjective))?.[0];
  if (byAdjective) return byAdjective;
  // «Анна видит BMW», but «подъезжает BMW»
  const isSeen =
    /^(?:покупа|купил|заказ|продаё|продае)\p{L}*$/iu.test(prep) ||
    (/^\p{L}+(?:[еёи]т|[уюая]т|л|ла|ли)$/iu.test(prep) &&
      !/^(?:сто|жд|ед|ех|мч|лет|взл|рев|гуд|сигнал|тормоз|горит|исчез|свора|\p{L}*(?:езж|еха|еде|мча|плыв))/iu.test(
        prep,
      ) &&
      russianStem(plain(prep)) !== null);
  return isSeen ? 'acc' : 'nom';
}
function russianBrand(to: string, word: string, before: string, isCar: boolean): string {
  const adjective =
    /(\p{L}+(?:ый|ий|ой|ая|яя|ое|ую|юю|ого|его|ому|ему|ым|им|ом|ем))\s*$/iu.exec(before)?.[1] ?? '';
  const words = to.split(' ');
  const stems = words.slice(0, -1).map((own) => own.replace(/(?:ая|ой|ый|ий)$/u, ''));
  const make = HE_MAKE.exec(word)?.[1];
  const many = MANY_CASES[make ?? ''];
  if (isCar && many) {
    const noun = {
      nom: 'машины',
      gen: 'машин',
      dat: 'машинам',
      acc: 'машины',
      ins: 'машинами',
      pre: 'машинах',
    };
    return [...stems.map((stem) => withEnding(stem, MANY_ENDINGS[many])), noun[many]].join(' ');
  }
  const found = caseOfBrand(word, before);
  // «мерседес остановился»: a word of the same gender, or the verb behind it is wrong
  const isHe = isCar && (make !== undefined || /(?:ый|ий|ого|его|ому|ему|ым|им|ом|ем)$/iu.test(adjective));
  const noun = isHe ? 'автомобиль' : words.at(-1)!;
  const endings = isHe || noun === 'онлайн-сериал' ? HE_ENDINGS : SHE_ENDINGS;
  return [...stems.map((stem) => withEnding(stem, endings[found])), DECLINED[noun]?.[found] ?? noun].join(
    ' ',
  );
}

/** «iPhone 15 Pro» is a smartphone, and "15 Pro" goes away with the name. */
const PHONE_MODEL =
  /^(?: ?(?:1?\d(?! ?(?:times?|раза?|seconds?|секунд\p{L}*|people|человек\p{L}*)(?!\p{L}))|x[rs]?|se|pro|air|max|plus|mini|ultra|про|макс|плюс|мини))+(?![\p{L}\d])/iu;
/** «iPhone 15 и часы», "iPhone 15 rings", but «iPhone 10 минут» and "iPhone 3 cards": there the number counts what follows. */
function phoneModel(after: string, lang: Lang): string {
  const found = PHONE_MODEL.exec(after)?.[0] ?? '';
  const next = plain(/^\s+(\p{L}+)/u.exec(after.slice(found.length))?.[1] ?? '');
  const isCount =
    /\d$/u.test(found) &&
    next !== '' &&
    !isFunctionWord(next, lang) &&
    (lang === 'en' ? LEXICON.en.verbs.get(next)?.form !== 's' : russianStem(next) === null);
  return isCount ? found.replace(/ ?\d+$/u, '') : found;
}
/** "S-Class", "911", "Phantom", "Model S": the name of the car goes on behind its maker. */
const CAR_MODEL =
  /^(?:[ -](?:\p{L}-(?:class|klasse|класс\p{L}*)|model [sxy3]|\p{L}{1,2}\d{1,3}|\d{3}\p{L}?|\d\p{L}{1,2}|amg|gt|phantom|ghost|cullinan|wraith|continental|flying spur|bentayga|cayenne|panamera|macan|taycan|carrera|aventador|huracan|urus|gallardo|testarossa|quattroporte|levante|ghibli|escalade|defender|sport|vogue|roma)(?![\p{L}\d]))+/iu;
function exchangeBrands(open: () => string, edit: TakeEdit, lang: Lang): void {
  for (const brand of BRANDS)
    for (const hit of open().matchAll(whole(brand.is, 'giu'))) {
      const from = hit.index;
      const end = from + hit[0].length;
      const behind = open().slice(end, end + 40);
      const isDevice = /^(?:iphone|macbook|айфон|макбук)/iu.test(hit[0]);
      const model =
        (brand.kind === 'car' ? CAR_MODEL.exec(behind)?.[0] : isDevice && phoneModel(behind, lang)) || '';
      const to = end + model.length;
      const before = open()
        .slice(Math.max(0, from - 60), from)
        .split(/[.!?…\n]/u)
        .at(-1)!;
      const after = open().slice(to, to + 40);
      const isStart = /(?:^|[.!?…\n]\s*)$/u.test(open().slice(0, from));
      const by = lang === 'en' ? englishBrand(brand, before, after) : russianWords(brand, hit[0], before);
      const shown = lang === 'en' && by !== brand.en.alone ? brand.en.to : by;
      const article = lang === 'en' ? /(?<![\p{L}])(an?)\s+$/iu.exec(before) : null;
      if (article) {
        const bare = by.replace(/^an? /u, '');
        const small = /^[aeiou]/iu.test(bare) ? 'an' : 'a';
        const own = `${isUpperText(article[1]!) ? cap(small) : small} ${bare}`;
        edit(from - article[0].length, to, own, 'brand');
      } else edit(from, to, isStart ? cap(by) : by, 'brand', { shown });
    }
}
function englishBrand({ en, kind }: Brand, before: string, after: string): string {
  const next = /^(?:\s+)([\p{L}-]+)/u.exec(after)?.[1]?.toLowerCase() ?? '';
  const isAlone = !next || /^(?:and|or|with|in|on|at|to|from|while|as|for|then|by)$/u.test(next);
  const previous = /([\p{L}-]+)\s*$/u.exec(before)?.[1] ?? '';
  const by =
    (kind === 'plain' || kind === 'look') && isAlone && en.alone
      ? en.alone
      : is(tokensOf(previous, [], 'en')[0], 'adj', 'quality') && en.after
        ? en.after
        : en.to;
  // "premium Netflix drama" must not become "premium premium streaming drama"
  const [first = '', ...rest] = by.split(' ');
  return first === previous.toLowerCase() && rest.length > 0 ? rest.join(' ') : by;
}
function russianWords({ ru, kind }: Brand, word: string, before: string): string {
  const hasAdjective = /\p{L}+(?:ый|ий|ая|яя|ую|юю|ого|его|ому|ему|ым|им|ом|ем|ой)\s+$/iu.test(before);
  if (kind === 'car' || kind === 'look')
    return russianBrand((hasAdjective && ru.after) || ru.to, word, before, kind === 'car');
  if (kind === 'plain') {
    // «девушка в Nike», «надевает Gucci»: nothing stands there that could be without a logo
    if (!ru.alone && /(?<!\p{L})в\s+$/iu.test(before)) return `одежде ${ru.to}`;
    if (!ru.alone && /(?<!\p{L})(?:носит|наде\p{L}+|покупа\p{L}+|купил\p{L}*)\s+$/iu.test(before))
      return `одежду ${ru.to}`;
    if (!ru.alone) return ru.to;
    // «банка Coca-Cola», «заходит в Starbucks»
    const isOf = /(?<!\p{L})(?:банк|бутыл|стакан|глот|вывеск|витрин|двер|вход|столик|касс)\p{L}*\s+$/iu.test(
      before,
    );
    const isInto =
      /(?<!\p{L})(?:захо|заш|вход|вош|ид[её]т|идут|ш[её]л|шла|вбег|забег|веч?д[её]т)\p{L}*\s+в\s+$/iu.test(
        before,
      );
    return DECLINED[ru.alone]?.[isOf ? 'gen' : isInto ? 'acc' : caseOfBrand(word, before)] ?? ru.alone;
  }
  // айфоном → смартфоном: the ending goes over
  const own = /^(?:айфон|макбук|ватсап|вотсап|телеграм|инстаграм|тикток)(\p{L}*)$/iu.exec(word)?.[1];
  const ending =
    own ?? { nom: '', gen: 'а', dat: 'у', acc: '', ins: 'ом', pre: 'е' }[caseOfBrand(word, before)];
  return /[а-яё]$/iu.test(ru.to) && !/ы$/u.test(ru.to) ? ru.to + ending : ru.to;
}

// ---- verbs -------------------------------------------------------------------------------------------------------

interface Subject {
  kind: 'person' | 'animal' | 'vehicle' | 'voice' | 'thing' | 'none';
  /** Index of the word, or -1. */
  at: number;
  /** No subject of its own: it is the one of the verb before. */
  isSame: boolean;
}
interface Verb {
  at: number;
  /** Where its clause begins. */
  from: number;
  cls: VerbClass;
  /** Everything the verb can show; the subject decides which. */
  classes: readonly VerbClass[];
  base: string;
  isPast: boolean;
  isNot: boolean;
  /** «wants to», "would": it does not happen. */
  isWish: boolean;
  /** The word that makes it a side clause: who, when, пока. */
  under: string | null;
  /** "holding a phone": counts only where nothing finite stands. */
  isIng: boolean;
  subject: Subject;
}
interface VerbsFound {
  verbs: Verb[];
  /** Words that may be a verb: nobody can tell, so the plan is not sure. */
  maybe: number[];
}
interface Speech {
  lang: Lang;
  /** Names in the text, in lower case and in the nominative. */
  names: ReadonlySet<string>;
  /** The story is told in the past: "opened" is a verb then, not only a quality. */
  isPast: boolean;
}

const NAME_SETS = {
  female: setOf(NAMES.female, NAMES.ruFemale),
  male: setOf(NAMES.male, NAMES.ruMale, NAMES.maleInA),
  any: setOf(NAMES.female, NAMES.male, NAMES.ruFemale, NAMES.ruMale, NAMES.maleInA),
};

const EN_WORDS = {
  article: setOf('the a an this that these those some every each no another any several many few'),
  number: setOf('one two three four five six seven eight nine ten both all half'),
  owner: setOf('his her their its my your our whose'),
  subject: setOf('he she they i we you it who'),
  object: setOf('him them me us himself herself themselves itself'),
  prep: setOf(
    'in on at to from of with by for into onto over under behind beside near through across along around against between among toward towards above below beneath inside outside without like past down up off during about upon within beyond out',
  ),
  particle: setOf('in up down out off on over away back by past around through inside outside along forward'),
  conj: setOf('and but or then so yet nor'),
  under: setOf(
    'who which that when while as until till before after because if where whether unless once since though although what how why than',
  ),
  helper: setOf('do does did not cannot'),
  modal: setOf(
    "will would could should must may might can shall can't couldn't won't wouldn't shouldn't cannot",
  ),
  be: setOf('is are was were am'),
};
/** -s forms that are nouns far more often: they need a person before them. */
const EN_NOUNS = setOf(
  'lights hands waves clouds shadows flames steps drops tears stars rocks stones boots hats coats suits dresses cards papers books signs notes photos pictures films records clocks arms legs heads faces eyes lips backs cars trucks boats ships sails trains parks fires smokes bars tables plants heels sounds storms rains snows fogs cooks guards guests crowds details means seconds minutes shots frames cuts tracks buttons masks locks boxes bags pockets water flowers roses skins posters covers packs orders ties flies beams sparks views places trails nails pins hammers brushes paints palms fingers shoulders knees elbows features scars bandages patients students plates',
);
/** -s forms that can be both. */
const EN_BOTH = setOf(
  'changes looks smiles watches turns walks runs falls cries stops breaks hits points pulls screams whispers shouts kisses hugs drinks dreams rings plays calls knocks burns moves drives rides fights dances swings starts ends answers rests stares glances visits returns works uses touches shakes sighs laughs jumps climbs',
);
/** Base forms that are also a quality or a thing: "close-up", "dark, open windows". */
const EN_LOOSE_BASE = setOf(
  'light close open cut play set drink smoke fire film box park look watch hand place cross burn dress rest work dance fight kiss hug dream sleep pale clean dim empty dry slow warm live back head face water plant point mask pocket present free cover sound call shot cook guard stage land mist fog rain snow storm wave walk run fall drive ride turn step stop start end smile cry tear drop sign pin tie match bow swing',
);
const EN_QUALITIES = setOf(
  'dressed covered named called seated known lost trapped surrounded tired wounded injured worried scared tied chained wrapped frozen hidden broken soaked located lit inspired based set shot filmed made worn abandoned haunted isolated illuminated filled decorated parked reflected carved painted closed locked opened folded crumpled torn left gone drenched stained blurred bloodied armed masked hooded married divorced buried forgotten',
);

/** «Один из них», «другой», «двое друзей»: somebody without a name. */
const RU_ONES =
  /^(?:один|одна|другой|другая|второй|вторая|первый|первая|двое|трое|четверо|оба|обе|некто|каждый)$/u;
/** "police car", "boxer shorts": the person only tells what kind of thing it is. */
const isOnlyKind = (tokens: readonly Token[], at: number): boolean => {
  const next = tokens[at + 1];
  return (
    next?.kind === 'word' &&
    next.gap === ' ' &&
    is(
      next,
      'car',
      'bus',
      'train',
      'plane',
      'ship',
      'vehicle',
      'building',
      'house',
      'room',
      'furniture',
      'small',
      'clothes',
      'screen',
    ) &&
    !is(next, 'person') &&
    !LEXICON.en.verbs.has(next.low)
  );
};

/** In a list that says more than "a thing". */
const isTagged = ({ tags }: Token): boolean => tags.size > (tags.has('thing') ? 1 : 0);
const kindOfNoun = (token: Token | undefined): Subject['kind'] =>
  is(token, 'voice')
    ? 'voice'
    : is(token, 'person')
      ? 'person'
      : is(token, 'animal')
        ? 'animal'
        : is(token, 'car', 'bus', 'train', 'plane', 'ship', 'vehicle')
          ? 'vehicle'
          : 'thing';
const NOBODY: Subject = { kind: 'none', at: -1, isSame: false };

/** A name: a known one, one that was introduced, or an unknown word with a capital inside a sentence. */
function isName(tokens: readonly Token[], at: number, speech: Speech): boolean {
  const token = tokens[at];
  if (!token || token.kind !== 'word') return false;
  if (!isUpper(token)) return false;
  // "the club Aurora", «кафе Вера»
  if (is(tokens[at - 1], 'building', 'ship', 'open', 'film') && token.gap === ' ') return false;
  const low = token.low.replace(/'s$/u, '');
  if (speech.names.has(low) || NAME_SETS.any.has(low)) return true;
  const isInside = at > 0 && tokens[at - 1]!.kind === 'word';
  // «рынок в Оше», "a street in Lyon": a town
  if (/^(?:в|во|из|in|near)$/u.test(tokens[at - 1]?.low ?? '')) return false;
  return (
    isInside &&
    token.tags.size === 0 &&
    /^\p{Lu}\p{Ll}+/u.test(token.text) &&
    !isFunctionWord(token.low, speech.lang)
  );
}
const isFunctionWord = (low: string, lang: Lang): boolean =>
  lang === 'en'
    ? Object.values(EN_WORDS).some((set) => set.has(low)) ||
      (/'/u.test(low) && !/^[a-z]'[a-z]{3,}/u.test(low))
    : RU_SMALL.has(low);

const isPersonAt = (tokens: readonly Token[], at: number, speech: Speech): boolean =>
  is(tokens[at], 'person') || isName(tokens, at, speech);

/** An English sentence while its verbs are looked for. */
interface Reading {
  tokens: readonly Token[];
  speech: Speech;
  /** The sentence began with a name that was cut off, so "signs a contract" is its verb. */
  hasSubject: boolean;
  out: VerbsFound;
  /** Places of the words that belong to a verb already. */
  taken: Set<number>;
}
type LeftType =
  | 'start'
  | 'line'
  | 'verb'
  | 'under'
  | 'subject'
  | 'conj'
  | 'modal'
  | 'helper'
  | 'to'
  | 'object'
  | 'owner'
  | 'prep'
  | 'number'
  | 'article'
  | 'person'
  | 'adj'
  | 'noun';
interface Left {
  type: LeftType;
  at: number;
}

const lowIn = ({ tokens }: Reading, at: number): string =>
  tokens[at]?.kind === 'word' ? tokens[at]!.low : '';
const isAdverbIn = (reading: Reading, at: number): boolean => {
  const low = lowIn(reading, at);
  return is(reading.tokens[at], 'adverb') || /[a-z]{3}ly$/u.test(low) || /^(?:both|all)$/u.test(low);
};
function addVerb(reading: Reading, at: number, form: VerbForm | undefined, extra: Partial<Verb> = {}): void {
  if (reading.taken.has(at)) return;
  reading.taken.add(at);
  reading.out.verbs.push({
    at,
    from: 0,
    cls: 'OTHER',
    classes: form?.classes ?? [],
    base: form?.base ?? lowIn(reading, at),
    isPast: form?.form === 'past',
    isNot: false,
    isWish: false,
    under: null,
    isIng: false,
    subject: NOBODY,
    ...extra,
  });
}
/** The next word that is not an adverb. */
function wordAfter(reading: Reading, at: number): number {
  let k = at + 1;
  while (isAdverbIn(reading, k) || lowIn(reading, k) === 'not') k += 1;
  return k;
}
/** What stands left of the word, adverbs left out. */
function leftOf(reading: Reading, at: number): Left {
  const { tokens, taken, speech } = reading;
  const W = EN_WORDS;
  let k = at - 1;
  while (k >= 0 && isAdverbIn(reading, k) && !W.prep.has(lowIn(reading, k))) k -= 1;
  const word = lowIn(reading, k);
  const before = lowIn(reading, k - 1);
  const typeOf = (): LeftType => {
    if (k < 0 || tokens[k]!.kind === 'mark') return 'start';
    if (tokens[k]!.kind === 'line') return 'line';
    if (taken.has(k)) return k < at - 1 ? 'start' : 'verb';
    if (W.under.has(word) && word !== 'that') return 'under';
    if (W.subject.has(word)) return 'subject';
    if (W.conj.has(word)) return 'conj';
    if (W.modal.has(word)) return 'modal';
    if (W.helper.has(word) || /n't$/u.test(word)) return 'helper';
    if (word === 'to') return 'to';
    if (W.particle.has(word) && taken.has(k - 1)) return 'start';
    if (W.object.has(word)) return 'object';
    if (W.owner.has(word) || (/'s$|s'$/u.test(word) && !/^(?:it|he|she|that|there|who|what)'s$/u.test(word)))
      return 'owner';
    if (W.prep.has(word)) return 'prep';
    // "the older one", "the one on the left"
    const isOne = is(tokens[k - 1], 'adj') || W.article.has(before) || /(?:er|est)$/u.test(before);
    if (word === 'one' && isOne) return 'person';
    if (W.number.has(word) || /^\d/u.test(word)) return 'number';
    if (W.article.has(word)) return word === 'that' && k > 0 ? 'under' : 'article';
    if (isPersonAt(tokens, k, speech)) return 'person';
    // "Something huge moves"
    if (/^(?:something|someone|somebody|nobody|nothing)$/u.test(before)) return 'subject';
    const isNoun =
      kindOfNoun(tokens[k]) !== 'thing' ||
      is(tokens[k], 'small', 'big', 'part', 'light', 'weather', 'building', 'room');
    const isNamed = isNoun && /^(?:article|owner)$/u.test(leftOf(reading, k).type);
    return is(tokens[k], 'adj') && !isNamed ? 'adj' : 'noun';
  };
  return { type: typeOf(), at: k };
}
/** Something that can only follow a verb: "the door opens a…", "the phone rings." */
function goesOn(reading: Reading, at: number, withEnd = true): boolean {
  const W = EN_WORDS;
  const next = reading.tokens[at + 1];
  if (!next || next.kind !== 'word') return withEnd;
  const word = next.low;
  return (
    [W.article, W.owner, W.object, W.prep, W.number, W.under].some((set) => set.has(word)) ||
    word === 'it' ||
    (withEnd && W.conj.has(word)) ||
    isAdverbIn(reading, at + 1) ||
    is(next, 'adj', 'look', 'time') ||
    /^(?:asleep|awake|silent|down|apart|open|shut)$/u.test(word) ||
    /ing$/u.test(word)
  );
}
/** The last verb with no comma or little word behind it: a second verb cannot follow there. */
function isInClause(reading: Reading, at: number): boolean {
  for (let k = at - 1; k >= 0; k -= 1) {
    if (reading.taken.has(k)) return true;
    const low = lowIn(reading, k);
    if (!low || EN_WORDS.conj.has(low) || EN_WORDS.under.has(low)) return false;
  }
  return false;
}
const hasFinite = ({ hasSubject, out }: Reading): boolean =>
  hasSubject || out.verbs.some(({ isIng }) => !isIng);
/** "A man in a dark suit steps out": somebody was named in this clause and has no verb yet. */
function awaitsVerb(reading: Reading, at: number): boolean {
  const { tokens, taken, speech } = reading;
  for (let k = at - 1; k >= 0; k -= 1) {
    const low = lowIn(reading, k);
    if (!low || taken.has(k) || EN_WORDS.under.has(low)) return false;
    if (isPersonAt(tokens, k, speech) && !/'s$/u.test(low) && !isGoverned(tokens, k, 0, speech)) return true;
  }
  return false;
}

/** "is", "she's", "was not", "is walking", "is going to walk". */
function readBe(reading: Reading, at: number): void {
  const forms = LEXICON.en.verbs;
  const word = lowIn(reading, at);
  const next = wordAfter(reading, at);
  const following = lowIn(reading, next);
  const form = forms.get(following);
  const isPast = /^was|^were/u.test(word);
  const isNot = /n't$/u.test(word) || lowIn(reading, at + 1) === 'not';
  const isIng =
    /ing$/u.test(following) &&
    (form?.form === 'ing' || (!form && following.length > 5)) &&
    following !== 'nothing';
  if (!isIng)
    return addVerb(reading, at, forms.get('is'), {
      isPast,
      isNot,
      isWish: following === 'about',
      cls: 'STATE',
    });
  if (following !== 'going' || lowIn(reading, next + 1) !== 'to')
    return addVerb(reading, next, form, { isPast, isNot });
  reading.taken.add(next + 2);
  addVerb(reading, at, forms.get('is'), { isWish: true, isPast });
}
function readHave(reading: Reading, at: number): void {
  if (/^(?:to|modal)$/u.test(leftOf(reading, at).type)) return;
  const forms = LEXICON.en.verbs;
  const isPast = lowIn(reading, at) === 'had';
  const next = wordAfter(reading, at);
  const form = forms.get(lowIn(reading, next));
  if (form?.form === 'past' || (!form && /ed$/u.test(lowIn(reading, next))))
    addVerb(reading, next, form, { isPast });
  else addVerb(reading, at, forms.get('has'), { isPast, cls: 'STATE' });
}
/** "wants to leave", "starts to cry". */
function readAfterTo(reading: Reading, at: number, form: VerbForm | undefined, to: number): void {
  const { out, taken } = reading;
  const before = LEXICON.en.verbs.get(lowIn(reading, to - 1));
  const change = (own: Partial<Verb>) => {
    out.verbs = out.verbs.map((verb) => (verb.at === to - 1 ? { ...verb, ...own } : verb));
  };
  if (form && /^(?:begin|start|continue)$/u.test(before?.base ?? '') && taken.has(to - 1)) {
    // one verb, at the place of the first and with the meaning of the second
    change({ base: form.base, classes: form.classes });
    taken.add(at);
  } else if (/^(?:want|try|plan|hope|need|decide|refuse)/u.test(before?.base ?? lowIn(reading, to - 1)))
    change({ isWish: true });
}
/** A word that no list has. Its ending and its neighbours tell whether it is a verb. */
function readUnknown(reading: Reading, at: number, side: Left): void {
  const { tokens, speech, out, hasSubject } = reading;
  const word = lowIn(reading, at);
  const token = tokens[at]!;
  // "She clips a fruit stand": behind "she" only a verb ends in s
  const isBehindShe =
    side.type === 'subject' && side.at === at - 1 && /^(?:he|she|it|who)$/u.test(lowIn(reading, side.at));
  if (isBehindShe && /[^s']s$/u.test(word) && !isFunctionWord(word, 'en') && !is(token, 'adverb', 'adj'))
    return addVerb(reading, at, undefined);
  const isPerson = side.type === 'subject' || side.type === 'person';
  // "The captain, 52, seals the hatch": a thing or an animal elsewhere, a verb between a person and a thing
  const isBetween =
    ((isPerson && side.at === at - 1) || (hasSubject && at === 0)) &&
    /[a-z]{2}[^s'u]s$/u.test(word) &&
    /^(?:an?|the|his|her|their|it|him)$/u.test(lowIn(reading, at + 1));
  if (isBetween && !isName(tokens, at, speech)) return addVerb(reading, at, undefined);
  if (token.tags.size > 0 || isFunctionWord(word, 'en') || isName(tokens, at, speech)) return;
  if (/[a-z]{2}[^s'u]s$/u.test(word)) {
    const isNext =
      (side.type === 'start' || side.type === 'conj' || side.type === 'under') && hasFinite(reading);
    if (isPerson || (isNext && goesOn(reading, at, false))) addVerb(reading, at, undefined);
    else if (side.type === 'noun' && goesOn(reading, at, false)) {
      // an unknown word may be a verb; without any other one it is
      if (!hasFinite(reading)) addVerb(reading, at, undefined);
      else if (!isInClause(reading, at)) out.maybe.push(at);
    } else if (isNext) out.maybe.push(at);
  } else if (/[a-z]{2}ed$/u.test(word) && isPerson && !EN_QUALITIES.has(word) && speech.isPast)
    addVerb(reading, at, undefined, { isPast: true });
  else if (/[a-z]{3}ing$/u.test(word) && /^(?:person|noun|start|object)$/u.test(side.type))
    addVerb(reading, at, undefined, { isIng: true, base: word });
  else if (
    side.at === at - 1 &&
    /^(?:noun|person)$/u.test(side.type) &&
    /[^s'u]s$/u.test(lowIn(reading, side.at)) &&
    goesOn(reading, at, false) &&
    !hasFinite(reading) &&
    /^[a-z]{3,}$/u.test(word) &&
    !/(?:ed|ly)$/u.test(word)
  ) {
    // "Headlights sweep across the wall"
    addVerb(reading, at, undefined);
    out.maybe.push(at);
  }
}
/** "walking", "stops walking". */
function readIng(reading: Reading, at: number, form: VerbForm, side: Left): void {
  const before = reading.out.verbs.find(
    (verb) => verb.at === side.at && /^(?:start|begin|stop|keep|continue)$/u.test(verb.base),
  );
  if (before && side.at === at - 1) {
    Object.assign(before, { base: form.base, classes: form.classes });
    reading.taken.add(at);
  } else if (!/^(?:article|owner|adj|prep|number)$/u.test(side.type))
    addVerb(reading, at, form, { isIng: true });
}
/** "opens", "lights": the ending of a verb or of many things. */
function readEndingS(reading: Reading, at: number, form: VerbForm, side: Left): void {
  const { tokens, out } = reading;
  const word = lowIn(reading, at);
  const next = lowIn(reading, at + 1);
  const { type } = side;
  const isStarted = type === 'start' || type === 'conj' || type === 'under';
  const add = () => addVerb(reading, at, form);
  // "Vera plays cards", also when her name was cut off
  const isNamed =
    (type === 'person' && side.at === at - 1 && isName(tokens, side.at, reading.speech)) ||
    (reading.hasSubject && at === 0 && next !== '' && !is(tokens[at], 'look', 'clothes', 'part'));
  if (/^(?:noun|adj)$/u.test(type) && side.at === at - 1 && awaitsVerb(reading, at) && goesOn(reading, at))
    return add();
  // "Inside lies the same necklace"
  // "Kate, tears it in half"
  if (isStarted && /^(?:it|him|them|himself|herself)$/u.test(next)) return add();
  const isTurned = type === 'prep' && side.at === 0 && /^(?:lies|stands|sits|hangs|waits)$/u.test(word);
  if (isTurned && /^(?:an?|the|his|her|one|two)$/u.test(next)) return add();
  if (/^(?:article|owner|prep|number|verb)$/u.test(type)) {
    // "The one behind him smiles", "the man next to her smiles"
    const isBehindHer = type === 'owner' && lowIn(reading, side.at) === 'her';
    if (isBehindHer && !EN_NOUNS.has(word) && !EN_BOTH.has(word)) add();
    // "A man inside says"
    const isThere =
      side.at === at - 1 &&
      /^(?:inside|outside|nearby|upstairs|downstairs)$/u.test(lowIn(reading, side.at)) &&
      is(tokens[side.at - 1], 'person') &&
      /^(?:s|past)$/u.test(LEXICON.en.verbs.get(word)?.form ?? '');
    if (isThere) add();
    return;
  }
  if (EN_NOUNS.has(word) && !isNamed) {
    const isUp = word === 'lights' && next === 'up' && type === 'noun';
    // "A woman smokes."
    const isAll = type === 'person' && !hasFinite(reading) && !tokens[at + 1] && at >= 2;
    const isSubject = type === 'subject' || isAll || (type === 'person' && goesOn(reading, at, false));
    const isNext = isStarted && type !== 'under' && hasFinite(reading) && goesOn(reading, at, false);
    if (isSubject || isUp || isNext) add();
    return;
  }
  const isBoth = EN_BOTH.has(word) || isTagged(tokens[at]!);
  if (isNamed || /^(?:subject|person|object|line)$/u.test(type)) add();
  else if (type === 'adj') {
    // "the red light turns on"
    if (!isBoth ? goesOn(reading, at) : EN_WORDS.particle.has(next) && !is(tokens[side.at], 'look')) add();
  } else if (type === 'noun') {
    const isMany = /[^s'u]s$/u.test(lowIn(reading, side.at)) && !is(tokens[side.at], 'person');
    if (isMany && isBoth) return;
    if (!isBoth || goesOn(reading, at)) add();
    else if (!isInClause(reading, at)) out.maybe.push(at);
  } else if (isStarted) {
    const isLast = hasFinite(reading) && !tokens[at + 1];
    if (!isBoth || goesOn(reading, at, false) || isLast) add();
    else out.maybe.push(at);
  }
}
function readPast(reading: Reading, at: number, form: VerbForm, side: Left): void {
  const { tokens, speech } = reading;
  if (side.type === 'subject') return addVerb(reading, at, form);
  if (is(tokens[at], 'adj')) return;
  const isQuality = EN_QUALITIES.has(lowIn(reading, at));
  if (isQuality && !speech.isPast) return;
  const isStarted = side.type === 'start' || side.type === 'conj' || side.type === 'under';
  const isSaid =
    side.type === 'person' || side.type === 'line'
      ? !isQuality || goesOn(reading, at)
      : speech.isPast && !isQuality && (side.type === 'noun' || (isStarted && hasFinite(reading)));
  if (isSaid) addVerb(reading, at, form);
}
/** "they open", "the lights go out", "Ira and Max fight". */
function readBase(reading: Reading, at: number, form: VerbForm, side: Left): void {
  const { tokens, speech, out } = reading;
  const word = lowIn(reading, at);
  const previous = lowIn(reading, side.at);
  const isMany =
    /^(?:they|we|you|i|men|women|people|guests|both|children|feet|teeth|police)$/u.test(previous) ||
    ((side.type === 'noun' || side.type === 'person') &&
      /[^s'u]s$/u.test(previous) &&
      !isName(tokens, side.at, speech)) ||
    ((side.type === 'person' || side.type === 'number') && isPair(tokens, side.at, speech)) ||
    (side.type === 'subject' && previous === 'who');
  if (isMany && side.at === at - 1 - countAdverbs(tokens, side.at, at)) {
    const isLoose = EN_LOOSE_BASE.has(word) || isTagged(tokens[at]!);
    if (!isLoose || side.type === 'subject' || goesOn(reading, at)) addVerb(reading, at, form);
  } else if (/^(?:he|she|it)$/u.test(previous) && /^(?:put|cut|hit|set|let|shut|read)$/u.test(word))
    addVerb(reading, at, form, { isPast: true });
  else if (
    side.type === 'conj' &&
    hasFinite(reading) &&
    lastMany(out.verbs, tokens, speech) &&
    !EN_LOOSE_BASE.has(word) &&
    goesOn(reading, at)
  )
    addVerb(reading, at, form);
}

function englishVerbs(tokens: readonly Token[], speech: Speech, hasSubject: boolean): VerbsFound {
  const out: VerbsFound = { verbs: [], maybe: [] };
  const reading: Reading = { tokens, speech, hasSubject, out, taken: new Set() };
  tokens.forEach((token, at) => {
    if (token.kind !== 'word' || reading.taken.has(at)) return;
    const word = token.low;
    // "3 am"
    if (word === 'am' && is(token, 'time')) return;
    const isBe =
      EN_WORDS.be.has(word) ||
      /^(?:he|she|it|that|there|who|they|we|you|i)'(?:s|re|m)$/u.test(word) ||
      /^(?:isn't|aren't|wasn't|weren't)$/u.test(word);
    if (isBe) return readBe(reading, at);
    if (/^(?:has|have|had)$/u.test(word)) return readHave(reading, at);
    const form = LEXICON.en.verbs.get(word);
    const side = leftOf(reading, at);
    if (side.type === 'helper' && (form ? form.form === 'base' : token.tags.size === 0))
      return addVerb(reading, at, form, { isNot: true });
    if (side.type === 'modal') {
      // "can't find her" is seen, "should leave" is not
      const isNot = /n't$|cannot/u.test(lowIn(reading, side.at));
      const isWish = !/^(?:can't|cannot|couldn't)$/u.test(lowIn(reading, side.at));
      if (!form || form.form === 'base') addVerb(reading, at, form, { isWish, isNot });
      return;
    }
    if (side.type === 'to') return readAfterTo(reading, at, form, side.at);
    if (!form) return readUnknown(reading, at, side);
    if (form.form === 'ing') return readIng(reading, at, form, side);
    if (form.form === 's') return readEndingS(reading, at, form, side);
    if (form.form === 'past') return readPast(reading, at, form, side);
    return readBase(reading, at, form, side);
  });
  out.verbs.sort((a, b) => a.at - b.at);
  return out;
}
const countAdverbs = (tokens: readonly Token[], from: number, to: number) =>
  tokens.slice(from + 1, to).filter((token) => token.kind === 'word').length;
/** "Ira and Max", "Ira (25) and Max (30)", "a man and a woman". */
function isPair(tokens: readonly Token[], at: number, speech: Speech): boolean {
  let k = at;
  while (k > 0 && !/^(?:and|&)$/u.test(tokens[k]!.low)) {
    const token = tokens[k]!;
    if (
      token.kind === 'word' &&
      k !== at &&
      !EN_WORDS.article.has(token.low) &&
      !is(token, 'adj', 'look', 'clothes')
    )
      return false;
    k -= 1;
  }
  if (k <= 0) return false;
  for (let i = k - 1; i >= 0; i -= 1) {
    if (isPersonAt(tokens, i, speech)) return true;
    if (tokens[i]!.kind === 'word' && !/^\d+$/u.test(tokens[i]!.low)) return false;
  }
  return false;
}
/** "They laugh and dance": the verb before belongs to several people. */
const lastMany = (verbs: readonly Verb[], tokens: readonly Token[], speech: Speech): boolean => {
  const verb = verbs.at(-1);
  if (!verb) return false;
  const before = tokens[verb.at - 1];
  return (
    before !== undefined &&
    (/^(?:they|we|you|i|men|women|people|both)$/u.test(before.low) ||
      /[^s'u]s$/u.test(before.low) ||
      isPair(tokens, verb.at - 1, speech))
  );
};

/** Little Russian words: prepositions, particles, conjunctions. */
const RU_PREP = setOf(
  'в во на к ко с со из по у за под подо от ото до о об обо из-за из-под через над перед передо между при про без для около возле мимо вокруг среди сквозь вдоль напротив внутри после кроме ради',
);
const RU_CONJ = setOf('и а но или да то либо');
const RU_UNDER = setOf(
  'когда пока если чтобы что как который которая которое которые которого которую которой котором которым где куда откуда хотя потому поскольку едва словно будто',
);
const RU_SMALL = new Set([
  ...RU_PREP,
  ...RU_CONJ,
  ...RU_UNDER,
  ...setOf(
    'не ни же ли бы вот это этот эта эти этого этой этом тот та те того той том его ее их свой своя свое свои своего своей своим своих свою один одна одно два две три оба обе весь вся все всё каждый самый себя себе собой так такой такая',
  ),
]);
/** They end like verbs in the present and are none. */
const RU_NOT_NOW = setOf(
  'свет цвет рассвет кабинет портрет силуэт букет пакет билет пистолет браслет лет нет привет ответ паркет предмет туалет секрет скелет самолет вертолет полет лед кредит гранит магнит аппетит минут тут институт маршрут салют уют приют парашют халат плакат автомат солдат брат аромат закат салат формат чат аппарат назад гранат ребят пять десять опять взгляд ряд сад яд парад фасад наряд этот тот вот кот живот рот пот лот флот блокнот поворот совет буфет макет жилет дуэт сюжет бюджет интернет поэт атлет балет скат стат зонт кнут плут скит вид щит кит бит ритуал канат мат пират квадрат дипломат адвокат ремонт фронт горизонт',
  'стилет планшет табурет кларнет корсет амулет запрет котлет конфет монет газет ракет планет карет сигарет манжет расчет отчет счет почет зачет налет взлет перелет мед визит бандит лимит хит бисквит шут прут спрут сенат депутат аристократ кандидат результат мандат палат комнат лопат зарплат дат богат виноват женат сват возврат разврат сервант гарнитур рад сразу котят взят снят поднят занят принят смят прижат сжат зажат разбит убит залит пролит забит прибит одет раздет надет согрет накрыт фет омлет пинцет комитет факультет университет этикет турникет авторитет клиент спит-ли эффект объект',
);
/** They end like verbs in the past and are none. */
const RU_NOT_PAST = setOf(
  'стол пол зал угол стул бокал металл кристалл сигнал портал вокзал журнал канал скандал финал подвал орел козел осел котел узел пепел дьявол ангел генерал капитал идеал материал сериал персонал тоннель гол футбол протокол символ чехол дуэль артикул вал балл бал шквал оригинал терминал карнавал зеркал кресел стекол школ сил скал стрел похититель профессионал интеллектуал штурвал перевал провал обвал карнавал интервал перил чернил',
  'школа скала сила игла пила стрела метла смола пчела дела тела села стекла масла числа кресла весла зеркала крыла стекло зеркало тело дело масло кресло горло крыло число весло село одеяло начало покрывало тепло светло мало мыло сало жало кукла свекла юла мгла зола',
  'земли пыли дали роли соли боли мысли капли туфли недели модели постели цели отели петли корабли автомобили водители родители учители зрители жители или если ли вдали издали пули щели качели нули стали скалы кегли сабли рубли шпили мели толпами пассажирали посетители грабители преследователи любители вали али',
);
/** What the end of a word says about its case: these cannot be the subject. */
const RU_OBLIQUE = /(?:у|ю|ой|ей|ою|ею|ом|ем|ами|ями|ах|ях|ов|ев|ам|ям|ым|им|ого|его|ому|ему|ых|их)$/u;
/** «девушку» is «девушка»: the name of a person as the other sentences use it. */
function nominativeOf(low: string): string {
  if (RU_PEOPLE.test(low)) return low;
  // «старушку», «блондинке»: no man ends in two such letters
  if (/[бвгджзлмнпрстфхцчшщ]к(?:у|е|ой)$/u.test(low)) return low.replace(/(?:у|е|ой)$/u, 'а');
  if (/ую$/u.test(low)) return low.replace(/ую$/u, 'ая');
  if (low === 'бывшей') return 'бывшая';
  const stem = low.replace(
    /(?:ами|ями|ого|его|ому|ему|ой|ей|ою|ею|ом|ем|ов|ев|ам|ям|ах|ях|у|ю|а|я|ы|и|е)$/u,
    '',
  );
  // «старушку», «со старушкой»: hers first
  const ends = /(?:ю|[^жцчшщ]ей|[^жцчшщ]ею)$/u.test(low)
    ? ['я', 'а', '']
    : /(?:у|ой|ою|ей|ею)$/u.test(low)
      ? ['а', 'я', '']
      : ['', 'а', 'я'];
  const forms = [
    ...[...ends, 'ь', 'й', 'ец', 'ок', 'ый', 'ий', 'ая'].map((end) => stem + end),
    // «с незнакомцем», «за продавцом»
    stem.replace(/ц$/u, 'ец'),
  ];
  const isShe = (form: string) => /[ая]$/u.test(form) && tagsOf(form, 'ru').has('female');
  const listed = forms.find((form) => RU_PEOPLE.test(form));
  if (listed) return listed;
  if (isRuDoer(low)) return low;
  return (
    forms.find((form) => form !== low && isShe(form)) ??
    forms.find((form) => form !== low && !/[ая]$/u.test(form) && isRuDoer(form)) ??
    low
  );
}
/** The nominative of a person: from the list below, or by its ending; other cases of the same words are objects. */
const isRuDoer = (low: string): boolean =>
  RU_PEOPLE.test(low) ||
  ADJECTIVE_ROLE.test(low) ||
  // «девочка-кукла», «девушка-таксист»
  (low.includes('-') && isRuDoer(low.slice(0, low.indexOf('-')))) ||
  (/[ая]$/u.test(low) && tagsOf(low, 'ru').has('female')) ||
  (low.length > 3 &&
    /(?:[бвгджзклмнпрстфхцчшщй]|ь|ц[аы]|[кг]и|ты|ры|ны|ка|ня|ша|фея|дама|дамы|невеста)$/u.test(low) &&
    !RU_OBLIQUE.test(low) &&
    tagsOf(low, 'ru').has('person'));
/** People whose name is an adjective or a participle. */
const ADJECTIVE_ROLE =
  /^(?:участков|управляющ|рабоч|часов|дежурн|больн|ранен|посыльн|рулев|крестн|нищ|бездомн|заключенн|понят|ведущ|заведующ|присяжн|портн|связн|постов|вожат)(?:ый|ий|ой|ая|ие|ые)$/u;
const RU_PEOPLE = new RegExp(
  `^(?:мужчин[аы]|мужики?|женщин[аы]|девушк[аи]|парень|парни|старики?|старух[аи]|незнакомец|незнакомцы|незнакомк[аи]|гость|гости|люди|человек|толпа|водител[ьи]|невест[аы]|жених|охранники?|официант(?:к[аи]|ы)?|полицейски[йе]|врачи?|доктор|медсестр[аы]|повар|муж|жена|дочь|дочка|сын|братья|брат|сестр[аы]|друг|друзья|подруг[аи]|мать|мама|отец|папа|бабушка|дедушка|дед|бабка|капитан|матросы?|летчик|пилот|пациент(?:ка)?|бизнесмен|босс|адвокат|судья|учитель(?:ница)?|студент(?:ка|ы)?|продавец|продавщица|бармен|таксист(?:ка)?|актриса|актер|модель|танцовщиц[аы]|танцор|боксер|солдаты?|музыканты?|певица|певец|рыбак|монах|художник|художница|кто-то|все|никто|он|она|они|я|мы|ты|вы|следователь|детектив|курьер|сосед(?:ка|и)?|пассажир(?:ка|ы)?|убийца|вор|воры|грабител[ьи]|бандиты?|мафиози|хозяин|хозяйка|начальник|секретар(?:ь|ша|ши)|коллег[аи]|клиент(?:ка|ы)?|директор|миллионер|миллиардер|журналист(?:ка|ы)?|репортер|фотограф|принц|принцесса|королева|король|рыцарь|воины?|шпион(?:ка)?|агенты?|хакер|механик|фермер|свекровь|теща|любовни(?:к|ца)|бывш(?:ая|ий)|пара|тетя|дядя|девочка|мальчик|призрак|ведьма|колдун|хирург|пожарный|тренер|игрок|дилер|крупье|свидетель|преступник|телохранител[ьи]|горничная|швейцар|служанка|слуга|министр|президент|силуэт|фигура|зрители|посетители|прохож(?:ий|ие|ая)|подозреваем(?:ый|ая)|обвиняем(?:ый|ая)|пострадавш(?:ий|ая)|близнецы)$`,
  'u',
);

/** «Дверь открыта», «комната пуста»: a sentence without a verb that shows something all the same. */
const RU_SHORT =
  /^(?:(?:при|от|за)?открыт|закрыт|заперт|разбит|сломан|выключен|включен|перевернут|залит|пуст|полон|полн|мертв|убит|ранен|связан|привязан|спрятан|разорван|порван|накрыт|заклеен|выбит|взломан|подписан|распахнут|исписан|усыпан|разбросан)[аоы]?$/u;

function russianVerbs(tokens: readonly Token[], speech: Speech): VerbsFound {
  const out: VerbsFound = { verbs: [], maybe: [] };
  const word = (at: number) => (tokens[at]?.kind === 'word' ? tokens[at]!.low : '');
  /** «крутит штурвал»: behind a verb in the same clause stands a thing, not a second verb. */
  const isBehindVerb = (at: number): boolean => {
    for (let k = at - 1; k >= 0 && word(k) !== '' && !RU_CONJ.has(word(k)) && !RU_UNDER.has(word(k)); k -= 1)
      if (out.verbs.some((verb) => verb.at === k)) return true;
    return false;
  };
  tokens.forEach((token, at) => {
    const low = token.low;
    if (token.kind !== 'word' || low.length < 2) return;
    const add = (form: VerbForm | null, extra: Partial<Verb> = {}) =>
      out.verbs.push({
        at,
        from: 0,
        cls: 'OTHER',
        classes: form?.classes ?? [],
        base: form?.base ?? low.slice(0, 5),
        isPast: false,
        isNot: word(at - 1) === 'не',
        isWish: false,
        under: null,
        isIng: false,
        subject: NOBODY,
        ...extra,
      });
    if (/^(?:был|была|было|были|есть)$/u.test(low))
      return void add(null, { cls: 'STATE', isPast: low !== 'есть' });
    if (RU_SHORT.test(low) && !RU_PREP.has(word(at - 1)) && at > 0) return void add(null, { cls: 'STATE' });
    // «Комната заставлена портретами»
    const isDone =
      token.tags.size === 0 &&
      low.length > 6 &&
      /(?:[еая]н|ят)[аоы]$/u.test(low) &&
      at > 0 &&
      is(tokens[at - 1], 'room', 'thing', 'big', 'small', 'furniture', 'building', 'house') &&
      !RU_PREP.has(word(at - 2));
    if (isDone) return void add(null, { cls: 'STATE' });
    if (low === 'нет') return void add(null, { cls: 'STATE', isNot: true });
    if (/^слыш(?:ен|на|но|ны)$/u.test(low)) return void add(russianStem('слышно'));
    if (RU_SMALL.has(low) || RU_NOT_NOW.has(low) || RU_NOT_PAST.has(low) || low.length < 3) return;
    if (isName(tokens, at, speech)) return;
    const isMe = /^(?:я|мы|ты|вы)$/u.test(word(at - 1));
    const isNow =
      /(?:[еи]т|[уюая]т)(?:ся)?$/u.test(low) ||
      (isMe && /(?:у|ю|ем|им|ешь|ишь|ете|ите)(?:сь|ся)?$/u.test(low));
    const isPast =
      !isNow &&
      /[аеиоуыюя](?:л|ла|ло|ли)(?:сь|ся)?$|(?:шел|шла|шло|шли|лег|легла|сел|мог|могла)(?:ся|сь)?$/u.test(low);
    if (!isNow && !isPast) return;
    if (RU_PREP.has(word(at - 1)) && !/^(?:по|внутри|вокруг|рядом|напротив|мимо|после)$/u.test(word(at - 1)))
      return;
    const stem = russianStem(low);
    // «на приборной панели»
    const isNounBehind = RU_PREP.has(word(at - 2)) && /(?:ой|ей|ых|их|ую|юю)$/u.test(word(at - 1));
    if (isPast && !stem && isNounBehind) return;
    if (isPast && !stem) {
      const near = [at - 1, at + 1].some((k) => isRuDoer(word(k)) || isName(tokens, k, speech));
      if (near && token.tags.size === 0) add(null, { isPast });
      else if (token.tags.size === 0 && low.length > 4 && !isBehindVerb(at)) out.maybe.push(at);
      return;
    }
    // «открыт», «взят» have no such ending; a noun with one stands behind a quality: «чёрный кабриолет»
    if (!stem && /(?:ый|ий|ой|ого|ому|ым|им)$/u.test(word(at - 1))) return;
    if (!stem && (token.tags.size > 0 || low.length < 5)) return;
    add(stem, { isPast });
  });
  // «начинает плакать», «хочет уйти»
  for (const verb of out.verbs) {
    const next = tokens
      .slice(verb.at + 1, verb.at + 4)
      .findIndex(({ low }) => /(?:ть|ти|чь)(?:ся)?$/u.test(low));
    if (next < 0) continue;
    const inner = russianStem(tokens[verb.at + 1 + next]!.low);
    if (/^(?:начин|начал|стал|стан|прин|продолжа|приня)/u.test(word(verb.at)))
      Object.assign(verb, inner && { base: inner.base, classes: inner.classes });
    else if (/^(?:хоч|хот|пыта|соби|мож|мог|долж|реша|реши)/u.test(word(verb.at))) verb.isWish = true;
  }
  return out;
}

/** Verbs with their class, their subject and the word they depend on. */
function verbsOf(tokens: readonly Token[], speech: Speech, hasSubject = false): VerbsFound {
  const found =
    speech.lang === 'en' ? englishVerbs(tokens, speech, hasSubject) : russianVerbs(tokens, speech);
  let start = 0;
  let before: Verb | null = null;
  for (const verb of found.verbs) {
    if (verb.isIng) continue;
    const { from, under } = clauseStart(tokens, start, verb.at, speech.lang);
    verb.under = under;
    verb.from = from;
    verb.subject = subjectOf(tokens, from, verb, before, speech);
    verb.cls = classOf(verb, tokens, speech);
    start = verb.at + 1;
    before = verb;
  }
  for (const verb of found.verbs.filter(({ isIng }) => isIng)) {
    verb.subject = subjectOf(tokens, 0, verb, null, speech);
    verb.cls = classOf(verb, tokens, speech);
  }
  return found;
}

/** The clause of a verb begins behind the last comma, dash or little word between it and the verb before. */
function clauseStart(
  tokens: readonly Token[],
  start: number,
  at: number,
  lang: Lang,
): { from: number; under: string | null } {
  const joins = lang === 'en' ? EN_WORDS.conj : RU_CONJ;
  const unders = lang === 'en' ? EN_WORDS.under : RU_UNDER;
  let from = start;
  let under: string | null = null;
  for (let k = start; k < at; k += 1) {
    const { kind, low, text } = tokens[k]!;
    if (kind === 'line') from = k + 1;
    else if (kind === 'mark') {
      if (/^[,:;—–(.!?…-]$/u.test(text)) {
        from = k + 1;
        under = null;
      }
    } else if (unders.has(low)) {
      const isPointing =
        lang === 'en'
          ? low === 'that' && k === from
          : /^(?:как|что)$/u.test(low) && k === start && start === 0;
      if (isPointing) continue;
      // "like", "as", «как» before a noun only compare
      from = k + 1;
      under = low;
    } else if (joins.has(low)) {
      const isPairOfPeople = lang === 'en' && low === 'and' && k > from && isPairAhead(tokens, at);
      if (isPairOfPeople) continue;
      from = k + 1;
      under = null;
    }
  }
  return { from, under };
}
/** "Ira and Max fight": the word behind «and» and the one before share the verb. */
const isPairAhead = (tokens: readonly Token[], verb: number): boolean =>
  LEXICON.en.verbs.get(tokens[verb]!.low)?.form === 'base' && !/s$/u.test(tokens[verb - 1]?.low ?? '');

function isGoverned(tokens: readonly Token[], at: number, from: number, speech: Speech): boolean {
  const { lang } = speech;
  if (lang === 'en' && EN_WORDS.subject.has(tokens[at]!.low)) return false;
  if (
    lang === 'en' &&
    /^(?:everyone|everybody|someone|somebody|nobody)$/u.test(tokens[at]!.low) &&
    !EN_WORDS.prep.has(tokens[at - 1]?.low ?? '')
  )
    return false;
  for (let k = at - 1; k >= Math.max(from, at - 5); k -= 1) {
    const { kind, low, tags, text } = tokens[k]!;
    if (kind !== 'word') return false;
    // «Внутри Вера…»: "inside", and Vera does something
    if (
      lang === 'ru' &&
      /^(?:внутри|вокруг|напротив|рядом|мимо)$/u.test(low) &&
      (isRuDoer(tokens[at]!.low) || NAME_SETS.any.has(tokens[at]!.low))
    )
      return false;
    if (lang === 'en' ? EN_WORDS.prep.has(low) : RU_PREP.has(low)) return true;
    const isInside =
      lang === 'en'
        ? EN_WORDS.article.has(low) ||
          EN_WORDS.owner.has(low) ||
          EN_WORDS.number.has(low) ||
          /'s$/u.test(low) ||
          tags.has('adj') ||
          !EN_WORDS.article.has(tokens[k + 1]!.low)
        : /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ым|им|ом|ем|ую|юю|ых|их|ей)$/u.test(low) ||
          RU_SMALL.has(low);
    const next = tokens[k + 1]!.low;
    if (
      lang === 'en' &&
      (EN_WORDS.article.has(next) || EN_WORDS.number.has(next) || EN_WORDS.owner.has(next))
    )
      return false;
    if (!isInside) return false;
    if (lang === 'en' && !tags.has('adj') && isUpperText(text) && isName(tokens, k, speech)) return false;
  }
  return false;
}

function subjectOf(
  tokens: readonly Token[],
  from: number,
  verb: Verb,
  before: Verb | null,
  speech: Speech,
): Subject {
  const { lang } = speech;
  let thing = -1;
  // «в конце зала»: a noun behind another one that hangs on a preposition is hardly the subject
  let isWeak = false;
  for (let k = from; k < verb.at; k += 1) {
    const token = tokens[k]!;
    if (token.kind !== 'word') continue;
    if (lang === 'en' && /^(?:he|she|they|we|you|i|it|that|there)'/u.test(token.low))
      return { kind: /^(?:it|that|there)/u.test(token.low) ? 'thing' : 'person', at: k, isSame: false };
    if (isGoverned(tokens, k, from, speech)) continue;
    // "the man's hand", «рука мужчины»: the thing is the subject
    const isOwner =
      thing >= 0 && lang === 'ru' && token.low !== 'все' && !/^(?:он|она|они|кто-то)$/u.test(token.low);
    if (!isOwner && isDoerAt(tokens, k, verb, speech)) return { kind: 'person', at: k, isSame: false };
    if (!isSubjectNoun(token, lang)) {
      if (lang === 'en' && token.low === 'it') return { kind: 'thing', at: k, isSame: false };
    } else if (lang === 'ru') {
      if (thing >= 0) continue;
      isWeak = isGoverned(tokens, k - 1, from, speech);
      thing = k;
      // English: the last noun before the verb is the head ("the elevator door opens")
    } else if (thing < 0 || !brokenOff(tokens, thing, k)) thing = k;
  }
  const own: Subject | null =
    thing >= 0 ? { kind: kindOfNoun(tokens[thing]), at: thing, isSame: false } : null;
  if (own && !isWeak) return own;
  const behind = subjectBehind(tokens, from, verb, before, own !== null, speech);
  if (behind) return behind;
  if (own) return own;
  if (before) return { ...before.subject, isSame: true };
  // "Alex, tall and tired, opens": the first person of the sentence
  const at = tokens.findIndex(
    ({ kind }, k) =>
      k < verb.at &&
      kind === 'word' &&
      isDoerAt(tokens, k, verb, speech) &&
      !isGoverned(tokens, k, 0, speech),
  );
  return at >= 0 ? { kind: 'person', at, isSame: false } : NOBODY;
}

/** A person in the form of the one who does it. */
function isDoerAt(tokens: readonly Token[], k: number, verb: Verb, speech: Speech): boolean {
  const { low } = tokens[k]!;
  const next = tokens[k + 1];
  if (speech.lang === 'en')
    return (
      !isOnlyKind(tokens, k) &&
      (isPersonAt(tokens, k, speech) || EN_WORDS.subject.has(low)) &&
      low !== 'it' &&
      !/'s$/u.test(low)
    );
  // «все свечи», not everybody
  const isAllOf =
    low === 'все' && is(next, 'thing', 'small', 'big', 'light', 'furniture') && !is(next, 'person');
  const isFormer = /^бывш/u.test(low) && is(next, 'person');
  if (isRuDoer(low) && !isFormer && !isAllOf) return true;
  const isOne =
    /^(?:двое|трое|четверо)$/u.test(low) ||
    next?.low === 'из' ||
    k + 1 === verb.at ||
    is(next, 'person', 'adverb');
  if (RU_ONES.test(low) && isOne) return true;
  return isName(tokens, k, speech) && isNominative(tokens[k]!, speech);
}

/** A noun that can be what the sentence is about. */
function isSubjectNoun({ low, tags }: Token, lang: Lang): boolean {
  if (lang === 'en')
    return (
      !isFunctionWord(low, 'en') &&
      !(tags.has('adverb') && tags.size === 1) &&
      !/ly$/u.test(low) &&
      low !== 'one'
    );
  const isAdjective =
    low.length > 3 && /(?:ый|ий|ая|яя|ое|ее|ые|ие|я|в)$/u.test(low) && !/[еая]ние$/u.test(low);
  return (
    !RU_SMALL.has(low) &&
    !tags.has('adverb') &&
    !tags.has('time') &&
    !RU_OBLIQUE.test(low) &&
    // «пустыня», «кухня», but not «сидя»
    (!isAdjective || (/[^ая]я$/u.test(low) && tags.size > 0))
  );
}

/** «выходит Марк», "says Vera", "there stands a man". */
function subjectBehind(
  tokens: readonly Token[],
  from: number,
  verb: Verb,
  before: Verb | null,
  hasThing: boolean,
  speech: Speech,
): Subject | null {
  const { lang } = speech;
  const isStanding =
    /^(?:STATE|BODY|OBJECT|SOUND|SPEECH|AMBIENT|WEATHER|OTHER)$/u.test(verb.classes[0] ?? 'OTHER') ||
    // «Тут звонит телефон»
    verb.classes.some((cls) => cls === 'SOUND' || cls === 'AMBIENT');
  const isTurned =
    before === null &&
    isStanding &&
    /^(?:there|here|then|says|asks|whispers|shouts)$/u.test(tokens[from]?.low ?? tokens[verb.at]!.low);
  if (lang === 'en' && !isTurned && tokens[verb.at - 1]?.kind !== 'line') return null;
  const { low } = tokens[verb.at]!;
  // «поворачивает ключ»: whoever turns it was named before
  const isIntransitive = /ся$/u.test(low) || (isStanding && !(before !== null && RU_TRANSITIVE.test(low)));
  // «отпускает руку невесты»: the doer was named before, the other one is not the subject
  const isObject = lang === 'ru' && before !== null && !isIntransitive;
  for (let k = verb.at + 1; k < tokens.length; k += 1) {
    const token = tokens[k]!;
    if (token.kind !== 'word' || RU_CONJ.has(token.low) || EN_WORDS.conj.has(token.low)) return null;
    if (isGoverned(tokens, k, verb.at + 1, speech)) continue;
    if (!isObject && isDoerAt(tokens, k, verb, speech)) return { kind: 'person', at: k, isSame: false };
    const isThing =
      !is(token, 'person') &&
      !RU_SMALL.has(token.low) &&
      !token.tags.has('adverb') &&
      !RU_OBLIQUE.test(token.low) &&
      !/(?:ый|ий|ая|яя|ое|ее|ые|ие)$/u.test(token.low);
    if (lang === 'ru' && isIntransitive && !hasThing && isThing)
      return { kind: kindOfNoun(token), at: k, isSame: false };
  }
  return null;
}
/** With «-ся» the thing does it, without «-ся» somebody does it to the thing. */
const RU_TRANSITIVE =
  /^(?:повор|поверн|отвод|отвел|отвед|закаты|откры|закры|разбив|разбил|лома|остан|включ|выключ|подним|подня|опуск|зажиг|зажег|завод|двига|крут|разры|разорв|захлоп|распах)/u;
/** «Марк», not «Марку»: the one who does it. */
const isNominative = ({ low }: Token, { names }: Speech): boolean =>
  NAME_SETS.any.has(low) || (names.has(low) && !/(?:у|ю|ом|ем|ой|ою|е|ами)$/u.test(low));
/** A preposition or a comma between two nouns: the first one is the head ("the light of the phone"). */
const brokenOff = (tokens: readonly Token[], from: number, to: number): boolean =>
  tokens.slice(from + 1, to).some(({ kind, low }) => kind !== 'word' || EN_WORDS.prep.has(low));

/** "She rides in a taxi", «едет в лимузине»: she sits there, the driving is not hers. */
const isRidden = ({ at, base }: Verb, tokens: readonly Token[], lang: Lang): boolean =>
  (lang === 'en' ? /^ride$/u : /^(?:ед|ехал)/u).test(base) &&
  tokens
    .slice(at + 1, at + 6)
    .some(
      (token, k, own) =>
        is(token, 'car', 'bus', 'train', 'plane') &&
        own.slice(0, k).some(({ low }) => /^(?:in|on|в|во)$/u.test(low)),
    );

const FACE_PART = setOf(
  'eye eyes gaze face expression smile lips mouth tear tears глаза глаз взгляд лицо губы улыбка слеза слезы выражение',
);
const FOOT_PART = setOf('foot feet shoes heels boots leg legs ноги нога туфли ботинки');

/** "Rain runs down the windshield", «дождь стучит по крыше»: still only the weather. */
const isRunning = (subject: string, base: string): boolean =>
  /^(?:rain|snow|sleet|hail|дожд|ливень|ливня|снег|град$)/u.test(subject) &&
  /^(?:run|stream|slide|trickle|roll|beat|drum|hit|lash|hammer|tap|теч|стек|бег|беж|бьет|бить|стуч|бараб|хлещ|кап)/u.test(
    base,
  );

/** A verb can show several things; the subject decides. */
function classOf(verb: Verb, tokens: readonly Token[], { lang }: Speech): VerbClass {
  if (verb.cls !== 'OTHER') return verb.cls;
  const { classes } = verb;
  const { kind, at } = verb.subject;
  const first = classes[0] ?? 'OTHER';
  const subject = tokens[at];
  const text = tokens[verb.at]!.low;
  if (is(subject, 'weather') && (classes.includes('WEATHER') || isRunning(subject!.low, verb.base)))
    return 'WEATHER';
  if (is(subject, 'mood') && !is(subject, 'person')) return 'MOOD';
  if (kind === 'person' || kind === 'animal' || kind === 'none') {
    if (lang === 'ru' && /^находится|^находятся/u.test(text)) return 'STATE';
    if (isRidden(verb, tokens, lang)) return 'STATE';
    if (lang === 'ru' && /^(?:поднимается|поднимаются|опускается)$/u.test(text)) return 'BODY';
    if (lang === 'ru' && /^меня(?:ется|ются)/u.test(text)) return 'FACE';
    // "raises her eyes", «поднимает глаза»
    const isGaze =
      /^(?:raise|lower|lift|подним|подня|опуск|опуст|отвод)/u.test(verb.base) &&
      tokens.slice(verb.at + 1, verb.at + 3).some(({ low }) => FACE_PART.has(low));
    if (isGaze) return 'FACE';
    const own = classes.filter((cls) => !['OBJECT', 'MOOD', 'WEATHER', 'SOUND', 'AMBIENT'].includes(cls));
    return (
      own[0] ??
      (first === 'SOUND' && kind === 'person'
        ? 'SPEECH'
        : first === 'OBJECT' || first === 'AMBIENT'
          ? 'BODY'
          : first)
    );
  }
  if (is(subject, 'part')) {
    if (FACE_PART.has(subject!.low)) return 'FACE';
    if (FOOT_PART.has(subject!.low)) return 'BODY';
    return classes.includes('HAND') || classes.length === 0 ? 'HAND' : first === 'STATE' ? 'STATE' : first;
  }
  if (is(subject, 'light', 'small') && classes.includes('AMBIENT')) return 'AMBIENT';
  for (const cls of ['SOUND', 'AMBIENT', 'STATE'] as const) if (classes.includes(cls)) return cls;
  if (/^(?:music|song|melody|музыка|песня|мелодия|звук|sound|alarm|сирена|siren)$/u.test(subject?.low ?? ''))
    return 'SOUND';
  if (first === 'SPEECH' && kind === 'voice') return 'SPEECH';
  if (/^(?:look|feel|seem)$/u.test(verb.base)) return 'STATE';
  return first === 'OTHER' ? 'OTHER' : 'OBJECT';
}

// ---- people ----------------------------------------------------------------------------------------------------------

interface Person {
  /** How the text calls the person: "Alex", "the man", «жених». */
  name: string;
  key: string;
  /** «Невеста Соня» is called «невеста» further down. */
  role: string | null;
  look: string;
  sex: 'f' | 'm' | null;
  isNamed: boolean;
}
interface Cast {
  people: Person[];
  /** Everybody who was mentioned, also without a look. The key of a pronoun nobody can resolve is the pronoun. */
  seen: Map<string, Person>;
  him: string | null;
  her: string | null;
}

/** A part of a sentence between commas, with the mark behind it. */
interface Part {
  tokens: Token[];
  mark: Token | null;
}
function partsOf(tokens: readonly Token[], marks = /^,$/u): Part[] {
  const out: Part[] = [{ tokens: [], mark: null }];
  for (const token of tokens)
    if (token.kind === 'mark' && marks.test(token.text)) {
      out.at(-1)!.mark = token;
      out.push({ tokens: [], mark: null });
    } else out.at(-1)!.tokens.push(token);
  return out.filter(({ tokens: own, mark }, i) => own.length > 0 || (mark && i > 0));
}
const joinParts = (parts: readonly Part[]): Token[] =>
  parts.flatMap(({ tokens, mark }, i) => [...tokens, ...(mark && i < parts.length - 1 ? [mark] : [])]);

const sexOfWord = (token: Token, lang: Lang): Person['sex'] => {
  const { low } = token;
  if (/^(?:he|his|him|himself|он|его|ему|него|нему|ним)$/u.test(low)) return 'm';
  if (/^(?:she|her|hers|herself|она|ее|ей|нее|ней)$/u.test(low)) return 'f';
  if (is(token, 'female') !== is(token, 'male')) return is(token, 'female') ? 'f' : 'm';
  if (NAME_SETS.female.has(low) !== NAME_SETS.male.has(low)) return NAME_SETS.female.has(low) ? 'f' : 'm';
  if (
    is(token, 'person') &&
    lang === 'ru' &&
    isRuDoer(low) &&
    !/^(?:все|всех|всем|всеми|никто|кто-то|люди|пара|толпа|жертва|модель|судья|врач|доктор)$/u.test(low)
  )
    return /^(?:судья|слуга|юноша|дядя|дедуля)$/u.test(low)
      ? 'm'
      : /(?:а|я|мать|дочь|леди|миссис)$/u.test(low)
        ? 'f'
        : /[бвгджзйклмнпрстфхцчшщь]$/u.test(low)
          ? 'm'
          : null;
  if (is(token, 'person')) return null;
  if (lang === 'ru') return /[ая]$/u.test(low) ? 'f' : /[бвгджзйклмнпрстфхцчшщ]$/u.test(low) ? 'm' : null;
  return /(?:a|ette|elle|ine)$/u.test(low) ? 'f' : null;
};
function sexOfLook(tokens: readonly Token[], fallback: Person['sex']): Person['sex'] {
  // "her bodyguard": whose he is does not tell what he is
  const words = tokens.filter(
    ({ low }) => !NAME_SETS.any.has(low) && !/^(?:her|his|hers|ее|его)$/u.test(low),
  );
  const isShe = has(words, 'female');
  const isHe = has(words, 'male');
  return isShe === isHe ? fallback : isShe ? 'f' : 'm';
}

/** «Марку», «Марком»: the name in another case. */
function isCaseOf(word: string, name: string): boolean {
  if (word === name) return true;
  const stem = name.replace(/[аяйьо]$/u, '');
  return (
    stem.length > 1 &&
    word.startsWith(stem) &&
    /^(?:а|я|у|ю|ом|ем|ой|ей|е|и|ы|ью|ью|ией|ии|ию)$/u.test(word.slice(stem.length))
  );
}

/** Several people at once: "guards", «двое незнакомцев». No "he" means them. */
const isMany = (low: string, lang: Lang): boolean =>
  lang === 'en'
    ? /(?:men|women|children|people|guests|crowd|couple|family|everyone|everybody|[^s]s)$/u.test(low)
    : /^(?:двое|трое|четверо|оба|обе|люд\p{L}+|дет\p{L}+|гост[ией]\p{L}*|друзь\p{L}+|вс[ех]\p{L}*|пар[аыуе]|толп\p{L}+)$|(?:цев|ов|ев|цы|сты|оры|еры|нты|аты|ками|ами)$/u.test(
        low,
      );

/** Who a word means; null when it is nobody. */
function whoIs(tokens: readonly Token[], at: number, cast: Cast, speech: Speech): Person | null {
  const token = tokens[at];
  if (!token || token.kind !== 'word') return null;
  const { lang } = speech;
  const low = token.low.replace(/'(?:s|re|m)$/u, '');
  // «Бизнесмен Тимур», "detective Miller": one person
  const named = tokens[at + 1];
  if (
    is(token, 'person') &&
    named?.gap === ' ' &&
    !isName(tokens, at, speech) &&
    !/'s$/u.test(token.low) &&
    isName(tokens, at + 1, speech)
  ) {
    const person = whoIs(tokens, at + 1, cast, speech);
    if (person && person.isNamed) person.role ??= token.text;
    return person;
  }
  const known = (key: string, make: () => Omit<Person, 'key'>): Person => {
    const old = cast.seen.get(key);
    if (old) return old;
    const person = { key, ...make() };
    cast.seen.set(key, person);
    return person;
  };
  const pronoun = /^(?:he|his|him|himself|он|его|ему|него|нему|ним)$/u.test(low)
    ? 'm'
    : /^(?:she|her|hers|herself|она|ее|ей|нее|ней)$/u.test(low)
      ? 'f'
      : null;
  if (pronoun) {
    const key = pronoun === 'm' ? cast.him : cast.her;
    // the only one in the story: "Captain Harris reads. He…"
    const others = [...cast.seen.values()].filter(
      (own) =>
        own.sex !== (pronoun === 'm' ? 'f' : 'm') &&
        (own.isNamed ||
          !(isMany(plain(own.name), lang) || /^(?:they|them|они|someone|somebody|кто-то)$/u.test(own.key))),
    );
    if (key === null && others.length === 1 && others[0]!.sex === null) {
      others[0]!.sex = pronoun;
      return others[0]!;
    }
    const last = key === null ? undefined : cast.seen.get(key);
    const self = lang === 'en' ? (pronoun === 'm' ? 'he' : 'she') : pronoun === 'm' ? 'он' : 'она';
    // "She sits in a limousine. The driver waits. She…": still the same nameless woman
    return last ?? known(self, () => ({ name: self, role: null, look: '', sex: pronoun, isNamed: false }));
  }
  if (/^(?:they|them|their|они|их|им|we|us|мы|нас)$/u.test(low))
    return { key: low, name: low, role: null, look: '', sex: null, isNamed: false };
  if (isName(tokens, at, speech) || [...speech.names].some((name) => lang === 'ru' && isCaseOf(low, name))) {
    const name =
      [...speech.names].find((own) => (lang === 'ru' ? isCaseOf(low, own) : own === low)) ??
      (lang === 'ru' ? nominativeName(low) : null) ??
      low;
    return known(name, () => ({
      name: name === low ? inSmall(token.text.replace(/['’]s$/u, '')) : cap(name),
      role: null,
      look: '',
      sex: sexOfWord({ ...token, low: name, tags: tagsOf(name, lang) }, lang),
      isNamed: true,
    }));
  }
  if (!is(token, 'person')) return null;
  const inRole = [...cast.seen.values()].find(({ role }) => role !== null && isCaseOf(low, plain(role)));
  if (inRole) return inRole;
  // "the older one", "the other man"
  const which =
    lang === 'en'
      ? wordBefore(tokens, at, /^(?:older|younger|other|second|first|third|old|young|another)$/u)
      : '';
  const key = `${which}${which ? ' ' : ''}${lang === 'en' ? low.replace(/men$/u, 'man') : low.slice(0, 5)}`;
  return known(key, () => ({
    name:
      lang === 'en'
        ? `the ${which ? `${which === 'another' ? 'other' : which} ` : ''}${low}`
        : nominativeOf(
            // «напротив богатого мужчины», «письмо женщины»: one, and not many
            /[ыи]$/u.test(low) &&
              at > 0 &&
              (isRuNoun(tokens[at - 1]!) || /(?:ого|его)$/u.test(tokens[at - 1]!.low))
              ? low.replace(/[ыи]$/u, 'а')
              : low,
          ),
    role: null,
    look: '',
    sex: isMany(low, lang) ? null : sexOfWord(token, lang),
    isNamed: false,
  }));
}
const wordBefore = (tokens: readonly Token[], at: number, words: RegExp): string => {
  const low = tokens[at - 1]?.low ?? '';
  return words.test(low) ? low : '';
};
function remember(person: Person | null, cast: Cast): void {
  if (!person || !cast.seen.has(person.key)) return;
  if (person.sex === 'f') cast.her = person.key;
  else if (person.sex === 'm') cast.him = person.key;
}

const isAge = (tokens: readonly Token[]): boolean => {
  const words = wordsIn(tokens);
  const text = words.map(({ low }) => low).join(' ');
  return (
    /(?:^|\s)\d{1,3}(?:-?year-old| years? old| лет| год(?:а)?|-летн\p{L}+)(?:\s|$)/u.test(text) ||
    /^(?:aged? )?\d{2}$/u.test(text) ||
    /^(?:both )?(?:in (?:his|her|their) )?(?:early |mid |late |mid-|late-|early-)?(?:twenties|thirties|forties|fifties|sixties|[2-7]0s)$/u.test(
      text,
    )
  );
};
/** Age, hair, clothes, without a verb of its own. */
function isLook(tokens: readonly Token[], speech: Speech): boolean {
  if (!has(tokens, 'look', 'clothes') && !isAge(tokens)) return false;
  const { verbs, maybe } = verbsOf(tokens, speech, true);
  if (
    maybe.length > 0 ||
    verbs.some(
      ({ isIng, base, cls }) => !isIng || !/^(?:wear|dress|have|hold)$/u.test(base) || cls === 'SPEECH',
    )
  )
    return false;
  return (
    !has(tokens, 'style', 'format', 'car', 'house', 'building', 'open') ||
    isAge(tokens) ||
    has(tokens, 'clothes')
  );
}

/** The name at the end of a part: «Мафиозный босс Рустам», "Detective Ray". */
/** "two friends, Theo and Priya, both in their thirties, walk": one subject, and its verb is behind the last comma. */
function withPair(tokens: readonly Token[], { lang, shared }: Story): readonly Token[] {
  if (lang !== 'en') return tokens;
  const at = tokens.findIndex(
    ({ text }, k) =>
      text === ',' &&
      is(tokens[k - 1], 'person') &&
      isMany(tokens[k - 1]!.low, 'en') &&
      isUpper(tokens[k + 1]) &&
      tokens[k + 2]?.low === 'and' &&
      isUpper(tokens[k + 3]) &&
      tokens[k + 4]?.text === ',',
  );
  if (at < 0) return tokens;
  const pair = tokens.slice(at + 1, at + 4);
  const rest = tokens.slice(at + 5);
  const look = partsOf(rest)[0]?.tokens ?? [];
  if (!isAge(look)) return [...tokens.slice(0, at), ...pair, ...rest];
  addTo(shared.style, `${showOf(pair)}: ${showOf(look)}`);
  return [...tokens.slice(0, at), ...pair, ...rest.slice(rest.findIndex(({ text }) => text === ',') + 1)];
}
function nameAtEnd(tokens: readonly Token[], speech: Speech): { at: number; role: Token | null } | null {
  let at = tokens.length;
  while (at > 0) {
    const token = tokens[at - 1]!;
    const isKnown = NAME_SETS.any.has(token.low) || speech.names.has(token.low);
    const isFree =
      token.tags.size === 0 && !isFunctionWord(token.low, speech.lang) && /^\p{Lu}\p{Ll}/u.test(token.text);
    if (token.kind !== 'word' || !isUpper(token) || !(isKnown || isFree)) break;
    at -= 1;
  }
  if (at === tokens.length) return null;
  const role = tokens[at - 1];
  return { at, role: role && is(role, 'person') ? role : null };
}

const NOT_A_ROLE = /^(?:he|she|they|someone|somebody|nobody|он|она|они|кто-то|никто|все|everyone|both|one)$/u;

/**
 * Takes the looks out of a sentence: "Alex, a 27-year-old man, in a black suit, opens the door" leaves "Alex opens the door".
 * `isIntro`: the sentence stands behind «Герой:», so what is not known belongs to the look as well.
 */
function takePeople(tokens: readonly Token[], speech: Speech, cast: Cast, isIntro = false): Token[] {
  const parts = partsOf(tokens, isIntro ? /^[,;()—–:-]$/u : /^[,()]$/u);
  const kept: Part[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const { tokens: own, mark } = parts[i]!;
    const named = nameAtEnd(own, speech);
    const last = own.at(-1);
    const isNoun =
      !named &&
      last !== undefined &&
      wordsIn(own).length <= 4 &&
      is(last, 'person') &&
      !NOT_A_ROLE.test(last.low) &&
      !isGoverned(own, own.length - 1, 0, speech) &&
      verbsOf(own, speech).verbs.length === 0;
    const next = parts[i + 1]?.tokens ?? [];
    // «У печи сидит дед, 70 лет, белая борода»
    const isAged =
      !named && last !== undefined && is(last, 'person') && isAge(next) && !NOT_A_ROLE.test(last.low);
    if ((!named && !isNoun && !isAged) || !isLook(next, speech)) {
      kept.push(parts[i]!);
      continue;
    }
    const role = named?.role ?? null;
    const nameTokens = named ? own.slice(named.at) : isNoun ? own : own.slice(-1);
    // "Marcus, now in a worn jacket, waits": his first look holds, the new one is told where it is seen
    if (whoIs(nameTokens, named ? 0 : nameTokens.length - 1, cast, speech)?.look) {
      kept.push(parts[i]!);
      continue;
    }
    let end = i + 1;
    const look: Token[][] = [];
    let hasAge = false;
    while (end < parts.length) {
      const part = parts[end]!.tokens;
      const isMore = hasAge || isIntro;
      const isPlain =
        isMore &&
        part.length > 0 &&
        verbsOf(part, speech, true).verbs.every(({ isIng }) => isIng) &&
        !nameAtEnd(part, speech) &&
        wordsIn(part).length <= 7 &&
        (['LOOK', 'OTHER'].includes(kindOf(part)) ||
          (isIntro && wordsIn(part).length <= 3 && !isAtPlace(part)));
      if (!isLook(part, speech) && !isPlain) break;
      hasAge ||= isAge(part);
      look.push(part);
      end += 1;
    }
    const noun = named ? named.at - (role ? 1 : 0) : own.length - 1;
    const first = role || !named ? qualitiesFrom(own, noun, speech.lang) : noun;
    const qualities = lower(showOf(own.slice(first, noun)));
    const words = look.map((part) => showOf(part)).join(', ');
    addPerson(nameTokens, role, qualities, words, look.flat(), Boolean(named), speech, cast);
    // the name stays in the sentence; what follows is its verb again
    let start = named ? named.at - (role ? 1 : 0) : isNoun ? 0 : own.length - 1;
    // "Her husband Marcus": whose husband he is stays in the sentence
    const isOwned = role !== null && isOwner(own[first - 1]);
    if (isOwned) start += 1;
    // «Мафиозный босс Рустам»: the quality goes with the role
    if (role && !isOwned) start = first > 0 && EN_WORDS.article.has(own[first - 1]!.low) ? first - 1 : first;
    const before = own.slice(0, start);
    const nextPart = parts[end];
    const ending = parts[end - 1]!.mark;
    const goesOn = nextPart !== undefined && ending !== null && startsWithVerb(nextPart.tokens, speech);
    const name = [...before, ...nameTokens];
    if (goesOn && nextPart) {
      parts[end] = {
        tokens: [
          ...name,
          ...nextPart.tokens.map((token, n) => (n === 0 ? { ...token, gap: ' ' as const } : token)),
        ],
        mark: nextPart.mark,
      };
      i = end - 1;
    } else {
      // «Внутри лимузина Анна, 30 лет»: the place stays, the person is known now
      const isPlace =
        before.length > 1 &&
        mark?.text === ',' &&
        (speech.lang === 'en' ? EN_WORDS.prep : RU_PREP).has(before[0]!.low) &&
        verbsOf(name, speech).verbs.length === 0;
      if (isPlace) kept.push({ tokens: before, mark });
      kept.push({
        tokens: isPlace ? nameTokens : name,
        mark: ending && /^[()]$/u.test(ending.text) ? null : (ending ?? mark),
      });
      i = end - 1;
    }
  }
  return joinParts(kept);
}
const isOwner = (token: Token | undefined): boolean =>
  token !== undefined && (EN_WORDS.owner.has(token.low) || /^(?:его|ее|их)$|'s$/u.test(token.low));
const isAtPlace = (tokens: readonly Token[]): boolean =>
  EN_WORDS.prep.has(tokens[0]?.low ?? '') || RU_PREP.has(tokens[0]?.low ?? '');
const isQualityOf = (token: Token, lang: Lang): boolean =>
  token.kind === 'word' &&
  (lang === 'en' ? is(token, 'adj') : /(?:ый|ий|ой|ая|яя)$/u.test(token.low) && !RU_SMALL.has(token.low));
/** Where the words before a noun begin that tell how somebody looks: «рыжая официантка», "a bald boxer", "her tall German husband". */
function qualitiesFrom(own: readonly Token[], noun: number, lang: Lang): number {
  let from = noun;
  while (from > 0 && isQualityOf(own[from - 1]!, lang)) from -= 1;
  if (lang === 'ru') return from;
  // no list has every quality: up to the article everything is one, unless a verb stands there
  let all = from;
  while (
    all > 0 &&
    own[all - 1]!.kind === 'word' &&
    !isFunctionWord(own[all - 1]!.low, lang) &&
    !isOwner(own[all - 1]) &&
    !/^(?:s|past)$/u.test(LEXICON.en.verbs.get(own[all - 1]!.low)?.form ?? '')
  )
    all -= 1;
  const before = own[all - 1];
  return before === undefined || isOwner(before) || EN_WORDS.article.has(before.low) ? all : from;
}
/** «signs a contract», «and opens», «Ира (25) и Макс (30) дерутся»: the sentence goes on behind the look. */
function startsWithVerb(tokens: readonly Token[], speech: Speech): boolean {
  const first = tokens[0];
  if (!first) return false;
  if (/^(?:and|и|with)$/u.test(first.low)) return true;
  const verb = verbsOf(tokens, speech, true).verbs.find(({ isIng }) => !isIng);
  if (!verb) return false;
  return (
    verb.at === 0 ||
    verb.subject.kind === 'none' ||
    verb.subject.at > verb.at ||
    tokens.slice(0, verb.at).every((token) => is(token, 'adverb') || RU_SMALL.has(token.low))
  );
}

function addPerson(
  tokens: readonly Token[],
  role: Token | null,
  /** What stands before the noun: "tall", «рыжая». */
  qualities: string,
  words: string,
  look: readonly Token[],
  isNamed: boolean,
  speech: Speech,
  cast: Cast,
): void {
  const at = tokens.length - 1;
  const person = whoIs(tokens, isNamed ? 0 : at, cast, speech);
  if (!person) return;
  const onlyAge = /^\d{2}$/u.test(words);
  const age = speech.lang === 'en' ? ' years old' : ' лет';
  person.look = [`${qualities} ${role ? role.low : ''}`.trim(), onlyAge ? words + age : words]
    .filter(Boolean)
    .join(', ');
  person.role = role ? role.text : person.role;
  person.sex = sexOfLook([...(role ? [role] : []), ...look], person.sex);
  if (isNamed && tokens.length > 1 && /^m(?:rs?|s)\.$/u.test(tokens[0]!.low)) person.name = showOf(tokens);
  if (!cast.people.includes(person)) cast.people.push(person);
  remember(person, cast);
}

/** «a man in a black hat»: the clothes belong to the person, the words stay in the action. */
function lookInside(tokens: readonly Token[], speech: Speech, cast: Cast): void {
  const { lang } = speech;
  tokens.forEach((token, at) => {
    if (!is(token, 'person') || NOT_A_ROLE.test(token.low) || is(token, 'crowd')) return;
    let end = at;
    for (let k = at + 1; k < Math.min(tokens.length, at + 14); k += 1) {
      const { kind, low } = tokens[k]!;
      const isLink =
        lang === 'en'
          ? /^(?:in|with|wearing|and|a|an|the|his|her|long|very)$/u.test(low)
          : /^(?:в|во|с|со|и)$/u.test(low);
      if (is(tokens[k], 'clothes', 'look') && !is(tokens[k], 'open', 'building')) end = k;
      else if (
        kind !== 'word' ||
        !(
          isLink ||
          is(tokens[k], 'adj') ||
          (lang === 'ru' && /(?:ом|ем|ой|ей|ым|им|ыми|ими|ую|юю)$/u.test(low))
        )
      )
        break;
    }
    const first = tokens[at + 1]?.low ?? '';
    if (end === at || !(lang === 'en' ? /^(?:in|with|wearing)$/u : /^(?:в|во|с|со)$/u).test(first)) return;
    const person = whoIs(tokens, at, cast, speech);
    if (!person || person.look) return;
    const look = tokens.slice(lang === 'en' ? at + 2 : at + 1, end + 1);
    person.look = showOf(look).replace(/^(?:an?|the)\s+/iu, '');
    person.sex = sexOfLook(look, person.sex);
    if (!cast.people.includes(person)) cast.people.push(person);
  });
}

/** «Alex Morgan» becomes «Alex»: a fixed list cannot know every famous person. */
function withoutSurnames(tokens: readonly Token[], changed: ClipPlan['changed']): Token[] {
  const out: Token[] = [];
  const isCapital = (token: Token | undefined) =>
    token !== undefined && token.kind === 'word' && /^\p{Lu}\p{Ll}/u.test(token.text);
  const isNameWord = (token: Token | undefined) => isCapital(token) && token!.tags.size === 0;
  /** "Ryo Tanaka, a 31-year-old man": his age stands behind it, so the first word is a name though no list has it. */
  const introduced = new Set<string>();
  tokens.forEach((token, i) => {
    if (
      isNameWord(token) &&
      isCapital(tokens[i + 1]) &&
      tokens[i + 1]!.gap === ' ' &&
      /^[,(]$/u.test(tokens[i + 2]?.text ?? '') &&
      isAge(tokens.slice(i + 3, i + 6))
    )
      introduced.add(token.low);
  });
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    out.push(token);
    if (!(NAME_SETS.any.has(token.low) || introduced.has(token.low)) || !isUpper(token)) continue;
    let end = i + 1;
    while (
      end < Math.min(tokens.length, i + 3) &&
      tokens[end]!.kind === 'word' &&
      tokens[end]!.gap === ' ' &&
      /^\p{Lu}\p{Ll}/u.test(tokens[end]!.text) &&
      LEXICON.en.verbs.get(tokens[end]!.low)?.form !== 's'
    )
      end += 1;
    if (end === i + 1) continue;
    const full = tokens.slice(i, end);
    const isOwner = /['’]s$/u.test(full.at(-1)!.text);
    if (isOwner) out[out.length - 1] = { ...token, text: `${token.text}’s`, low: `${token.low}'s` };
    const from = showOf(full).replace(/['’]s$/u, '');
    if (!changed.some((change) => change.from === from))
      changed.push({ from, to: token.text, why: 'real-name' });
    i = end - 1;
  }
  return out;
}

type Kind = 'DROP' | 'STYLE' | 'PLACE' | 'LIGHT' | 'LOOK' | 'OTHER';
/** Where a piece without an event belongs. */
function kindOf(tokens: readonly Token[]): Kind {
  const words = wordsIn(tokens);
  const count = (...tags: WordTag[]) =>
    words.filter((token) => is(token, ...tags) || (tags.includes('format') && /^\d+$/u.test(token.low)))
      .length;
  const share = (...tags: WordTag[]) => count(...tags) / Math.max(1, words.length);
  if (has(tokens, 'format') && share('format') >= 0.5) return 'DROP';
  // "8K" is no wish the model knows, "ultra realistic" is
  if (share('quality') >= 0.5)
    return words.some((token) => is(token, 'style') && !is(token, 'quality')) ? 'STYLE' : 'DROP';
  const isAboutCamera = words.some(({ low }) =>
    /^(?:camera|push-in|pull-back|close-up|камер|наезд|zoom|dolly|pan)/u.test(low),
  );
  if (isAboutCamera) return 'STYLE';
  if (share('style') >= 0.34 && !has(tokens, 'person')) return 'STYLE';
  if (has(tokens, 'car', 'bus', 'train', 'plane', 'ship', 'house', 'building', 'room', 'open', 'mixed'))
    return 'PLACE';
  if (has(tokens, 'light')) return 'LIGHT';
  if (has(tokens, 'time', 'weather', 'inside', 'outside', 'view')) return 'PLACE';
  if (has(tokens, 'look', 'clothes')) return 'LOOK';
  if (has(tokens, 'style', 'mood')) return 'STYLE';
  return 'OTHER';
}

// ---- sentences, labels and the shots he numbered himself --------------------------------------------------------------

interface Unit {
  tokens: Token[];
  label: LabelKind | null;
  /** Number of the shot he wrote himself. */
  shot: number | null;
  seconds: number | null;
  /** Cut out of a text without points. */
  isLoose: boolean;
  isLinked: boolean;
  /** Places of the words of the label: they are used up. */
  labelAt: number[];
  /** Its words in the text, label included. */
  src: string;
  line: number;
}

/** Words with a point behind them that does not end the sentence. */
const SHORTENED = /^(?:\p{L}|vs|etc|approx|min|max|sec|no|ave|др|пр|им|ул|гг|руб|тыс)$/u;
/** Without capitals: "the light flickers. she presses the button." */
function isLowerStart(tokens: readonly Token[], at: number, text: string, lang: Lang): boolean {
  const token = tokens[at]!;
  const previous = tokens[at - 1]!;
  if (token.kind !== 'word' || token.gap !== ' ' || !/^\p{Ll}/u.test(token.text)) return false;
  const isJoined =
    lang === 'en' ? EN_WORDS.conj.has(token.low) && token.low !== 'then' : RU_CONJ.has(token.low);
  if (previous.kind === 'line')
    return (
      /[.!?…]["»”]?$/u.test(text.slice(previous.from, previous.to)) &&
      !isJoined &&
      token.low !== 'as' &&
      !tokens.slice(at, at + 5).some(({ low }) => SAYS[lang].test(low))
    );
  return previous.text === '.' && tokens[at - 2]?.kind === 'word' && !SHORTENED.test(tokens[at - 2]!.low);
}

/** The words behind a spoken line tell who said it, and do not begin the next line: `"Stop!" she says`. */
function isAuthor(tokens: readonly Token[], at: number, text: string, lang: Lang): boolean {
  const behind = tokens.slice(at, at + 6);
  // `"Where?" Ada asks.`, but not `"Where?" Ada nods. She asks …`
  const end = behind.findIndex(({ kind, text: own }) => kind === 'mark' && /^[.!?…]$/u.test(own));
  if (!behind.slice(0, end < 0 ? behind.length : end).some(({ low }) => SAYS[lang].test(low))) return false;
  // "Nobody answers"
  if (
    /^(?:nobody|none|никто)$/u.test(tokens[at]!.low) ||
    (behind[0]!.low === 'no' && behind[1]!.low === 'one')
  )
    return false;
  // `"I sold it." Vera asks: "When?"`: the verb belongs to the line behind it
  const next = behind.findIndex(({ kind }) => kind === 'line');
  if (next < 1 || !isUpper(tokens[at])) return true;
  const line = tokens[at - 1]!;
  const isClosed = /[.…]["»”'’]?$/u.test(text.slice(line.from, line.to));
  return !(behind[next - 1]!.text === ':' || (behind[next - 1]!.text === ',' && isClosed));
}
function sentencesOf(tokens: readonly Token[], text: string, lang: Lang): Token[][] {
  const out: Token[][] = [[]];
  let width = 0;
  tokens.forEach((token, at) => {
    const current = out.at(-1)!;
    const previous = tokens[at - 1];
    width = token.gap === '\n' ? 0 : width + token.text.length + 1;
    if (previous && current.length > 0) {
      const ends = endsSentence(current);
      const isNew = token.gap === '\n';
      const opens =
        isUpper(token) ||
        /^[\d«“"„(—–-]/u.test(token.text) ||
        token.kind === 'line' ||
        isLowerStart(tokens, at, text, lang);
      // `"Stop!" she says` is one sentence, `"Stop!" She turns away.` are two
      const isSaying =
        previous.kind === 'line' &&
        // «— Открой, — Марк колотит в дверь»: the comma holds both together
        (/,\s*[—–-]\s*$/u.test(text.slice(previous.from, previous.to)) || isAuthor(tokens, at, text, lang));
      const isWrapped = isNew && !ends && /^\p{Ll}/u.test(token.text) && lineWidth(tokens, at) > 60;
      // the name stands alone on the line above the words
      const isCue = token.kind === 'line' && current.length === 1 && /^\p{Lu}[\p{L}-]+$/u.test(previous.text);
      const isOpenLabel = previous.text === ':' || isCue;
      if (previous.text === ';') out.push([]);
      else if (isNew && !isWrapped && !isOpenLabel && previous.text !== ',') out.push([]);
      else if (ends && opens && !isSaying && token.kind !== 'mark') out.push([]);
      else if (ends && !isSaying && token.kind === 'mark' && /^[«“"„—–]$/u.test(token.text)) out.push([]);
    }
    out.at(-1)!.push(token);
  });
  return out.filter((own) => own.some(({ kind }) => kind !== 'mark'));
}
function lineWidth(tokens: readonly Token[], at: number): number {
  let width = 0;
  for (let k = at - 1; k >= 0; k -= 1) {
    width += tokens[k]!.text.length + 1;
    if (tokens[k]!.gap === '\n') break;
  }
  return width;
}
function endsSentence(tokens: readonly Token[]): boolean {
  let k = tokens.length - 1;
  while (k > 0 && /^[»”")]$/u.test(tokens[k]!.text)) k -= 1;
  return /^[.!?…]$/u.test(tokens[k]!.text) || tokens[k]!.kind === 'line';
}

const MARKS: readonly RegExp[] = [
  /(?:^|[\s.;\uE000])(?:shot|scene|clip|part|frame|beat|moment|cut|act|шот|сцена|кадр|план|часть|момент|эпизод)\s*(?:№|#)?\s*(?<n>\d{1,2})\s*(?:(?<time>\((?=[^()\n]*\d)[^()\n]{1,24}\)|\[(?=[^[\]\n]*\d)[^[\]\n]{1,24}\])?\s*(?:[:.)—–|-]+|(?=\n))|(?=[([][^()[\]\n]{3,80}[)\]]\s*[:—–-]))\s*/giu,
  /(?:^|[\s.;\uE000])(?<n>\d{1,2})\s*-?\s*(?:й|я|ый|ая|st|nd|rd|th)?\s*(?:кадр|сцена|шот|план|shot|scene)\s*(?<time>\([^()\n]{1,24}\))?\s*[:.)—–|-]\s*/giu,
  /(?:^|[\s\uE000])(?<n>\d{1,2})[.)]\s+(?=[\p{L}«"“\uE000])/gu,
  /(?:^|[\s.;\uE000])(?<word>opening|first|second|third|fourth|fifth|sixth|final|last|closing|начальн|перв|втор|трет|четв[её]рт|пят|шест|последн|финальн|заключительн)(?:\p{L}{0,3})\s+(?:shot|scene|frame|clip|image|кадр|сцена|план|шот)\s*(?<time>\([^()\n]{1,24}\))?\s*[:—–-]\s*/giu,
  /(?:^|\n|(?<=[.;\uE000]\s?))[[(]?(?<time>\d{1,2}(?::\d{2})?\s*(?:s|sec|с|сек)?\s*[-–—]\s*\d{1,2}(?::\d{2})?\s*(?:seconds?|sec|s|секунд\p{L}*|сек|с)?)\s*(?:[\])]\s*[:.—–|-]?|[:.—–|-])\s*/giu,
];
const ORDINALS = [
  'opening|first|начальн|перв',
  'second|втор',
  'third|трет',
  'fourth|четв[её]рт',
  'fifth|пят',
  'sixth|шест',
];
const LAST_SHOT = 'final|last|closing|последн|финальн|заключительн';
const clockSeconds = (text: string): number =>
  text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

/** «(3s)», «0:03–0:08», «5 секунд». */
function secondsOf(text: string): number | null {
  const range = /(\d{1,2}(?::\d{2})?)\s*(?:s|sec|с|сек)?\s*[-–—]\s*(\d{1,2}(?::\d{2})?)/iu.exec(text);
  if (range) return Math.max(0, clockSeconds(range[2]!) - clockSeconds(range[1]!)) || null;
  const own = /(\d{1,2})\s*(?:s|sec\p{L}*|с|сек\p{L}*)(?!\p{L})/iu.exec(text);
  return own ? Number(own[1]) : null;
}
interface Mark {
  from: number;
  to: number;
  seconds: number | null;
}
/** "Characters:" and below it "1. Eve, 30": no shots. The text up to the number tells. */
function isListOfPeople(before: string): boolean {
  const head = before
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^\d{1,2}[.)]/u.test(line))
    .at(-1);
  return head !== undefined && /:$/u.test(head) && labelKind(head) === 'people';
}
function marksIn(open: string): Mark[] {
  for (const rule of MARKS) {
    const hits = [...open.matchAll(rule)].filter(({ index }) => !isListOfPeople(open.slice(0, index)));
    if (hits.length < 2) continue;
    const isInOrder = hits.every(({ groups = {} }, i) => {
      if (groups.n) return Number(groups.n) === i + 1;
      const isLast = i > 0 && i === hits.length - 1;
      if (groups.word)
        return new RegExp(`^(?:${ORDINALS[i] ?? '-'}${isLast ? `|${LAST_SHOT}` : ''})`, 'iu').test(
          groups.word,
        );
      const start = clockSeconds(/^\d{1,2}(?::\d{2})?/u.exec(groups.time ?? '')?.[0] ?? '1');
      return i === 0 ? start === 0 : start > 0;
    });
    if (!isInOrder) continue;
    // «… дверь номер 1. Анна … номер 2.»: these numbers end a sentence, and the last one stands at the end of the text
    const next = hits.length + 1;
    if (hits[0]!.groups?.n && new RegExp(`(?<!\\d)${next}[.!?…]?\\s*$`, 'u').test(open)) continue;
    return hits.map(({ index, 0: all, groups = {} }) => ({
      from: index,
      to: index + all.length,
      seconds: groups.time ? secondsOf(groups.time) : null,
    }));
  }
  return [];
}

/**
 * The label at the start of a sentence, taken off. `isAlone`: the sentence is a line of its own, so "Scene" is a heading.
 * `isList`: the text is written with labels, so a short head no list has ("Props:") is one as well.
 */
function labelled(
  tokens: readonly Token[],
  speech: Speech,
  isAlone: boolean,
  isList: boolean,
): { label: LabelKind | null; rest: Token[] } {
  const none = { label: null, rest: [...tokens] };
  const first = tokens.findIndex(({ kind }) => kind === 'word');
  const colon = tokens.findIndex(({ text }) => text === ':');
  if (first < 0) return none;
  if (colon < 0) {
    const label = isAlone && tokens.length <= 4 ? labelKind(`${showOf(tokens)}:`) : null;
    return label ? { label, rest: [] } : none;
  }
  if (colon <= first || colon > 8) return none;
  const head = tokens.slice(first, colon);
  const rest = tokens.slice(colon + 1);
  const label = labelKind(`${showOf(head)}:`);
  if (label) return { label, rest };
  const isShort = isUpper(head[0]) && head.length <= 4 && head.every(({ kind }) => kind === 'word');
  if (!isList || !isShort || isFunctionWord(head[0]!.low, speech.lang)) return none;
  // "Anna: 29, red hair": her name stays for the reader of people
  if (head.some((_, at) => isPersonAt(head, at, speech)))
    return isLook(partsOf(rest)[0]?.tokens ?? [], speech)
      ? { label: 'people', rest: tokens.slice(first) }
      : none;
  return has(head, ...CONTAINER_TAGS, 'open', 'time') || head.some(({ low }) => ONLY_SIDE.test(low))
    ? none
    : { label: 'other', rest };
}

/** Labels that hold for every sentence behind them, up to the next one. */
const HOLDS: ReadonlySet<LabelKind | null> = new Set([
  'camera',
  'light',
  'style',
  'sound',
  'format',
  'people',
  'looks',
  'place',
  'line',
  'other',
]);

/** "Scene 1 (Exterior, police station): she runs": the head without its brackets. */
function withoutBrackets(tokens: Token[]): Token[] {
  const end = /^[([]$/u.test(tokens[0]?.text ?? '')
    ? tokens.findIndex(({ text }) => /^[)\]]$/u.test(text))
    : -1;
  return end > 0 && /^[:—–-]$/u.test(tokens[end + 1]?.text ?? '')
    ? [...tokens.slice(1, end), { ...tokens[end + 1]!, text: ':', low: ':' }, ...tokens.slice(end + 2)]
    : tokens;
}
function unitsOf(tokens: readonly Token[], text: string, marks: readonly Mark[], speech: Speech): Unit[] {
  const { lang } = speech;
  const out: Unit[] = [];
  const isLabel = (sentence: readonly Token[]) => labelled(sentence, speech, false, false).label !== null;
  const isList = sentencesOf(tokens, text, lang).filter(isLabel).length >= 2;
  const read = (own: readonly Token[], shot: number | null, seconds: number | null) => {
    let held: LabelKind | null = null;
    let heldAt = -1;
    let line = 0;
    for (const sentence of sentencesOf(own, text, lang)) {
      const isNewLine = sentence[0]!.gap === '\n';
      if (isNewLine) line += 1;
      const isBreak = /\n\s*\n\s*$/u.test(text.slice(0, sentence[0]!.from));
      const isAlone =
        (isNewLine || sentence[0]!.from === 0) && /^[^\S\n]*\n/u.test(text.slice(sentence.at(-1)!.to));
      const { label, rest } = labelled(
        sentence,
        speech,
        isAlone,
        isList && (isNewLine || sentence[0]!.from === 0),
      );
      if (label) {
        held = HOLDS.has(label) ? label : null;
        // a label alone on its line speaks about the lines below it
        const isHead = rest[0]?.gap === '\n' && label !== 'place' && label !== 'line';
        heldAt = wordsIn(rest).length === 0 || isHead ? Number.POSITIVE_INFINITY : line;
      } else if (isBreak || line > heldAt) held = null;
      out.push({
        tokens: rest,
        label: label ?? held,
        shot,
        seconds,
        isLoose: false,
        isLinked: false,
        labelAt: sentence.slice(0, sentence.length - rest.length).map(({ from }) => from),
        src: text.slice(sentence[0]!.from, Math.max(...sentence.map(endOf))),
        line,
      });
    }
  };
  if (marks.length === 0) {
    read(tokens, null, null);
    return out;
  }
  const between = (from: number, to: number) =>
    tokens.filter((token) => token.from >= from && token.from < to);
  read(between(0, marks[0]!.from), null, null);
  marks.forEach(({ to, seconds }, i) => {
    const own = withoutBrackets(between(to, marks[i + 1]?.from ?? text.length));
    const inText = secondsOf(showOf(own.slice(0, 5)));
    read(own, i + 1, seconds ?? inText);
  });
  // what stands behind the last shot can belong to all of them
  const last = marks.length;
  const tail = out.filter(({ shot }) => shot === last);
  for (const unit of tail.slice(1).reverse()) {
    const isShared =
      (unit.label !== null && unit.label !== 'story' && unit.label !== 'line') ||
      partsOf(unit.tokens).every(
        ({ tokens: part }) =>
          isNote(part, lang) ||
          /^(?:only|just|только|лишь)$/u.test(part[0]?.low ?? '') ||
          (['STYLE', 'DROP', 'LIGHT'].includes(kindOf(part)) &&
            !verbsOf(part, speech).verbs.some(({ isIng }) => !isIng)),
      );
    if (!isShared) break;
    unit.shot = null;
  }
  return out;
}

// ---- where the camera stands ---------------------------------------------------------------------------------------------

interface Spot {
  side: Side;
  /** The vehicle or building the camera is in; null for an unknown one. */
  where: Container | null;
}
interface Cue extends Spot {
  at: number;
  /** How sure the word is: a place with its preposition, a piece of furniture, the weather a person stands in. */
  by: 'place' | 'open' | 'near' | 'word' | 'furniture' | 'weather' | 'mixed';
}
interface Cues {
  list: Cue[];
  enter: { at: number; where: Container | null; isRoom: boolean } | null;
  /** `isOutdoors`: "goes outside", so the next picture is in the open. */
  exit: { at: number; where: Container | null; isRoom: boolean; isOutdoors?: boolean } | null;
}

const CONTAINER_TAGS = ['car', 'bus', 'train', 'plane', 'ship', 'house', 'building', 'room'] as const;
const containerOf = (token: Token | undefined): { where: Container; isRoom: boolean } | null => {
  const tag = CONTAINER_TAGS.find((own) => is(token, own));
  if (!tag) return null;
  // «купе», "cockpit": a room of the vehicle, whoever leaves it is still inside
  return tag === 'room'
    ? { where: 'building', isRoom: true }
    : { where: tag, isRoom: isRide(tag) && is(token, 'room') };
};
const isRide = (where: Container | null): boolean =>
  ['car', 'bus', 'train', 'plane', 'ship'].includes(where ?? '');

const EN_MOTION =
  /^(?:walk|run|jump|climb|step|get|go|come|rush|storm|hurry|flee|burst|slip|sneak|crawl|dash|leap|stagger|stumble|break|move|head|emerge|escape|sprint|hop|march|stride|race|wander|return|fly|drive|ride|fall|lead|drag|carry|push|pull|slide|creep|tiptoe)$/u;
const RU_ENTER =
  /^(?:впуск|впуст|вход|вош|войд|заход|заш|зайд|вбег|вбеж|забег|забеж|садит|садят|сел|влез|залез|залаз|врыва|ворва|въезж|въех|заезж|заеха|возвраща|верну|запрыг|прыга|заскак|заскоч|заглядыва)/u;
const RU_EXIT =
  /^(?:выход|выш|выйд|выбег|выбеж|вылез|вылаз|выскак|выскоч|выпрыг|выезж|выеха|выпада|покида|покину|уход|уше|ушла|ушли|убег|убеж|вылета)/u;
/** Verbs a vehicle does in the open: "the taxi brakes", «подъезжает джип». */
const VEHICLE_MOVES: Record<Lang, RegExp> = {
  en: /^(?:glide|drive|brake|cross|speed|skid|drift|stop|approach|arrive|leave|race|turn|roll|pass|land|take|fly|crash|explode|pull|accelerate|swerve|park|reverse|go|slow|halt|stand|wait|hover|sink|descend|rush|come|follow|chase|burn|move|disappear|appear|emerge|overtake|sail|swim|depart|hit|slam|zoom|flip|circle|back|ride|crawl|slide|wobble|spin|vanish)$/u,
  ru: /^(?:исчез|ед[еу]т|ехал|поеха|поед|тормоз|затормоз|останавл|остано|подъе|подье|подез|мч|промч|отъе|уез|уеха|приезж|прие|приб|сверн|повора|сворач|разворач|нес[еу]т|лет|призем|садит|взлет|вылет|выезж|выеха|въезж|въех|стоит|стоят|паркует|припарк|врезa|вреза|тонет|взрыва|взорв|горит|плыв|проезж|проеха|появл|догоня|пада|переверн|скрыва|ускор|замедл|паркует|кружит|трога)/u,
};
/** Parts of a car that nobody sees from outside. */
const CAR_PARTS =
  /^(?:glovebox|dashboard|backseat|brakes?|accelerator|педал[ьи]|бардачо?к\p{L}*|рул(?:ь|я|ем|ю|е)|торпедо)$/u;
const KNOCKS = /^(?:knock|ring|bang|pound|стуч|постуч|звон|позвон|колот)/u;
const isRuNoun = ({ low, tags, kind }: Token): boolean =>
  kind === 'word' &&
  !RU_SMALL.has(low) &&
  !tags.has('adverb') &&
  !tags.has('time') &&
  low.length > 2 &&
  !/(?:ый|ий|ой|ая|яя|ое|ее|ого|его|ому|ему|ым|им|ую|юю|ых|их|ые|ие)$/u.test(low);
const EN_NEAR = setOf('outside near beside behind past around by opposite towards toward');
const EN_IN = setOf('in inside into within aboard');
const RU_NEAR = setOf('у возле около перед мимо напротив вокруг за рядом вдоль');

/** One sentence, its verbs, and what they tell about the place so far. */
interface Search {
  tokens: readonly Token[];
  verbs: readonly Verb[];
  lang: Lang;
  out: Cues;
}
type Place = NonNullable<ReturnType<typeof containerOf>>;

const addCue = ({ out }: Search, at: number, side: Side, where: Container | null, by: Cue['by']): void =>
  void out.list.push({ at, side, where, by });
const verbBefore = ({ verbs }: Search, at: number): Verb | undefined =>
  verbs.filter((verb) => verb.at < at).at(-1);
/** The word at a place; a comma or a dot is none. */
const wordIn = ({ tokens }: Search, at: number): string =>
  tokens[at]?.kind === 'word' ? tokens[at]!.low : '';
const isVerbAt = ({ verbs }: Search, at: number): boolean => verbs.some((verb) => verb.at === at);

/** A verb that looks at a place does not stand in it. */
function isLookedAt(search: Search, at: number, prep: string): boolean {
  const verb = verbBefore(search, at);
  return (
    verb !== undefined &&
    (verb.cls === 'SEE' || verb.cls === 'FACE' || verb.cls === 'HEAR') &&
    (search.lang === 'en'
      ? /^(?:at|to|toward|towards|over|on|in|of|)$/u.test(prep)
      : /^(?:на|в|к|)$/u.test(prep))
  );
}

/** The preposition that governs a noun, with its place. */
function prepOf(search: Search, at: number): { prep: string; at: number } {
  const { tokens, verbs, lang } = search;
  const noun = tokens[at]!.low;
  for (let k = at - 1; k >= Math.max(0, at - 6); k -= 1) {
    const low = wordIn(search, k);
    if (!low) break;
    // «в дверь старого дома», «двор дома»: the word before is the place, the house only tells whose it is
    const isStill = /^(?:такси|купе|метро|кафе|авто|шоссе|фойе)$/u.test(noun) && tokens[k]!.tags.size === 0;
    const isOwner = lang === 'ru' && !isStill && /(?:а|я|ы|и|ов|ев|ей|ого|его)$/u.test(noun);
    if (isOwner && isRuNoun(tokens[k]!)) return { prep: 'of', at: k };
    if (lang === 'en' ? EN_WORDS.prep.has(low) : RU_PREP.has(low) || low === 'рядом')
      return { prep: low, at: k };
    if (verbs.some((verb) => verb.at === k && !verb.isIng)) return { prep: '', at: k };
    // "walks to the front holding the rails"
    const isHeld =
      /ing$/u.test(low) && LEXICON.en.verbs.has(low) && EN_WORDS.article.has(wordIn(search, k + 1));
    if (isHeld) return { prep: '', at: k };
  }
  return { prep: '', at: -1 };
}

function isMoving(search: Search, verb: Verb | undefined, way: 'enter' | 'exit'): boolean {
  if (!verb) return false;
  if (search.lang === 'ru') return (way === 'enter' ? RU_ENTER : RU_EXIT).test(wordIn(search, verb.at));
  return (
    EN_MOTION.test(verb.base) ||
    (way === 'enter' ? /^(?:enter|board)$/u : /^(?:exit|leave)$/u).test(verb.base)
  );
}

/** The words "inside" and "outside" themselves. */
function insideCue(search: Search, at: number): void {
  const { tokens, lang, out } = search;
  const verb = verbBefore(search, at);
  const isWayIn =
    lang === 'en' &&
    tokens[at]!.low === 'inside' &&
    isMoving(search, verb, 'enter') &&
    verb!.at >= at - 2 &&
    !containerNear(tokens, at);
  if (isWayIn) out.enter ??= { at: verb!.at, where: null, isRoom: false };
  // "inside the box": a thing, no place
  else if (!is(tokens[at + 1], 'small') && !is(tokens[at + 2], 'small'))
    addCue(search, at, 'inside', null, 'word');
}
function outsideCue(search: Search, at: number): void {
  const { tokens, verbs, lang, out } = search;
  // "Something knocks from outside": only the sound comes from there
  const isOnlySound =
    (wordIn(search, at - 1) === 'from' || tokens[at]!.low === 'снаружи') &&
    verbs.some(
      ({ cls, base }) =>
        cls === 'SOUND' ||
        cls === 'HEAR' ||
        /^(?:knock|scratch|bang|hit|стуч|стук|постуч|скреб|удар)/u.test(base),
    );
  if (isOnlySound) return;
  const verb = verbBefore(search, at);
  const isNamed = lang === 'en' && containerNear(tokens, at);
  if (lang === 'en' && !isNamed && isMoving(search, verb, 'exit') && verb!.at >= at - 2) {
    out.exit ??= { at: verb!.at, where: null, isRoom: false, isOutdoors: true };
    return;
  }
  // "sit in a parked car outside a hospital": where the car is
  const isBeside = isNamed && out.list.some((cue) => cue.by === 'place' && cue.side === 'inside');
  addCue(search, at, 'outside', null, isBeside ? 'near' : 'word');
}

/** "into the car", "in the kitchen", "out of the house", "in front of a hotel". */
function englishPlace(search: Search, at: number, place: Place): void {
  const { tokens, verbs, out } = search;
  const next = tokens[at + 1];
  const { prep, at: prepAt } = prepOf(search, at);
  const beforePrep = wordIn(search, prepAt - 1);
  const verb = verbBefore(search, at);
  const add = (side: Side, by: Cue['by']) =>
    addCue(search, at, side, side === 'inside' ? place.where : null, by);
  if (tokens[at]!.low === 'home' && prep !== 'at') return;
  if (verb && !prep && /^(?:enter|board|exit|leave)$/u.test(verb.base)) {
    out[/^(?:enter|board)$/u.test(verb.base) ? 'enter' : 'exit'] ??= { at: verb.at, ...place };
    return;
  }
  const isOutOf =
    (prep === 'of' && /^(?:out|outside)$/u.test(beforePrep)) || prep === 'from' || prep === 'off';
  if (isOutOf && isMoving(search, verb, 'exit')) {
    out.exit ??= { at: verb!.at, ...place };
    return;
  }
  const isInto =
    /^(?:into|onto|aboard)$/u.test(prep) ||
    (/^(?:in|inside|on)$/u.test(prep) &&
      isRide(place.where) &&
      /^(?:get|climb|jump|step|hop)$/u.test(verb?.base ?? ''));
  if (isInto && isMoving(search, verb, 'enter')) {
    out.enter ??= { at: verb!.at, ...place };
    return;
  }
  // "the car door", "the kitchen table", "a bar counter": the place is only named
  const isNamed =
    next?.kind === 'word' &&
    next.gap === ' ' &&
    is(next, 'big', 'small', 'light', 'person') &&
    !is(next, 'room', 'building') &&
    !isVerbAt(search, at + 1);
  if (isNamed) return;
  // "in front of a bus" is outside, "in the front of a bus" is inside
  const isInFront = prep === 'of' && beforePrep === 'front' && wordAt(tokens, prepAt - 2) !== 'the';
  if (isOutOf || (prep === 'of' && !isInFront)) {
    // "the back seat of a taxi", "the lobby of a hotel": inside; "the lights of a hotel" says nothing
    const isAtDoor =
      verb !== undefined &&
      KNOCKS.test(verb.base) &&
      tokens.slice(verb.at, prepAt).some((own) => /^(?:door|gate)s?$/u.test(own.low));
    const isPart =
      tokens
        .slice(0, prepAt)
        .some(
          (own) =>
            is(own, 'furniture', 'inside', 'room') ||
            own.low === 'interior' ||
            (place.isRoom && own.low === 'window'),
        ) ||
      // "in the back of a taxi", "sleeps against the window of a train"
      (isRide(place.where) &&
        ((/^(?:back|rear|front|middle|end)$/u.test(beforePrep) &&
          /^(?:in|at)$/u.test(prepOf(search, prepAt - 1).prep)) ||
          (beforePrep === 'window' && /^(?:at|by|against|beside)$/u.test(prepOf(search, prepAt - 1).prep))));
    if (isAtDoor) add('outside', 'near');
    else if (isPart) add('inside', 'place');
    return;
  }
  const isNear =
    EN_NEAR.has(prep) ||
    isInFront ||
    (prep === 'from' && beforePrep === 'across') ||
    (prep === 'to' && beforePrep === 'next');
  const isIn =
    EN_IN.has(prep) ||
    (prep === 'on' && isRide(place.where)) ||
    (/^(?:through|down)$/u.test(prep) && place.isRoom);
  if (prep === 'after' && isRide(place.where) && verb && EN_MOTION.test(verb.base)) add('outside', 'near');
  else if (isNear) {
    if (!place.isRoom) add('outside', 'near');
  } else if (isIn)
    addCue(search, at, place.where === 'ship' && prep === 'on' ? 'outside' : 'inside', place.where, 'place');
  else if (prep === 'at' && !isLookedAt(search, at, prep) && place.where !== 'car')
    add('inside', 'furniture');
  else if (!prep && verbs.every(({ isIng }) => isIng)) add('inside', 'place');
}

/** «в машину», «на кухне», «из дома», «у отеля». */
function russianPlace(search: Search, at: number, place: Place): void {
  const { tokens, verbs, out } = search;
  const { low } = tokens[at]!;
  const { prep, at: prepAt } = prepOf(search, at);
  const verb = verbBefore(search, at) ?? verbAfter(verbs, at);
  const add = (side: Side, by: Cue['by']) =>
    addCue(search, at, side, side === 'inside' ? place.where : null, by);
  if (prep === 'of') {
    const head = tokens[prepAt]!;
    const isAtWindow = /^(?:окн|окон|иллюминатор)/u.test(head.low) && prepOf(search, prepAt).prep === 'у';
    const isAtDoor =
      /^(?:двер|ворот|калитк|порог)/u.test(head.low) && verbs.some((own) => KNOCKS.test(own.base));
    if (is(head, 'furniture', 'room', 'inside') || isAtWindow) add('inside', 'place');
    else if (isAtDoor) add('outside', 'near');
    return;
  }
  // «выходит на сцену»: she comes into the picture there
  if (prep === 'на' && place.isRoom && isMoving(search, verb, 'exit')) {
    out.exit = null;
    return add('inside', 'place');
  }
  // «светит фонарём в машину», «заглядывает в автобус»: he stands outside
  const isIntoIt = /^(?:в|во)$/u.test(prep) && /[ую]$/u.test(low) && isRide(place.where);
  if (isIntoIt && /^(?:свет|посвет|загляд|загля|стуч|стреля|целит)/u.test(wordIn(search, verb?.at ?? -1)))
    return add('outside', 'near');
  const isLeft = !prep && /^(?:покида|покину)/u.test(wordIn(search, verbBefore(search, at)?.at ?? -1));
  const isAt = /(?:е|и|ах|ях|у)$/u.test(low);
  if (isLeft || (/^(?:из|с)$/u.test(prep) && isMoving(search, verb, 'exit')))
    out.exit ??= { at: verb!.at, ...place };
  else if (
    /^(?:в|во|на)$/u.test(prep) &&
    isMoving(search, verb, 'enter') &&
    !/(?:^|[^и])(?:е|ах|ях)$/u.test(low)
  )
    out.enter ??= { at: verb!.at, ...place };
  else if (
    /^(?:в|во|внутри)$/u.test(prep) &&
    !isLookedAtPlace(tokens[at]!, prep, isLookedAt(search, at, prep))
  )
    add('inside', 'place');
  else if (prep === 'на' && (isRide(place.where) || place.isRoom) && isAt && !isLookedAt(search, at, prep))
    addCue(search, at, place.where === 'ship' ? 'outside' : 'inside', place.where, 'place');
  else if (RU_NEAR.has(prep)) {
    if (!place.isRoom) add('outside', 'near');
  } else if (!prep && verbs.length === 0) add('inside', 'place');
}

/** "on the bridge", «по лесу»: a place without walls. */
function openCue(search: Search, at: number): void {
  const { tokens, verbs, lang, out } = search;
  const next = tokens[at + 1];
  // "a night city bus", "a beach house": what kind of vehicle or house it is
  const kind = next?.gap === ' ' && !isVerbAt(search, at + 1) ? containerOf(next)?.where : null;
  const isTown = /^(?:city|town|village|country|roadside)$/u.test(tokens[at]!.low);
  if (lang === 'en' && kind && (kind !== 'building' || isTown)) return;
  const { prep } = prepOf(search, at);
  const verb = verbBefore(search, at);
  const isInPlace = out.list.some(
    (cue) =>
      cue.by === 'place' && cue.side === 'inside' && !verbs.some((own) => own.at > cue.at && own.at < at),
  );
  if (isInPlace || prep === 'of' || /^(?:с|от|о|об|из|для)$/u.test(prep)) return;
  if ((prep === 'above' || prep === 'over') && !verb) return;
  if (isLookedAt(search, at, prep) && !out.list.some(({ by }) => by === 'open')) return;
  if (lang === 'en' && !prep && verb && !/^(?:cross|reach|enter|leave|climb)$/u.test(verb.base)) return;
  addCue(search, at, 'outside', null, 'open');
}

/** Parts of a car: the wheel is inside, the hood is outside. */
function carCue(search: Search, at: number): Side | null {
  const { tokens, verbs, lang } = search;
  const { low } = tokens[at]!;
  // "Behind the wet windshield, Jack grips the wheel"
  const { prep } = prepOf(search, at);
  const isAtWheel =
    /^(?:windshield|windscreen|лобовым)$/u.test(low) &&
    /^(?:behind|за)$/u.test(prep) &&
    verbs.some((verb) => verb.subject.kind === 'person' && verb.cls !== 'SEE');
  if (isAtWheel) return 'inside';
  if (/^(?:hood|bonnet|капоте|капот|багажнике)$/u.test(low) && /^(?:on|against|на)$/u.test(prep))
    return 'outside';
  const isWheel =
    lang === 'en' &&
    low === 'wheel' &&
    (wordIn(search, at - 1) === 'steering' ||
      /^(?:behind|at)$/u.test(prep) ||
      /^(?:grip|turn|hold|hit)$/u.test(verbBefore(search, at)?.base ?? ''));
  if (isWheel && verbs.some(({ subject }) => subject.kind === 'person')) return 'inside';
  return CAR_PARTS.test(low) && !verbs.some((verb) => isMoving(search, verb, 'exit')) ? 'inside' : null;
}

function furnitureCue(search: Search, at: number): void {
  const { tokens, verbs, lang } = search;
  if (/^почтов/u.test(wordIn(search, at - 1))) return;
  const isEmptySeat =
    lang === 'en' && tokens[at]!.low === 'seat' && verbBefore(search, at) === undefined && verbs.length > 0;
  if (!isEmptySeat) addCue(search, at, 'inside', null, 'furniture');
}

function weatherCue(search: Search, at: number): void {
  const { prep } = prepOf(search, at);
  // "runs into the rain", «выбегает под дождь»: from here on it is outside
  const isWayOut =
    (search.lang === 'en' ? /^(?:into)$/u : /^(?:под|в)$/u).test(prep) &&
    ['enter', 'exit'].some((way) => isMoving(search, verbBefore(search, at), way as 'enter' | 'exit'));
  if (isWayOut) return addCue(search, at, 'outside', null, 'near');
  // «под дождь» is a direction, «под дождем» a place
  const isInIt =
    search.lang === 'en'
      ? /^(?:in|under|through)$/u.test(prep)
      : /^(?:в|сквозь|через)$/u.test(prep) ||
        (prep === 'под' && !/^(?:дождь|снег|ливень)$/u.test(search.tokens[at]!.low));
  if (isInIt) addCue(search, at, 'outside', null, 'weather');
}

/** What one word tells about the place. */
function readCue(search: Search, at: number): void {
  const { tokens, lang } = search;
  const token = tokens[at]!;
  const next = tokens[at + 1];
  // «сидит у окна» is inside; «за окном» is only seen
  if (
    /^(?:окна|окошка|подоконника|подоконнике|иллюминатора|бара)$/u.test(token.low) &&
    /^(?:у|возле|около|на)$/u.test(wordIn(search, at - 1)) &&
    !is(next, 'house', 'building')
  )
    return addCue(search, at, 'inside', null, 'furniture');
  if (is(token, 'view')) return;
  // "A light shines from inside", «Внутри лежат часы» of a melon that somebody has cut
  if ((is(token, 'inside') && wordIn(search, at - 1) === 'from') || token.low === 'изнутри') return;
  // whatever stands behind «за окном», "outside the window" is only seen
  const isBehindGlass = tokens.slice(0, at).some((own) => is(own, 'view'));
  if (is(token, 'inside') && !isBehindGlass) return insideCue(search, at);
  if (is(token, 'outside') && !isBehindGlass) return outsideCue(search, at);
  const place = containerOf(token);
  if (place) {
    // "a subway platform", "the hotel parking lot"
    const isOther =
      lang === 'en' && next?.gap === ' ' && is(next, 'mixed', 'open') && !isVerbAt(search, at + 1);
    if (!isOther && !isBehindGlass) (lang === 'en' ? englishPlace : russianPlace)(search, at, place);
    return;
  }
  if (isBehindGlass) return;
  if (is(token, 'open') && !(is(next, 'light') && next?.gap === ' ')) return openCue(search, at);
  const side = carCue(search, at);
  if (side) addCue(search, at, side, side === 'inside' ? 'car' : null, side === 'inside' ? 'place' : 'near');
  else if (is(token, 'furniture') && !is(token, 'open')) furnitureCue(search, at);
  else if (is(token, 'weather')) weatherCue(search, at);
  else if (is(token, 'mixed')) addCue(search, at, 'outside', null, 'mixed');
}

/** "her husband walks in", "he steps out", "gets off". */
function englishWay(search: Search, verb: Verb): void {
  const { tokens, out } = search;
  const word = (n: number) => wordIn(search, verb.at + n);
  const way = { at: verb.at, where: null, isRoom: false };
  // "the bouncer lets her in"
  if (verb.base === 'let' && /^(?:in|inside)$/u.test(word(2))) out.enter ??= way;
  if (/^(?:get|step|jump|climb|hop)$/u.test(verb.base) && word(1) === 'off') out.exit ??= way;
  // "pulls up in front of a hotel"
  if (/^(?:pull|drive|roll)$/u.test(verb.base) && word(1) === 'up')
    addCue(search, verb.at, 'outside', null, 'near');
  // "hails a cab"
  if (/^(?:hail|catch|flag)$/u.test(verb.base) && [1, 2, 3].some((n) => /^(?:taxi|cab)$/u.test(word(n))))
    addCue(search, verb.at, 'outside', null, 'near');
  // "gets in the back", "slides behind the wheel"
  const isToSeat =
    /^(?:get|climb|slide|jump|hop|slip|sit)$/u.test(verb.base) &&
    [2, 3, 4].some((n) => /^(?:back|wheel|backseat)$/u.test(word(n))) &&
    /^(?:in|into|behind|on)$/u.test(word(1));
  if (isToSeat) out.enter ??= { ...way, where: 'car' };
  const isEnd =
    tokens[verb.at + 2]?.kind !== 'word' ||
    /^(?:and|with|from|holding|wearing|carrying|soaking|wet)$/u.test(word(2)) ||
    /ing$/u.test(word(2));
  if (!EN_MOTION.test(verb.base) || !isEnd) return;
  if (/^(?:in|inside)$/u.test(word(1))) out.enter ??= way;
  // "The lights go out" is no way out
  if (/^(?:out|outside)$/u.test(word(1)) && verb.subject.kind !== 'thing')
    out.exit ??= { ...way, isOutdoors: word(1) === 'outside' };
}
/** The car whose door is opened in the same sentence. */
function rideBefore(tokens: readonly Token[], at: number): Container | null {
  const door = tokens.findIndex(({ low }) => /^(?:doors?|дверь|дверцу|двери)$/u.test(low));
  const ride = tokens
    .slice(Math.max(door, 0), at)
    .map((token) => containerOf(token)?.where ?? null)
    .find(isRide);
  return door >= 0 && door < at ? (ride ?? null) : null;
}
function russianWay(search: Search, verb: Verb): void {
  const { out } = search;
  const word = (n: number) => wordIn(search, verb.at + n);
  const way = { at: verb.at, where: null, isRoom: false };
  if (/^(?:вход|вош|заход|заш|вбег|вбеж|врыва|ворва)/u.test(word(0))) out.enter ??= way;
  // «садится сзади», «садится за руль», «садится на заднее сиденье»
  const isToSeat =
    /^(?:сад|сел|запрыг|забира|забрал)/u.test(word(0)) &&
    ([1, 2, 3].some((n) => /^(?:сзади|назад|вперед|руль)$/u.test(word(n))) ||
      (/^(?:задн|передн|пассажирск)/u.test(word(2)) && /^сидень/u.test(word(3))));
  if (isToSeat) out.enter ??= { ...way, where: 'car' };
  // «открывает дверь машины и садится внутрь»
  const ride = rideBefore(search.tokens, verb.at);
  if (
    ride &&
    /^(?:сад|сел|запрыг|влез|залез|забира|забрал|ныря)/u.test(word(0)) &&
    !search.tokens
      .slice(verb.at + 1, verb.at + 3)
      .some(({ kind, low }) => kind === 'word' && low !== 'внутрь')
  )
    out.enter ??= { ...way, where: ride };
  if (/^(?:подъез|подъех|подьез|подьех|подезж|припарк|паркует)/u.test(word(0)))
    addCue(search, verb.at, 'outside', null, 'near');
  if (/^(?:лов|пойма)/u.test(word(0)) && /^(?:такси|машину|попутку)$/u.test(word(1)))
    addCue(search, verb.at, 'outside', null, 'near');
  const isOut = /^(?:выход|выш|выбег|выбеж|уход|уше|ушла|ушли|убег|убеж)/u.test(word(0));
  if (isOut && !out.list.some((cue) => cue.at > verb.at && cue.by === 'place'))
    out.exit ??= { ...way, isOutdoors: word(1) === 'наружу' };
}

/** Everything a sentence tells about where the camera stands. */
function cuesOf(tokens: readonly Token[], verbs: readonly Verb[], lang: Lang): Cues {
  const search: Search = { tokens, verbs, lang, out: { list: [], enter: null, exit: null } };
  tokens.forEach(({ kind }, at) => {
    if (kind === 'word' && !isVerbAt(search, at)) readCue(search, at);
  });
  // «чтобы он ушёл» has not happened
  for (const verb of verbs)
    if (!verb.isWish && verb.under !== 'чтобы') (lang === 'en' ? englishWay : russianWay)(search, verb);
  return search.out;
}
const verbAfter = (verbs: readonly Verb[], at: number): Verb | undefined =>
  verbs.find((verb) => verb.at > at);
/** «смотрит в машину», «в дом» is a look at it; «в машине», «в доме» is a place. */
const isLookedAtPlace = (token: Token, prep: string, isLooked: boolean): boolean =>
  prep !== 'внутри' && isLooked && !/(?:е|и|ах|ях|у)$/u.test(token.low);
/** "inside the house", "outside the club": the word belongs to a place that is read by itself. */
const containerNear = (tokens: readonly Token[], at: number): boolean =>
  tokens.slice(at + 1, at + 5).some((token) => containerOf(token) !== null);

// ---- from sentences to moments ---------------------------------------------------------------------------------------------

interface Happening {
  cls: VerbClass;
  base: string;
  isNot: boolean;
}
/** One visible event, later one shot. */
interface Moment {
  text: string;
  src: string;
  tokens: Token[];
  events: Happening[];
  cls: VerbClass;
  subject: Subject['kind'];
  /** The word the sentence is about, to see whether the next one goes on with it. */
  about: string;
  who: Person | null;
  /** The sentence of its own does not say who does it. */
  needsName: boolean;
  spot: Spot;
  size: ShotSize | null;
  move: CameraMove | null;
  cameraWords: string | null;
  seconds: number | null;
  line: ClipShot['line'];
  /** Number of the shot he wrote himself. */
  shot: number | null;
  isLoose: boolean;
  isLinked: boolean;
  /** A state stood here first and opens the shot. */
  isOpened: boolean;
  isTwo: boolean;
  /** Its own words tell on which side of the wall the camera stands. */
  isTold: boolean;
  /** «Вдруг», "then". */
  isSudden: boolean;
  /** "Three years later": he wrote it on the screen between two scenes. */
  later: string | null;
}
/** Why the plan is not sure. Only `unsure` leaves this file. */
type Doubt =
  | 'loose'
  | 'numbers'
  | 'lead'
  | 'maybe-verb'
  | 'wish'
  | 'me'
  | 'order'
  | 'jump'
  | 'past'
  | 'verbless'
  | 'film-words'
  | 'camera'
  | 'side'
  | 'no-place'
  | 'other-state'
  | 'lost'
  | 'quote'
  | 'long'
  /** His length for the whole film does not fit the shots. */
  | 'length'
  | 'who'
  | 'scene'
  | 'label'
  | 'negated'
  | 'fragment'
  | 'unknown';

interface Story {
  lang: Lang;
  speech: Speech;
  cast: Cast;
  quotes: Quote[];
  text: string;
  moments: Moment[];
  shared: { style: string[]; place: string[]; light: string[] };
  never: string[];
  changed: ClipPlan['changed'];
  doubts: Set<Doubt>;
  /** Places in the text of the words that found a home. */
  used: Set<number>;
  here: Spot | null;
  spots: Map<string, Spot>;
  /** Who left the room, and nobody said where to. */
  gone: Set<string>;
  /** Weather, a street or a view is named: the outside may be shown without inventing it. */
  hasOutside: boolean;
  container: Container | null;
  /** "A cafe on a rainy street": nobody said yet that the story is inside. */
  isOnlyNamed: boolean;
  /** A vehicle was shown from outside and nobody has said yet where the people are. */
  isBesideRide: boolean;
  /** The second reading of a short text: a state and what follows it are two shots. */
  isSplit: boolean;
  /** «Outside: a small cabin»: said in so many words for this sentence. */
  isOutsideHere: boolean;
  /** The setup sentence that is read now has named an inside: "a penthouse, the city at night" stays in the penthouse. */
  isInsideHere: boolean;
  /** The last vehicle or building he named: «внутри» means that one. */
  nearby: Container | null;
  /** "The taxi stops at a hotel": "inside" can mean both. */
  isEither: boolean;
  hasPlace: boolean;
  pending: { size: ShotSize | null; move: CameraMove | null; words: string[]; src: string } | null;
  isNumbered: boolean;
  isPast: boolean;
  hasMusic: boolean;
  /** He drives: the next shot is probably in the car, but nobody said so. */
  isGuessed: boolean;
  /** Clothes and hair under a label of their own; whose they are is known at the end. */
  looks: string[];
  later: string | null;
  /** "Interior, close-up: …" at the start of a shot he numbered. */
  said: { side: Side; shot: number } | null;
  /** The sentence before told where the next picture is. */
  isMoved: boolean;
  /** Places of the words that became the look of a person. */
  told: Set<number>;
  /** Several numbered shots begin with a place of their own. */
  hasHeads: boolean;
  /** Places of the words that are no story: labels, numbers of shots, "wide shot of", "we see". */
  aside: Set<number>;
}

const strip = (tokens: readonly Token[], marks = /^[\s,.;:!?…—–-]$/u): Token[] => {
  let from = 0;
  let to = tokens.length;
  while (from < to && tokens[from]!.kind === 'mark' && marks.test(tokens[from]!.text)) from += 1;
  while (to > from && tokens[to - 1]!.kind === 'mark' && marks.test(tokens[to - 1]!.text)) to -= 1;
  return tokens.slice(from, to);
};

// Words about the camera at the start of a sentence, and those that only tell that there is a film.
const SIZE_WORDS: Record<Lang, readonly (readonly [ShotSize, string])[]> = {
  en: [
    ['detail', 'extreme close(?:-| )?ups?|macro(?: shot)?|insert(?: shot)?|detail(?: shot)?'],
    ['close', '(?:medium |tight |big )?close(?:-| )?ups?(?: shot)?'],
    [
      'wide',
      "(?:very |extreme |super )?wide(?: angle|-angle)?(?: establishing| aerial| drone)?(?: shot| view)?|establishing shot|long shot|full shot|drone(?: shot| view| footage)?|aerial(?: shot| view| drone shot)?|bird's-eye view",
    ],
    ['medium', '(?:medium|mid|mid-?wide|two|over-the-shoulder|waist)(?: |-)shot'],
  ],
  ru: [
    [
      'detail',
      '(?:очень|сверх|супер) ?крупн\\S*(?: план\\S*)?|макро(?:съемка|план)?|детал(?:ь|ьно)|деталь крупно',
    ],
    ['close', 'крупн\\S* план\\S*|крупно|крупным планом'],
    [
      'wide',
      'общ\\S* план\\S*|дальн\\S* план\\S*|широк\\S* план\\S*|общий|съемка с (?:дрона|воздуха|высоты)|с высоты птичьего полета|вид сверху',
    ],
    ['medium', 'средн\\S* план\\S*|поясн\\S* план\\S*'],
  ],
};
const PLAIN_SHOT: Record<Lang, string> = {
  en: '(?:low angle |low-angle |high angle |high-angle |tracking |dolly |handheld |static |cinematic |steadicam |pov |single |opening |final |next |last )*(?:shot|view|footage|frame)|(?:[a-z0-9-]+ ){1,4}(?:shot|footage) of(?= (?:a|an|the|two|three) )',
  ru: '(?:первый |следующий |последний |финальный )?(?:кадр|план)',
};
const BEFORE_SIZE: Record<Lang, string> = {
  en: '(?:then |next |finally |now |and |cut to |we see |a |an |the |slow motion |slow-motion |cinematic |dramatic |handheld |ultra |realistic |slow |beautiful |, )*',
  ru: '(?:затем |потом |далее |сразу |, )*',
};
const AFTER_SIZE: Record<Lang, string> = {
  en: '(?: (?:of|on|at|from|showing|shows|as|where|with|:|,|—|–|-)(?= ))?',
  ru: '(?: (?:на|:|,|—|–|-)(?= ))?',
};
const MOVES: readonly (readonly [CameraMove, RegExp])[] = [
  [
    'push',
    /push(?:es|ing)?(?:-| )?in|push(?:es|ing)|zoom(?:s|ing)?(?:-| )?in|dolly(?:-| )?in|moves? (?:closer|toward)|approach|наезд|наезжа|приближа|придвига/iu,
  ],
  [
    'pull',
    /pull(?:s|ing)?(?:-| )?(?:back|out|away)|zoom(?:s|ing)?(?:-| )?out|dolly(?:-| )?out|moves? (?:back|away)|отъезд|отъезжа|отдаля|удаля/iu,
  ],
  ['follow', /follow|track(?:s|ing)|следу(?:ет|ю)|следит|сопровожда|движется за|едет за/iu],
  ['orbit', /orbit|circl|around|rotat|вокруг|облет|облета|кружит/iu],
  ['tilt', /tilt|moves? (?:up|down)|crane|вверх|вниз|поднимается|опускается/iu],
  ['pan', /\bpan(?:s|ning)?\b|sweep|slides|панорам|скольз/iu],
  ['still', /static|still|locked|fixed|does not move|статич|неподвижн|стоит на месте/iu],
];
const moveIn = (text: string): CameraMove | null => MOVES.find(([, rule]) => rule.test(text))?.[0] ?? null;
const CAMERA_AS_THING =
  /(?<!\p{L})(?:clicks?|flash(?:es)?|falls?|breaks?|beeps?|щ[её]лк\p{L}*|вспыхива\p{L}*|пада\p{L}*|разбива\p{L}*|пищит)(?!\p{L})/iu;
const FILM_WORDS: Record<Lang, RegExp> = {
  en: /^(?:(?:then |next |finally |now |and |but |, )*(?:(?:the |this |our )?(?:video|film|clip|scene|story|movie|trailer|shot|sequence) (?:slowly )?(?:starts|begins|opens|ends|finishes|shows|closes|follows)(?: with| on| by| in| as)?|we (?:can )?(?:now )?(?:see|watch)(?: that| how)?|you (?:can )?see|cut to|(?:the )?camera (?:shows|reveals|sees|captures|is on|focuses on)|in the (?:first|next|last|final) (?:shot|scene|frame))(?: :| ,)?) (?=\S)/iu,
  ru: /^(?:(?:затем |потом |далее |теперь |и |, )*(?:(?:видео|фильм|ролик|клип|сцена|история) (?:начинается|заканчивается|открывается|показывает)(?: с того ,? ?как| с| тем ,? ?как| на)?|мы видим(?: ,? ?как)?|видно(?: ,? ?как)?|в кадре|(?:камера )?показыва(?:ет|ем)(?: ,? ?как)?|камера показывает|в (?:первом|следующем|последнем) кадре)(?: :| ,)?) (?=\S)/iu,
};
/** Only a word before the picture: "we see", "cut to", «в кадре». The rest tells about a film and is not sure. */
const HARMLESS =
  /(?:we (?:can )?(?:now )?(?:see|watch)|cut to|camera (?:shows|reveals)|мы видим|в кадре|видно|показыва)/iu;

/** Cuts words off the start of the tokens, as many as the pattern takes. */
function cutHead(tokens: readonly Token[], rule: RegExp): { head: string; rest: Token[] } {
  const hit = rule.exec(tokens.map(({ low, text }) => low || text || '\uE000').join(' ') + ' ');
  if (!hit || !hit[0].trim()) return { head: '', rest: [...tokens] };
  const count = hit[0].trim().split(' ').length;
  return { head: hit[0].trim(), rest: tokens.slice(count) };
}
function sizeAt(
  tokens: readonly Token[],
  lang: Lang,
): { size: ShotSize | null; head: string; rest: Token[] } {
  for (const [size, words] of [...SIZE_WORDS[lang], [null, PLAIN_SHOT[lang]] as const]) {
    const { head, rest } = cutHead(
      tokens,
      new RegExp(`^${BEFORE_SIZE[lang]}(?:${words})(?= )${AFTER_SIZE[lang]}`, 'iu'),
    );
    const next = rest[0];
    // "A shot rings out"
    if (
      size === null &&
      next &&
      /^(?:rings?|rang|echo(?:es|ed)?|cracks?|breaks?|is|sounds?|hits?|раздается|гремит|звучит)$/u.test(
        next.low,
      )
    )
      continue;
    // «крупная женщина», "a wide street": a word of its own
    if (head && (rest.length === 0 || size !== null || next)) return { size, head, rest };
  }
  return { size: null, head: '', rest: [...tokens] };
}

const CAMERA_WORD = /^(?:camera|камера|камеры|камеру)$/u;
const isCameraMove = (tokens: readonly Token[]): boolean =>
  /^(?:(?:the|a|an|slow|smooth|gentle|fast|dramatic|медленный|плавный|быстрый) )*(?:push-in|push in|pull-back|pull back|dolly|zoom|orbit|crane|panning|tracking shot|наезд|отъезд|облет|панорама)(?: |$)/iu.test(
    tokens.map(({ low }) => low).join(' '),
  );

const has2 = (list: readonly VerbClass[], cls: VerbClass): boolean => list.includes(cls);
const QUIET: readonly VerbClass[] = ['STATE', 'SOUND', 'AMBIENT', 'HEAR', 'MOOD', 'WEATHER'];
const loud = (events: readonly Happening[]): number => events.filter(({ cls }) => !has2(QUIET, cls)).length;
const RANK: readonly VerbClass[] = [
  'SPEECH',
  'BODY',
  'HAND',
  'SEE',
  'FACE',
  'OBJECT',
  'OTHER',
  'HEAR',
  'SOUND',
  'AMBIENT',
  'STATE',
  'WEATHER',
  'MOOD',
];
/** What did not happen decides nothing, unless it is all there is. */
function mainOf(events: readonly Happening[]): VerbClass {
  const done = events.filter(({ isNot }) => !isNot);
  return RANK.find((cls) => (done.length > 0 ? done : events).some((event) => event.cls === cls)) ?? 'STATE';
}

/** A verb with everything that belongs to it. */
interface Action {
  from: number;
  to: number;
  verbs: Verb[];
  main: Verb;
  isThen: boolean;
  /** «, а»: something else at the same time. */
  isContrast: boolean;
}
const THEN: Record<Lang, RegExp> = {
  en: /^(?:then|next|after|finally|suddenly|afterwards|later)$/u,
  ru: /^(?:потом|затем|после|наконец|вдруг|внезапно|далее|тут)$/u,
};
/** Words that only bind two sentences and say nothing at the start of a shot. */
const BINDS: Record<Lang, RegExp> = {
  en: /^(?:and|but|then|so|or|yet)$/u,
  ru: /^(?:и|а|но|да|потом|затем)$/u,
};

function actionsOf(tokens: readonly Token[], verbs: readonly Verb[], lang: Lang): Action[] {
  const finite = verbs.filter(({ isIng }) => !isIng);
  const out: Action[] = [];
  let before: Verb[] = [];
  for (const verb of finite) {
    const last = out.at(-1);
    // "While he bends over the map, the queen …": the first half alone is no picture
    const isHeld = verb.under !== null && (!last || !/^(?:while|пока)$/u.test(verb.under));
    if (isHeld) {
      if (last) last.verbs.push(verb);
      else before.push(verb);
      continue;
    }
    let from = verb.from;
    // «и», «потом», the comma: they stand between the two
    while (
      from > 0 &&
      (tokens[from - 1]!.kind === 'mark' || BINDS[lang].test(tokens[from - 1]!.low)) &&
      from - 1 > (last?.main.at ?? -1)
    )
      from -= 1;
    // A piece the studio exchanged is one piece, also when it holds a verb of its own.
    if (
      last &&
      tokens[verb.at]!.from === tokens[Math.max(0, verb.from - 1)]!.from &&
      tokens[verb.at]!.from === tokens[Math.max(0, verb.from - 2)]!.from
    ) {
      last.verbs.push(verb);
      continue;
    }
    const between = tokens.slice(from, verb.at + 1);
    out.push({
      from,
      to: tokens.length,
      verbs: [...before, verb],
      main: verb,
      isThen: between.some(({ low }) => THEN[lang].test(low)),
      isContrast:
        between.some(({ low }) => (lang === 'ru' ? low === 'а' : low === 'while')) || verb.under !== null,
    });
    if (last) last.to = from;
    before = [];
  }
  if (out.length === 0 && before.length > 0)
    out.push({
      from: 0,
      to: tokens.length,
      verbs: before,
      main: before[0]!,
      isThen: false,
      isContrast: false,
    });
  if (out[0]) out[0].from = 0;
  return out;
}

/** The people and things an action speaks about, to see whether two actions are one event. */
const TOUCHES = /^(?:kiss|hug|embrace|slap|stroke|caress|надев|надет|целу|поцел|обним|обня|глад|пристег)/u;
const linksTo = (tokens: readonly Token[]): boolean =>
  tokens.some(({ low }) => /^(?:him|her|them|it|his|their|ей|ему|его|ее|нее|него|ней|ним|им|их)$/u.test(low));

/** What a vehicle does to the people in it. */
const JOLTS =
  /^(?:stop|brake|shake|jolt|lurch|swerve|тормоз|затормоз|останав|остано|тряс|тряхн|дерга|накрен)/u;
const REVEALS =
  /^(?:open|lift|turn|pull|look|raise|unfold|откр|подн|подним|обор|обер|повер|повор|огляд|огля|смотр|посмотр|загляд|загля|развор|вскр|вынима)/u;

/** At most two actions of one person in one shot; what is seen and the face that answers stay together. */
function groupActions(actions: readonly Action[], tokens: readonly Token[], story: Story): Action[][] {
  const out: Action[][] = [];
  const isLong = actions.length >= 3;
  for (const action of actions) {
    const group = out.at(-1);
    if (!group) {
      out.push([action]);
      continue;
    }
    const events = group.flatMap(({ verbs }) => verbs);
    const count = events.filter(({ cls }) => !has2(QUIET, cls)).length;
    const last = group.at(-1)!;
    const { cls, subject } = action.main;
    const previous = last.main.subject;
    const isOwn = !subject.isSame && subject.at >= 0;
    const isOther =
      isOwn &&
      wordAt(tokens, subject.at) !== wordAt(tokens, previous.at) &&
      !isSamePerson(tokens, subject, previous, story);
    const isReveal = cls === 'SEE' && count <= 2 && REVEALS.test(last.main.base) && !isOther;
    const isAnswer = cls === 'FACE' && !isOther && (last.main.cls === 'SEE' || last.main.cls === 'HEAR');
    const isTwoPeople = isOther && subject.kind === 'person' && previous.kind === 'person';
    const own = tokens.slice(action.from, action.to);
    // "the glass slides off the table and shatters"
    const isGoingOn = subject.isSame && (subject.kind === 'thing' || subject.kind === 'vehicle');
    // «поворачивает ключ, мотор не заводится»: what does not happen is no picture of its own
    const isResult = action.main.isNot && subject.kind === 'thing' && !action.isThen;
    // "The train brakes, everybody falls forward": told from the seat
    const isJolt =
      story.here?.side === 'inside' &&
      previous.kind === 'vehicle' &&
      isOther &&
      group.length === 1 &&
      JOLTS.test(last.main.base);
    // "Water comes up through the floor grates and a wooden crate floats past with a phone on it": two pictures
    const isTwoThings =
      isOther &&
      subject.kind === 'thing' &&
      previous.kind === 'thing' &&
      !has2(QUIET, cls) &&
      count >= 1 &&
      !linksTo(tokens.slice(action.from, action.main.at + 3)) &&
      [own, tokens.slice(group[0]!.from, last.to)].every((part) => wordsIn(part).length >= 6);
    const isMeanwhile = /^(?:while|пока)$/u.test(action.main.under ?? '') && subject.kind === 'thing';
    const isFresh =
      !isResult &&
      !isJolt &&
      (isTwoThings ||
        (action.isThen && count >= 1 && !isReveal) ||
        // "sleeps while city lights slide across her face" is seen at once
        (action.isContrast && isOther && !has2(QUIET, cls) && !isMeanwhile) ||
        (isTwoPeople && !linksTo(own)) ||
        (count >= 2 && !isGoingOn && !isReveal && !isAnswer && !has2(QUIET, cls)) ||
        (isLong && isOwn && subject.kind === 'person' && count >= 1 && !isReveal && !isAnswer) ||
        (isLong && isOther && count >= 1 && !has2(QUIET, cls) && previous.kind === 'person'));
    if (isFresh) out.push([action]);
    else group.push(action);
  }
  return out;
}
const wordAt = (tokens: readonly Token[], at: number): string => tokens[at]?.low ?? '';
function isSamePerson(tokens: readonly Token[], a: Subject, b: Subject, { cast, speech }: Story): boolean {
  if (a.kind !== 'person' || b.kind !== 'person' || a.at < 0 || b.at < 0) return false;
  const one = whoIs(tokens, a.at, cast, speech);
  const two = whoIs(tokens, b.at, cast, speech);
  if (!one || !two) return false;
  if (one.key === two.key) return true;
  // "Anna opens the door and she smiles": nobody else can be meant
  const isPronoun = /^(?:he|she|он|она)$/u.test(wordAt(tokens, a.at));
  return isPronoun && one.sex !== null && (two.sex === one.sex || two.sex === null);
}

const addTo = (list: string[], text: string): void => {
  const own = tidy(text);
  if (own && !list.includes(own)) list.push(own);
};
const ONLY_SIDE = /^(?:inside|interior|exterior|outside|int|ext|внутри|снаружи|интерьер|экстерьер)$/u;

/** "No music", "Keep the same faces in all shots", «Без текста на экране»: a wish for the whole film, no picture. */
const NOTE: Record<Lang, RegExp> = {
  en: /^(?:no (?:on-?screen )?(?:text|captions?|subtitles?|watermarks?|logos?|music|soundtrack|dialogues?|speech|talking|voice-?over|narration|blood|gore|cuts|camera shake)(?:$| on | in | or | and |,)|(?:please )?(?:keep|maintain|preserve|ensure) .*(?:same|consisten|identical|realistic|natural)|(?:avoid|do not|don't) (?:add|show|use|include|change)?)/iu,
  ru: /^(?:(?:\p{L}+[ ,]+){1,4}не (?:менять|меняй|надо|нужн\p{L}+|добавлять|показывать)(?!\p{L})|без (?:текста|субтитров|надписей|титров|логотипов|музыки|слов|диалогов|речи|закадрового голоса|крови)(?!\p{L})|(?:пожалуйста )?(?:сохран(?:и|яй|ить)(?:те)?) .*(?:одинаков|те же|тот же|одни и те)|(?:не (?:добавля|показыва|меня|используй)|избега)\p{L}*)/iu,
};
const isNote = (tokens: readonly Token[], lang: Lang): boolean =>
  NOTE[lang].test(showOf(tokens)) && !tokens.some(({ kind }) => kind === 'line');

/** A piece without an event, into the list it belongs to. */
function addShared(tokens: readonly Token[], story: Story, held: LabelKind | null = null): void {
  const own = strip(tokens);
  if (own.length === 0) return;
  noteOutside(own, story);
  const { lang, shared } = story;
  const lows = wordsIn(own).map(({ low }) => low);
  if (lows.every((low) => ONLY_SIDE.test(low))) return void learnPlace(own, story, lang);
  const text = showOf(own);
  if (/^\d+$/u.test(text)) return;
  const forbid = (line: string) => {
    for (const { from } of own) story.aside.add(from);
    addTo(story.never, line);
  };
  if (/^(?:no|without|без) (?:\S+ )?(?:music|soundtrack|музыки)$/iu.test(text)) return forbid('No music');
  if (
    /^(?:no|without|без) (?:\S+ )?(?:text|captions|subtitles|текста|субтитров|надписей)(?: (?:on|in|на|в) .*)?$/iu.test(
      text,
    )
  )
    return forbid('No on-screen text, no subtitles');
  if (/^(?:no (?:dialogues?|speech|talking)|without words|без (?:слов|диалогов|речи))$/iu.test(text)) return;
  // "No music, only wind and the engine"
  if (/^(?:only|just|только|лишь)$/u.test(own[0]!.low) && story.never.includes('No music'))
    return addTo(shared.style, `sound: ${text}`);
  const kind = kindOf(own);
  if (kind === 'DROP') return;
  // «Камера внутри лимузина»
  const isCameraInside =
    kind === 'STYLE' && /^(?:the |a )?(?:camera|камера)/iu.test(own.map(({ low }) => low).join(' '));
  if ((kind === 'LIGHT' || isCameraInside) && has(own, 'inside')) learnPlace(own, story, lang);
  if (held === 'light' || (held === null && kind === 'LIGHT')) addTo(shared.light, text);
  else if ((held === 'place' && kind !== 'STYLE') || kind === 'PLACE') {
    if (has(own, 'format') && !has(own, 'open', 'building', 'house', 'room'))
      return addTo(shared.style, text);
    addTo(shared.place, text);
    learnPlace(own, story, lang);
  } else addTo(shared.style, text);
}

/** What a piece of the setup says about the place: container, outside, side of the camera. `isShown`: it is a shot of its own. */
function learnPlace(
  tokens: readonly Token[],
  story: Story,
  lang: Lang,
  isShown = false,
  isWide = false,
): boolean {
  noteOutside(tokens, story);
  // "Rain outside", «на улице снег»: how it is out there, not where the camera is
  const isHead = /^(?:ext|exterior|экстерьер)$/u.test(tokens[0]!.low);
  if (has(tokens, 'weather') && has(tokens, 'outside') && !isHead) return false;
  const cues = cuesOf(tokens, [], lang).list;
  // «двор, длинный стол»: a table can stand in the open
  const isOpenAir = story.here?.side === 'outside' && story.moments.length === 0;
  const inside = cues.find(({ side, by }) => side === 'inside' && !(isOpenAir && by === 'furniture'));
  const outside = cues.find(({ side, by }) => side === 'outside' && by !== 'mixed');
  const word = cues.find(({ by }) => by === 'word');
  if (inside && !word) {
    const seen = seenFromOutside(tokens, inside, isWide);
    if (seen && isShown) {
      story.nearby = containerOf(tokens[inside.at])!.where;
      story.here = { side: 'outside', where: null };
      story.hasPlace = true;
      return true;
    }
    // "An old blue car. A woman reads.": nobody said that she sits in it
    const isSaid =
      has(tokens, 'room') ||
      // "Taxi, night.": the heading of a scene, not a picture of a taxi
      wordsIn(tokens).length === 1 ||
      tokens.slice(0, inside.at).some(({ low }) => /^(?:in|inside|on|within|в|во|внутри|на)$/u.test(low));
    if (seen === 'around' || (inside.where === 'car' && !isSaid)) story.isOnlyNamed = true;
  }
  const isRooftop =
    outside !== undefined && inside !== undefined && outside.at < inside.at && inside.at - outside.at <= 1;
  // "a house in the forest", «избушка на краю деревни»: the place is the house, and the forest is around it
  const found = word ?? (isRooftop ? outside : (inside ?? outside));
  const at = tokens.findIndex((token) => containerOf(token) !== null);
  if (at >= 0 && inside && !isRooftop && (word ?? inside).side === 'inside') setContainer(story, tokens, at);
  else if (at >= 0) story.nearby = containerOf(tokens[at])!.where;
  const isMixed = cues.some(({ by }) => by === 'mixed');
  const isIndoors = story.here?.side === 'inside' && !isRide(story.here.where);
  if (isMixed && (found ? found.side === 'inside' : isIndoors)) story.doubts.add('side');
  if (!found) return false;
  // «Богатый особняк, вечеринка у бассейна»: two places, and only he knows which one
  const isTwoPlaces =
    !word &&
    inside &&
    !isRide(inside.where) &&
    (outside?.by === 'open' || outside?.by === 'near') &&
    outside.at > inside.at &&
    tokens.slice(inside.at, outside.at).some(({ text }) => text === ',');
  if (isTwoPlaces) story.doubts.add('side');
  if (word) story.isOutsideHere = word.side === 'outside';
  else if (story.isOutsideHere && found.side === 'inside') {
    story.nearby = found.where ?? story.nearby;
    return true;
  }
  if (word?.side === 'inside') story.isOnlyNamed = false;
  if (found.side === 'inside') story.isInsideHere = true;
  else if (!word && story.here?.side === 'inside' && story.moments.length === 0) {
    story.hasOutside = true;
    const isNear = outside?.by === 'near' || outside?.by === 'open';
    if (!story.isInsideHere || (isIndoors && isNear)) story.doubts.add('side');
    return false;
  }
  if (story.moments.length > 0 && story.here && story.here.side !== found.side && !word && !story.hasHeads)
    story.doubts.add('scene');
  const told = found.where ?? cues.find((cue) => cue.where)?.where ?? null;
  const where = told ?? story.container ?? story.nearby;
  if (told === null && found.side === 'inside' && story.isEither) story.doubts.add('side');
  story.here = { side: found.side, where: found.side === 'inside' ? where : null };
  story.isMoved = true;
  // The place can be named at the end: then it holds for everything before it.
  if (!story.hasPlace) for (const moment of story.moments) moment.spot = story.here;
  story.hasPlace = true;
  story.container ??= story.here.where;
  return false;
}
/** "a lighthouse on a cliff", «старая церковь на холме»: the house itself may be the picture. */
function seenFromOutside(
  tokens: readonly Token[],
  { at, where }: Cue,
  isWide: boolean,
): 'around' | 'whole' | null {
  const isIn = tokens.slice(0, at).some(({ low }) => /^(?:in|inside|on|в|во|внутри|на)$/u.test(low));
  if (isIn || has(tokens, 'room') || containerOf(tokens[at])?.isRoom !== false) return null;
  if (tokens.slice(at + 1).some((token) => is(token, 'open', 'weather') && !is(token, 'light')))
    return 'around';
  return isWide && (isRide(where) || where === 'house') ? 'whole' : null;
}
function noteOutside(tokens: readonly Token[], story: Story): void {
  const inside = tokens.findIndex((token) => containerOf(token) !== null);
  const hasWeather = tokens.some(
    (token) =>
      is(token, 'weather') &&
      !/^(?:smoke|steam|dust|haze|heat|дым|дыма|дымом|пар|пара|пыль|пыли)/u.test(token.low),
  );
  const hasOpen = tokens.some((token, at) => is(token, 'open') && !(at > 0 && at === inside + 1));
  // "neon signs behind the window", «едет по ночному городу»
  const isView =
    has(tokens, 'view') &&
    (has(tokens, 'light', 'open', 'writing') ||
      tokens.some(({ low }) => /^(?:stars?|moon|clouds?|звезд\p{L}*|лун\p{L}+)$/u.test(low)));
  if (hasWeather || hasOpen || isView) story.hasOutside = true;
}
/** "The cabin of a private jet", «гостиная старого особняка»: the room is named, and the house behind it is the place. */
function around(tokens: readonly Token[], first: number): Token | undefined {
  let at = first;
  if (!containerOf(tokens[at])?.isRoom) return tokens[at];
  // "engine room of a ship": both words are the room
  while (containerOf(tokens[at + 1])?.isRoom && tokens[at + 1]!.gap === ' ') at += 1;
  const end = tokens.findIndex(({ kind }, k) => k > at && kind !== 'word');
  const behind = tokens.slice(at + 1, end < 0 ? at + 6 : Math.min(end, at + 6));
  const n = behind.findIndex((token) => containerOf(token)?.isRoom === false);
  const isPart = n > 0 && (RU_ADJECTIVE.test(behind[0]!.low) || behind[0]!.low === 'of');
  return n === 0 && /\p{Script=Cyrillic}/u.test(behind[0]!.low) ? behind[0] : isPart ? behind[n] : tokens[at];
}
function setContainer(story: Story, tokens: readonly Token[], at: number): void {
  const found = containerOf(around(tokens, at));
  if (story.container || !found) return;
  story.container = found.where;
}
/** "a black luxury sedan": the noun and only the adjectives directly before it. */
function nounWithAdjectives(tokens: readonly Token[], at: number, lang: Lang): Token[] {
  let from = at;
  while (from > 0) {
    const token = tokens[from - 1]!;
    const isAdjective =
      token.kind === 'word' &&
      (lang === 'en'
        ? is(token, 'adj', 'quality') ||
          (is(token, 'time', 'dark') && !is(token, 'person')) ||
          (is(token, 'open') && from === at) ||
          /-(?:old|style|class)$/u.test(token.low)
        : /(?:ый|ий|ой|ая|яя|ое|ее|ого|его|ому|ему|ым|им|ом|ем|ую|юю)$/u.test(token.low) &&
          !RU_SMALL.has(token.low) &&
          // «Мы видим роскошный лимузин»
          !(/[ие]м$/u.test(token.low) && wordAt(tokens, from - 2) === 'мы') &&
          !is(token, 'room'));
    if (!isAdjective || isFunctionWord(token.low, lang)) break;
    from -= 1;
  }
  return tokens.slice(from, at + 1);
}

/** Verbs that only say how it is outside or how it feels: "Heavy rain falls", «Тишина заполняет комнату». */
function isAtmosphere(tokens: readonly Token[], verbs: readonly Verb[], story: Story): boolean {
  if (has(tokens, 'person', 'animal', 'small', 'part') && !has(tokens, 'mood')) return false;
  if (tokens.some((_, at) => isPersonAt(tokens, at, story.speech))) return false;
  // "the shadow waves at her"
  if (
    verbs.some(({ cls }) => !has2(QUIET, cls)) &&
    tokens.some(({ low }) => /^(?:him|her|them|ему|ей|им|него|нее|них)$/u.test(low))
  )
    return false;
  const isStart = verbs.some(({ base }) => /^(?:begin|start|stop|начин|начал|прекр)/u.test(base));
  if (isStart && story.moments.length > 0) return false;
  // "Smoke fills the room" in the middle of the story is an event, "Rain falls" is still the weather
  const isEvent = verbs.some(
    (verb) =>
      verb.cls !== 'STATE' &&
      /^(?:smoke|steam|fire|flames|water|dust|sand|sparks|дым|пар|огонь|пламя|вода|пыль|песок|искры)$/u.test(
        tokens[verb.subject.at]?.low ?? '',
      ),
  );
  if (isEvent && story.moments.length > 0) return false;
  // Law 1: once the story runs, "A storm rises" and "Leaves fall on their knees" are pictures of their own.
  if (story.moments.length > 0 && verbs.some(({ cls }) => cls !== 'STATE' && cls !== 'MOOD')) return false;
  // "The rain pours on a car stopped at a red light": that is the first picture
  if (
    story.moments.length === 0 &&
    tokens.some((token) => is(token, 'vehicle') || isRide(containerOf(token)?.where ?? null))
  )
    return false;
  return verbs.every((verb) => {
    if (verb.cls === 'WEATHER' || verb.cls === 'MOOD') return true;
    const subject = tokens[verb.subject.at];
    // a thing no list has: "The Aurora stands in the fog"
    if (subject && subject.tags.size === 0 && !isFunctionWord(subject.low, story.lang)) return false;
    if (
      verb.cls === 'STATE' &&
      /^(?:is|be|был|есть|stand|hang|сто|вис|лежи)/u.test(verb.base || wordAt(tokens, verb.at))
    )
      return has(tokens, 'time', 'weather', 'light', 'dark', 'mood') && !has(tokens, 'big', 'person');
    if (is(subject, 'light') && !is(subject, 'small', 'big'))
      return (
        story.moments.length === 0 &&
        /^(?:shine|glow|burn|flicker|fall|reflect|свет|гор|мерц|сия|отраж|пада)/u.test(verb.base)
      );
    return is(subject, 'weather', 'mood') && !is(subject, 'big');
  });
}

function momentOf(
  own: readonly Token[],
  verbs: readonly Verb[],
  tokens: readonly Token[],
  unit: Unit,
  story: Story,
): Moment {
  const { lang, cast, speech } = story;
  const main = verbs.find((verb) => !has2(QUIET, verb.cls)) ?? verbs[0];
  const subject = main?.subject ?? NOBODY;
  const token = tokens[subject.at];
  const verb = main ? wordAt(tokens, main.at) : '';
  const isImpersonal = lang === 'ru' && subject.kind === 'none' && /(?:ут|ют|ат|ят)(?:ся)?$/u.test(verb);
  // "there is a gun"; «загорается зелёный»: only what a person does can miss its person
  const isThere =
    lang === 'ru'
      ? /^(?:нет|есть|был[аои]?)$/u.test(verb)
      : /^(?:there|there's)$/u.test((main && wordAt(tokens, main.at - 1)) || verb) ||
        // "On the floor behind her lies a man"
        (main !== undefined &&
          /^(?:lies|stands|sits|hangs|waits)$/u.test(verb) &&
          EN_WORDS.prep.has(wordAt(tokens, 0)) &&
          /^(?:an?|the|his|her|one|two|three)$/u.test(wordAt(tokens, main.at + 1))) ||
        // "Inside is a photo", "In the box are two rings"
        (/^(?:is|are|was|were)$/u.test(verb) &&
          (wordAt(tokens, 0) === 'inside' || EN_WORDS.prep.has(wordAt(tokens, 0))));
  const isHuman =
    main !== undefined &&
    (main.classes.length === 0 ||
      main.classes.some((cls) => !['OBJECT', 'AMBIENT', 'SOUND', 'WEATHER', 'MOOD'].includes(cls)));
  const isDropped = isHuman && subject.kind === 'none' && !isImpersonal && !isThere;
  if (token && isUnknownWord(tokens, subject.at, speech)) story.doubts.add('unknown');
  const about = token ?? wordsIn(own).find((word) => is(word, 'part', 'small', 'person', 'big'));
  const named =
    token && subject.kind !== 'thing' && subject.kind !== 'vehicle'
      ? whoIs(tokens, subject.at, cast, speech)
      : null;
  const who =
    named ??
    (isDropped ? (story.moments.at(-1)?.who ?? null) : null) ??
    (about ? ownerOf(tokens, tokens.indexOf(about), story) : null);
  const events: Happening[] = verbs.map(({ cls, base, isNot }) => ({
    cls: isImpersonal && cls !== 'OTHER' ? 'SOUND' : cls,
    base,
    isNot,
  }));
  const first = verbs[0];
  const start = tokens.indexOf(own[0]!);
  const hasSubject = first !== undefined && first.subject.at >= start && first.subject.at >= 0;
  const doer = lang === 'ru' && first && !hasSubject ? doerBefore(tokens, start, first.at) : null;
  if (doer === 'unknown') story.doubts.add('unknown');
  return {
    text: showOf(own),
    src: unit.src,
    tokens: [...own],
    events,
    // "Clara steps out while photographers shout": the side clause is not the picture
    cls: mainOf(verbs.every(({ under }) => under) ? events : events.filter((_, k) => !verbs[k]!.under)),
    subject: who && subject.kind === 'none' ? 'person' : subject.kind,
    about: token?.low ?? about?.low ?? '',
    who,
    needsName:
      first !== undefined &&
      !first.isIng &&
      !hasSubject &&
      doer === null &&
      !isImpersonal &&
      (first.subject.kind === 'person' || isDropped),
    spot: { side: 'outside', where: null },
    size: null,
    move: null,
    cameraWords: null,
    seconds: unit.seconds,
    line: null,
    shot: unit.shot,
    isLoose: unit.isLoose,
    isLinked: unit.isLinked,
    isOpened: false,
    isTwo: false,
    isTold: false,
    isSudden: own.slice(0, 3).some(({ low }) => THEN[lang].test(low)),
    later: null,
  };
}

/** The doer is a word of no list: nobody knows whether it is a person or a thing. */
function isUnknownWord(tokens: readonly Token[], at: number, speech: Speech): boolean {
  const { kind, tags, low } = tokens[at]!;
  return (
    kind === 'word' &&
    tags.size === 0 &&
    !PRONOUNS.test(low) &&
    !/^(?:(?:втор|перв|трет|друг)(?:ая|ой|ый|ий|ья|ие|ые)|дв[ае]|двое|три|трое|четыре|пять|шесть|семь|восемь|девять|десять|десятки|сотни|точно)$/u.test(
      low,
    ) &&
    !isName(tokens, at, speech) &&
    !isFunctionWord(low, speech.lang)
  );
}
/** A doer the grammar did not see: whoever acted in the sentence before must not take his place. */
function doerBefore(tokens: readonly Token[], start: number, verbAt: number): 'person' | 'unknown' | null {
  // «За его спиной кто-то закрывает дверь»
  const isPerson = tokens
    .slice(start, verbAt)
    .some(({ low }, k) => isRuDoer(low) && !RU_PREP.has(wordAt(tokens, start + k - 1)));
  if (isPerson) return 'person';
  // «Дежурная закрывает дверь»
  const { low, tags } = tokens[start]!;
  const isStrange =
    start < verbAt &&
    /(?:ый|ий|ая|яя|ое|ее|ые|ие)$/u.test(low) &&
    !tags.has('adverb') &&
    !tags.has('time') &&
    !RU_SMALL.has(low);
  return isStrange ? 'unknown' : null;
}

/** "his expression", "Ira's hand", «её рука»: the owner is in the picture. */
function ownerOf(tokens: readonly Token[], at: number, { cast, speech }: Story): Person | null {
  for (let k = at - 1; k >= Math.max(0, at - 4); k -= 1) {
    const isOwner = /^(?:his|her|его|ее)$|'s$/u.test(tokens[k]!.low);
    const owner = isOwner ? whoIs(tokens, k, cast, speech) : null;
    if (owner) return owner;
  }
  return speech.lang === 'ru' && is(tokens[at], 'part') ? whoIs(tokens, at + 1, cast, speech) : null;
}
const PRONOUNS = /^(?:i|he|she|it|they|we|you|this|that|who|one|я|он|она|оно|они|мы|вы|ты|это|кто|что|то)$/u;
const DRIVES: Record<Lang, RegExp> = { en: /^(?:drive|ride)$/u, ru: /^(?:ед|ехал|поех|мч)/u };

/** Who can sit in a car without a word about it. */
const isRiderWord =
  /^(?:driver|chauffeur|cabbie|passenger|they|both|everyone|nobody|he|she|водит|шофер|таксист|пассаж|они|оба|обе|все|никто|он|она)/u;
/** Things are opened or cut: "inside" is then inside of them. */
const OPENS =
  /(?<!\p{L})(?:opens?|opened|cuts?|breaks?|tears?|unwraps?|lifts?|unlocks?|открыва\p{L}*|открыл\p{L}*|реж\p{L}*|разре\p{L}*|разбив\p{L}*|разлам\p{L}*|разворачива\p{L}*|вскрыва\p{L}*|поднима\p{L}*)(?!\p{L})/iu;
/** Nobody finds these in a car. */
const OUT_THERE =
  /^(?:ice|road|street|sky|river|lake|bridge|forest|tree|trees|cliff|field|desert|лед|дорог\p{L}*|улиц\p{L}*|небо|рек\p{L}*|озеро|мост|лес|дерев\p{L}*|обрыв|пол[ея]|пустын\p{L}*)$/u;

/** Where the camera stands now, and where the story goes on if somebody leaves the place. */
interface Move {
  now: Spot | null;
  next: Spot | null;
}
/** One moment and everything known about its place. */
interface Scene {
  moment: Moment;
  verbs: readonly Verb[];
  story: Story;
  list: readonly Cue[];
  enter: Cues['enter'];
  exit: Cues['exit'];
  /** «Он выходит», "gets out": the place they leave is the ride they sit in. */
  isOutOfRide: boolean;
  /** Where the person of this moment was seen last. */
  known: Spot | undefined;
  /** Where the camera is without a new word about it. */
  base: Spot | null;
  inside: Cue | undefined;
  outside: Cue | undefined;
  furniture: Cue | undefined;
  vehicle: Token | undefined;
}
const OUT: Spot = { side: 'outside', where: null };

function sceneOf(moment: Moment, verbs: readonly Verb[], story: Story): Scene {
  const { tokens, who } = moment;
  const { list, enter, exit } = cuesOf(tokens, verbs, story.lang);
  const known = who ? story.spots.get(who.key) : undefined;
  const base = known ?? story.here;
  const isOutOfRide = exit !== null && !exit.where && !exit.isRoom && isRide(base?.where ?? null);
  const within = list.filter((cue) => cue.side === 'inside' && cue.by !== 'furniture');
  // «Он режет арбуз. Внутри лежат часы.»: inside the melon
  const isInThing =
    moment.subject === 'thing' &&
    (moment.cls === 'STATE' || OPENS.test(moment.text)) &&
    within.length === 1 &&
    within[0]!.by === 'word' &&
    within[0]!.where === null &&
    (OPENS.test(story.moments.at(-1)?.text ?? '') || OPENS.test(moment.text));
  // "a light answers from the sea": that is not where they are
  const isFrom = ({ at, by }: Cue) =>
    by === 'open' &&
    base?.side === 'inside' &&
    [1, 2, 3].some((n) => /^(?:from|из|с|со)$/u.test(wordAt(tokens, at - n)));
  return {
    moment,
    verbs,
    story,
    list,
    enter,
    exit: exit && isOutOfRide ? { ...exit, where: base!.where } : exit,
    isOutOfRide,
    known,
    base,
    inside: isInThing ? undefined : (within.find(({ where }) => where !== null) ?? within[0]),
    outside: list.find((cue) => cue.side === 'outside' && cue.by !== 'mixed' && !isFrom(cue)),
    furniture: list.find(({ by }) => by === 'furniture'),
    vehicle: tokens.find((token) => isRide(containerOf(token)?.where ?? null)),
  };
}
const doubtSide = ({ story }: Scene): void => void story.doubts.add('side');

function insideOf({ base, story, moment }: Scene, where: Container | null): Spot {
  const isAtWheel = moment.tokens.some(({ low }) => /^(?:wheel|руль|рулем)$/u.test(low));
  if (where === null && base?.side !== 'inside' && story.isEither) story.doubts.add('side');
  return {
    side: 'inside',
    where: where ?? base?.where ?? story.container ?? story.nearby ?? (isAtWheel ? 'car' : null),
  };
}

/** He wrote "Interior" or "Exterior" above this shot. */
function moveBySaid(scene: Scene): Move | null {
  const { story, moment, inside } = scene;
  if (story.said?.shot !== moment.shot || !story.said) return null;
  if (story.said.side === 'outside') return { now: OUT, next: null };
  const at = moment.tokens.findIndex((token) => containerOf(token) !== null);
  const now = insideOf(scene, inside?.where ?? containerOf(moment.tokens[at])?.where ?? null);
  setContainer(story, moment.tokens, at);
  return { now, next: null };
}

/** "Waves crash", «Волны бьются о скалы», "The rain pours on a car": nobody sees that from inside. */
function moveByWeather({ moment, list, vehicle, base }: Scene): Move | null {
  const others = moment.tokens.filter(({ low }) => low !== moment.about);
  const isWeather =
    moment.subject === 'thing' &&
    list.length === 0 &&
    !has(others, 'big', 'small', 'furniture', 'person') &&
    /^(?:waves?|wind|snow|storm|sandstorm|leaves|волн\p{L}*|ветер|снег|буря|метель|листья)$/u.test(
      moment.about,
    );
  if (isWeather) return { now: OUT, next: base };
  const isOnRide = moment.cls === 'WEATHER' && vehicle && !list.some(({ by }) => by === 'word');
  return isOnRide ? { now: OUT, next: null } : null;
}

/** The car, the train or the ship does something. */
function moveByVehicle(scene: Scene): Move | null {
  const { moment, verbs, story, list, base, exit, vehicle } = scene;
  if (moment.subject !== 'vehicle') return null;
  if (base === null && list.every(({ by }) => by === 'mixed') && verbs.length > 0)
    return { now: OUT, next: null };
  const moves = VEHICLE_MOVES[story.lang];
  if (!verbs.some((verb) => moves.test(verb.base) || moves.test(wordAt(moment.tokens, verb.at)))) return null;
  const first = verbs[0]!;
  // «Машина тормозит, перед ней стоит девушка»: the people in it would not see her in the picture
  const isAhead =
    /(?<!\p{L})(?:in front of (?:it|the \p{L}+)|перед (?:ней|ним|машиной|автомобилем|автобусом|поездом))(?!\p{L})/iu.test(
      moment.text,
    );
  // "Her seat is empty and the bus still moves": told from the seat
  const isFelt =
    !isAhead &&
    base?.side === 'inside' &&
    (first.subject.kind !== 'vehicle' ||
      (JOLTS.test(first.base) && verbs.some(({ subject }) => subject.kind !== 'vehicle'))) &&
    containerOf(vehicle)?.where === base.where &&
    !exit;
  const isShaken =
    base?.side === 'inside' &&
    has(moment.tokens, 'small') &&
    verbs.some((verb) =>
      /^(?:stop|brake|shake|jolt|lurch|swerve|turn|hit|crash|тормоз|затормоз|останав|остано|тряс|кача|накрен|сворач|повора|врез)/u.test(
        verb.base,
      ),
    );
  if (isShaken && !isFelt) doubtSide(scene);
  return { now: isShaken || isFelt ? base : OUT, next: base };
}

function moveByEnter(scene: Scene): Move | null {
  const { exit, base, verbs, story, moment } = scene;
  if (!scene.enter) return null;
  // "opens the door of a taxi and gets in"
  const enter = { ...scene.enter, where: scene.enter.where ?? rideBefore(moment.tokens, scene.enter.at) };
  if (isRide(enter.where)) {
    const isLeaving = verbs.some((verb) => verb.at > enter.at && /^(?:drive|уезж|уех|отъе)/u.test(verb.base));
    if (exit || isLeaving) doubtSide(scene);
    // «садится на заднее сиденье» of the bus they are in already
    const isSeated = base?.side === 'inside' && isRide(base.where);
    return { now: isSeated ? base : insideOf(scene, enter.where), next: null };
  }
  if (base?.side === 'inside' || enter.isRoom) return { now: insideOf(scene, enter.where), next: null };
  // "The cashier watches a film. A clown walks in": then the cashier was inside all the time
  const other = story.moments.filter(({ who }) => who !== null && who.key !== moment.who?.key).at(-1);
  const isWithSomebody = scene.known === undefined && other?.spot.side === 'outside';
  if (!enter.where && (!base || isWithSomebody)) doubtSide(scene);
  return { now: OUT, next: insideOf(scene, enter.where) };
}

function moveByExit(scene: Scene): Move | null {
  const { moment, verbs, story, exit, base, known } = scene;
  if (!exit) return null;
  const { tokens } = moment;
  const isInside = base?.side === 'inside';
  // "stops the car and gets out": seen from outside
  const isParking = verbs.some(
    (verb) =>
      verb.at < exit.at &&
      /^(?:stop|park|brake|pull|open|останав|остано|тормоз|затормоз|паркует|припарк|открыва|откры|глуш|заглуш)/u.test(
        verb.base || wordAt(tokens, verb.at),
      ),
  );
  const isBefore = (verb: Verb) => verb.at < exit.at && !has2(QUIET, verb.cls);
  if (exit.isRoom) {
    // "comes up from the cabin": onto the deck
    const isOnDeck =
      exit.where === 'ship' && tokens.some(({ low }) => /^(?:up|deck|палуб\p{L}*|наверх)$/u.test(low));
    // «выходит из офиса и видит, что его машину моют»: he may be in the street already
    const isStreet = base === null && has(tokens, 'open', 'car', 'vehicle');
    if (isStreet) doubtSide(scene);
    const isOut = isOnDeck || isStreet;
    return { now: isOut ? OUT : (base ?? insideOf(scene, exit.where ?? 'building')), next: null };
  }
  if (isRide(exit.where)) {
    const isLater =
      isInside && !isParking && verbs.some((verb) => isBefore(verb) && verb.subject.kind === 'person');
    if (isLater) doubtSide(scene);
    return { now: isLater ? base : OUT, next: scene.isOutOfRide && !known ? base : OUT };
  }
  if (exit.where) {
    const isLater = isInside && verbs.some(isBefore);
    if (isInside && !isLater && !isParking) doubtSide(scene);
    return { now: isLater && !isParking ? base : OUT, next: OUT };
  }
  // «выходит на балкон», «выбегает под дождь»: the sentence tells it itself
  const isTold = scene.outside !== undefined && scene.outside.at > exit.at;
  if (isInside && isTold) return { now: OUT, next: OUT };
  if (isInside && exit.isOutdoors) return { now: base, next: OUT };
  // out of the room or out of the house: only the next sentence tells
  if (isInside && moment.who) {
    story.spots.delete(moment.who.key);
    story.gone.add(moment.who.key);
  }
  return { now: base, next: isInside ? base : null };
}

const STOPS = /^(?:stop|park|останав|остано|паркует|припарк)/u;
/** Somebody drives or rides. */
function moveByRide(scene: Scene): Move | null {
  const { moment, verbs, story, base, inside, vehicle } = scene;
  const { tokens } = moment;
  // "She drives away", «Он уезжает»: whoever watches stays in the street
  const isLeaving =
    base?.side === 'inside' &&
    base.where === 'car' &&
    moment.subject === 'person' &&
    verbs.some((verb) => {
      const [word, next] = [wordAt(tokens, verb.at), wordAt(tokens, verb.at + 1)];
      if (story.lang === 'ru') return /^(?:уезж|уеха|отъезж|отъеха)/u.test(word);
      return /^(?:drive|speed|race|pull)$/u.test(verb.base)
        ? /^(?:away|off)$/u.test(next)
        : verb.base === 'leave' && /^(?:him|her|them)$/u.test(next);
    });
  if (isLeaving) return { now: OUT, next: base };
  // «Водитель останавливает машину под мостом»: the car is the picture, and he stays in it
  const isStopping = base?.side === 'inside' && vehicle && verbs.some((verb) => STOPS.test(verb.base));
  if (isStopping && moment.subject === 'person') return { now: OUT, next: base };
  if (!isDriving(scene)) return null;
  const isRidingNow =
    base === null &&
    isOnTheWay(tokens) &&
    inside !== undefined &&
    isRide(inside.where) &&
    !verbs.some((verb) => isRidden(verb, tokens, story.lang));
  if (isRidingNow) {
    // "She drives through the desert in an old car": the desert is what we see first
    setContainer(story, tokens, inside.at);
    return { now: OUT, next: insideOf(scene, inside.where) };
  }
  if (inside || base?.side === 'inside') return null;
  const before = story.moments.at(-1)?.tokens ?? [];
  // a horse or a bicycle has no inside
  if (!vehicle && (has(tokens, 'vehicle', 'animal') || has(before, 'vehicle', 'animal')))
    return { now: OUT, next: OUT };
  story.isGuessed = true;
  if (vehicle) setContainer(story, tokens, tokens.indexOf(vehicle));
  story.container ??= 'car';
  return { now: OUT, next: { side: 'inside', where: containerOf(vehicle)?.where ?? 'car' } };
}
const isDriving = ({ moment, verbs, story }: Scene): boolean =>
  moment.subject === 'person' && verbs.some((verb) => DRIVES[story.lang].test(verb.base));
const isOnTheWay = (tokens: readonly Token[]): boolean =>
  tokens.some(
    (token, k) =>
      is(token, 'open') &&
      tokens
        .slice(Math.max(0, k - 3), k)
        .some(({ low }) => /^(?:through|along|across|по|через|вдоль|мимо)$/u.test(low)),
  );

/** The sentence names a place, and nobody goes in or out. */
const BOXES =
  /^(?:box|boxes|chest|case|briefcase|suitcase|bag|handbag|envelope|drawer|safe|locker|trunk|package|parcel|purse|wallet|jar|coffin|короб\p{L}+|ящик\p{L}*|сундук\p{L}*|шкатулк\p{L}*|чемодан\p{L}*|портфел\p{L}*|сумк\p{L}*|сумочк\p{L}*|конверт\p{L}*|сейф\p{L}*|багажник\p{L}*|пакет\p{L}*|посылк\p{L}*|кошел\p{L}*|бумажник\p{L}*|гроб\p{L}*)$/u;
function moveByPlace(scene: Scene): Move | null {
  const { story, verbs, list, base, inside, outside, furniture, moment } = scene;
  if (inside && outside) {
    const from = Math.min(inside.at, outside.at);
    const to = Math.max(inside.at, outside.at);
    const word = list.find(({ by }) => by === 'word');
    const isInside = word ? word.side === 'inside' : inside.by === 'place';
    const isSameAction = !verbs.some((verb) => !verb.isIng && verb.at > from && verb.at < to);
    if (!isSameAction || (word && word.at > from)) doubtSide(scene);
    return { now: isInside ? insideOf(scene, inside.where) : OUT, next: null };
  }
  // «Старый гараж … в бардачке»: the thing stands in the room, nobody got into a car
  const isPart =
    inside &&
    base?.side === 'inside' &&
    base.where !== 'car' &&
    CAR_PARTS.test(moment.tokens[inside.at]?.low ?? '');
  if (isPart) return null;
  // "He digs up a box. Inside is a ring."
  const isInBox =
    inside?.by === 'word' &&
    inside.where === null &&
    base !== null &&
    moment.subject !== 'person' &&
    (story.moments.at(-1)?.tokens.some(({ low }) => BOXES.test(low)) ?? false);
  if (isInBox) return null;
  if (inside) return { now: insideOf(scene, inside.where), next: null };
  // "Nadia notices a figure on the pier": the camera stays with her, behind the glass
  const seer = verbs.find(({ isIng, under }) => !isIng && under === null);
  const isSeen =
    outside !== undefined &&
    base?.side === 'inside' &&
    seer?.cls === 'SEE' &&
    seer.subject.kind === 'person' &&
    outside.at > seer.at;
  if (isSeen) return { now: base, next: null };
  // "The crowd roars outside": he hears it in his room
  const isHeard =
    outside?.by === 'word' &&
    base?.side === 'inside' &&
    verbs.some(({ base: verb }) =>
      /^(?:roar|cheer|chant|shout|scream|howl|bark|honk|wail|ring|sound|rumble|explode|thunder|крич|вое|воют|лает|лают|гудит|гудят|шум|рев|грем|звуч|слыш|раздае|сигнал)/u.test(
        verb,
      ),
    );
  if (isHeard) return { now: base, next: null };
  if (outside) {
    if (outside.by === 'weather' && (furniture || base?.side === 'inside')) doubtSide(scene);
    return { now: OUT, next: null };
  }
  if (!furniture) return null;
  if (base?.side === 'outside') doubtSide(scene);
  return { now: base ?? insideOf(scene, null), next: null };
}

/** No word about the place: the camera stays, unless something in the sentence makes that doubtful. */
function stayingSpot(scene: Scene): Spot | null {
  const { moment, verbs, story, known, base, exit, list } = scene;
  const { who, text } = moment;
  // "The figure is sitting next to him": where he sits
  const isNextTo =
    moment.cls === 'STATE' &&
    /(?<!\p{L})sit\p{L}* (?:right )?(?:next to|beside|behind) (?:him|her|them)(?!\p{L})|(?<!\p{L})(?:рядом|позади|сзади)(?: с (?:ним|ней|ними))?(?!\p{L})/iu.test(
      text,
    );
  const seat =
    isNextTo && base?.side !== 'inside'
      ? story.moments.filter(({ spot, subject }) => subject === 'person' && isRide(spot.where)).at(-1)
      : undefined;
  if (seat && !known) doubtSide(scene);
  if (who && story.gone.has(who.key)) doubtSide(scene);
  if (!base && list.some(({ by }) => by === 'mixed')) doubtSide(scene);
  if (story.isGuessed && moment.subject === 'person') doubtSide(scene);
  const last = story.moments.at(-1);
  const isDriver =
    who !== null && /^(?:driver|chauffeur|cabbie|водит|шофер)/u.test(who.key) && last?.subject === 'vehicle';
  if (who && !known) {
    // The ship from outside, then somebody without a place: he is probably in it, but nobody said so.
    if ((story.isBesideRide || isDriver) && !exit && base?.side === 'outside') doubtSide(scene);
    if (isDriver && base?.side === 'inside' && !isRide(base.where)) doubtSide(scene);
    // Somebody new while they sit in a car: next to them, or in the street?
    const isNew =
      last !== undefined &&
      !isRiderWord.test(who.key) &&
      !moment.tokens.some(({ low }) => /^(?:one|other|другая|другой|вторая|второй)$/u.test(low)) &&
      moment.subject === 'person';
    // whoever knocks on the glass stands outside, and she hears it inside
    const isBeside =
      /(?<!\p{L})(?:beside|next to|рядом|возле)(?!\p{L})/iu.test(text) ||
      verbs.some((verb) => KNOCKS.test(verb.base));
    if (isNew && !isBeside && base?.where === 'car' && story.spots.size > 0) doubtSide(scene);
  }
  // "The ice cracks" while they sit in the car: seen through the glass or from the bank
  const isOnLand = isRide(base?.where ?? null) && base?.where !== 'ship';
  if (moment.subject === 'thing' && isOnLand && OUT_THERE.test(moment.about)) doubtSide(scene);
  return seat ? seat.spot : base;
}

/** What the camera is in, for the outside view and the sound. */
function learnContainer(scene: Scene, now: Spot | null): void {
  const { moment, story, list, inside, enter } = scene;
  const { tokens } = moment;
  // the last one that is a place here, not a thing somebody breaks or sells
  // "A taxi waits near a hotel. Inside, …": in the taxi; "stops at a hotel": in either of them
  const ride =
    moment.subject === 'vehicle'
      ? tokens.find((token) => token.low === moment.about && containerOf(token) !== null)
      : undefined;
  const others = tokens.filter((token) => {
    const own = containerOf(token);
    return own !== null && own.where !== containerOf(ride)?.where;
  });
  const isWaiting = /^(?:wait|stand|be|park|idle|стоит|стоят|ждет|ждут|припарк)/u;
  story.isEither =
    ride !== undefined && others.length > 0 && !scene.verbs.some(({ base }) => isWaiting.test(base));
  const named =
    ride ??
    tokens
      .filter(
        (token, k) =>
          containerOf(token) !== null &&
          (k === tokens.findIndex(({ low }) => low === moment.about) ||
            list.some((cue) => cue.at === k) ||
            isPlaceOf(tokens, k, story.lang)),
      )
      .at(-1);
  if (named) story.nearby = containerOf(named)!.where;
  if (now?.side !== 'inside') return;
  if (now.where && (story.moments.length === 0 || now.where === story.nearby)) story.container ??= now.where;
  if (inside && containerOf(tokens[inside.at])) setContainer(story, tokens, inside.at);
  else if (enter?.where)
    setContainer(
      story,
      tokens,
      tokens.findIndex((token) => containerOf(token)?.where === enter.where),
    );
}

/** Where everybody is after this moment. */
function rememberPlaces(scene: Scene, next: Spot | null): void {
  const { moment, story, enter, exit, base, inside } = scene;
  const { who, tokens, spot } = moment;
  const { spots } = story;
  if (moment.subject === 'vehicle') {
    // «На улице танцует Роза. Сигналит машина.»: the people are outside anyway
    const isKnownPlace = story.moments.some(
      (own) => own.subject !== 'vehicle' && own.spot.side === 'outside',
    );
    story.isBesideRide = spot.side === 'outside' && !isKnownPlace;
  } else if (who || inside) story.isBesideRide = false;
  story.here = next;
  // who drives sits in it as soon as somebody gets in
  if (enter && isRide(enter.where))
    for (const key of spots.keys())
      if (/^(?:driver|chauffeur|cabbie|таксист|такси|водит|шофер)/u.test(key)) spots.set(key, spot);
  // "The driver gets out": the camera stays in the car, and he is in the street
  if (who && scene.isOutOfRide) spots.set(who.key, OUT);
  else if (who && next && !(exit && !exit.where && base?.side === 'inside' && next.side === 'inside')) {
    spots.set(who.key, next);
    if (enter || inside || scene.outside) story.gone.delete(who.key);
  }
  // "One of them gets out. He looks at the sky": in the car or in the street?
  if (scene.isOutOfRide && !who && base?.side === 'inside') story.isGuessed = true;
  tokens.forEach((token, i) => {
    const other = is(token, 'person') || isUpper(token) ? whoIs(tokens, i, story.cast, story.speech) : null;
    const isNew = other && other !== who && !spots.has(other.key) && !/^(?:they|они|them)$/u.test(other.key);
    // "enters a bar and looks at the woman in red": she sits in the bar
    const isInThere = enter !== null && i > enter.at && next?.side === 'inside' && !isRide(next.where);
    if (isNew && next) spots.set(other.key, isInThere ? next : spot);
  });
}

/** Where the camera stands for this moment, and where its people are afterwards. */
function placeMoment(moment: Moment, verbs: readonly Verb[], story: Story): void {
  const { tokens } = moment;
  const isFirstPlace = !story.hasPlace && story.moments.length > 0;
  const scene = sceneOf(moment, verbs, story);
  const { list, enter, exit, base, known, inside, furniture } = scene;
  const isOnlyThere = story.moments.length > 1 && list.some(({ side }) => side === 'outside');
  if (!isOnlyThere)
    noteOutside(isOnTheWay(tokens) ? tokens : tokens.filter((token) => !is(token, 'open')), story);
  // the bridge of a ship, not the one over a river
  const isOnShip =
    story.nearby === 'ship' &&
    tokens.some(({ low }) => /^(?:мостик\p{L}*|рубк\p{L}*|bridge|cockpit|helm)$/u.test(low)) &&
    moment.subject !== 'vehicle';
  const move: Move = moveBySaid(scene) ??
    (isOnShip ? { now: { side: 'inside', where: 'ship' }, next: null } : null) ??
    moveByWeather(scene) ??
    moveByVehicle(scene) ??
    moveByEnter(scene) ??
    moveByExit(scene) ??
    moveByRide(scene) ??
    moveByPlace(scene) ?? { now: null, next: null };
  let { now, next } = move;
  if (story.isOnlyNamed && base?.side === 'inside' && !inside && !furniture && now?.side !== 'outside')
    doubtSide(scene);
  story.isOnlyNamed = false;
  if (now === null) now = stayingSpot(scene);
  else {
    story.hasPlace = true;
    if (isFirstPlace) {
      // Only now it is said where they are: probably it was the same place all the time.
      if (!enter)
        for (const before of story.moments)
          before.spot = exit?.where ? { side: 'inside', where: exit.where } : now;
      doubtSide(scene);
    }
    if (list.length > 0 || enter || exit) story.isGuessed = isDriving(scene) && next?.side === 'inside';
  }
  if (isOnShip) story.container ??= 'ship';
  learnContainer(scene, now);
  // «В машине никого»: a look inside, the story stays where it was
  const isEmpty =
    moment.subject === 'none' &&
    base?.side === 'outside' &&
    now?.side === 'inside' &&
    /(?<!\p{L})(?:никого|пусто|nobody|no one|empty)(?!\p{L})/iu.test(moment.text);
  if (isEmpty) next = base;
  moment.spot = now ?? OUT;
  moment.isTold =
    story.isMoved ||
    story.said?.shot === moment.shot ||
    known !== undefined ||
    list.length > 0 ||
    enter !== null ||
    exit !== null ||
    moment.subject === 'vehicle' ||
    has(tokens, 'view');
  // "walks into a bar": the next picture is inside, and "Inside, a storm lamp." told it as well
  story.isMoved = next !== null && (enter !== null || exit !== null || isDriving(scene));
  rememberPlaces(scene, next ?? now);
}

/** The noun hangs on a preposition: "in front of a hotel", «возле ресторана». */
const isPlaceOf = (tokens: readonly Token[], at: number, lang: Lang): boolean =>
  tokens
    .slice(Math.max(0, at - 4), at)
    .some(({ low }) =>
      lang === 'en'
        ? EN_WORDS.prep.has(low) && !/^(?:out|from|off)$/u.test(low)
        : RU_PREP.has(low) && !/^(?:из|с)$/u.test(low),
    );
const HEARD =
  /^(?:music|song|melody|steps|footsteps|sound|шаг|звук|radio|voice|voices|siren|sirens|thunder|applause|announcement|laughter|echo|wind|rain|музык|песн|мелоди|радио|голос|сирен|гром|шум|гул|аплодисмент|эхо|ветер|дожд|смех|вой)/u;
const PHONE = /^(?:phone|smartphone|screen|message|display|телефон|смартфон|экран|сообщение)/u;
const sameThing = (a: Moment, b: Moment): boolean => {
  const words = wordsIn(a.tokens);
  const isPhone = PHONE.test(b.about) && words.some(({ low }) => PHONE.test(low));
  const isIt = b.about === 'it' && a.subject === 'person' && has(a.tokens, 'small');
  // «В её сумочке звонит телефон» is another phone
  return (
    b.subject === 'thing' &&
    !isAtPlace(b.tokens) &&
    (isPhone || isIt || (b.about.length > 2 && words.some(({ low }) => low === b.about)))
  );
};

function glue(p: Moment, m: Moment, sign: ', ' | '; ', { speech, text: all, lang }: Story): void {
  const mark = m.isLoose && m.isLinked ? (lang === 'en' ? ' and ' : ' и ') : sign;
  const first = m.tokens.find(({ kind }) => kind === 'word');
  const keeps =
    first !== undefined &&
    (isName(m.tokens, m.tokens.indexOf(first), speech) || /^I(?:['’]m)?$/u.test(first.text));
  const text = keeps ? m.text : m.text.replace(/^\p{Lu}(?!\p{Lu})/u, (letter) => letter.toLowerCase());
  p.text = p.text ? `${p.text.replace(/[.,;]$/u, '')}${mark}${text}` : m.text;
  p.src = joinSrc(p.src, m.src, all);
  p.events = [...p.events, ...m.events];
  p.tokens = [...p.tokens, ...m.tokens];
  p.move ??= m.move;
  p.cameraWords ??= m.cameraWords;
}
/** Two neighbours stay one piece of his text, with the word between them. */
function joinSrc(a: string, b: string, text = ''): string {
  if (a.endsWith(b)) return a;
  const from = text.indexOf(a);
  const next = text.indexOf(b, from + a.length);
  return from >= 0 && next >= 0 && next - from - a.length <= 5
    ? text.slice(from, next + b.length)
    : `${a} ${b}`;
}

/** A shot he numbered stays one shot; only a second speaker needs a picture of his own. */
function pushNumbered(m: Moment, story: Story): void {
  const p = story.moments.at(-1);
  const isAnswer =
    p?.line != null &&
    m.line !== null &&
    (p.line.speaker !== m.line.speaker || p.line.offScreen !== m.line.offScreen);
  if (!p || p.shot !== m.shot || isAnswer) return void story.moments.push(m);
  if (p.spot.side !== m.spot.side) story.doubts.add('side');
  if (m.text) glue(p, m, '; ', story);
  else p.src = joinSrc(p.src, m.src, story.text);
  p.line = p.line && m.line ? { ...p.line, words: `${p.line.words} ${m.line.words}` } : (p.line ?? m.line);
  if (m.text) p.cls = RANK.find((cls) => cls === p.cls || cls === m.cls)!;
  p.who ??= m.who;
  p.size ??= m.size;
}
/** Two speakers in one numbered shot share its seconds. */
function shareSeconds({ moments, doubts }: Story): void {
  for (const shot of new Set(moments.map((moment) => moment.shot))) {
    const own = shot === null ? [] : moments.filter((moment) => moment.shot === shot);
    const all = own[0]?.seconds ?? null;
    if (own.length < 2 || all === null) continue;
    if (all < own.length * ONE_PROMPT.shotSec.min) doubts.add('numbers');
    own.forEach((moment, k) => (moment.seconds = Math.floor((all + own.length - 1 - k) / own.length)));
  }
}

const isSameWho = (p: Moment, m: Moment): boolean =>
  p.who !== null && m.who !== null && p.who.key === m.who.key;
const aboutToken = (m: Moment): Token | undefined => m.tokens.find(({ low }) => low === m.about);

/** The last shot is only a state ("Vera sits at the bar"): the first event of the same picture belongs to it. */
function joinState(p: Moment, m: Moment, story: Story): boolean {
  const isFirst = story.moments.length === 1;
  const isThing = m.subject === 'thing';
  // "The door slides open and a man steps in": he comes to the one who was sitting there
  const isBusyBefore = verbsOf(p.tokens, story.speech).verbs.some(
    ({ isIng, cls }) => isIng && has2(['HAND', 'SEE', 'FACE', 'BODY', 'SPEECH'], cls),
  );
  const isEntry =
    isThing && !isBusyBefore && m.events.length > 1 && has(m.tokens, 'person') && is(aboutToken(m), 'big');
  // "His gloved hand picks up a watch" is a picture of its own
  const isDetail = isThing && is(aboutToken(m), 'part') && loud(m.events) > 0;
  // «Соня стоит у алтаря. Марк надевает ей кольцо»: both are in the picture
  const isTouch =
    m.subject === 'person' &&
    p.who !== null &&
    TOUCHES.test(m.events[0]?.base ?? '') &&
    m.tokens.some(({ low }) => /^(?:him|her|ей|ему|ее|его|нее|него)$/u.test(low));
  // «В углу стоит коляска. Коляска катится к нему.»: after the first picture a movement is a shot of its own
  const isStarting =
    !isFirst && p.cls === 'STATE' && m.cls === 'OBJECT' && !PHONE.test(m.about) && m.about !== 'it';
  const isSameThing =
    sameThing(p, m) ||
    (p.who === null && p.subject !== 'person' && m.subject !== 'person' && m.about === p.about);
  if (isTouch) p.isTwo = true;
  const isOne =
    (isSameWho(p, m) && !isDetail && isFirst) || isTouch || (isSameThing && !isStarting) || isEntry;
  if (!isOne) return false;
  if (isEntry) story.doubts.add('other-state');
  const { size, isTwo } = p;
  glue(p, m, '; ', story);
  const { cls, subject, about } = m;
  Object.assign(p, { cls, subject, about, who: m.who ?? p.who, size, isTwo, isOpened: true });
  return true;
}

/** A sound nobody can film belongs to the picture before it; a ringing phone is a picture of its own. */
function isPartOfSound(p: Moment, m: Moment): boolean {
  if (m.size || m.isSudden || m.subject === 'person' || m.subject === 'animal') return false;
  const isPhoneFirst =
    PHONE.test(m.about) && p.cls === 'STATE' && !p.tokens.some(({ low }) => PHONE.test(low));
  const isQuiet = p.events.every(({ cls, isNot }) => isNot || has2(QUIET, cls)) && !isPhoneFirst;
  // "neon signs reflect in the puddles" goes on all the time
  const isGlow =
    m.subject === 'thing' &&
    m.events.length > 0 &&
    m.events.every(({ base }) =>
      /^(?:reflect|shine|glow|shimmer|glitter|отраж|блест|сия|свет)/u.test(base),
    ) &&
    has(m.tokens, 'light', 'writing') &&
    !has(m.tokens, 'small', 'screen');
  if (isGlow) return true;
  const isHeard = m.subject === 'none' || HEARD.test(m.about) || isQuiet || sameThing(p, m);
  return isHeard && (m.cls === 'SOUND' || m.cls === 'AMBIENT');
}

/** «В дверях стоит Игорь»: he has just come to the one before. */
function isArrived(p: Moment, m: Moment): boolean {
  const isAtDoor = m.tokens.some(({ low }) =>
    /^(?:doorway|threshold|entrance|дверях|пороге|проеме)$/u.test(low),
  );
  return (
    m.cls === 'STATE' &&
    (isSameWho(p, m) || isAtDoor) &&
    !m.size &&
    loud(p.events) >= 1 &&
    m.subject === 'person' &&
    !m.isLoose &&
    p.cls !== 'FACE' &&
    p.cls !== 'SEE' &&
    m.events.length > 0
  );
}

/** A piece of a text without dots: small steps of one action stay together. */
function joinLoose(p: Moment, m: Moment, story: Story): boolean {
  const isTurn =
    story.lang === 'en'
      ? /look(?:s|ing)? (?:back|around|over)/iu.test(m.text)
      : /огляд|оборач|обернул/iu.test(m.text);
  const isSmall = m.isLinked && loud(p.events) <= 1 && m.cls !== 'SEE';
  const isAlone = p.events.length === 1;
  const isSeen = m.cls === 'SEE' && p.cls === 'OBJECT' && isAlone;
  if (isSmall || (isTurn && isAlone) || isSeen) {
    glue(p, m, ', ', story);
    if (isSeen && !isSmall && !isTurn) p.cls = 'SEE';
    return true;
  }
  if (loud(p.events) > 0 || p.isOpened || m.subject === 'person') return false;
  glue(p, m, '; ', story);
  Object.assign(p, { cls: m.cls, isOpened: true });
  return true;
}

/** Puts the moment into the last shot when both are one visible event, otherwise it is a shot of its own. */
function join(m: Moment, story: Story): void {
  const { moments } = story;
  const p = moments.at(-1);
  m.later = story.later;
  story.later = null;
  if (m.shot !== null) return pushNumbered(m, story);
  if (!p || m.later || p.shot !== null || p.line || m.line) return void moments.push(m);
  const isSameSide = p.spot.side === m.spot.side;
  const isState = loud(p.events) === 0 && !p.isOpened;
  if (isState && isSameSide && !m.size && !story.isSplit && joinState(p, m, story)) return;
  // «заходит в подъезд лампочка мигает»: this is what he sees as he comes in
  const isComingIn =
    m.isLoose && p.isLoose && moments.length === 1 && m.cls === 'AMBIENT' && m.spot.side === 'inside';
  if (isComingIn) p.spot = m.spot;
  if (!isSameSide && !isComingIn) return void moments.push(m);
  // «За окном мелькают огни»: what passes behind the glass
  const isBehindGlass =
    m.spot.side === 'inside' && has(m.tokens, 'view') && is(aboutToken(m), 'light', 'open') && !m.size;
  const isHeard = m.cls === 'HEAR' && loud(p.events) <= 1 && isSameWho(p, m);
  const isLit = isComingIn && m.subject !== 'person' && m.subject !== 'animal' && !m.size && !m.isSudden;
  if (isBehindGlass || isLit || isPartOfSound(p, m) || isHeard) return glue(p, m, ', ', story);
  if (isArrived(p, m)) {
    if (!isSameWho(p, m)) {
      story.doubts.add('other-state');
      p.isTwo = true;
    }
    return glue(p, m, ', ', story);
  }
  if (m.isLoose && joinLoose(p, m, story)) return;
  moments.push(m);
}

const MANNER: Record<Lang, readonly (readonly [RegExp, string])[]> = {
  en: [
    [/whisper/u, 'whispering'],
    [/quietly|softly/u, 'quietly'],
    [/shout|yell|scream|loudly/u, 'shouting'],
    [/coldly/u, 'coldly'],
    [/calmly/u, 'calmly'],
    [/angrily|furious/u, 'angrily'],
    [/cry|crying|tears|sob/u, 'crying'],
  ],
  ru: [
    [/шепч|шепн|прошеп|шепот/u, 'whispering'],
    [/тихо/u, 'quietly'],
    [/крич|крик|громко/u, 'shouting'],
    [/холодно/u, 'coldly'],
    [/спокойно/u, 'calmly'],
    [/зло|сердито/u, 'angrily'],
    [/плач|рыда|сквозь слезы/u, 'crying'],
  ],
};

/** «Анна, не оборачиваясь: «…»», or nothing but a name in front of the line. */
const isSpeakerHead = (tokens: readonly Token[], first: number, colon: number): boolean =>
  (tokens[first + 1]?.text === ',' && colon > first) || tokens[first + 1]?.kind === 'line';

/** What a person does with words, though the verb can mean more: «бросает она», «цедит он», «замечает Марк». */
const SAID_SO =
  /^(?:брос|кида|цед|тян|роня|реж|отреза|обрыва|выдав|выпал|начин|начал|конча|заканч|закон|замеча|замет|вставл|встав)/u;
/** Nobody says a word in the same picture in which he says none. */
const SILENT =
  /(?<!\p{L})(?:(?:по|за|про)?молч\p{L}*|не отвеча\p{L}*|says nothing|(?:is|stays|falls) silent|does(?: not|n['’]t) (?:answer|reply))(?!\p{L})/iu;
const THOUGHT = /^(?:дума|подума|think|thought)/u;
/**
 * The verb behind the words tells who said them, whatever it is: «— Я ухожу, — бросает она и хлопает дверью». It is a
 * picture as well when it shows something: «— Береги себя, — плачет она», «— Стойте! — вбегает девушка».
 */
function authorIn(
  tokens: readonly Token[],
  verbs: readonly Verb[],
  { text, lang }: Story,
): { verb: Verb; said: Token[] } | null {
  const at = tokens.findIndex(
    (token, k) =>
      token.kind === 'line' &&
      (/[—–-]\s*$/u.test(text.slice(token.from, token.to)) ||
        tokens.slice(k + 1, k + 4).some(({ text: own }) => /^[—–-]$/u.test(own))),
  );
  const verb = at < 0 ? undefined : verbs.find((own) => !own.isIng && own.at > at);
  if (!verb) return null;
  const between = tokens.slice(at + 1, verb.at);
  if (between.filter(({ kind }) => kind === 'word').length > 3) return null;
  const end = tokens.findIndex(({ kind, low }, k) => k > verb.at && (kind !== 'word' || RU_CONJ.has(low)));
  const behind = tokens.slice(verb.at + 1, end < 0 ? tokens.length : end);
  const isThroughTeeth = /сквозь зубы/u.test(showOf(behind));
  const word = tokens[verb.at]!.low;
  const isOnlySaid =
    lang === 'ru' &&
    (verb.cls === 'SPEECH' || SAID_SO.test(word)) &&
    (isThroughTeeth || !behind.some((token, k) => verb.at + 1 + k !== verb.subject.at && isRuNoun(token)));
  return { verb, said: isOnlySaid ? [tokens[verb.at]!, ...(isThroughTeeth ? behind : [])] : [] };
}

/** A sentence with a spoken line. */
function readLine(tokens: readonly Token[], unit: Unit, size: ShotSize | null, story: Story): void {
  const { lang, cast, speech, quotes, moments } = story;
  const said = tokens.filter(({ kind }) => kind === 'line').map(({ line }) => quotes[line]!);
  const { verbs } = verbsOf(tokens, speech);
  const speaks = verbs.filter(({ cls }) => cls === 'SPEECH');
  const colon = tokens.findIndex(({ text }, k) => text === ':' && tokens[k + 1]?.kind === 'line');
  const author = authorIn(tokens, verbs, story);
  if (author && THOUGHT.test(wordAt(tokens, author.verb.at))) story.doubts.add('quote');
  const speaking =
    speaks.at(-1) ??
    author?.verb ??
    (colon > 0 || verbs.length > 0 ? verbs.filter(({ at }) => colon < 0 || at < colon).at(-1) : undefined);
  const subject = speaking?.subject ?? NOBODY;
  // «слышит голос жены: …», "hears his brother's voice"
  const hears = verbs.some(({ base, at }) => /^(?:hear|слы)/u.test(base || wordAt(tokens, at)));
  const isHeard = hears && has(tokens, 'voice');
  const isVoice =
    isHeard ||
    unit.label === 'voice' ||
    subject.kind === 'voice' ||
    (subject.at < 0 && has(tokens, 'voice')) ||
    // «— Не прыгай! — раздаётся крик за спиной»
    (/^(?:крик|окрик|оклик|возглас|вопль|шепот)$/u.test(wordAt(tokens, subject.at)) &&
      /^(?:разда|донос|донес|слыш|послыш|звуч)/u.test(speaking ? wordAt(tokens, speaking.at) : '')) ||
    // "In the dark somebody whispers"
    /^(?:somebody|someone|кто-то)$/u.test(wordAt(tokens, subject.at));
  const named = said.find(({ speaker }) => speaker !== null)?.speaker ?? null;
  let who: Person | null = null;
  if (!isVoice && subject.kind === 'person')
    who = lastDoer(tokens, subject.at, story) ?? whoIs(tokens, subject.at, cast, speech);
  if (!who && !isVoice && named)
    who = whoIs(tokensOf(named, [], lang), 0, cast, {
      ...speech,
      names: new Set([...speech.names, plain(named)]),
    });
  // "Zelda, crying: …", ZELDA on the line above her words
  const first = tokens.findIndex(({ kind }) => kind === 'word');
  const isSpeakerWord = (at: number) =>
    isUpper(tokens[at]) && !isFunctionWord(tokens[at]!.low, lang) && !PRONOUNS.test(tokens[at]!.low);
  const caller = subject.at >= 0 ? subject.at : first;
  const isCalled =
    subject.at >= 0 ? isUnknownWord(tokens, caller, speech) : isSpeakerHead(tokens, first, colon);
  if (!who && !isVoice && !named && caller >= 0 && isSpeakerWord(caller) && isCalled)
    who = is(tokens[caller], 'person')
      ? whoIs(tokens, caller, cast, speech)
      : whoIs(tokens, caller, cast, { ...speech, names: new Set([...speech.names, tokens[caller]!.low]) });
  // «— Подпишите, — бросает юрист»: nobody else can stand there, though no list knows the word
  const behind = author ? author.verb.at + 1 : -1;
  const stranger = lang === 'ru' ? tokens[behind] : undefined;
  if (
    !who &&
    !isVoice &&
    !named &&
    stranger?.tags.size === 0 &&
    isRuNoun(stranger) &&
    !RU_OBLIQUE.test(stranger.low)
  ) {
    who = whoIs(tokens, behind, cast, { ...speech, names: new Set([...speech.names, stranger.low]) });
    story.doubts.add('unknown');
  }
  if (who && isManyOf(who, tokens, subject, story)) story.doubts.add('who');
  // «Анна сидит. — Я беременна, — Марк роняет стакан»: somebody else acts behind the dash, and nobody said who speaks
  const spokenAt = tokens.findIndex(({ kind }) => kind === 'line');
  const lastSeen = moments.filter((moment) => moment.who !== null).at(-1)?.who?.key;
  const isAnswer =
    who !== null &&
    lastSeen !== undefined &&
    lastSeen !== who.key &&
    !named &&
    author !== null &&
    speaking === author.verb &&
    speaking.cls !== 'SPEECH' &&
    subject.at > spokenAt &&
    subject.at < speaking.at;
  if (isAnswer) story.doubts.add('who');
  const isCaller = who !== null && isOnThePhone(who, tokens, story);
  // «Жена берёт трубку: «Алло?»»: he only hears it
  if (isCaller) for (const { from } of tokens) story.aside.add(from);
  const words = said
    .map((quote) => quote.words)
    .join(' ')
    .replace(/,$/u, '.');
  if (words.length > ONE_PROMPT.maxLineChars) story.doubts.add('long');
  if (said.some(({ isOpenEnd }) => isOpenEnd)) story.doubts.add('quote');
  const sayText = tokens.map(({ low }) => low).join(' ');
  const manner = MANNER[lang].find(([rule]) => rule.test(sayText))?.[1] ?? null;
  // "One of them says": he has to say who
  const isSomeOne =
    who !== null &&
    /^(?:the )?(?:(?:other )?one|other|another|both|один|одна|другой|другая|кто-то|оба|обе)$/iu.test(
      who.name,
    );
  const listener = (speaking && listenerOf(tokens, speaking, story)?.slice(0, 40)) ?? null;
  const line: NonNullable<ClipShot['line']> = {
    speaker: isVoice
      ? voiceOf(tokens, lang)
      : isSomeOne || isAnswer
        ? null
        : who && !/^(?:he|she|they|он|она|они)$/u.test(who.name)
          ? cap(who.name)
          : (who?.name ?? null),
    offScreen: isVoice || isCaller,
    words,
    manner: [manner, listener].filter(Boolean).join(', ') || null,
  };
  if (who && !isCaller) remember(who, cast);
  // what else happens in the sentence, without "he says"
  const isSaid = (verb: Verb) => verb === author?.verb && author.said.length > 0;
  for (const { from } of author?.said ?? []) story.aside.add(from);
  const rest = actionsOf(tokens, verbs, lang).filter(
    ({ main }) =>
      main.cls !== 'SPEECH' &&
      !isSaid(main) &&
      !(main === speaking && (isCaller || has2(['STATE'], main.cls))),
  );
  const own = strip(
    rest
      .flatMap(({ from, to }) => tokens.slice(from, to))
      // «снимает маску: «…», — вздыхает он»
      .filter(
        ({ kind, text }, k, all) =>
          kind !== 'line' && text !== ':' && !(text === '—' && all[k - 1]?.text === ','),
      ),
  );
  while (own.length > 1 && BINDS[lang].test(own[0]!.low)) own.shift();
  const events = rest.flatMap((action) => action.verbs);
  if (own.length === 0 && speaking) own.push(...asideOf(tokens, speaking, lang));
  // «плачет она» → «она плачет»
  const [verb, doer] = own;
  if (
    lang === 'ru' &&
    author &&
    verb?.from === tokens[author.verb.at]!.from &&
    /^(?:он|она|они)$/u.test(doer?.low ?? '')
  ) {
    own.splice(0, 2, doer!, verb);
    [verb.gap, doer!.gap] = [' ', verb.gap];
  }
  const last = moments.at(-1);
  const isSpeaker = last !== undefined && who !== null && last.who?.key === who.key;
  if (events.length === 0 && last && !last.line && last.shot === null && !size) {
    const isFace = isSpeaker && has2(['FACE', 'SEE'], last.cls) && !SILENT.test(last.text);
    const isWithObject =
      last.cls === 'OBJECT' &&
      last.subject === 'thing' &&
      last.tokens.some((_, k) => who !== null && whoIs(last.tokens, k, cast, speech)?.key === who.key);
    if (isFace || isWithObject) {
      if (own.length > 0) glue(last, momentOf(own, [], tokens, unit, story), '; ', story);
      else last.src = joinSrc(last.src, unit.src);
      last.line = line;
      return;
    }
  }
  const moment = momentOf(own, events, tokens, unit, story);
  if (events.length === 0) Object.assign(moment, { cls: 'SPEECH', events: [], needsName: false });
  if (own.length === 0) Object.assign(moment, { text: '' });
  // whoever only hears the words is in the picture
  const listens = (isHeard ? moment.who : null) ?? last?.who ?? null;
  Object.assign(moment, { line, size, who: isVoice || isCaller ? listens : (who ?? moment.who) });
  if (!moment.subject || moment.subject === 'none' || own.length === 0) moment.subject = 'person';
  placeMoment(
    moment,
    events.map((verb) => shift(verb, tokens, own)),
    story,
  );
  join(moment, story);
}
/** "says to the driver", "tells his wife", «говорит она водителю»: whom the words are for. */
function listenerOf(
  tokens: readonly Token[],
  { at, base, subject }: Verb,
  { lang, speech }: Story,
): string | null {
  const isEnd = ({ kind, text }: Token) => kind === 'line' || (kind === 'mark' && text !== '-');
  const end = tokens.findIndex((token, k) => k > at && isEnd(token));
  const own = tokens.slice(at + 1, end < 0 ? undefined : end);
  const person = own.findIndex((_, k) => at + 1 + k !== subject.at && isPersonAt(own, k, speech));
  if (person < 0) return null;
  if (lang === 'ru') {
    const { low } = own[person]!;
    if (!/(?:у|ю|е|и|ам|ям|ой|ей)$/u.test(low)) return null;
    const isBefore = (token: Token) =>
      isRuNoun(token) || !/(?:ому|ему|ой|ей|им|ым)$|^(?:его|ее|своей)$/u.test(token.low);
    let from = person;
    while (from > 0 && !isBefore(own[from - 1]!)) from -= 1;
    return showOf(own.slice(from, person + 1));
  }
  const to = own.findIndex(({ low }) => low === 'to');
  if (to >= 0 && to < person) return showOf(own.slice(to, person + 1));
  return /^(?:tell|ask|answer|beg|warn|order|remind|promise)$/u.test(base)
    ? `to ${showOf(own.slice(0, person + 1))}`
    : null;
}
/** "The judge sits down. The janitor stops in the door. "You are late," he says": the last one who did something. */
function lastDoer(
  tokens: readonly Token[],
  at: number,
  { moments, lang, cast, doubts }: Story,
): Person | null {
  const who = moments.at(-1)?.who ?? null;
  const pronoun = /^(?:he|он)$/u.test(wordAt(tokens, at))
    ? 'm'
    : /^(?:she|она)$/u.test(wordAt(tokens, at))
      ? 'f'
      : null;
  if (!who || !pronoun || who.sex !== null || moments.at(-1)!.subject !== 'person') return null;
  if (isMany(plain(who.name), lang) || PRONOUN.test(plain(who.name))) return null;
  // "Diana … Her lawyer taps on the window. She …": Diana, or the lawyer?
  const rival = pronoun === 'm' ? cast.him : cast.her;
  if (rival !== null && rival !== who.key && !PRONOUN.test(rival)) {
    // `"You sent him," he says`: behind the words it is the one who has just acted
    if (!tokens.slice(0, at).some(({ kind }) => kind === 'line')) doubts.add('who');
    return who;
  }
  who.sex = pronoun;
  return who;
}
/** "calls his wife", «звонит Максу», and not the waiter in the same room. */
const CALLS = /^(?:call|phone|dial|telephone|звон|позвон|набира|набер)/u;
const STAFF =
  /^(?:waiter|waitress|guard|security|nurse|maid|butler|driver|doctor|police|bartender|офици|охран|медсе|служа|дворе|водит|докто|врач|полиц|барме)/u;
/** "He calls his wife. She says: …": nobody has shown her, so she is only heard. */
function isOnThePhone(
  who: Person,
  tokens: readonly Token[],
  { moments, cast, speech, doubts }: Story,
): boolean {
  const isShown = moments.some((moment) => moment.subject === 'person' && moment.who?.key === who.key);
  const call = moments.filter(({ events }) => events.some(({ base }) => CALLS.test(base))).at(-1);
  if (call && !STAFF.test(who.key)) {
    const called = call.tokens.flatMap((_, k) => {
      const person = isPersonAt(call.tokens, k, speech) ? whoIs(call.tokens, k, cast, speech) : null;
      return person && person.key !== call.who?.key ? [person] : [];
    });
    const isWho = ({ key, name }: Person) => key === who.key || isCaseOf(plain(name), plain(who.name));
    if (!isShown && called.some(isWho)) return true;
    // "She calls her sister. She says: …": which of them?
    const isPronoun = tokens.some(({ low }) => /^(?:he|she|он|она)$/u.test(low));
    if (isPronoun && call === moments.at(-1) && called.some(({ sex }) => sex !== null && sex === who.sex))
      doubts.add('who');
  }
  // "The phone rings. He answers. A woman says: …": on the phone, or in the room?
  const hasRung = moments.slice(-2).some((moment) => /(?<!\p{L})(?:phone|телефон|трубк)/iu.test(moment.text));
  if (!isShown && hasRung && moments.length > 0) doubts.add('who');
  return false;
}
/** "a male voice", «женский голос»: only a voice that has a quality of its own is a speaker for the card. */
function voiceOf(tokens: readonly Token[], lang: Lang): string | null {
  const at = tokens.findIndex(({ low }) => /^(?:voice|голос)$/u.test(low));
  const isQuality = ({ kind, low, tags }: Token) =>
    kind === 'word' &&
    !isFunctionWord(low, lang) &&
    (lang === 'ru'
      ? RU_ADJECTIVE.test(low)
      : !LEXICON.en.verbs.has(low) && !(tags.has('thing') && !/'s$/u.test(low)));
  let from = at;
  while (from > 0 && at - from < 3 && isQuality(tokens[from - 1]!)) from -= 1;
  if (from < at) return cap(showOf(tokens.slice(from, at + 1)));
  // «голос жены», "his wife's voice"
  const owner = lang === 'ru' ? tokens[at + 1] : tokens[at - 1];
  if (lang === 'ru' && owner && (is(owner, 'person') || isUpper(owner)))
    return cap(showOf([tokens[at]!, owner]));
  if (lang === 'en' && /['’]s$/u.test(owner?.text ?? '')) return cap(showOf([owner!, tokens[at]!]));
  return null;
}
/** "the man says without turning around", "she asks, wiping her tears": the words that are more than the speaking. */
function asideOf(tokens: readonly Token[], { at, from, subject }: Verb, lang: Lang): Token[] {
  const end = tokens.findIndex(({ kind, text }, k) => k > at && (kind === 'line' || text === ':'));
  const own = strip(
    tokens.slice(
      subject.isSame ? at : Math.min(from, subject.at < 0 ? at : from),
      end < 0 ? tokens.length : end,
    ),
  );
  const isDoing = own.some(
    ({ low }) => lang === 'en' && low !== 'saying' && LEXICON.en.verbs.get(low)?.form === 'ing',
  );
  return isDoing || AWAY.test(showOf(own)) ? own.filter(({ kind }) => kind !== 'line') : [];
}
/** "he says" with two men in the story: nobody can tell which one, unless the picture before shows only him. */
function isManyOf(
  who: Person,
  tokens: readonly Token[],
  subject: Subject,
  { cast, moments, speech }: Story,
): boolean {
  if (!/^(?:he|she|он|она)$/u.test(wordAt(tokens, subject.at))) return false;
  const before = moments.at(-1)?.tokens ?? [];
  const shown = uniq(
    before.flatMap((_, k) => (isPersonAt(before, k, speech) ? [whoIs(before, k, cast, speech)] : [])),
  ).filter((own) => own?.sex === who.sex);
  if (shown.length === 1 && shown[0]?.key === who.key) return false;
  return (
    [...cast.seen.values()].filter(
      ({ sex, key }) => (sex === who.sex || sex === null) && !/^(?:he|she|они|they|он|она)$/u.test(key),
    ).length > 2
  );
}
/** The verb with its places counted inside a part of the sentence. */
function shift(verb: Verb, tokens: readonly Token[], own: readonly Token[]): Verb {
  const at = (index: number) => (index < 0 ? -1 : own.indexOf(tokens[index]!));
  return { ...verb, at: at(verb.at), subject: { ...verb.subject, at: at(verb.subject.at) } };
}

/** The camera alone: its movement goes to the shot in which its target is seen. */
function readCamera(own: readonly Token[], unit: Unit, story: Story): void {
  const text = showOf(own);
  if (story.moments.length === 0) learnPlace(own, story, story.lang);
  const move = moveIn(text);
  const isFace = own.some(({ low }) => FACE_PART.has(low) || /^(?:face|лиц|глаз)/u.test(low));
  const hasTarget =
    /\b(?:to|toward|towards|into|from|over|through|along|past|on|between|behind|across)\b|(?<!\p{L})(?:к|на|от|из|вдоль|через|за|по|над|мимо)(?!\p{L})/iu.test(
      text,
    );
  const words = hasTarget ? [cap(text)] : [];
  const last = story.moments.at(-1);
  // «приближается к его глазам, в них страх»: more than a movement
  if (/, (?:в (?:них|нем|ней)|in (?:them|it)) /iu.test(text)) story.doubts.add('camera');
  if (move === null && !hasTarget) return addTo(story.shared.style, text);
  if (!last || isFace) {
    const { pending } = story;
    story.pending = {
      size: pending?.size ?? null,
      move: move ?? pending?.move ?? 'push',
      words: [...(pending?.words ?? []), ...words],
      src: pending ? joinSrc(pending.src, unit.src) : unit.src,
    };
    return;
  }
  last.move = move ?? last.move;
  last.cameraWords = [last.cameraWords, ...words].filter(Boolean).join('. ') || null;
  last.src = joinSrc(last.src, unit.src);
}
function givePending(moment: Moment, story: Story): void {
  const { pending } = story;
  if (!pending) return;
  const isFace = pending.words.some((word) => /eye|face|глаз|лиц/iu.test(word));
  moment.move ??= pending.move;
  moment.size ??= isFace ? 'close' : pending.size;
  if (pending.words.length > 0) moment.cameraWords = pending.words.join('. ');
  if (pending.src) moment.src = joinSrc(pending.src, moment.src);
  story.pending = null;
}

const TELLS: Record<Lang, RegExp> = {
  en: /^(?:show|add|make|create|generate|avoid|try|let|please|use|include|keep|ensure|film|shoot|imagine|no|don't|do)$/u,
  ru: /^(?:покажи|покажите|добавь|добавьте|сделай|сделайте|сними|создай|пусть|пожалуйста|используй|нужно|надо|хочу|чтобы|представь|не)$/u,
};
const ORDER =
  /^(?:before|after|until|once|unless|if|whether|whenever|although|though|earlier|previously|прежде|после|если|хотя|пока|раньше|до)$/u;

/** Signs that a sentence is not simply the next event. */
function noteDoubts(tokens: readonly Token[], verbs: readonly Verb[], story: Story): void {
  const { doubts, lang } = story;
  if (has(tokens, 'past')) {
    doubts.add('past');
    story.isPast = true;
  }
  const jumpAt = tokens.findIndex((token) => is(token, 'jump'));
  // "laugh and cry at the same time" is no jump
  const isTogether =
    /at the same time|одновременно/iu.test(showOf(tokens.slice(Math.max(1, jumpAt - 3)))) && jumpAt > 3;
  if (jumpAt >= 0 && !isTogether) doubts.add('jump');
  if (
    has(tokens, 'me') ||
    tokens.some(({ low }) => /^(?:i|my|me|we|you|your|я|мы|мой|моя|мою|мне|меня|ты|вы|твой)$/u.test(low))
  )
    doubts.add('me');
  // "turns the screen so that he can see it" happens
  const isWished = ({ isWish, from }: Verb) =>
    isWish && !(wordAt(tokens, from) === 'that' && wordAt(tokens, from - 1) === 'so');
  if (verbs.some(isWished) || TELLS[lang].test(tokens[0]?.low ?? '')) doubts.add('wish');
  const isBefore = tokens.some(
    ({ low }, k) =>
      low === 'перед' && /^(?:тем|этим|сном|отъездом|уходом|смертью)$/u.test(wordAt(tokens, k + 1)),
  );
  // "two men running after her": where, not when
  const isWay = (k: number) =>
    /^(?:after|before)$/u.test(wordAt(tokens, k)) && /^(?:him|her|them|it)$/u.test(wordAt(tokens, k + 1));
  // "steps closer until her breath fogs the glass": told in the order in which it happens
  const isUntil = (k: number) => k > 0 && wordAt(tokens, k) === 'until';
  const isOrder = tokens.some(
    ({ low }, k) => ORDER.test(low) && !(lang === 'ru' && low === 'до') && !isWay(k) && !isUntil(k),
  );
  if (verbs.length > 0 && (isBefore || isOrder)) doubts.add('order');
}

const ZERO: RegExp =
  /^(?:у|на|в|под|над|за|перед|рядом|внутри|возле|около|между|там|тут|здесь|вокруг|напротив)$/u;

const PICTURE =
  '(?:image|picture|photo|reference(?: image| picture)?|фото|фотограф\\p{L}+|картинк\\p{L}+|изображени\\p{L}+|референс\\p{L}*|рисун\\p{L}+) ?[#№]? ?\\d';
const ABOUT_PICTURE = new RegExp(
  `^(?:(?:the|on|in|на|в) )?${PICTURE}|^(?:use|take|keep|see|with|as in|используй|возьми|как на) .{0,40}${PICTURE}`,
  'iu',
);

/** Labels whose words are no event. False: read them like any other sentence. */
function readLabel({ label, src }: Unit, tokens: readonly Token[], story: Story): boolean {
  const { doubts, shared, speech } = story;
  const text = showOf(tokens);
  const hasLine = tokens.some(({ kind }) => kind === 'line');
  const parts = partsOf(tokens, /^[,;]$/u).map(({ tokens: own }) => strip(own));
  const isEvent = verbsOf(tokens, speech).verbs.some(({ isIng }) => !isIng);
  const lose = () => {
    doubts.add('lost');
    for (const { from } of tokens) story.used.delete(from);
  };
  switch (label) {
    case 'format':
      for (const part of parts) if (/^(?:no|without|без) /iu.test(showOf(part))) addShared(part, story);
      return true;
    case 'title':
      lose();
      return true;
    case 'summary':
      // the story is told again below, so its events are no pictures
      addTo(shared.style, isEvent ? `story: ${text}` : text);
      return true;
    case 'written':
      if (has(tokens, 'jump', 'past')) story.later = text.replace(/["«»“”„]/gu, '');
      story.changed.push({ from: text, to: '', why: 'screen-text' });
      return true;
    case 'looks':
      if (isEvent) doubts.add('label');
      story.looks.push(text);
      return true;
    case 'light':
      for (const part of parts) addShared(part, story, 'light');
      return true;
    case 'camera':
    case 'style':
      if (hasLine) doubts.add('quote');
      for (const part of parts) {
        const isDoing = verbsOf(part, speech).verbs.some(
          (verb) => !verb.isIng && verb.subject.kind === 'person',
        );
        if (isDoing) doubts.add('label');
        if (kindOf(part) !== 'DROP') addTo(shared.style, showOf(part));
      }
      return true;
    case 'sound':
      if (hasLine) return false;
      for (const part of parts) {
        const own = showOf(part);
        // "Music: none"
        if (/^(?:none|no|нет)$/iu.test(own)) {
          if (/^[^:]*(?:music|музык)/iu.test(src)) addTo(story.never, 'No music');
        } else if (/^(?:no|without|без) /iu.test(own)) addShared(part, story);
        else {
          addTo(shared.style, `sound: ${own}`);
          if (/music|song|melody|музык|песн|мелоди/iu.test(own)) story.hasMusic = true;
        }
      }
      return true;
    case 'line':
    case 'voice':
      if (hasLine || isEvent) return false;
      if (!NO_LINE.test(text)) addTo(shared.style, `voice: ${text}`);
      return true;
    case 'other':
      // "Props: an old radio"; when something happens there, nobody knows what the label means
      if (hasLine || isEvent) doubts.add('label');
      else addTo(shared.style, `${lower(/^[^:]{1,40}: /u.exec(src)?.[0] ?? '')}${text}`);
      return !hasLine && !isEvent;
    default:
      return false;
  }
}

/** Clothes and hair under a label of their own belong to the only person, or to nobody the rules know. */
function dress({ looks, moments, cast, doubts, shared, speech }: Story): void {
  if (looks.length === 0) return;
  const seen = uniq(
    moments.flatMap(({ tokens }) =>
      tokens.flatMap((token, k) =>
        isPersonAt(tokens, k, speech) && !/'s$/u.test(token.low) ? [whoIs(tokens, k, cast, speech)] : [],
      ),
    ),
  ).filter((who) => who !== null && !PRONOUN.test(plain(who.name)));
  const person = cast.people.length === 1 ? cast.people[0]! : seen.length === 1 ? seen[0]! : null;
  if (!person) {
    if (moments.length > 0) doubts.add('label');
    return looks.forEach((look) => addTo(shared.style, look));
  }
  person.look = [person.look, ...looks.map(lower)].filter(Boolean).join(', ');
  if (!cast.people.includes(person)) cast.people.push(person);
}

/** «Герой: мужчина лет сорока в сером пальто», "Subject: a tall woman with copper hair": who it is, and nothing happens. */
function introduce(tokens: readonly Token[], { lang, speech, cast }: Story): boolean {
  if (tokens.some(({ kind }) => kind === 'line') || has(tokens, ...CONTAINER_TAGS, 'open')) return false;
  const { verbs, maybe } = verbsOf(tokens, speech);
  if (
    maybe.length > 0 ||
    verbs.some(({ isIng, base }) => !isIng || !/^(?:wear|dress|have|hold|style)$/u.test(base))
  )
    return false;
  const at = tokens.findIndex(
    (_, k) => isPersonAt(tokens, k, speech) && !(lang === 'en' && isOnlyKind(tokens, k)),
  );
  const person = whoIs(tokens, at, cast, speech);
  if (!person) return false;
  const name = new RegExp(`^${person.name.replace(/[^\p{L}\p{N} ]/gu, '.')}[ ,:—–-]*`, 'iu');
  const own = lower(showOf(tokens)).replace(name, '');
  // "her tall German husband Max": told by his look already
  const known = plain(`${person.name} ${person.look}`).split(/[^\p{L}\p{N}]+/u);
  const isKnown =
    person.look !== '' &&
    (wordsIn(tokens).length <= 4 ||
      wordsIn(tokens).every(({ low }) => isFunctionWord(low, lang) || known.includes(low)));
  if (own && !isKnown) person.look = [person.look, own].filter(Boolean).join(', ');
  person.sex = sexOfLook(tokens, person.sex);
  if (!cast.people.includes(person)) cast.people.push(person);
  remember(person, cast);
  return true;
}

/** "She's around 35, nurse uniform, exhausted": how she looks, and nothing happens. */
function describe(tokens: readonly Token[], { shot }: Unit, { speech, cast, told }: Story): boolean {
  if (shot !== null || speech.lang === 'ru' || has(tokens, ...CONTAINER_TAGS, 'open', 'furniture'))
    return false;
  const { verbs, maybe } = verbsOf(tokens, speech);
  const [verb, ...more] = verbs;
  if (!verb || maybe.length > 0 || more.length > 0 || verb.base !== 'be') return false;
  const isShort = /^(?:he|she)'s$/u.test(wordAt(tokens, verb.at));
  if (verb.subject.kind !== 'person' && !isShort) return false;
  const own = tokens.slice(verb.at + 1);
  const first = partsOf(own)[0]?.tokens ?? [];
  if (
    verb.isNot ||
    !(isAge(first) || /^(?:around|about) \d{2}$/u.test(showOf(first)) || isLook(first, speech))
  )
    return false;
  const person = whoIs(tokens, isShort ? verb.at : verb.subject.at, cast, speech);
  if (!person || PRONOUN.test(plain(person.name))) return false;
  person.look = [person.look, showOf(own)].filter(Boolean).join(', ');
  for (const { from } of tokens) told.add(from);
  if (!cast.people.includes(person)) cast.people.push(person);
  return true;
}

/** "Interior, main cabin: …", "The same steps, bright spring day: …": the words before the colon, when nothing happens there. */
function headOf(tokens: readonly Token[]): Token[] | null {
  const colon = tokens.findIndex(({ text }) => text === ':');
  const head = tokens.slice(0, Math.max(0, colon));
  const isPlace =
    has(head, ...CONTAINER_TAGS, 'open', 'time', 'weather') || ONLY_SIDE.test(head[0]?.low ?? '');
  return colon <= 9 && isPlace && !has(head, 'person') ? head : null;
}
/** Takes "Interior" off the start of a numbered shot: the camera says it. */
function cutSide(tokens: Token[], { shot }: Unit, story: Story): Token[] {
  const low = tokens[0]?.low ?? '';
  if (shot === null || !ONLY_SIDE.test(low) || !/^[,:.—–-]?$/u.test(tokens[1]?.text ?? '')) return tokens;
  story.said = { shot, side: /^(?:ins|int|вну|инт)/u.test(low) ? 'inside' : 'outside' };
  story.aside.add(tokens[0]!.from);
  return strip(tokens.slice(1));
}

/** What he wants to see, also when nothing happens in it: a shot of its own, and the first one stands at the start. */
function readAsked(unit: Unit, { start, lead, isFirst }: Shown, story: Story): void {
  const { lang, moments, speech, doubts } = story;
  const own = strip(unit.tokens);
  if (own.length === 0) return;
  for (const { from } of own) story.used.add(from);
  const { verbs } = verbsOf(own, speech);
  const moment = momentOf(own, verbs, own, unit, story);
  const words = showOf(own);
  const isView = has(own, 'open', 'room', 'building', 'house', 'weather', 'light', ...CONTAINER_TAGS);
  const size: ShotSize = /(?<!\p{L})(?:крупн|close-?up)/iu.test(words)
    ? 'close'
    : has(own, 'person', 'animal')
      ? 'medium'
      : isView
        ? 'wide'
        : 'detail';
  Object.assign(moment, {
    text: lead ? `${lead} ${words}` : cap(words),
    size,
    needsName: false,
    isOpened: true,
    src: story.text.slice(start, Math.max(...unit.tokens.map(endOf))),
    ...(verbs.length === 0 ? { cls: 'OBJECT', events: [{ cls: 'OBJECT', base: '', isNot: false }] } : {}),
  });
  // "First show a black car": it is seen from outside, and nobody has got into it
  const isRideSeen = own.some((token) => isRide(containerOf(token)?.where ?? null));
  if (moments.length === 0 && !isRideSeen) placeMoment(moment, verbs, story);
  else {
    moment.spot = { side: has(own, 'room', 'furniture') ? 'inside' : 'outside', where: null };
    moment.isTold = true;
  }
  if (isFirst && moments.length > 0) {
    // the ones that were there keep their order behind it
    if (moments.some(({ shot }) => shot !== null)) doubts.add('order');
    moments.unshift(moment);
  } else moments.push(moment);
  if (lang === 'ru' && verbs.length > 0) doubts.add('fragment');
}

/** "Wide shot of", "we see", «в кадре»: words about the film before the picture. */
function readHead(own: Token[], story: Story): { tokens: Token[] } & Camera {
  const { lang, shared, doubts } = story;
  const film = cutHead(own, FILM_WORDS[lang]);
  if (film.head && (!HARMLESS.test(film.head) || /first|last|final|перв|послед/iu.test(film.head)))
    doubts.add('film-words');
  const shown = film.head ? strip(film.rest) : own;
  for (const { from } of own) if (!shown.some((token) => token.from === from)) story.aside.add(from);
  // «Close-up: её глаза»
  const isForeign = lang === 'ru' && /^[a-z]/u.test(shown[0]?.low ?? '');
  const { size, head, rest } = sizeAt(shown, isForeign ? 'en' : lang);
  if (!head) return { tokens: rest, size: null, move: null, view: null };
  for (const word of ['slow motion', 'handheld']) if (head.includes(word)) addTo(shared.style, word);
  const again = cutHead(strip(rest), FILM_WORDS[lang]);
  const picture = strip(again.rest);
  for (const { from } of shown) if (!picture.some((token) => token.from === from)) story.aside.add(from);
  const views = VIEWS.flatMap(([rule, words]) => (rule.test(head) ? [words] : []));
  return { tokens: picture, size, move: moveIn(head), view: views.join('. ') || null };
}
/** More than a size: where he wants the camera. */
const VIEWS: readonly (readonly [RegExp, string])[] = [
  [/aerial|drone|bird['’]s-eye|дрона|воздуха|высоты/iu, 'Seen from the air'],
  [/low[- ]angle|снизу/iu, 'Low angle, seen from below'],
  [/high[- ]angle|сверху/iu, 'High angle, seen from above'],
  [/(?<!\p{L})pov(?!\p{L})/iu, 'Seen through the eyes of the person'],
  [/over-the-shoulder/iu, 'Over the shoulder'],
];

const LATER: Record<Lang, RegExp> = {
  en: /^(?:(?:\p{L}+|\d+)(?: \p{L}+)? (?:minutes?|hours?|days?|weeks?|months?|years?) later|(?:the )?(?:next|following) (?:day|morning|evening|night|week|month|year)|later that (?:day|evening|night))$/iu,
  ru: /^(?:(?:\S+ ){0,3}(?:минут\p{L}*|час\p{L}*|день|дня|дней|недел\p{L}+|месяц\p{L}*|год\p{L}*|лет) (?:спустя|позже)|спустя (?:\S+ ){0,3}(?:минут\p{L}*|час\p{L}*|день|дня|дней|недел\p{L}+|месяц\p{L}*|год\p{L}*|лет)|через (?:\S+ ){0,2}(?:минут\p{L}*|час\p{L}*|день|дня|дней|недел\p{L}+|месяц\p{L}*|год\p{L}*|лет)|(?:на )?следующ\p{L}+ (?:день|утро|утром|вечер|вечером|ночь|ночью)|наутро)$/iu,
};

function readUnit(unit: Unit, story: Story): void {
  const { lang, speech, cast, shared, doubts } = story;
  for (const at of [...unit.labelAt, ...unit.tokens.map(({ from }) => from)]) story.used.add(at);
  for (const at of unit.labelAt) story.aside.add(at);
  story.isInsideHere = false;
  story.isOutsideHere = false;
  const own = strip(unit.tokens);
  if (own.length === 0) return;
  // "Image 1 is the ring": about his pictures, and the model must read it word for word
  if (!own.some(({ kind }) => kind === 'line') && ABOUT_PICTURE.test(showOf(own)))
    return addTo(shared.style, showOf(own));
  // "Ten years later." between two scenes: it opens the next picture
  if (story.moments.length > 0 && LATER[lang].test(showOf(own))) return void (story.later = showOf(own));
  if (readLabel(unit, own, story)) return;
  if (isNote(own, lang)) return partsOf(own, /^[,;]$/u).forEach(({ tokens: part }) => addShared(part, story));
  // "An old lighthouse at dawn. Inside, a keeper…": he has shown it from outside himself
  const isFromOutside =
    story.moments.length === 0 &&
    /^(?:inside|внутри)$/u.test(own[0]!.low) &&
    !own.slice(1, 7).some((token) => containerOf(token) !== null) &&
    shared.place.some((text) =>
      tokensOf(text, [], lang).some((token) => containerOf(token)?.isRoom === false),
    );
  if (isFromOutside) story.hasOutside = true;
  const told = cutSide(own, unit, story);
  if (told.length === 0) return;
  const { tokens: shown, ...camera } = readHead(told, story);
  const { size, move, view } = camera;
  // "Wide shot." alone speaks about the next sentence
  if (shown.length === 0)
    return void (story.pending = { size, move, words: view === null ? [] : [view], src: '' });
  if (isCameraMove(shown)) return readCamera(shown, unit, story);

  const isIntro = unit.label === 'people';
  const tokens = strip(takePeople(withPair(shown, story), speech, cast, isIntro));
  if (tokens.length === 0) return;
  const meet = () => {
    for (let k = 0; k < tokens.length; k += 1)
      if ((is(tokens[k], 'person') && !(lang === 'en' && isOnlyKind(tokens, k))) || isUpper(tokens[k]))
        remember(whoIs(tokens, k, cast, speech), cast);
  };
  // "She throws it to an old woman": "she" is somebody he spoke about before
  const ofSomebody = tokens.find(
    (token) => is(token, 'person') || isUpper(token) || /^(?:(?:he|she)(?:'s)?|он|она)$/u.test(token.low),
  );
  // also «— говорит он водителю»
  const opensWithPronoun = /^(?:(?:he|she)(?:'s)?|он|она)$/u.test(ofSomebody?.low ?? '');
  if (!opensWithPronoun) meet();
  if ((isIntro && introduce(tokens, story)) || describe(tokens, unit, story)) return;
  // "Subject: a thin gold wedding ring"
  const isThing =
    isIntro &&
    unit.shot === null &&
    tokens.some(({ low }) => /\p{L}/u.test(low)) &&
    !tokens.some((_, k) => isPersonAt(tokens, k, speech)) &&
    verbsOf(tokens, speech).verbs.every(({ isIng }) => isIng);
  if (isThing) return addTo(shared.style, `main subject: ${lower(showOf(tokens))}`);
  lookInside(tokens, speech, cast);
  if (tokens.some(({ kind }) => kind === 'line')) return readLine(tokens, unit, size, story);

  const found = verbsOf(tokens, speech);
  const finite = found.verbs.filter(({ isIng }) => !isIng);
  noteDoubts(tokens, found.verbs, story);
  if (found.maybe.length > 0) doubts.add('maybe-verb');
  const isCamera = ({ subject, at }: Verb) =>
    CAMERA_WORD.test(wordAt(tokens, subject.at)) && !CAMERA_AS_THING.test(wordAt(tokens, at));
  if (finite.length > 0 && finite.every(isCamera)) return readCamera(tokens, unit, story);

  const moving = found.verbs.filter(
    (verb) =>
      verb.isIng &&
      (size !== null ||
        unit.shot !== null ||
        verb.subject.kind === 'person' ||
        verb.subject.kind === 'animal' ||
        verb.subject.kind === 'vehicle' ||
        is(tokens[verb.subject.at], 'part')),
  );
  if (finite.length === 0 && moving.length === 0) return readStill(tokens, unit, camera, story);
  if (finite.length > 0 && isAtmosphere(tokens, finite, story) && !size && unit.shot === null) {
    noteOutside(tokens, story);
    for (const part of partsOf(tokens, /^[,;]$/u)) addShared(part.tokens, story);
    return;
  }
  const actions =
    finite.length > 0
      ? actionsOf(tokens, finite, lang)
      : [{ from: 0, to: tokens.length, verbs: moving, main: moving[0]!, isThen: false, isContrast: false }];
  readActions(actions, tokens, unit, camera, story);
  if (opensWithPronoun) meet();
  // "She sees a woman. She stands up.": the one who does something goes on
  const doer = story.moments.at(-1);
  if (doer?.who && doer.subject === 'person') remember(doer.who, cast);
}

/** What the camera saw or did in the words before, for the card that is made of them. */
interface Camera {
  size: ShotSize | null;
  move: CameraMove | null;
  /** "Aerial shot", "low angle": where he wants the camera. */
  view: string | null;
}
/** The place of the sentence a card is cut from. */
interface Still extends Camera {
  tokens: Token[];
  unit: Unit;
}

/** A picture without a verb becomes a card of its own. */
function addStill(
  own: readonly Token[],
  still: Still,
  story: Story,
  change: Partial<Moment> = {},
  isView = false,
) {
  const { size, move, view } = still;
  const moment = momentOf(own, [], still.tokens, still.unit, story);
  const cls: VerbClass = change.cls ?? 'STATE';
  Object.assign(moment, { size, move, cameraWords: view }, change, {
    cls,
    events: [{ cls, base: '', isNot: false }],
  });
  givePending(moment, story);
  // «Общий план: старый дом на холме»: the house itself, seen from outside
  if (isView) moment.spot = { side: 'outside', where: null };
  else placeMoment(moment, [], story);
  join(moment, story);
}
const isSeen = (part: readonly Token[], speech: Speech): boolean =>
  has(part, 'person', 'animal', 'small', 'part') || part.some((_, k) => isPersonAt(part, k, speech));

/** He wrote a shot number or a size: whatever is not style or light is what the shot shows. */
function readShown(parts: readonly Token[][], still: Still, story: Story): void {
  const { tokens, unit, size } = still;
  const isShown = (part: Token[]) =>
    !['STYLE', 'DROP', 'LIGHT'].includes(kindOf(part)) || isSeen(part, story.speech);
  const shown = parts.filter(isShown);
  for (const part of parts) if (!isShown(part)) addShared(part, story);
  const isView =
    (unit.shot !== null || size === 'wide') &&
    (unit.shot === null || story.said?.shot !== unit.shot) &&
    learnPlace(tokens, story, story.lang, true, size === 'wide' || story.moments.length === 0);
  if (shown.length === 0) return;
  const from = tokens.indexOf(shown[0]![0]!);
  addStill(tokens.slice(from, tokens.indexOf(shown.at(-1)!.at(-1)!) + 1), still, story, {}, isView);
}

/** "A knock on the door.", «Выстрел.» */
function isBang(tokens: readonly Token[], lang: Lang): boolean {
  const next = tokens[tokens.findIndex((token) => is(token, 'bang')) + 1];
  const isHead = lang === 'ru' || next?.kind !== 'word' || isFunctionWord(next.low, lang);
  const first = wordsIn(tokens).find((token) => !isFunctionWord(token.low, lang) && !is(token, 'adj'));
  return isHead && is(first, 'bang') && kindOf(tokens) !== 'LIGHT';
}

/** «Женщина» or "Anna, the bride": somebody we know, and nothing new about her. */
function isKnownName(part: readonly Token[], { lang, speech, cast }: Story): boolean {
  // «Женщина не удивлена» says more than her name
  const isMore =
    lang === 'ru' &&
    part.some(
      (token, k) =>
        token.tags.size === 0 &&
        !isUpper(token) &&
        !isFunctionWord(token.low, lang) &&
        !isPersonAt(part, k, speech),
    );
  if (isMore || wordsIn(part).length > 3) return false;
  return (
    part.some((_, k) => isPersonAt(part, k, speech)) &&
    cast.people.some(({ key }) => part.some((_, k) => whoIs(part, k, cast, speech)?.key === key))
  );
}

/** A piece without a verb that shows nothing: the place, the light or the style. */
function shareStill(part: readonly Token[], story: Story): void {
  const { lang, doubts, moments } = story;
  const kind = kindOf(part);
  const words = wordsIn(part);
  // "A tiny city glows between the teeth" is no place
  const hasForm =
    lang === 'en' &&
    part.slice(2, -1).some(({ low }) => LEXICON.en.verbs.get(low)?.form === 's' && low !== 'lights');
  if (moments.length > 0 && words.length > 2 && (kind === 'OTHER' || (kind === 'PLACE' && hasForm)))
    doubts.add('verbless');
  const isStrange = words.some(
    (token) => token.tags.size === 0 && !isFunctionWord(token.low, lang) && !isUpper(token),
  );
  if (kind === 'OTHER' && isStrange && words.length > 3) doubts.add('fragment');
  addShared(part, story);
}

/** A sentence without a verb: the setup, or a card of its own when he shows something in it. */
/** "Jewelry store", «Кабинет врача»: a place with a person or a thing in its name, no picture of them. */
function isPlaceName(part: readonly Token[], lang: Lang): boolean {
  const words = wordsIn(part).filter(({ low }) => !EN_WORDS.article.has(low));
  if (words.length < 2 || words.length > 4 || words.some(({ low }) => isFunctionWord(low, lang)))
    return false;
  const [first, last] = [words[0]!, words.at(-1)!];
  if (lang === 'en') return is(last, ...CONTAINER_TAGS);
  return (
    is(first, ...CONTAINER_TAGS) ||
    (/(?:ый|ий|ой|ая|яя|ое|ее)$/u.test(first.low) && is(last, ...CONTAINER_TAGS))
  );
}
function readStill(tokens: Token[], unit: Unit, camera: Camera, story: Story): void {
  const { doubts, lang, speech, moments } = story;
  const still: Still = { tokens, unit, ...camera };
  const isShown = camera.size !== null || unit.shot !== null;
  const all = partsOf(tokens, /^[,;]$/u)
    .map(({ tokens: own }) => strip(own))
    .filter((part) => part.length > 0);
  // «без музыки, только вода и дыхание»: what is heard, no picture
  const isSilent = all.some(
    (part) => isNote(part, lang) && /music|sound|dialog|музык|звук|диалог/iu.test(showOf(part)),
  );
  const heard = isSilent ? all.filter(([first]) => /^(?:only|just|только|лишь)$/u.test(first!.low)) : [];
  for (const part of heard) addTo(story.shared.style, `sound: ${lower(showOf(part))}`);
  const parts = all.filter((part) => !heard.includes(part));
  if (unit.label === 'place' && !isShown) return parts.forEach((part) => addShared(part, story, 'place'));
  if (isShown) return readShown(parts, still, story);
  if (parts.length === 1 && isBang(tokens, lang))
    return addStill(tokens, still, story, { cls: 'SOUND', subject: 'thing' });
  // «На полу разбитая ваза»: a picture without a verb
  const isPresent =
    lang === 'ru' &&
    ZERO.test(tokens[0]!.low) &&
    parts.length === 1 &&
    (isSeen(tokens, speech) || moments.length > 0) &&
    kindOf(tokens) !== 'LIGHT';
  const isClear =
    isPresent &&
    moments.length > 0 &&
    has(tokens, 'small', 'big', 'person', 'animal') &&
    !has(tokens, 'look', 'clothes');
  for (const part of parts) {
    if (isKnownName(part, story)) continue;
    if (moments.length === 0 && isPlaceName(part, lang)) {
      shareStill(part, story);
      continue;
    }
    const kind = kindOf(part);
    const isPicture =
      isSeen(part, speech) && !['STYLE', 'DROP'].includes(kind) && (kind !== 'LIGHT' || has(part, 'person'));
    if (!isPresent && !isPicture) shareStill(part, story);
    else {
      if (!isClear) doubts.add('verbless');
      addStill(part, still, story);
    }
  }
}

const isMean = ({ low }: Token): boolean => /^(?:while|пока)$/u.test(low);
function readActions(
  actions: Action[],
  tokens: Token[],
  unit: Unit,
  { size, move, view }: Camera,
  story: Story,
): void {
  const { lang, doubts } = story;
  if (unit.shot === null || unit.shot === 1) trimSetup(actions, tokens, story, unit);
  const camera = actions.filter(
    ({ main }) =>
      CAMERA_WORD.test(wordAt(tokens, main.subject.at)) && !CAMERA_AS_THING.test(wordAt(tokens, main.at)),
  );
  const seen = actions.filter((action) => !camera.includes(action));
  const groups = unit.shot !== null ? [seen] : groupActions(seen, tokens, story);
  groups.forEach((group, n) => {
    if (group.length === 0) return;
    const own = strip(tokens.slice(group[0]!.from, group.at(-1)!.to));
    while (own.length > 1 && (BINDS[lang].test(own[0]!.low) || (n > 0 && isMean(own[0]!)))) own.shift();
    while (n < groups.length - 1 && own.length > 1 && isMean(own.at(-1)!)) own.pop();
    const clean = strip(own);
    const verbs = group.flatMap((action) => action.verbs);
    const moment = momentOf(clean, verbs, tokens, unit, story);
    if (groups.length > 1) moment.src = srcOf(clean, story);
    if (n === 0) Object.assign(moment, { size, move, cameraWords: view });
    if (moment.who) remember(moment.who, story.cast);
    givePending(moment, story);
    if (unit.shot === null && isNothing(moment)) doubts.add('negated');
    if (moment.text.length > ONE_PROMPT.maxActionChars) doubts.add('long');
    placeMoment(
      moment,
      verbs.map((verb) => shift(verb, tokens, clean)),
      story,
    );
    join(moment, story);
  });
  for (const { from, to } of camera)
    readCamera(
      strip(tokens.slice(from, to)).filter((token, k) => !(k === 0 && BINDS[lang].test(token.low))),
      unit,
      story,
    );
}
/** "He does not turn around": what does not happen is no picture; "does not move" is one. */
const isNothing = ({ events }: Moment): boolean =>
  events.length > 0 &&
  events.every(({ isNot }) => isNot) &&
  !/^(?:move|шевел|двига|answer|отвеч|speak|look|take|бер|взя|believe|react|blink|stop)/u.test(
    events[0]!.base,
  );
const srcOf = (tokens: readonly Token[], { text }: Story): string =>
  text.slice(Math.min(...tokens.map(({ from }) => from)), Math.max(...tokens.map(endOf)));

/** «Ночь, вокзал, Анна ждёт поезд, холодный свет»: what stands around the event belongs to the setup. */
function trimSetup(actions: Action[], tokens: readonly Token[], story: Story, unit: Unit): void {
  const first = actions[0]!;
  const last = actions.at(-1)!;
  const { speech, lang } = story;
  const isPlain = (own: readonly Token[], kinds: readonly Kind[]) =>
    own.length > 0 &&
    kinds.includes(kindOf(own)) &&
    !own.some((_, k) => isPersonAt(own, k, speech)) &&
    !has(own, 'person', 'part', 'animal');
  const head = partsOf(tokens.slice(0, first.main.from), /^[,:—–]$/u);
  let at = 0;
  for (const { tokens: own, mark } of head) {
    if (first.main.subject.at >= 0 && own.includes(tokens[first.main.subject.at]!)) break;
    const isTime = /^(?:suddenly|then|вдруг|потом|затем)$/u.test(own[0]?.low ?? '');
    const isClause = verbsOf(own, speech, true).verbs.some(({ isIng }) => !isIng);
    if (!isTime && (isClause || !isPlain(own, ['PLACE', 'LIGHT', 'STYLE', 'DROP']))) break;
    if (!isTime) {
      if (unit.shot !== null) learnPlace(own, story, lang, true);
      // every shot has a place of its own: it stays with the shot
      if (story.hasHeads) return;
      addShared(own, story);
    }
    at = mark ? tokens.indexOf(mark) + 1 : first.main.from;
  }
  first.from = at;
  const from = last.main.at + 1;
  const tail = partsOf(tokens.slice(from, last.to), /^[,]$/u);
  for (let k = tail.length - 1; k > 0; k -= 1) {
    const own = tail[k]!.tokens;
    const isInside = lang === 'en' ? EN_WORDS.prep.has(own[0]?.low ?? '') : RU_PREP.has(own[0]?.low ?? '');
    const isWeather = has(own, 'weather', 'time') && !isInside;
    // «снято сегодня ночью»: a word no list has may be what happens
    const isStrange = own.some(
      ({ kind: type, tags, low }) =>
        type === 'word' && tags.size === 0 && !isFunctionWord(low, lang) && !RU_ADJECTIVE.test(low),
    );
    if (
      isStrange ||
      verbsOf(own, speech).verbs.length > 0 ||
      !(
        isPlain(own, ['STYLE', 'LIGHT', 'DROP']) ||
        (isPlain(own, ['PLACE']) && (isWeather || has(own, 'view')))
      )
    )
      break;
    addShared(own, story);
    last.to = tokens.indexOf(own[0]!);
  }
}

// ---- a text without points ---------------------------------------------------------------------------------------------------

/** Where the clause of a verb begins when no mark tells it: at its subject with the qualities before it. */
function looseStart(tokens: readonly Token[], verb: Verb, floor: number, speech: Speech): number {
  const { lang } = speech;
  let k = verb.at - 1;
  while (k > floor && (is(tokens[k], 'adverb') || /^(?:не|not|уже|там|тут)$/u.test(tokens[k]!.low))) k -= 1;
  if (k <= floor) return verb.at;
  const token = tokens[k]!;
  // "reads it", «шаги оборачивается»: the word before is not who does it
  if (lang === 'en' && token.low === 'it' && LEXICON.en.verbs.has(tokens[k - 1]?.low ?? '')) return verb.at;
  if (
    lang === 'ru' &&
    /[иы]$/u.test(token.low) &&
    /[еи]т(?:ся)?$/u.test(tokens[verb.at]!.low) &&
    !isRuDoer(token.low)
  )
    return verb.at;
  const isSubject =
    isPersonAt(tokens, k, speech) ||
    EN_WORDS.subject.has(token.low) ||
    (lang === 'ru' && isRuDoer(token.low)) ||
    (!isFunctionWord(token.low, lang) &&
      !(lang === 'ru' && RU_OBLIQUE.test(token.low) && !/^(?:дом)$/u.test(token.low)));
  if (!isSubject && !(lang === 'ru' && verb.cls === 'STATE')) return verb.at;
  if (lang === 'ru' && is(token, 'clothes', 'look')) return verb.at;
  if (EN_WORDS.subject.has(token.low)) return k;
  if (lang === 'en' && isGoverned(tokens, k, floor + 1, speech)) return verb.at;
  if (lang === 'ru' && isGoverned(tokens, k, floor + 1, speech) && verb.cls !== 'STATE') return verb.at;
  let from = k;
  while (from - 1 > floor) {
    const low = tokens[from - 1]!.low;
    const isQuality =
      is(tokens[from - 1], 'adj') ||
      (lang === 'en'
        ? EN_WORDS.article.has(low) || EN_WORDS.owner.has(low) || EN_WORDS.number.has(low)
        : /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ом|ем)$/u.test(low) || /^(?:его|ее|два|две|один|одна)$/u.test(low));
    const isPlace = lang === 'ru' && verb.cls === 'STATE' && (RU_PREP.has(low) || /^только$/u.test(low));
    if (!isQuality && !isPlace) break;
    from -= 1;
    if (RU_PREP.has(low)) break;
  }
  if (lang === 'en' && EN_WORDS.prep.has(tokens[from - 1]?.low ?? '') && from - 1 > floor) return verb.at;
  return from;
}
function looseUnits(unit: Unit, story: Story): Unit[] {
  const { speech, lang } = story;
  const count = (tokens: readonly Token[]) =>
    verbsOf(tokens, speech).verbs.filter(({ isIng }) => !isIng).length;
  if (unit.shot !== null || unit.label || wordsIn(unit.tokens).length < 12) return [unit];
  if (
    unit.tokens.some(({ kind, text }) => kind === 'line' || /^[,—–:]$/u.test(text)) ||
    count(unit.tokens) < 3
  )
    return [unit];
  story.doubts.add('loose');
  for (const { from } of unit.tokens) story.used.add(from);
  const isStyle = (token: Token | undefined) =>
    token !== undefined &&
    is(token, 'style', 'quality', 'format') &&
    !is(token, 'person', 'clothes', 'look') &&
    !LEXICON.en.verbs.has(token.low);
  // «очень реалистично», «как в кино»: neighbours stay together
  const isFilm = unit.tokens.map(
    (token, k) =>
      isStyle(token) ||
      (/^(?:very|super|so|очень|супер|максимально)$/u.test(token.low) && isStyle(unit.tokens[k + 1])),
  );
  unit.tokens.forEach((_, k) => {
    if (!isFilm[k] || isFilm[k - 1]) return;
    const end = isFilm.indexOf(false, k);
    addShared(unit.tokens.slice(k, end < 0 ? undefined : end), story);
  });
  let tokens = strip(unit.tokens.filter((_, k) => !isFilm[k]));
  let head = 0;
  while (head < tokens.length && is(tokens[head], 'time', 'weather') && !is(tokens[head], 'person'))
    head += 1;
  for (const token of tokens.slice(0, head)) addShared([token], story);
  tokens = tokens.slice(head);
  let tail = tokens.length;
  while (
    tail > 0 &&
    is(tokens[tail - 1], 'light', 'time', 'weather', 'adj') &&
    !is(tokens[tail - 1], 'small')
  )
    tail -= 1;
  if (tail < tokens.length && has(tokens.slice(tail), 'light')) {
    addShared(tokens.slice(tail), story, 'light');
    tokens = tokens.slice(0, tail);
  }
  const { verbs } = verbsOf(tokens, speech);
  const finite = verbs.filter((verb) => !verb.isIng && verb.under === null);
  const starts: number[] = [];
  finite.forEach((verb, n) => {
    const before = finite[n - 1];
    let from = before ? looseStart(tokens, verb, before.at, speech) : 0;
    // «открывается дверь заходит женщина»: the door belongs to the verb before it
    const isTaken =
      before !== undefined &&
      from === before.at + 1 &&
      starts[n - 1] === before.at &&
      /ся$/u.test(tokens[before.at]!.low) &&
      !isPersonAt(tokens, from, speech);
    if (isTaken) from = verb.at;
    // a piece the studio exchanged is one piece
    while (from > 0 && tokens[from]!.from === tokens[from - 1]!.from) from -= 1;
    starts.push(from);
  });
  return starts.map((from, n) => {
    const to = starts[n + 1] ?? tokens.length;
    let own = tokens.slice(from, to);
    const isLinked = n > 0 && /^(?:и|and)$/u.test(tokens[from - 1]?.low ?? '');
    while (own.length > 1 && BINDS[lang].test(own.at(-1)!.low)) own = own.slice(0, -1);
    return { ...unit, tokens: own, isLoose: true, isLinked, src: srcOf(own, story) };
  });
}

// ---- size, seconds, camera -------------------------------------------------------------------------------------------------------

const CROWD: Record<Lang, RegExp> = {
  en: whole('crowd|everyone|everybody|people|guests'),
  ru: whole('гости|толпа|люди|все|пассажиры|зрители'),
};
const LEAVES: Record<Lang, RegExp> = {
  en: /walks? (?:away|out|to the door)|runs? (?:out|away)|leaves/iu,
  ru: /уход|выбега|убега|уезжа/iu,
};
const TURNS: Record<Lang, RegExp> = {
  en: /look(?:s|ing)? (?:back|around|over)|turns around/iu,
  ru: /огляд|оборач|обернул/iu,
};
const CHANGES: Record<Lang, RegExp> = {
  en: /change|turns? pale|(?<!\p{L})from .+ to |tears/iu,
  ru: /меня|бледне|(?<!\p{L})от .+ к |слез/iu,
};
const HANDS: Record<Lang, RegExp> = {
  en: whole('hands?|fingers?|shoes|feet'),
  ru: whole('рук[иау]|пальц\\p{L}*|ноги|туфли'),
};

const isSmile = ({ base }: Happening): boolean =>
  /^(?:smile|grin|laugh|cry|weep|улыб|усмех|смея|плач)/u.test(base);
/** He turns his back: no face in front of the camera. */
const AWAY =
  /(?<!\p{L})(?:without turning|(?:his|her) back to|facing away|не (?:оборачива|поворачива)\p{L}*|спиной к)(?!\p{L})/iu;
function sizeOf(moment: Moment, at: number, count: number, lang: Lang): ShotSize {
  const { text, size, cls, subject, events, tokens, line } = moment;
  const isPerson = subject === 'person' || subject === 'animal';
  const isSmall = has(tokens, 'small');
  const isBig = has(tokens, 'big');
  if (
    size === 'close' &&
    !moment.cameraWords &&
    ((!isPerson && (isSmall || isBig)) || HANDS[lang].test(text))
  )
    return 'detail';
  if (size) return size;
  if (AWAY.test(text)) return 'medium';
  if (FOOT_PART.has(moment.about) && loud(events) > 0) return 'detail';
  if (cls === 'SPEECH' || (line && events.length === 0)) return 'close';
  if (CROWD[lang].test(text) && cls !== 'HAND') return 'wide';
  if (count === 1 && has(tokens, 'person')) return 'medium';
  if (TURNS[lang].test(text) && events.length <= 1) return 'close';
  if (
    subject === 'vehicle' ||
    (moment.spot.side === 'outside' &&
      events.some(({ base }) => DRIVES[lang].test(base)) &&
      has(tokens, 'car', 'vehicle', 'bus'))
  )
    return 'wide';
  if (moment.isTwo) return 'medium';
  const isNot = events.some((event) => event.isNot);
  if (cls === 'FACE' || cls === 'SEE' || (isNot && cls === 'HAND'))
    return events.some((event) => event.cls === 'STATE') ? 'medium' : 'close';
  // who sits and reads is seen whole, and who speaks needs his face in the picture
  const hasBody = line !== null || events.some(({ cls: own }) => own === 'BODY' || own === 'STATE');
  if (cls === 'HAND') {
    if (!isSmall || at === 0 || hasBody || LEAVES[lang].test(text)) return 'medium';
    const isLooking = events
      .slice(1)
      .some((event) => event.cls === 'SEE' || (event.cls === 'FACE' && !isSmile(event)));
    return events.length > 1 && !isLooking ? 'medium' : 'detail';
  }
  if (cls === 'BODY')
    return LEAVES[lang].test(text) || (at === 0 && moment.spot.side === 'outside') ? 'wide' : 'medium';
  if (cls === 'OBJECT' || cls === 'STATE' || cls === 'AMBIENT' || cls === 'SOUND' || cls === 'WEATHER') {
    const isView = subject === 'none' && has(tokens, 'open', ...CONTAINER_TAGS);
    if (isSmall && !isBig && !isPerson && !isView) return 'detail';
    return isPerson || moment.who || has(tokens, 'person') ? 'medium' : 'wide';
  }
  return 'medium';
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(n)));
const speechSeconds = (words: string): number => Math.ceil(words.split(/\s+/u).length / 2.3 + 1);

function secondsOfShot(moment: Moment, size: ShotSize, at: number, count: number, lang: Lang): number {
  const { min, max } = ONE_PROMPT.shotSec;
  if (moment.seconds) return clamp(moment.seconds, min, max);
  const acts = loud(moment.events);
  const length = moment.text.split(/\s+/u).filter(Boolean).length;
  let out = acts >= 2 || (moment.isOpened && size !== 'detail') || moment.isTwo ? 4 : 3;
  if (acts <= 1 && length <= 3 && !moment.line) out = CROWD[lang].test(moment.text) ? 2 : 3;
  if (at === 0 && size !== 'detail') out = 4;
  if (moment.move && CHANGES[lang].test(moment.text)) out = 5;
  if (moment.line)
    out = Math.min(
      max,
      Math.max(
        acts >= 2 ? 5 : out,
        Math.min(5, speechSeconds(moment.line.words)),
        speechSeconds(moment.line.words) - 1,
      ),
    );
  return count === 1 ? Math.max(5, out) : out;
}

const RIDES: readonly (Container | null)[] = ['bus', 'train', 'plane', 'ship'];
/** One of the 18 places. `drives`: this person holds the wheel. */
function cameraOf(moment: Moment, size: ShotSize, drives: boolean): CameraPlace {
  const { spot, subject, cls, tokens } = moment;
  if (spot.side === 'outside') {
    const token = tokens.find((own) => is(own, 'car', 'bus', 'train', 'plane', 'ship', 'vehicle'));
    const isMoving =
      subject === 'vehicle' ||
      (token !== undefined &&
        moment.events.some(({ base }) => /^(?:drive|ед|ехал|мч)$/u.test(base) || STOPS.test(base)));
    if (isMoving && token)
      return is(token, 'bus', 'train', 'plane', 'ship')
        ? 'ride.outside'
        : is(token, 'car')
          ? 'car.outside'
          : size === 'wide'
            ? 'open.wide'
            : 'open.eye';
    return size === 'wide'
      ? 'open.wide'
      : size === 'detail'
        ? 'open.detail'
        : size === 'close'
          ? 'open.face'
          : cls === 'BODY' && moment.who
            ? 'open.follow'
            : 'open.eye';
  }
  if (spot.where === 'car') {
    if (size === 'detail' && tokens.some(({ low }) => /^(?:seat|backseat|сиден)/u.test(low)))
      return 'car.seat';
    return drives ? 'car.driver' : 'car.front_passenger';
  }
  if (RIDES.includes(spot.where)) return size === 'detail' ? 'room.table' : 'ride.inside';
  return size === 'wide'
    ? 'room.wide'
    : size === 'detail'
      ? 'room.table'
      : size === 'close'
        ? 'room.face'
        : moment.isTwo
          ? 'room.two'
          : 'room.eye';
}

/** Where the camera of a shot stands; on the cards «снаружи» or «внутри». */
export const sideOf = (at: CameraPlace): Side => (/\.outside$|^open\./u.test(at) ? 'outside' : 'inside');

// ---- the shot the studio adds --------------------------------------------------------------------------------------------------------

/** Stem of the noun, its nominative, and the gender of the qualities before it. */
const RU_NOMINATIVE_NOUNS: readonly (readonly [string, string, 'f' | 'm' | 'n'])[] = (
  'машин:машина:f автомобил:автомобиль:m такси:такси:n седан:седан:m лимузин:лимузин:m джип:джип:m внедорожник:внедорожник:m ' +
  'фургон:фургон:m автобус:автобус:m маршрутк:маршрутка:f троллейбус:троллейбус:m трамва:трамвай:m поезд:поезд:m электричк:электричка:f ' +
  'самолет:самолёт:m вертолет:вертолёт:m лайнер:лайнер:m яхт:яхта:f корабл:корабль:m катер:катер:m паром:паром:m теплоход:теплоход:m лодк:лодка:f ' +
  'особняк:особняк:m избушк:избушка:f изб:изба:f хижин:хижина:f дач:дача:f зам:замок:m вилл:вилла:f усадьб:усадьба:f ' +
  'коттедж:коттедж:m домик:домик:m дом:дом:m поместь:поместье:n церк:церковь:f собор:собор:m храм:храм:m ресторан:ресторан:m кафе:кафе:n ' +
  'клуб:клуб:m отел:отель:m гостиниц:гостиница:f больниц:больница:f дворц:дворец:m дворец:дворец:m музе:музей:m завод:завод:m фабрик:фабрика:f ' +
  'юрт:юрта:f мотел:мотель:m хостел:хостел:m вокзал:вокзал:m мечет:мечеть:f монастыр:монастырь:m библиотек:библиотека:f магазин:магазин:m ' +
  'супермаркет:супермаркет:m казино:казино:n банк:банк:m суд:суд:m подъезд:подъезд:m маяк:маяк:m кофейн:кофейня:f чайхан:чайхана:f ' +
  'кинотеатр:кинотеатр:m цирк:цирк:m аптек:аптека:f клиник:клиника:f склад:склад:m ангар:ангар:m гараж:гараж:m сара:сарай:m амбар:амбар:m ' +
  'бутик:бутик:m пекарн:пекарня:f студи:студия:f лимузин:лимузин:m мерседес:мерседес:m кабриолет:кабриолет:m хат:хата:f ' +
  'башн:башня:f небоскреб:небоскрёб:m театр:театр:m тюрьм:тюрьма:f аэропорт:аэропорт:m бар:бар:m школ:школа:f университет:университет:m'
)
  .split(' ')
  .map((entry) => entry.split(':') as [string, string, 'f' | 'm' | 'n']);
const RU_CONTAINER: Record<Container, string> = {
  car: 'машина',
  train: 'поезд',
  bus: 'автобус',
  plane: 'самолёт',
  ship: 'корабль',
  house: 'дом',
  building: 'здание',
};
const EN_CONTAINER: Record<Container, string> = {
  car: 'car',
  train: 'train',
  bus: 'bus',
  plane: 'plane',
  ship: 'ship',
  house: 'house',
  building: 'building',
};
const RU_ADJECTIVE = /(?:ый|ий|ой|ая|яя|ое|ее|ого|его|ому|ему|ым|им|ом|ем|ую|юю)$/u;
function russianAdjective(word: string, gender: 'f' | 'm' | 'n'): string {
  const stem = word.toLowerCase().replace(RU_ADJECTIVE, '');
  const isSoft = /(?:син|последн|соседн|летн|зимн|древн|поздн|ранн|верхн|нижн|домашн)$/u.test(stem);
  if (gender === 'f') return stem + (isSoft ? 'яя' : 'ая');
  if (gender === 'n') return stem + (isSoft || /[жшчщц]$/u.test(stem) ? 'ее' : 'ое');
  if (/^(?:больш|дорог|чуж|ночн|городск|морск|золот|молод|пуст|прост|голуб|жил|речн|лесн)$/u.test(stem))
    return `${stem}ой`;
  return stem + (isSoft || /[гкхжшчщ]$/u.test(stem) ? 'ий' : 'ый');
}
/** «в старой машине», "a black luxury sedan" as he wrote it the first time: the noun and the qualities before it. */
function containerWords(tokens: readonly Token[], container: Container, lang: Lang): Token[] {
  const isPlace = (token: Token | undefined) => containerOf(token)?.where === container;
  const at = tokens.findIndex((token, k) => {
    const found = containerOf(token);
    const next = tokens[k + 1];
    // "the car door", "the hotel room": the place is only named
    const isNamed = lang === 'en' && next?.kind === 'word' && is(next, 'big', 'small', 'room', 'part');
    return found?.where === container && !found.isRoom && !isNamed;
  });
  if (at < 0) return [];
  // "a white sports car": the name of the vehicle has two words
  let from = at;
  while (lang === 'en' && tokens[from]!.gap === ' ' && isPlace(tokens[from - 1])) from -= 1;
  let end = at;
  while (lang === 'en' && tokens[end + 1]?.gap === ' ' && isPlace(tokens[end + 1])) end += 1;
  return [...nounWithAdjectives(tokens, from, lang), ...tokens.slice(from + 1, end + 1)];
}
function containerName(words: readonly Token[], container: Container, lang: Lang): string {
  if (words.length === 0)
    return lang === 'en' ? `The ${EN_CONTAINER[container]}` : cap(RU_CONTAINER[container]);
  if (lang === 'en') return `The ${lower(showOf(words))}`;
  const noun = words.at(-1)!.low;
  const found = RU_NOMINATIVE_NOUNS.find(([stem]) => noun.startsWith(stem));
  if (!found) return cap(RU_CONTAINER[container]);
  const [, nominative, gender] = found;
  return cap([...words.slice(0, -1).map(({ text }) => russianAdjective(text, gender)), nominative].join(' '));
}
/** «У забора стоит машина», «Из машины выходит»: in this shot it does not drive. */
const STANDING =
  /(?<!\p{L})(?:стоит|стоят|stands?(?!\p{L})|(?:из|out of)(?: \p{L}+){0,3} (?:машин|такси|джип|авто|car|taxi|cab|van|limousine))/iu;
/** A car that does not drive in the whole film. */
const PARKED =
  /(?<!\p{L})(?:parked|parking lot|broken[- ]down|traffic jam|stuck in traffic|engine (?:is )?off|(?:car|taxi|limousine|sedan|van|truck) (?:is )?(?:stands|standing|stopped|waits|waiting)|припаркован\p{L}*|парковк\p{L}*|в пробке|заглох\p{L}*|стоящ\p{L}* (?:машин|автомобил|такси)\p{L}*|(?:машина|автомобиль|такси|лимузин|фургон) стоит)(?!\p{L})/iu;

/** The outside as he named it: his car, his weather, his time of day. Nothing else. */
function openingShot(plan: Pick<ClipPlan, 'language' | 'container' | 'story' | 'shared'>): ClipShot {
  const { language: lang, shared } = plan;
  const container = plan.container ?? 'building';
  const own = containerWords(tokensOf(plan.story, [], lang), container, lang);
  const all = [...shared.place, ...shared.light].flatMap((text) => tokensOf(text, [], lang));
  const isDark = has(all, 'dark');
  const isWet = has(all, 'wet');
  // A car that stands must not drive in the first shot.
  const isParked = PARKED.test(plan.story);
  const weather = shared.place.flatMap((text) => {
    const tokens = tokensOf(text, [], lang);
    const isInside = tokens.some((token) => containerOf(token) !== null);
    const shown = strip(tokens.filter((token) => !is(token, 'view', 'outside')));
    return !isInside && has(shown, 'weather') ? [lower(showOf(shown))] : [];
  });
  const kind = container === 'car' ? 'car' : RIDES.includes(container) ? 'ride' : 'house';
  const does =
    lang === 'en'
      ? {
          car: isParked
            ? ` stands still, seen whole from outside${isDark ? ', street lights shine on its roof' : ''}; its windows are dark`
            : ` rolls slowly along the ${isWet ? 'wet ' : ''}street${isDark ? ', street lights slide over its roof' : ''}; its windows are dark`,
          ride: `, seen whole from outside${isDark ? ', its windows glow' : ''}`,
          house: `, seen from outside${isDark ? ', one window glows' : ''}`,
        }[kind]
      : {
          car: isParked
            ? ` стоит на месте, целиком, снаружи${isDark ? ', свет фонарей лежит на крыше' : ''}; стёкла тёмные`
            : ` медленно едет по ${isWet ? 'мокрой ' : ''}улице${isDark ? ', свет фонарей скользит по крыше' : ''}; стёкла тёмные`,
          ride: `, целиком, снаружи${isDark ? ', окна светятся' : ''}`,
          house: `, снаружи${isDark ? ', светится одно окно' : ''}`,
        }[kind];
  return {
    id: 'studio',
    src: '',
    seconds: 3,
    size: 'wide',
    at:
      kind === 'car'
        ? 'car.outside'
        : kind === 'ride'
          ? 'ride.outside'
          : container === 'house'
            ? 'house.outside'
            : 'building.outside',
    move: null,
    cameraWords: null,
    action: [containerName(own, container, lang) + does, ...weather].join('; '),
    person: null,
    line: null,
    sounds: [],
    join: 'start',
    edited: false,
  };
}
const lower = (text: string): string =>
  /^\p{Lu}\p{Ll}/u.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;

// ---- what depends on the neighbours: cuts, sounds, the sum ------------------------------------------------------------------------------

const LOOKS =
  /(?<!\p{L})(?:looks?|stares?|gazes?|glances?|watches|sees?|notices?|spots?|turns around|смотр\p{L}*|посмотр\p{L}*|вид[ия]т|замеча\p{L}*|огляд\p{L}*|оборач\p{L}*|взгля\p{L}*|гляд\p{L}*|наблюда\p{L}*|поднимает (?:глаза|голову))(?!\p{L})/iu;

/** How each shot follows the one before. Only what is true: `look` needs somebody who looked. */
function joinsOf(shots: readonly ClipShot[]): ClipShot[] {
  return shots.map((shot, i) => {
    const before = shots[i - 1];
    if (!before) return { ...shot, join: 'start' };
    const isNear = sideOf(before.at) === sideOf(shot.at);
    const isSame = before.person !== null && before.person === shot.person;
    const isSudden = /^(?:suddenly|вдруг|внезапно)(?!\p{L})/iu.test(shot.action);
    const join: ClipShot['join'] =
      !isNear || isSudden
        ? 'sound'
        : isSame && !(before.line && shot.line)
          ? 'movement'
          : !isSame && LOOKS.test(before.action)
            ? 'look'
            : 'cut';
    return { ...shot, join };
  });
}

const RAIN =
  /(?<!\p{L})(?:rain|rainy|raining|storm|thunderstorm|downpour|дожд\p{L}*|ливень|ливн\p{L}*|гроз\p{L}*)(?!\p{L})/iu;
const WIND = /(?<!\p{L})(?:wind|windy|blizzard|ветер|ветр\p{L}*|метел\p{L}*|вьюг\p{L}*)(?!\p{L})/iu;
const NO_MUSIC =
  /(?:no|without|без) (?:\p{L}+ )?(?:music|музык\p{L}*)|музык\p{L}* не (?:надо|нужн\p{L}*|должно)/giu;
const MUSIC =
  /(?<!\p{L})(?:music(?!\p{L})|song|melody|orchestra|quartet|play(?:s|ing)? (?:the |an? |his |her )?(?:violin|piano|guitar|cello|drums?|saxophone|trumpet|accordion|harp|flute)|музык(?!ант)\p{L}*|песн\p{L}*|мелоди\p{L}*|оркестр|игра\p{L}+ на (?:скрипк|пианино|роял|гитар|виолончел|саксофон|труб|аккордеон|баян|гармон|флейт))/iu;
const PARTY =
  /(?<!\p{L})(?:(?:night)?club|disco|party|dance floor|клуб\p{L}*|дискотек\p{L}*|вечеринк\p{L}*)(?!\p{L})/iu;
const SILENCES =
  /stops? the music|music (?:stops|dies)|музыка (?:обрыва|стиха|смолка|останавл)\p{L}*|(?:выключа|останавл)\p{L}* музыку/iu;

function soundsOf(plan: ClipPlan): ClipShot[] {
  const { shots, shared, container } = plan;
  const setup = [
    ...shared.place,
    ...shared.light,
    ...shared.style,
    ...shots.map(({ action }) => action),
  ].join('. ');
  const isRain = RAIN.test(setup);
  const bed = isRain ? 'rain' : WIND.test(setup) ? 'wind' : null;
  const hasMusic = shots.some(({ action }) => MUSIC.test(action)) || (shared.music && PARTY.test(setup));
  let isSilent = false;
  return shots.map((shot) => {
    const isInside = sideOf(shot.at) === 'inside';
    const isCar = shot.at.startsWith('car.') || (container === 'car' && isInside);
    const stops = SILENCES.test(shot.action);
    let base: string;
    if (hasMusic) {
      base = stops
        ? 'the music stops at once'
        : isSilent
          ? 'silence after the music'
          : `music of the place${isInside || !container ? '' : ', muffled behind the door'}`;
      isSilent ||= stops;
    } else if (bed) base = isInside ? `${bed}, muffled by the ${isCar ? 'roof of the car' : 'walls'}` : bed;
    else
      base = isInside
        ? isCar
          ? PARKED.test(plan.story)
            ? 'quiet sound inside the car'
            : 'the engine heard from inside the car'
          : 'quiet sound of the room'
        : 'natural sound of the place';
    const isStill = PARKED.test(plan.story) || STANDING.test(shot.action);
    const own = SOUNDS.filter(
      ([rule, sound]) =>
        // the car of a train has no engine
        !((isStill || container === 'train') && sound.startsWith('a low engine')) &&
        new RegExp(`(?<!\\p{L})(?:${rule})(?![a-z])`, 'iu').test(shot.action),
    )
      .map(([, sound]) => sound)
      .slice(0, 2);
    return { ...shot, sounds: uniq([base, ...(shot.line ? ['the voice close and clear'] : own)]) };
  });
}

const sumOf = (shots: readonly ClipShot[]): number => shots.reduce((sum, { seconds }) => sum + seconds, 0);

/** The longest a shot gets to fill the length he wants. */
const STRETCHED_SEC = 6;
/** Above 45 seconds, or above the length he wants, the longest shots shrink first; what he set himself stays. */
function fitted(shots: readonly ClipShot[], wished: Taken['wished'] = null): ClipShot[] {
  const out = shots.map((shot) => ({ ...shot }));
  const { min, max } = wished ?? { min: 5, max: ONE_PROMPT.filmSec.max };
  const floor = (shot: ClipShot) =>
    shot.edited
      ? shot.seconds
      : shot.line
        ? Math.min(shot.seconds, 3)
        : shot.size === 'detail' || shot.id === 'studio'
          ? 2
          : 3;
  while (sumOf(out) > max) {
    const longest = out.filter((shot) => shot.seconds > floor(shot)).sort((a, b) => b.seconds - a.seconds)[0];
    if (!longest) break;
    longest.seconds -= 1;
  }
  while (sumOf(out) < min) {
    const shortest = out
      .filter(({ id, seconds }) => seconds < (id === 'studio' ? 4 : STRETCHED_SEC))
      .sort((a, b) => a.seconds - b.seconds)[0];
    if (!shortest) break;
    shortest.seconds += 1;
  }
  return out;
}

/** After every change: cuts, sounds and messages follow from what is there now. */
function settle(plan: ClipPlan): ClipPlan {
  const shots = soundsOf({ ...plan, shots: joinsOf(plan.shots) });
  const own = plan.notes.filter((note) => note !== 'too-long' && note !== 'who-speaks');
  const isLong = sumOf(shots) > ONE_PROMPT.filmSec.max || shots.length > ONE_PROMPT.maxShots;
  const isAsked = shots.some(({ line }) => line !== null && line.speaker === null && !line.offScreen);
  const opening = openingIn(plan)?.seconds ?? 0;
  return {
    ...plan,
    shots,
    // the model films his whole text in the time that is left, however much happens in it
    wholeSeconds: Math.min(plan.wholeSeconds, ONE_PROMPT.filmSec.max - opening),
    notes: [
      ...(isLong ? (['too-long'] as const) : []),
      ...(isAsked ? (['who-speaks'] as const) : []),
      ...own,
    ],
  };
}

// ---- the division ----------------------------------------------------------------------------------------------------------------------

const SCRIPT =
  /^[^\S\n]*(?:(?:СЦЕНА|Сцена|сцена|SCENE|Scene|scene)?[^\S\n]*[\d.]*[^\S\n]*[—–-]?[^\S\n]*(?:INT|EXT|ИНТ|НАТ|ЭКСТ)(?:\.|[^\S\n]*\/)[^\S\n]*\S|(?:ШОТ|КАДР|SHOT)[^\S\n]*\d{1,3}[^\S\n]*[·•|]|(?:шот|кадр|shot)[^\S\n]*\d{1,3}[^\S\n]*[·•|]|(?:СЦЕНА|SCENE|Сцена|Scene)[^\S\n]*\d{1,3}[^\S\n]*\|[^\S\n]*\d)/mu;
const ONE_TAKE =
  /(?<![\p{L}-])(?:(?:single|one)[- ](?:continuous|unbroken|uninterrupted|long|steady|seamless)(?:,? \p{L}+)?[- ](?:shot|take)|(?:continuous|unbroken|uninterrupted|seamless)[- ](?:shot|take)|(?:single|one)[- ]take|in (?:one|a single) shot|a single shot|(?:with )?no (?:hard |jump )?cuts|without (?:any )?cuts|oner|одним (?:непрерывным |длинным |цельным )?(?:планом|кадром|дублем)|в один (?:кадр|дубль)|один (?:непрерывный|длинный|сплошной) (?:кадр|план|дубль)|без (?:монтажных )?склеек|без монтажа|без склейки|непрерывн\p{L}* (?:кадр\p{L}*|план\p{L}*|дубл\p{L}*|съ[её]мк\p{L}*))(?![\p{L}])/iu;

const isStudioText = (text: string): boolean => new RegExp(`(?:^|\\n)\\s*${HEADER}`, 'u').test(text);

/** Every name in the text: known ones, and unknown words with a capital where a name can stand. */
/** The listed names by their first two letters. */
const NAMES_BY_START = new Map<string, string[]>();
for (const name of NAME_SETS.any) {
  const start = name.slice(0, 2);
  NAMES_BY_START.set(start, [...(NAMES_BY_START.get(start) ?? []), name]);
}
/** «кричит на Лену. Она…»: the name is Лена. Null when no list knows it. */
function nominativeName(low: string): string | null {
  if (NAME_SETS.any.has(low)) return low;
  if (/^павл(?:а|у|ом|е)$/u.test(low)) return 'павел';
  if (/^льв(?:а|у|ом|е)$/u.test(low)) return 'лев';
  return NAMES_BY_START.get(low.slice(0, 2))?.find((name) => isCaseOf(low, name)) ?? null;
}
function namesIn(tokens: readonly Token[], lang: Lang, doubts: Set<Doubt>): Set<string> {
  const out = new Set<string>();
  const add = (word: string) => {
    if (lang === 'en') return void out.add(word);
    const low = nominativeName(word) ?? word;
    if ([...out].some((name) => isCaseOf(low, name))) return;
    // «Зарину … Зарина»: the first one was another case of the same name
    for (const name of out) if (isCaseOf(name, low)) out.delete(name);
    out.add(low);
  };
  const isKnown = (token: Token) => isUpper(token) && NAME_SETS.any.has(token.low.replace(/'s$/u, ''));
  for (const token of tokens) if (isKnown(token)) add(token.low.replace(/'s$/u, ''));
  tokens.forEach((token, at) => {
    const low = token.low.replace(/'s$/u, '');
    if (
      token.kind !== 'word' ||
      !/^(?:\p{Lu}['’]|Mc|Mac)?\p{Lu}\p{Ll}{2,}/u.test(token.text) ||
      token.tags.size > 0 ||
      isFunctionWord(low, lang)
    )
      return;
    if (lang === 'en' ? LEXICON.en.verbs.has(low) : russianStem(low) !== null) return;
    const before = tokens[at - 1];
    const next = tokens[at + 1];
    const isInside = before?.kind === 'word' && token.gap === ' ';
    const isPlace = /^(?:in|at|from|to|near|of|over|through|across|в|во|на|из|под|над|через|около)$/u.test(
      before?.low ?? '',
    );
    const isAged = /^[,(—–-]$/u.test(next?.text ?? '') && isAge(tokens.slice(at + 2, at + 4));
    const verb =
      next?.kind !== 'word'
        ? null
        : lang === 'en'
          ? LEXICON.en.verbs.get(next.low)
          : /[еиуюая]т(?:ся)?$/u.test(next.low)
            ? russianStem(next.low)
            : null;
    // «Точка приближается» is no name; who looks, speaks or takes something is somebody
    const isDoer =
      verb != null &&
      (lang === 'ru' ? !/ся$/u.test(next!.low) : verb.form === 's') &&
      ['HAND', 'FACE', 'SEE', 'SPEECH'].includes(verb.classes[0]!);
    // "Kestrel steps out of a cab": most likely a name, but nobody knows
    const isMover =
      verb != null &&
      !isDoer &&
      ['BODY', 'STATE', 'OTHER'].includes(verb.classes[0] ?? 'OTHER') &&
      (lang === 'ru' || verb.form === 's') &&
      !isAged &&
      tokens[at + 2]?.kind === 'word';
    if (isMover && !out.has(low)) doubts.add('unknown');
    if (isAged || isDoer || isMover || (isInside && !isPlace && (!isUpper(before) || is(before, 'person'))))
      add(low);
  });
  // only «Зарину»: probably Зарина, but nobody knows
  if (lang === 'ru')
    for (const name of out)
      if (/[бвгджзклмнпрстфхцчшщ][ую]$/u.test(name) && !NAME_SETS.any.has(name)) {
        out.delete(name);
        out.add(name.replace(/у$/u, 'а').replace(/ю$/u, 'я'));
        doubts.add('unknown');
      }
  return out;
}

const STRONG: readonly Doubt[] = [
  'maybe-verb',
  'lost',
  'order',
  'jump',
  'past',
  'verbless',
  'fragment',
  'quote',
  'camera',
  'label',
  'negated',
];

/** What is known before the first sentence is read. */
function newStory(tokens: readonly Token[], { text, lang }: Prepared, taken: Taken, isSplit: boolean): Story {
  const doubts = new Set<Doubt>();
  const count = (form: VerbForm['form']) =>
    tokens.filter(({ low }) => LEXICON.en.verbs.get(low)?.form === form && !EN_QUALITIES.has(low)).length;
  return {
    lang,
    speech: {
      lang,
      names: namesIn(tokens, lang, doubts),
      isPast: lang === 'en' && count('past') > count('s'),
    },
    cast: { people: [], seen: new Map(), him: null, her: null },
    quotes: taken.quotes,
    text,
    moments: [],
    shared: { style: [], place: [], light: [] },
    never: [...taken.never],
    changed: taken.changed,
    doubts,
    used: new Set(),
    here: null,
    spots: new Map(),
    gone: new Set(),
    hasOutside: false,
    container: null,
    isOnlyNamed: false,
    isInsideHere: false,
    isOutsideHere: false,
    nearby: null,
    isEither: false,
    hasPlace: false,
    pending: null,
    isNumbered: false,
    isPast: false,
    hasMusic: false,
    isGuessed: false,
    isSplit,
    isBesideRide: false,
    looks: [],
    later: null,
    said: null,
    isMoved: false,
    told: new Set(),
    hasHeads: false,
    aside: new Set(),
  };
}

/** "INT. KITCHEN - NIGHT", "Scene 1 - Rooftop pool, night" on a line of its own. */
function isSceneHead(units: readonly Unit[], k: number, { text, speech }: Story): boolean {
  const { shot, tokens, src } = units[k]!;
  if (shot === null || shot === units[k - 1]?.shot) return false;
  if (headOf(tokens) !== null) return true;
  const isLine = text.slice(text.indexOf(src) + src.length).startsWith('\n') && !has(tokens, 'person');
  return isLine && kindOf(tokens) === 'PLACE' && verbsOf(tokens, speech).verbs.length === 0;
}

/** The division, and why it is not sure. */
function examine(raw: string, isSplit = false): { division: Division; doubts: string[] } {
  const only = (kind: Exclude<Division['kind'], 'film'>) => ({ division: { kind }, doubts: [] });
  if (!raw.trim()) return only('empty');
  if (isStudioText(raw)) return only('one');
  if (SCRIPT.test(raw)) return only('script');
  if (raw.length > ONE_PROMPT.maxTextChars) return only('long-text');
  if (isPromptByRule(raw)) return only('one');
  const prepared = prepare(raw);
  const { text, lang } = prepared;
  if (!/\p{L}/u.test(text)) return only('one');
  const taken = takeOut(prepared);
  if (ONE_TAKE.test(taken.open)) return only('one');

  const tokens = withoutSurnames(tokensOf(text, taken.edits, lang), taken.changed);
  const isMended = lang === 'en' && mendVerbs(tokens);
  // "A subway train at night … alone in the car": the car of the train
  const hasTrain =
    lang === 'en' &&
    has(tokens, 'train') &&
    !tokens.some(({ low }, k) => low !== 'car' && is(tokens[k], 'car'));
  if (hasTrain)
    tokens.forEach((token, k) => {
      if (token.low === 'car' && tokens[k - 1]?.low === 'the') token.tags = new Set(['train', 'big']);
    });
  const story = newStory(tokens, prepared, taken, isSplit);
  if (isMended) story.doubts.add('fragment');
  // a line that still holds the words of the author: «Стой, — врёт он»
  if (taken.isUnclear || taken.quotes.some(({ words }) => /[.,!?…]\s+[—–-]\s/u.test(words)))
    story.doubts.add('quote');
  const asked = tokensOf(taken.asked, [], lang);
  addShared(
    asked.filter((_, k) => kindOf(asked.slice(k, k + 1)) !== 'DROP'),
    story,
  );
  for (const { marker, text: words } of prepared.presets)
    addTo(marker === 'light' ? story.shared.light : story.shared.style, words);

  const marks = marksIn(taken.open);
  story.isNumbered = marks.length > 0;
  const own = unitsOf(tokens, text, marks, story.speech);
  story.hasHeads = own.filter((_, k) => isSceneHead(own, k, story)).length > 1;
  const units = own.flatMap((unit) => looseUnits(unit, story));
  for (const { from } of tokens)
    if (marks.some((mark) => from >= mark.from && from < mark.to)) {
      story.used.add(from);
      story.aside.add(from);
    }
  for (const unit of units) {
    const before = story.moments.length;
    const shown = taken.shown.find(({ from, to }) =>
      unit.tokens.every((token) => (token.from >= from && token.from < to) || token.kind === 'mark'),
    );
    if (shown && unit.shot === null) readAsked(unit, shown, story);
    else readUnit(unit, story);
    if (story.isNumbered && unit.shot === null && story.moments.length > before) story.doubts.add('lead');
  }
  if (story.pending && story.moments.length > 0) {
    const last = story.moments.at(-1)!;
    last.move ??= story.pending.move;
    last.cameraWords ??= story.pending.words.join('. ') || null;
  }
  shareSeconds(story);
  if (story.moments.some((moment) => moment.shot !== null && isNothing(moment))) story.doubts.add('negated');
  dress(story);
  if (story.isNumbered && new Set(story.moments.map(({ shot }) => shot)).size < marks.length)
    story.doubts.add('numbers');

  if (hasLostEvent(tokens, story)) story.doubts.add('lost');
  const lost = tokens
    .filter((token) => token.kind === 'word' && !story.used.has(token.from))
    .map((token) => token.text);
  if (lost.length > 0) story.doubts.add('lost');
  if (story.moments.length === 0) return only('one');
  // "Omar sits in a taxi. He counts the money": two sentences in one shot are no film, so here they stay two
  if (story.moments.length === 1 && story.moments[0]!.isOpened && !isSplit) return examine(raw, true);
  if (story.moments.length === 1 && !story.isNumbered && !STRONG.some((doubt) => story.doubts.has(doubt)))
    return only('one');
  if (!story.hasPlace) story.doubts.add('no-place');
  checkWhole(story);
  return { division: { kind: 'film', plan: planOf(story, taken, tokens, lost) }, doubts: [...story.doubts] };
}

/** A yacht has a deck and a cabin; a submarine and a spaceship have only an inside. */
const DECKS = /(?<!\p{L})(?:yacht|ferry|liner|vessel|sailboat|яхт|паром|катер|лайнер|теплоход)/iu;
const ON_BOARD =
  /(?<!\p{L})(?:deck|cabin|inside|interior|bridge|engine room|saloon|dining|палуб|кают|внутри|салон|трюм|рубк|мостик)/iu;

/** «Покажи город сверху» as a note about the place: he asked for a picture, and nobody would film it. */
const ASKS_TO_SHOW =
  /(?<!\p{L})(?:покаж\p{L}*|показать|показыва\p{L}*|видно|видим|show(?:s|ing)?|we see|you see)(?!\p{L})/iu;
/** Signs of a wrong plan that only the whole film shows. */
function checkWhole({ moments, shared, doubts, lang, text, speech, cast: { people } }: Story): void {
  if ([...shared.place, ...shared.light, ...shared.style].some((note) => ASKS_TO_SHOW.test(note)))
    doubts.add('film-words');
  const isAboard = moments.some(({ spot }) => spot.side === 'inside' && spot.where === 'ship');
  if (isAboard && DECKS.test(text) && !ON_BOARD.test(text.replace(/below deck|под палубой/giu, '')))
    doubts.add('side');
  // «Таксист везёт пассажира»: they sit in a car that nobody has named
  const isDriven =
    /(?<!\p{L})(?:таксист\p{L}*|водител\p{L}*|шофер\p{L}*|cabbie|taxi driver|chauffeur) (?:\p{L}+ )?(?:вез[её]т|едет|рулит|drives)(?!\p{L})/iu;
  if (moments.every(({ spot }) => spot.side === 'outside') && isDriven.test(text)) doubts.add('side');
  // the camera changed sides, and no word of the sentence says so
  const isJumping = moments.some(
    (moment, k) => k > 0 && moment.spot.side !== moments[k - 1]!.spot.side && !moment.isTold,
  );
  if (isJumping) doubts.add('side');
  // "Vera (32, red dress) shuffles cards": an event went into her look
  const isBusyLook = people.some(({ look }) => {
    const { verbs, maybe } = verbsOf(tokensOf(look, [], lang), speech, true);
    return (
      maybe.length > 0 ||
      verbs.some(({ isIng, base }) => !isIng && !/^(?:be|have|wear)$/u.test(base)) ||
      /(?:^|, )(?!wears )\p{Ll}+[^s'u]s (?:an?|the|his|her|their|it|him) /u.test(look)
    );
  });
  if (isBusyLook) doubts.add('label');
  // "a glassblower in his workshop. He turns the glass": the one who does it stayed in the setup
  const isNobody =
    /^(?:he|she|он|она)$/u.test(moments[0]!.about) && PRONOUN.test(plain(moments[0]!.who?.name ?? ''));
  const hasStranger = shared.place.some((text) =>
    tokensOf(text, [], lang).some(
      ({ kind, tags, low }, k, all) =>
        kind === 'word' &&
        tags.size === 0 &&
        !isFunctionWord(low, lang) &&
        EN_WORDS.article.has(all[k - 1]?.low ?? ''),
    ),
  );
  if (isNobody && hasStranger) doubts.add('who');
}

/** Law 1 once more, from the other side: a word that can only be a verb stands in no shot. */
function hasLostEvent(
  tokens: readonly Token[],
  { moments, lang, speech, shared, text, told }: Story,
): boolean {
  const shown = new Set([...told, ...moments.flatMap((moment) => moment.tokens.map(({ from }) => from))]);
  const sources = plain(moments.map(({ src, cameraWords }) => `${src} ${cameraWords ?? ''}`).join(' '));
  const setup = plain([...shared.place, ...shared.light, ...shared.style].join(' '));
  return sentencesOf(tokens, text, lang).some((sentence) =>
    partsOf(sentence, /^[,;:()]$/u).some(({ tokens: own }) => {
      const part = strip(own);
      if (part.length === 0 || shown.has(part[0]!.from) || shown.has(part.at(-1)!.from)) return false;
      if (part.some(({ kind }) => kind === 'line') || setup.includes(plain(showOf(part)))) return false;
      const { verbs } = verbsOf(part, speech, true);
      return verbs.some(
        ({ isIng, cls, at }) =>
          !isIng &&
          !['WEATHER', 'MOOD', 'SPEECH'].includes(cls) &&
          !shown.has(part[at]!.from) &&
          !sources.includes(plain(showOf(part))),
      );
    }),
  );
}

const PRONOUN =
  /^(?:he|she|they|we|us|them|their|him|her|(?:the )?(?:everyone|everybody|someone|somebody|nobody|one|other|others)|они|их|им|мы|нас|он|она|все|кто-то|никто)$/u;
/** Exactly one person of that sex: only then a pronoun can become a name. */
function isClear(who: Person, { cast }: Story): boolean {
  if (PRONOUN.test(plain(who.name))) return false;
  return (
    [...cast.seen.values()].filter(
      ({ sex, name }) => !PRONOUN.test(plain(name)) && (sex === null || who.sex === null || sex === who.sex),
    ).length === 1
  );
}

const NOT_MOVING: Record<Lang, readonly (readonly [RegExp, string])[]> = {
  en: [[/(?:does not|doesn['’]t|do not|don['’]t) move/iu, 'stays completely still']],
  ru: [
    [/не (?:двигают|шевелят)(?:ся)?(?: с места)?(?!\p{L})/iu, 'замирают'],
    [/не (?:двига|шевел)\p{L}*(?: с места)?(?!\p{L})/iu, 'замирает'],
  ],
};
/** The sentence of the shot, readable without the one before it. */
function actionOf(moment: Moment, story: Story): string {
  const { lang } = story;
  const { who } = moment;
  let text = cap(moment.text);
  const name = who && who.isNamed && isClear(who, story) ? cap(who.name) : null;
  if (moment.needsName && text) {
    const pronoun = who?.sex
      ? lang === 'en'
        ? who.sex === 'f'
          ? 'She'
          : 'He'
        : who.sex === 'f'
          ? 'Она'
          : 'Он'
      : null;
    const doer =
      name ??
      (who && !who.isNamed && !PRONOUN.test(plain(who.name)) && isClear(who, story)
        ? cap(who.name)
        : (pronoun ?? (who && !PRONOUN.test(plain(who.name)) ? cap(who.name) : null)));
    if (doer) text = `${doer} ${lower(text)}`;
  } else if (name && lang === 'en') {
    text = text.replace(/^(?:He|She)(?= )/u, name);
    const next = tokensOf(/^(?:His|Her) (\p{L}+)/u.exec(text)?.[1] ?? '', [], lang)[0];
    if (next && !is(next, 'person')) text = text.replace(/^(?:His|Her)(?= )/u, `${name}’s`);
  } else if (name) text = text.replace(/^(?:Он|Она)(?= )/u, name);
  for (const [rule, still] of NOT_MOVING[lang]) text = text.replace(rule, still);
  const own = cap(tidy(text));
  return moment.later ? `${ended(cap(moment.later))} ${own}`.trim() : own;
}

const AT_THE_WHEEL: Record<Lang, RegExp> = {
  en: /(?:behind|at) the wheel|(?:starts?|starting|turns? on) the (?:engine|car|motor)|turns? the key|(?:grips?|turns?|holds?|hits?) the (?:steering )?wheel|(?:hits?|slams?) the (?:brakes?|gas)/iu,
  ru: /вед[её]т (?:\p{L}+ )?(?:машин|авто)|за рул[её]м|завод(?:ит|ят) (?:мотор|машин|двигател|авто)|поворачивает ключ|(?:крутит|выкручивает|сжимает|держит) руль|(?:жм[её]т|давит|нажимает) на (?:газ|тормоз|педал)|ед[еу]т на (?:\p{L}+ )?(?:машин|авто|джип)/iu,
};
const ON_A_SEAT =
  /(?:back|rear|passenger) ?-?seat|in the back(?! ?(?:yard|room))|задн\p{L}+ сидень|пассажирск/iu;
const DRIVES_FOR_A_LIVING = /^(?:driver|chauffeur|cabb(?:ie|y)|водит|шофер|такси)/u;
/** Who sits at the wheel. "He sits in the back seat of a car driving through the city": the car drives, not he. */
function isDriver({ who, text, tokens }: Moment, { lang, speech }: Story): boolean {
  if (!who || ON_A_SEAT.test(text)) return false;
  if (DRIVES_FOR_A_LIVING.test(who.key) || AT_THE_WHEEL[lang].test(text)) return true;
  const drives = tokens.findIndex(({ low }) => /^(?:drives?|driving)$/u.test(low));
  if (drives < 0) return false;
  const doer = tokens
    .slice(0, drives)
    .filter((token) => !is(token, 'adverb') && !/^(?:is|are|keeps|now)$/u.test(token.low))
    .at(-1);
  return doer !== undefined && isPersonAt(tokens, tokens.indexOf(doer), speech);
}

/** He does not want to see it from outside. */
const NO_OUTSIDE =
  /(?<!\p{L})(?:(?:do not|don['’]t|never|avoid) (?:show(?:ing)?|film(?:ing)?|cut to)[^.\n]{0,40}(?:outside|exterior)|no (?:exteriors|(?:exterior|outside|outdoor) (?:shots?|views?)|(?:shots?|views?) (?:of [^.\n]{0,30})?from (?:the )?outside)|(?:stays?|remains?|always|only) inside[^.\n]{0,40}(?:entire|whole|all the time|throughout|video|film|clip)|не (?:надо |нужно )?(?:показыва|снима)\p{L}*[^.\n]{0,40}(?:снаружи|наружу)|снаружи[^.\n]{0,30} не (?:надо |нужно )?(?:показыва|снима)\p{L}*|без (?:вид|кадр|план)\p{L}* снаружи|без (?:наружных|внешних|уличных) (?:кадр|план|съем|съём)\p{L}*|камера[^.\n]{0,30}(?:только|вс[её] время|всегда|постоянно) (?:остаётся |остается |находится )?(?:внутри|в салоне))(?!\p{L})/iu;

/**
 * Law 1 from the end: the words of his text that stand nowhere in what the model would get, though they found a home on
 * the way. Words about the film, small words and "says" are told in other words.
 */
function unsaid(
  tokens: readonly Token[],
  plan: ClipPlan,
  { lang, aside }: Story,
  wished: Taken['wished'],
): string[] {
  const { shots, shared, keep, never, changed, story } = plan;
  const isVoice = shots.some(({ line }) => line?.offScreen);
  const sent = new Set(
    wordsOfText(
      [
        ...shots.flatMap(({ action, cameraWords, line }) => [
          ...[action, cameraWords],
          ...(line ? [line.words, line.speaker, line.manner] : []),
        ]),
        ...[shared.place, shared.style, shared.light, keep, never].flat(),
        ...shared.people.flatMap(({ name, look }) => [name, look]),
        ...changed.flatMap(({ from, to }) => [from, to]),
      ].join(' '),
    ),
  );
  const isTold = (token: Token): boolean => {
    const { kind, low, from } = token;
    if (wished && from >= wished.from && from < wished.to) return true;
    if (kind !== 'word' || aside.has(from) || isFunctionWord(low, lang) || PRONOUNS.test(low)) return true;
    // the camera says it
    if (ONLY_SIDE.test(low)) return true;
    if (wordsOfText(low).every((word) => sent.has(word) || /^\d+$/u.test(word))) return true;
    if (kindOf([token]) === 'DROP' || is(token, 'film') || THEN[lang].test(low)) return true;
    // told as "off-screen voice" and "stays completely still"
    if (isVoice && is(token, 'voice')) return true;
    if (/^(?:move|шевел|двига|мест)/u.test(low) && NOT_MOVING[lang].some(([rule]) => rule.test(story)))
      return true;
    const verb = lang === 'en' ? LEXICON.en.verbs.get(low) : russianStem(low);
    return verb?.classes.includes('SPEECH') === true || MANNER[lang].some(([rule]) => rule.test(low));
  };
  return tokens.filter((token) => !isTold(token)).map(({ text }) => text);
}

function planOf(story: Story, taken: Taken, tokens: readonly Token[], lost: string[]): ClipPlan {
  const { moments, lang, shared, cast, container, doubts } = story;
  const count = moments.length;
  const drivers = new Set(moments.flatMap((moment) => (isDriver(moment, story) ? [moment.who!.key] : [])));
  const isDriverAlone =
    drivers.size > 0 &&
    !moments.some(({ who, spot }) => who && spot.where === 'car' && !drivers.has(who.key));
  /** «Она жмёт на газ», «Сзади загораются фары»: without a name the camera looks at who drives, not at an empty back seat. */
  const isAtWheel = ({ who, text }: Moment): boolean =>
    who ? drivers.has(who.key) : !ON_A_SEAT.test(text) && (isDriverAlone || AT_THE_WHEEL[lang].test(text));
  // The cards have room for so much; the whole text still goes out in the other form.
  const fit = (text: string, max: number): string => {
    if (text.length <= max) return text;
    doubts.add('long');
    const short = text.slice(0, max).replace(/\s+\S*$/u, '');
    lost.push(...text.slice(short.length).split(/\s+/u).filter(Boolean));
    return short;
  };
  const drawn = moments.map((moment, at): ClipShot => {
    const size = sizeOf(moment, at, count, lang);
    const { who } = moment;
    const isMentioned =
      who !== null &&
      !PRONOUN.test(plain(who.name)) &&
      moment.tokens.some(({ low }) => plain(who.name).split(' ').at(-1) === low.replace(/'s$/u, ''));
    return {
      id: `s${at + 1}`,
      src: moment.src,
      seconds: secondsOfShot(moment, size, at, count, lang),
      size,
      at: cameraOf(moment, size, isAtWheel(moment)),
      move: moment.move,
      cameraWords: moment.cameraWords,
      action: fit(actionOf(moment, story), ONE_PROMPT.maxActionChars),
      person: who && !PRONOUN.test(plain(who.name)) && (isMentioned || isClear(who, story)) ? who.name : null,
      line: moment.line && { ...moment.line, words: fit(moment.line.words, ONE_PROMPT.maxLineChars) },
      sounds: [],
      join: 'cut',
      edited: false,
    };
  });
  if (lang === 'en') adultsOf(taken, cast);
  else grownUp(story, taken);
  const people = cast.people.filter(({ look }) => look).map(({ name, look }) => ({ name, look }));
  const everything = tokensOf(taken.story, [], lang);
  const all = `${taken.story} ${shared.place.join(' ')}`;
  if (story.isPast) doubts.add('past');
  // A plane, then a car: every shot would need its own inside, and the cards know one
  const rides = uniq(
    moments.flatMap(({ spot, tokens }) => [
      ...(isRide(spot.where) ? [spot.where] : []),
      ...tokens.flatMap((token) => {
        const own = containerOf(token)?.where ?? null;
        return isRide(own) ? [own] : [];
      }),
    ]),
  );
  if (rides.length > 1) doubts.add('scene');
  const isInside = sideOf(drawn[0]!.at) === 'inside';
  const plan: ClipPlan = {
    v: 1,
    madeBy: 'rules',
    language: lang,
    sure: false,
    notes: [],
    shots: drawn,
    wholeSeconds: 5,
    shared: {
      ...shared,
      people,
      placeKnown: story.hasPlace || container !== null,
      crowd: BUSY.test(all) || has(everything, 'crowd'),
      music: story.hasMusic || MUSIC.test(all.replace(NO_MUSIC, '')),
    },
    container,
    offerOutside: container !== null && isInside && !NO_OUTSIDE.test(taken.story),
    keep: taken.keep,
    never: uniq(story.never),
    story: taken.story,
    changed: taken.changed,
    lost,
    removed: [],
    cast: [],
  };
  lost.push(...unsaid(tokens, plan, story, taken.wished));
  if (lost.length > 0) doubts.add('lost');
  // "Do not show the truck from the outside", «камера всё время внутри»
  const isBarred = NO_OUTSIDE.test(taken.story);
  const isShown =
    !story.isNumbered && count > 1 && isInside && container !== null && story.hasOutside && !isBarred;
  // the seconds he gave to each shot are more exact than a length for all of them
  const wished = moments.some(({ seconds }) => seconds !== null) ? null : taken.wished;
  const shots = fitted(isShown ? [openingShot(plan), ...drawn] : drawn, wished);
  const sum = sumOf(shots);
  if (wished && (sum < wished.min || sum > wished.max)) doubts.add('length');
  const opening = isShown ? shots[0]!.seconds : 0;
  // a sentence of five events is one card, and still no five seconds of film
  const isFull = ({ events }: Moment) => events.length > 3;
  const crammed = drawn.reduce((more, { seconds }, k) => {
    const isShort = doubts.size > 0 && isFull(moments[k]!);
    return more + (isShort ? Math.max(0, moments[k]!.events.length * 3 - seconds) : 0);
  }, 0);
  const total = wished ? clamp(sum, wished.min, wished.max) : Math.min(sum + crammed, ONE_PROMPT.filmSec.max);
  plan.sure = doubts.size === 0;
  plan.notes = [
    ...(plan.sure ? [] : (['unsure'] as const)),
    ...(story.isPast ? (['past'] as const) : []),
    ...uniq(taken.changed.map(({ why }) => why)),
  ];
  return settle({
    ...plan,
    shots,
    wholeSeconds: Math.max(wished ? ONE_PROMPT.filmSec.min : 5, total - opening),
    offerOutside: plan.offerOutside && !isShown,
  });
}

/** "girl" became "woman": her age stands in the setup, so that nobody guesses it. */
function adultsOf({ changed }: Taken, cast: Cast): void {
  for (const { to, why } of changed) {
    if (why !== 'age' || /s$|men$/u.test(to)) continue;
    const word = to.replace('adult ', '');
    const person = cast.seen.get(word);
    if (!person || cast.people.some(({ key }) => key === word)) continue;
    person.look ||= `an ${to}`;
    cast.people.push(person);
  }
}
/** «Девушка» and «парень» stay in his sentence, only the setup says that they are grown up. */
function grownUp({ cast, text }: Story, { changed }: Taken): void {
  if (mentionsMinor(text)) return;
  for (const [stem, to] of [
    ['девуш', 'взрослая женщина'],
    ['парен', 'взрослый мужчина'],
  ] as const) {
    const person = [...cast.seen.values()].find(({ key, isNamed }) => !isNamed && key.startsWith(stem));
    if (!person || /\d/u.test(person.look)) continue;
    person.look = person.look ? `${to}, ${person.look}` : to;
    if (!cast.people.includes(person)) cast.people.push(person);
    changed.push({ from: person.name, to, why: 'age' });
  }
}

/**
 * Divides one free text into the shots of one clip. It never throws, and the same text always gives the same answer.
 * `one`: nothing to divide, the form works as with any other text.
 */
export function divide(text: string): Division {
  try {
    return examine(text).division;
  } catch {
    // Better one shot with all his words than a form that stops working.
    return { kind: 'one' };
  }
}

// ---- what he changes on the cards -----------------------------------------------------------------------------------------------------------

const isFirstInside = ({ shots, container }: ClipPlan): boolean =>
  container !== null && shots[0] !== undefined && sideOf(shots[0].at) === 'inside';

/** With a photo as the first frame the clip begins with that photo, so the studio adds nothing before it. */
export function filmOf(plan: ClipPlan, { firstFrame }: { firstFrame: boolean }): ClipPlan {
  if (!firstFrame || plan.shots.length < 2 || plan.shots[0]?.id !== 'studio') return plan;
  return settle({ ...plan, shots: plan.shots.slice(1), offerOutside: false });
}

export type FilmHow = 'shots' | 'story';
const openingIn = (plan: ClipPlan): ClipShot | null =>
  plan.shots[0]?.id === 'studio' ? plan.shots[0] : null;

export function totalSeconds(plan: ClipPlan, how: FilmHow): number {
  return how === 'shots' ? sumOf(plan.shots) : (openingIn(plan)?.seconds ?? 0) + plan.wholeSeconds;
}

/** The same shot seen from the other side of the wall. */
function placeOn(shot: ClipShot, side: Side, container: Container | null): CameraPlace {
  if (sideOf(shot.at) === side) return shot.at;
  const { size } = shot;
  if (side === 'outside')
    return size === 'wide'
      ? 'open.wide'
      : size === 'detail'
        ? 'open.detail'
        : size === 'close'
          ? 'open.face'
          : 'open.eye';
  if (container === 'car') return 'car.front_passenger';
  if (RIDES.includes(container)) return size === 'detail' ? 'room.table' : 'ride.inside';
  return size === 'wide'
    ? 'room.wide'
    : size === 'detail'
      ? 'room.table'
      : size === 'close'
        ? 'room.face'
        : 'room.eye';
}

/**
 * The length of the whole text goes with the cards: nobody pays for a card he took out, and a card he made longer has its
 * time there too. A length that he set himself stays.
 */
function wholeWith(plan: ClipPlan, shots: readonly ClipShot[]): number {
  if (plan.ownLength) return plan.wholeSeconds;
  const room = ONE_PROMPT.filmSec.max - (openingIn(plan)?.seconds ?? 0);
  const [before, now] = [plan.shots, shots].map((own) => sumOf(own.filter(({ id }) => id !== 'studio')));
  // only the view of the studio is left: nothing to measure by
  if (!before) return plan.wholeSeconds;
  // a crowded text has more seconds than its cards, and every card has its part of them
  const share = plan.wholeSeconds / Math.min(before, room);
  return clamp(Math.round(now! * share), ONE_PROMPT.filmSec.min, room);
}

export interface ShotChange {
  action?: string;
  seconds?: number;
  side?: Side;
  line?: ClipShot['line'];
}
/** Changes one card. The id `whole` is the card with his whole text: it has only seconds. */
export function changeShot(plan: ClipPlan, id: string, change: ShotChange): ClipPlan {
  const { min, max } = ONE_PROMPT.shotSec;
  if (id === 'whole') {
    const room = ONE_PROMPT.filmSec.max - (openingIn(plan)?.seconds ?? 0);
    return change.seconds === undefined
      ? plan
      : { ...plan, wholeSeconds: clamp(change.seconds, min, room), ownLength: true };
  }
  if (!plan.shots.some((shot) => shot.id === id)) return plan;
  const shots = plan.shots.map((shot): ClipShot => {
    if (shot.id !== id) return shot;
    const action =
      change.action === undefined ? shot.action : change.action.trim().slice(0, ONE_PROMPT.maxActionChars);
    const line =
      change.line === undefined
        ? shot.line
        : change.line && {
            ...change.line,
            words: change.line.words.trim().slice(0, ONE_PROMPT.maxLineChars),
          };
    const isOther =
      (change.action !== undefined && change.action.trim() !== shot.action) ||
      (change.line !== undefined && JSON.stringify(line) !== JSON.stringify(shot.line));
    return {
      ...shot,
      // an empty field is no shot: his sentence comes back
      action: action || (line ? '' : shot.action),
      line: line?.words ? line : null,
      retold: isRetold(shot) || isOther,
      seconds: change.seconds === undefined ? shot.seconds : clamp(change.seconds, min, max),
      at: change.side ? placeOn(shot, change.side, plan.container) : shot.at,
      edited: true,
    };
  });
  const wholeSeconds = Math.max(
    wholeWith(plan, shots),
    // at least as long as the card he has just set
    plan.ownLength || id === 'studio' ? 0 : (shots.find((shot) => shot.id === id)?.seconds ?? 0),
  );
  const next = { ...plan, shots, wholeSeconds };
  return settle({ ...next, offerOutside: isFirstInside(next) });
}
/** An earlier version did not write down what he had changed on a card. */
const isRetold = ({ id, edited, retold }: ClipShot): boolean => id !== 'studio' && (retold ?? edited);

/** The last card stays: a film without a shot is nothing. */
export function removeShot(plan: ClipPlan, id: string): ClipPlan {
  const gone = plan.shots.find((shot) => shot.id === id);
  if (!gone || plan.shots.length < 2) return plan;
  const shots = plan.shots.filter((shot) => shot !== gone);
  const next = {
    ...plan,
    shots,
    wholeSeconds: wholeWith(plan, shots),
    removed: [...plan.removed, gone.src],
  };
  return settle({ ...next, offerOutside: isFirstInside(next) });
}

export function showOutside(plan: ClipPlan): ClipPlan {
  if (plan.container === null || openingIn(plan)) return plan;
  const opening = { ...openingShot(plan), edited: true };
  return settle({
    ...plan,
    shots: [opening, ...plan.shots],
    removed: plan.removed.filter(Boolean),
    offerOutside: false,
  });
}

/** The card of the outside view has words of his instead of those of the studio. */
export function isOutsideRewritten(plan: ClipPlan): boolean {
  const opening = openingIn(plan);
  return opening !== null && opening.action !== openingShot(plan).action;
}

/** He edits the text again: a card he changed or removed stays so as long as its sentence is there. */
export function keepChanges(before: ClipPlan, after: ClipPlan): ClipPlan {
  /** The shots of `after` whose sentence is this one, in their order. */
  const taken = new Set<string>();
  const next = (src: string): ClipShot | undefined => {
    const hit = after.shots.find((shot) => shot.src === src && !taken.has(shot.id));
    if (hit) taken.add(hit.id);
    return hit;
  };
  // Which of several equal sentences it was: walk through all of them in the order of the text.
  const changes = new Map<string, ClipShot>();
  for (const shot of before.shots) {
    if (shot.id === 'studio') continue;
    const hit = next(shot.src);
    if (hit && shot.edited) changes.set(hit.id, shot);
  }
  const people = peopleOf(after);
  const cast = before.cast.filter(({ name }) => name === null || people.includes(name));
  const removed: string[] = [];
  let shots = after.shots.map((shot) => {
    const own = changes.get(shot.id);
    if (!own) return shot;
    const words = isRetold(own) ? { action: own.action, line: own.line } : {};
    return { ...shot, ...words, seconds: own.seconds, at: own.at, edited: true, retold: isRetold(own) };
  });
  for (const src of before.removed) {
    const hit = src === '' ? shots.find(({ id }) => id === 'studio') : next(src);
    if (!hit || shots.length < 2) continue;
    shots = shots.filter(({ id }) => id !== hit.id);
    removed.push(src);
  }
  let plan: ClipPlan = { ...after, shots, wholeSeconds: wholeWith(after, shots), removed, cast };
  plan = settle({ ...plan, offerOutside: isFirstInside(plan) });
  const own = openingIn(before);
  if (!own?.edited || plan.container === null) return plan;
  // The outside view he asked for or changed himself. Its words follow his text, unless he wrote others on the card.
  const shown = openingIn(plan) ? plan : showOutside(plan);
  const isHis = isOutsideRewritten(before);
  return settle({
    ...shown,
    shots: shown.shots.map((shot) =>
      shot.id === 'studio'
        ? { ...shot, ...(isHis ? { action: own.action } : {}), seconds: own.seconds, edited: true }
        : shot,
    ),
  });
}

/** One spelling for a name in both alphabets: «Алекс» is Alex, «София» is Sofia. */
const spelled = (name: string): string =>
  plain(toCyrillic(name.trim().split(/\s+/u)[0] ?? ''))
    .replace(/[ьъ]/gu, '')
    .replace(/[йы]/gu, 'и')
    .replace(/я/gu, 'иа')
    .replace(/и+/gu, 'и')
    .replace(/э/gu, 'е');

/** A man or a woman, out of a name or a word: "the widow", «официант», «Лена». */
const sexOfName = (name: string): Person['sex'] => {
  const sexes = [name, toCyrillic(name)].flatMap((own, k) => {
    const lang = k === 1 || /\p{Script=Cyrillic}/u.test(own) ? 'ru' : 'en';
    return tokensOf(own, [], lang).map((token) => sexOfWord(token, lang));
  });
  return sexes.find((sex) => sex !== null) ?? null;
};
/** Everybody of the text who can have a face, in every spelling: «муж» of a shot and «Муж» of a line. */
const namesOf = (plan: ClipPlan): string[] =>
  uniq([
    ...plan.shared.people.map(({ name }) => name),
    ...plan.shots.flatMap(({ person, line }) => [person, line?.offScreen ? null : (line?.speaker ?? null)]),
  ]).filter((name): name is string => name !== null && !PRONOUN.test(plain(name)));

/** The same people, each of them once. */
export const peopleOf = (plan: ClipPlan): string[] =>
  namesOf(plan).filter((name, at, all) => all.findIndex((own) => plain(own) === plain(name)) === at);

/** Only what he said about these actors counts: whoever is taken off is asked for again when he comes back. */
export const castWithin = (plan: ClipPlan, actors: readonly string[]): ClipPlan => {
  const cast = plan.cast.filter(({ actor }) => actors.includes(actor));
  return cast.length === plan.cast.length ? plan : { ...plan, cast };
};
/** He says whom of his text an actor plays, or that it is nobody. */
export const playedBy = (plan: ClipPlan, actor: string, name: string | null): ClipPlan => ({
  ...plan,
  cast: [
    ...plan.cast.filter((own) => own.actor !== actor && (name === null || own.name !== name)),
    { actor, name },
  ],
});

export interface Casting {
  plan: ClipPlan;
  /** Actors who are connected with somebody of the text. */
  known: string[];
  /** People of the text without a picture. */
  withoutPhoto: string[];
  /** Nobody knows whom this actor plays, and these people are left. */
  asked: { actor: string; people: string[] } | null;
  /** Actors who play nobody of the text. */
  idle: string[];
  /** Who plays somebody with another name. `isSaid`: he said so himself, so he can say something else. Null: nobody. */
  roles: { actor: string; name: string | null; isSaid: boolean }[];
}
const HE_OR_SHE = {
  f: /(?<!\p{L})(?:she|her|она|е[её]|ей|ней|нею)(?!\p{L})/iu,
  m: /(?<!\p{L})(?:he|his|him|он|его|ему|н[её]м|ним)(?!\p{L})/iu,
};
/**
 * Which people of the text the chosen actors play: the same name, what he said himself, or the only one who can be meant.
 * Nothing is guessed: an actor whom the text does not know is asked for.
 */
export function castOf(plan: ClipPlan, actors: readonly string[]): Casting {
  const people = namesOf(plan);
  const found = new Map<string, string>();
  for (const name of people) {
    const actor = actors.find((own) => spelled(own) === spelled(name));
    if (actor) found.set(name, actor);
  }
  const isOpen = (name: string) => !found.has(name);
  /** «ANNA» and «Анна» are one person. */
  const openPersons = () => uniq(people.filter(isOpen).map(spelled));
  const unused = plan.cast.flatMap(({ actor, name }) => (name === null ? [actor] : []));
  const freeActors = () =>
    actors.filter((actor) => ![...found.values()].includes(actor) && !unused.includes(actor));
  const connect = (person: string, actor: string) => {
    for (const name of people) if (spelled(name) === person && isOpen(name)) found.set(name, actor);
  };
  for (const { name, actor } of plan.cast)
    if (name !== null && freeActors().includes(actor)) connect(spelled(name), actor);
  const sexOf = (person: string) => sexOfName(people.find((name) => spelled(name) === person) ?? person);
  // one woman and one man on each side
  for (const sex of ['f', 'm'] as const) {
    const persons = openPersons();
    const free = freeActors();
    const isClear = persons.every((person) => sexOf(person)) && free.every((actor) => sexOfName(actor));
    const [person, ...others] = persons.filter((own) => sexOf(own) === sex);
    const [actor, ...more] = free.filter((own) => sexOfName(own) === sex);
    if (isClear && person && actor && others.length + more.length === 0) connect(person, actor);
  }
  const [last, ...others] = openPersons();
  const [actor, ...more] = freeActors();
  const isPair = last && actor && others.length + more.length === 0;
  // an actor for "Anna" who is a man: he has to say it
  if (isPair && !(sexOf(last) && sexOfName(actor) && sexOf(last) !== sexOfName(actor))) connect(last, actor);

  // "He sits in a car": without a name and without a word for him, the only man of his actors
  const pronouns = (['f', 'm'] as const).flatMap((sex) => {
    const [own, ...others] = freeActors().filter((actor) => sexOfName(actor) === sex);
    const isNamed = people.some((name) => sexOfName(name) !== (sex === 'f' ? 'm' : 'f'));
    if (!own || others.length > 0 || isNamed || !HE_OR_SHE[sex].test(plan.story)) return [];
    return [
      [plan.language === 'en' ? (sex === 'f' ? 'she' : 'he') : sex === 'f' ? 'она' : 'он', own] as const,
    ];
  });
  const withoutPhoto = people.filter((name) => !found.has(name));
  const free = freeActors().filter((own) => !pronouns.some(([, actor]) => actor === own));
  const [asks] = free;
  const open = openPersons().map((person) => people.find((name) => spelled(name) === person) ?? person);
  const asked = asks !== undefined && open.length > 0 ? { actor: asks, people: open } : null;
  const idle =
    people.length > 0 && !asked ? [...free, ...actors.filter((actor) => unused.includes(actor))] : [];
  const isSaid = (actor: string) => plan.cast.some((own) => own.actor === actor);
  const roles = actors.flatMap((actor): Casting['roles'] => {
    const [name] = [...found].find(([own, by]) => by === actor && spelled(own) !== spelled(actor)) ?? [];
    if (name) return [{ actor, name, isSaid: isSaid(actor) }];
    return unused.includes(actor) && people.length > 0 ? [{ actor, name: null, isSaid: true }] : [];
  });
  if (found.size + pronouns.length === 0) return { plan, known: [], withoutPhoto, asked, idle, roles };
  const rename = (name: string | null) => (name === null ? null : (found.get(name) ?? name));
  const inText = (text: string) =>
    [...found].reduce((out, [name, actor]) => {
      const noun = name.replace(/^the /u, '');
      const isNoun = !isUpperText(name);
      const rule = isNoun && plan.language === 'en' ? `(?:the|an?) ${noun}` : noun;
      return out.replace(whole(rule, 'giu'), () => actor);
    }, text);
  // His whole text keeps every word, so there it is only said who is who.
  const renamed = [...found, ...pronouns].filter(([name, actor]) => name !== actor);
  const whoIsWho = renamed.map(([name, actor]) => `${name} is ${actor} from the images`).join(', ');
  return {
    plan: {
      ...plan,
      story: whoIsWho ? `${plan.story}\nIn this story ${whoIsWho}.` : plan.story,
      shared: {
        ...plan.shared,
        people: plan.shared.people.map(({ name, look }) => ({ name: rename(name)!, look })),
      },
      shots: plan.shots.map((shot) => ({
        ...shot,
        action: shot.id === 'studio' ? shot.action : inText(shot.action),
        cameraWords: shot.cameraWords && inText(shot.cameraWords),
        person: rename(shot.person),
        line: shot.line && { ...shot.line, speaker: rename(shot.line.speaker) },
      })),
    },
    known: uniq([...found.values(), ...pronouns.map(([, actor]) => actor)]),
    withoutPhoto,
    asked,
    idle,
    roles,
  };
}

// ---- the text for the model ---------------------------------------------------------------------------------------------------------------------

const CAMERA: Record<CameraPlace, string> = {
  'car.outside': 'the camera is outside, low above the road, a few metres from the car',
  'car.front_passenger':
    'the camera is inside the car, on the front passenger seat, turned back to {who} on the back seat',
  'car.driver': 'the camera is inside the car, on the front passenger seat, turned to the driver',
  'car.seat': 'the camera is inside the car, close above the seat',
  'ride.outside': 'the camera is outside, far enough to show the whole {ride}',
  'ride.inside': 'the camera is inside the {ride}, in the aisle, turned to {who}',
  'building.outside': 'the camera is outside, across from the building, all of it in the frame',
  'house.outside': 'the camera is outside, at a distance, the whole house in the frame',
  'room.wide': 'the camera is inside, at the far wall, the whole room in the frame',
  'room.eye': 'the camera is inside, two steps from {who}, at eye level',
  'room.two': 'the camera is inside, at the side, both of them in the frame',
  'room.face': 'the camera is inside, in front of {who}, at eye level, an arm’s length away',
  'room.table': 'the camera is inside, close above the detail',
  'open.wide': 'the camera is outside, at a distance, the whole place in the frame',
  'open.eye': 'the camera is outside, a few steps from {who}, at eye level',
  'open.follow': 'the camera is outside, in front of {who}, and moves back at the same pace',
  'open.face': 'the camera is outside, in front of {who}, at eye level, an arm’s length away',
  'open.detail': 'the camera is outside, close to the detail',
};
const MOVE_TEXT: Record<CameraMove, string> = {
  push: 'slow push-in',
  pull: 'slow pull-back',
  pan: 'slow pan',
  tilt: 'slow tilt',
  follow: 'the camera follows',
  orbit: 'slow orbit',
  still: 'locked camera',
};
const SIZE_TEXT: Record<ShotSize, string> = {
  wide: 'Wide shot',
  medium: 'Medium shot',
  close: 'Close-up',
  detail: 'Extreme close-up',
};
/** Places where strangers belong in the picture. */
const BUSY =
  /(?<!\p{L})(?:crowd|people|guests|everyone|passengers|market|station|airport|party|wedding|(?:night)?club|restaurant|caf[eé]|bar|streets?|mall|stadium|concert|толп\p{L}*|люд\p{L}*|гост\p{L}*|все|пассажир\p{L}*|рын\p{L}*|вокзал\p{L}*|аэропорт\p{L}*|свадьб\p{L}*|клуб\p{L}*|ресторан\p{L}*|кафе|бар|баре|улиц\p{L}*|концерт\p{L}*)(?!\p{L})/iu;

const CONSTANT = 'Same people, same clothes, same light and same weather in every shot.';
const CHANGING = 'Same people in every shot; clothes, light and weather change only where a shot says so.';
const ended = (text: string): string => (/[.!?…]$/u.test(text) ? text : `${text}.`);
const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const languageOfLine = (words: string): string =>
  /\p{Script=Cyrillic}/u.test(words) ? 'Russian' : 'English';

const voiceKind = (speaker: string | null): string =>
  /(?<!\p{L})(?:female|woman|wife|mother|sister|daughter|женск|жен[аы](?!\p{L})|мам|мать|матери|сестр|дочь|дочер)/iu.test(
    speaker ?? '',
  )
    ? 'female '
    : /(?<!\p{L})(?:male|man|husband|father|brother|son|мужск|муж(?:а|чин\p{L}*)?(?!\p{L})|отец|отца|брат|сын)/iu.test(
          speaker ?? '',
        )
      ? 'male '
      : '';
function lineText(line: NonNullable<ClipShot['line']>): string {
  const words = `"${line.words.replace(/"/gu, '’')}"`;
  const manner = line.manner ? ` (${line.manner})` : '';
  const language = languageOfLine(line.words);
  if (line.offScreen)
    return `Off-screen ${voiceKind(line.speaker)}voice, in ${language}${manner}: ${words} Nobody in the frame speaks.`;
  const { speaker } = line;
  const isPronoun = speaker !== null && PRONOUN.test(plain(speaker));
  const lips = speaker && !isPronoun ? `${speaker}’s lips` : 'the lips of this person';
  return `${cap(speaker ?? 'the person in the frame')} speaks in ${language}${manner}: ${words} Only ${lips} move.`;
}
function cutText(before: ClipShot | undefined, shot: ClipShot, plan: ClipPlan): string {
  if (!before) return '';
  if (shot.join === 'movement') return 'Cut on action, the movement goes on. ';
  if (shot.join === 'look') return 'Hard cut, eyeline match. ';
  if (shot.join !== 'sound') return 'Hard cut. ';
  const from = sideOf(before.at);
  const to = sideOf(shot.at);
  const isParty = PARTY.test([...plan.shared.place, plan.story].join(' '));
  const change = from === to ? '' : to === 'inside' && !isParty ? ' and becomes muffled' : ' and opens up';
  return `Hard cut, the same sound goes on without a gap${change}. `;
}
const AT_THE_GLASS =
  /(?<!\p{L})(?:knock|tap|bang|pound|smash|hit|touch|shine|press|стуч|постуч|бь[её]т|удар|колот|свет|прижим|каса)\p{L}*[^.;]{0,30}(?<!\p{L})(?:(?<door>doors?|двер\p{L}*)|windows?|windshield|glass|окн\p{L}*|окош\p{L}*|стекл\p{L}*)(?!\p{L})/iu;
/** «Марк стучит в окно» while the camera sits in the car with Анна: he is behind the glass, not on the back seat. */
function behindTheGlass(shot: ClipShot, { shots }: ClipPlan): string | null {
  const isIn = ({ at }: ClipShot) => /^(?:car\.(?!outside)|ride\.inside|room\.)/u.test(at);
  const glass = AT_THE_GLASS.exec(shot.action);
  const before = shots.slice(0, shots.indexOf(shot)).filter(isIn);
  const name = plain(shot.person ?? '').replace(/^the /u, '');
  // named in an earlier shot inside, also as the second of two: he sits there himself
  const isSeen = name
    ? before.some(({ person, action }) => person === shot.person || plain(action).includes(name.slice(0, 5)))
    : /^(?:he|she|they|он|она|они)(?!\p{L})/iu.test(shot.action);
  if (!glass || !isIn(shot) || isSeen || !before.some(({ person }) => person !== null)) return null;
  const inside = shot.at.startsWith('room.')
    ? 'inside'
    : shot.at === 'ride.inside'
      ? 'inside, in the aisle'
      : 'inside the car';
  const at = glass.groups?.door ? 'door' : 'window';
  return `the camera is ${inside}, turned to the ${at}; ${shot.person ?? 'somebody'} is outside, behind it`;
}
function cameraText(shot: ClipShot, plan: ClipPlan): string {
  const { container, shared } = plan;
  const glass = behindTheGlass(shot, plan);
  if (glass) return glass;
  const ride = container && RIDES.includes(container) ? container : 'train';
  const text = CAMERA[shot.at].replace('{who}', shot.person ?? 'the person').replace('{ride}', ride);
  // A place nobody has named: neither "outside" nor "inside".
  return shared.placeKnown ? text : text.replace(/is (?:outside|inside), /u, 'is ');
}
/** Another year, another season: "same clothes, same weather in every shot" would be wrong. */
function hasChange({ shots, language }: ClipPlan): boolean {
  const times = shots.flatMap(({ action }) => {
    const head = tokensOf(/^[^:.]{3,80}(?=[:.] )/u.exec(action)?.[0] ?? '', [], language);
    if (has(head, 'jump', 'past')) return ['', 'later'];
    const own = head.filter((token) => is(token, 'time', 'weather', 'light'));
    return own.length > 0 ? [own.map(({ low }) => low).join(' ')] : [];
  });
  return uniq(times).length > 1;
}
/** "people" in a negative prompt means strangers when the film itself is about somebody. */
const othersOnly = (line: string): string =>
  line
    .replace(/^No (?:people|persons?|humans?)$/iu, 'No other people')
    .replace(/(?<=[:,] )люди(?=,|$)/giu, 'другие люди');
function closingLines(plan: ClipPlan, how: FilmHow): string {
  const { shared, shots, never, sure, changed } = plan;
  const hasPeople = shared.people.length > 0 || shots.some(({ person }) => person !== null);
  const lines = uniq([
    'No on-screen text, no subtitles',
    ...(hasPeople ? never.map(othersOnly) : never),
    ...(shared.music ? [] : ['No music']),
    ...(how === 'shots' && hasPeople && sure && !shared.crowd ? ['No other people'] : []),
    // the cards say "adult woman" for a girl; his own words stay as they are
    ...(how === 'story' && changed.some(({ why }) => why === 'age') ? ['All people are adults'] : []),
  ]);
  return ended(lines.join('. '));
}

/** The one text HappyWan gets. `known`: people whose picture is attached, so their look is not told a second time. */
export function composeClip(
  plan: ClipPlan,
  { how, known, sound }: { how: FilmHow; known: readonly string[]; sound: boolean },
): string {
  if (how === 'story') return composeStory(plan);
  const { shared, shots, keep } = plan;
  const isFilm = shots.length > 1;
  const sides = new Set(shots.map(({ at }) => sideOf(at)));
  const has2Sides = sides.size > 1;
  const list = (items: readonly string[]) =>
    ended(items.map((item) => lower(item.replace(/\.$/u, ''))).join(', '));
  const place = shared.place.map((item) =>
    has2Sides ? item.replace(/^(?:inside|внутри) (?=\S+ )/iu, '') : item,
  );
  const people = shared.people
    .filter(({ name }) => !known.includes(name))
    .map(({ name, look }) => `${cap(name)}: ${ended(look)}`);
  const out = [
    `${HEADER}, ${isFilm ? `${shots.length} shots with hard cuts` : 'one continuous shot, no cuts'}.`,
    '',
    'OVERALL SETUP',
  ];
  if (place.length > 0) out.push(`Place and time: ${list(place)}`);
  if (people.length > 0) out.push(`People: ${people.join(' ')}`);
  if (shared.light.length > 0) out.push(`Light: ${list(shared.light)}`);
  const pictures = shared.style.filter((item) => ABOUT_PICTURE.test(item));
  const style = shared.style.filter((item) => !pictures.includes(item));
  if (pictures.length > 0) out.push(pictures.map(ended).join(' '));
  if (style.length > 0) out.push(`Look: ${list(style)}`);
  if (keep.length > 0) out.push(`Always: ${ended(keep.join(', '))}`);
  if (isFilm) out.push(`${hasChange(plan) ? CHANGING : CONSTANT} Cuts only at the times given below.`);
  out.push(closingLines(plan, how), '');
  let from = 0;
  shots.forEach((shot, i) => {
    const before = shots[i - 1];
    const to = from + shot.seconds;
    const staysIn =
      before && sideOf(before.at) === 'outside' && shots.slice(i).every(({ at }) => sideOf(at) === 'inside');
    const sentences = [
      `${SIZE_TEXT[shot.size]}, ${cameraText(shot, plan)}${shot.move ? `, ${MOVE_TEXT[shot.move]}` : ''}.`,
      shot.cameraWords ? ended(shot.cameraWords) : '',
      shot.action ? ended(shot.action) : '',
      shot.id === 'studio' ? 'No people in this shot.' : '',
      staysIn ? `The camera stays inside${plan.container === 'car' ? ' the car' : ''} until the end.` : '',
      shot.line ? lineText(shot.line) : '',
      sound && shot.sounds.length > 0 ? `Sound: ${ended(shot.sounds.join(', '))}` : '',
    ];
    out.push(
      `Shot ${i + 1} (${clock(from)}–${clock(to)}): ${cutText(before, shot, plan)}${sentences.filter(Boolean).join(' ')}`,
    );
    from = to;
  });
  if (!shots.some(({ line, action }) => line || NAMED_WORDS.test(action)))
    out.push('', 'Nobody speaks, all lips stay closed.');
  return out.join('\n');
}
/** What the studio really changed in the text that is sent: his whole text keeps the words the cards replace. */
export function changesIn({ changed, story }: ClipPlan, how: FilmHow): ClipPlan['changed'] {
  if (how === 'shots') return changed;
  const own = plain(tidy(story));
  return changed.filter(({ from }) => !own.includes(plain(from)));
}
/** What stands on a card, as a sentence of the text. */
const sentenceOf = ({ action, line }: ClipShot, lang: Lang): string => {
  const words = line && (lang === 'en' ? `“${line.words}”` : `«${line.words}»`);
  return [action && ended(cap(action)), words && `${line!.speaker ? `${cap(line!.speaker)}: ` : ''}${words}`]
    .filter(Boolean)
    .join(' ');
};
/** Where the words of a card stand in the whole text. The studio may have exchanged a few of them. */
function placeInStory(story: string, src: string, from: number): { from: number; to: number } | null {
  const at = story.indexOf(src, from);
  if (at >= 0) return { from: at, to: at + src.length };
  const words = [...story.matchAll(/[\p{L}\p{N}]+/gu)].filter(({ index }) => index >= from);
  const low = words.map(({ 0: word }) => plain(word));
  const own = wordsOfText(src);
  let best = { score: 0, first: 0, last: 0 };
  low.forEach((_, first) => {
    let last = first - 1;
    let score = 0;
    for (const word of own) {
      const next = low.slice(last + 1, last + 6).indexOf(word);
      if (next < 0) continue;
      last += next + 1;
      score += 1;
    }
    const isBetter = score > best.score || (score === best.score && last - first < best.last - best.first);
    if (isBetter && own.includes(low[first]!)) best = { score, first, last };
  });
  if (best.score < Math.max(1, own.length * 0.6)) return null;
  const last = words[best.last]!;
  let to = last.index + last[0].length;
  let start = words[best.first]!.index;
  // the first or the last word itself was exchanged: up to the next mark
  if (plain(own.at(-1)!) !== plain(last[0])) to += /^[^.,;:!?…\n]*/u.exec(story.slice(to))![0].length;
  if (plain(own[0]!) !== plain(words[best.first]![0]))
    start -= /[^.,;:!?…\n]*$/u.exec(story.slice(0, start))![0].trimStart().length;
  return { from: start, to };
}
/**
 * His whole text as the cards are now: the sentence of a card he took out is not told, and a card with other words says what
 * stands on it. Everything else stays as he wrote it, also in a sentence out of which one of two shots was taken.
 */
function storyNow({ story, shots, removed, language }: ClipPlan): string {
  if (!removed.some(Boolean) && !shots.some(isRetold)) return story;
  /** One sentence of his, or a part of it. Without cards it was taken out. */
  type Piece = { from: number; to: number; raw: string; cards: ClipShot[]; isTouched: boolean };
  const pieces: Piece[] = [];
  const cards = shots.filter(({ id }) => id !== 'studio');
  const gone = removed.filter(Boolean);
  const numberOf = ({ id }: ClipShot) => Number(id.slice(1));
  const missing = Array.from({ length: cards.length + gone.length }, (_, k) => k + 1).filter(
    (number) => !cards.some((shot) => numberOf(shot) === number),
  );
  /** «Он бежит. Он падает. Он бежит.»: which of the equal sentences is the one of this card? */
  const rankOf = (shot: ClipShot): number => {
    const before = (number: number) => number < numberOf(shot);
    const same = cards.filter((own) => own.src === shot.src && before(numberOf(own))).length;
    const goneBefore = missing.filter(before).length;
    const goneSame = gone.filter((src) => src === shot.src).length;
    return same + (goneSame === gone.length ? goneBefore : 0);
  };
  /** False: the words of a changed card stand nowhere. */
  const add = (src: string, card: ClipShot | null, rank = 0): boolean => {
    const isTouched = card === null || isRetold(card);
    let first: { from: number; to: number } | null = null;
    const free: { from: number; to: number }[] = [];
    let ownPlace: { from: number; to: number } | null = null;
    for (let from = 0, k = 0; ; k += 1) {
      const place = placeInStory(story, src, from);
      if (!place) break;
      first ??= place;
      if (!pieces.some((own) => own.from < place.to && place.from < own.to)) {
        free.push(place);
        if (k === rank) ownPlace = place;
      }
      from = place.to;
    }
    const place = ownPlace ?? free[0];
    if (place) {
      const raw = story.slice(place.from, place.to);
      return pieces.push({ ...place, raw, cards: card ? [card] : [], isTouched }) > 0;
    }
    // two cards of one sentence
    const shared = first && pieces.find((own) => own.from < first.to && first.from < own.to);
    if (!shared) return !isTouched;
    if (card) shared.cards.push(card);
    shared.isTouched ||= isTouched;
    return true;
  };
  const isFound = [
    ...cards.map((shot) => add(shot.src, shot, rankOf(shot))),
    ...gone.map((src) => add(src, null)),
  ];
  // then the cards themselves are the text
  if (isFound.includes(false)) return cards.map((shot) => sentenceOf(shot, language)).join(' ');
  pieces.sort((a, b) => a.from - b.from);
  const told = (piece: Piece) => piece.cards.map((shot) => sentenceOf(shot, language)).join(' ');
  const textOf = (piece: Piece) => (piece.isTouched ? told(piece) : piece.raw);
  // «Марк сидит в кресле. Он встаёт.»: without the first sentence nobody knows who he is, so the next one says the name
  pieces.forEach((piece, k) => {
    const [card] = piece.cards;
    const name = [card?.person, card?.line?.speaker].find((own) => own && !PRONOUN.test(plain(own)));
    if (!name || piece.isTouched) return;
    const stem = plain(name)
      .split(' ')
      .at(-1)!
      .replace(/(?<=\p{L}{3})[аеийоуыьэюя]$/u, '');
    const isNamed = (own: Piece) =>
      plain(own.cards.length > 0 ? textOf(own) : own.raw)
        .split(/[^\p{L}\p{N}]+/u)
        .some((word) => word.startsWith(stem));
    if (isNamed(piece) || pieces.slice(0, k).filter(isNamed).at(-1)?.cards.length !== 0) return;
    piece.raw = piece.raw
      .replace(/^([—–-]\s*)?(?:он|она|he|she)(?!\p{L})/iu, (_, dash: string = '') => dash + cap(name))
      .replace(/(?<=[—–-]\s*\p{L}+\s)(?:он|она)(?!\p{L})/u, name)
      .replace(/(?<=[”"]\s)(?:he|she)(?!\p{L})/u, name);
  });
  const marks = marksIn(story);
  /** «Кадр 2 (4 с): », "2. ": the number of his shot goes with its sentence. */
  const withoutSign = (head: string, end: number): string => {
    const start = end - head.length;
    const mark = marks.find(
      (own) => own.to > start && own.to <= end && !/[\p{L}\p{N}]/u.test(story.slice(own.to, end)),
    );
    if (mark)
      return story.slice(start, Math.max(start, mark.from + (/[.;]/u.test(story[mark.from]!) ? 1 : 0)));
    return head.replace(/(?:[«“"„(]|(?<=^|\n)[^\S\n]*(?:[—–•*-]|\d{1,2}[.)])\s*)$/u, '');
  };
  const isEnd = (text: string) => /[.!?…\n]/u.test(text);
  const groups: Piece[][] = [];
  for (const piece of pieces) {
    const last = groups.at(-1)?.at(-1);
    if (last && !isEnd(story.slice(last.to - 2, piece.from))) groups.at(-1)!.push(piece);
    else groups.push([piece]);
  }
  /** «…, потом садится»: half a sentence that does not say what its card says, for example who does it. */
  const isHalf = ({ raw, cards: own }: Piece) => {
    const words = wordsOfText(raw);
    return own.some(({ action }) => wordsOfText(action).some((word) => !words.includes(word)));
  };
  const left = (group: readonly Piece[]): string => {
    const texts: string[] = [];
    let run: Piece[] = [];
    const flush = () => {
      const [first] = run;
      if (!first) return;
      const isWhole = first === group[0] || !isHalf(first);
      // as he wrote it, with the words between two shots
      const own = run
        .map(({ raw, from }, k) => (k > 0 ? story.slice(run[k - 1]!.to, from) : '') + raw)
        .join('');
      if (isWhole) texts.push(ended(cap(own)));
      else texts.push(...run.map((piece) => (isHalf(piece) ? told(piece) : ended(cap(piece.raw)))));
      run = [];
    };
    for (const piece of group) {
      if (!piece.isTouched) run.push(piece);
      else {
        flush();
        texts.push(told(piece));
      }
    }
    flush();
    return texts.filter(Boolean).join(' ');
  };
  let out = '';
  let at = 0;
  const isOther = (piece: Piece) => piece.isTouched || piece.raw !== story.slice(piece.from, piece.to);
  for (const group of groups.filter((own) => own.some(isOther))) {
    const { from } = group[0]!;
    const { to } = group.at(-1)!;
    const text = left(group);
    const end = to + /^[»”"’)]*[.!?…,;]*[»”"’)]*/u.exec(story.slice(to))![0].length;
    // «— Уходи.», "3. He falls": the sign before the sentence goes with it
    const head = story.slice(at, from);
    out += text ? head : withoutSign(head, from);
    out += text;
    // a line that is empty now goes as well
    const isLineGone = !text && /(?:^|\n)\s*$/u.test(out) && story[end] === '\n';
    at = isLineGone ? end + 1 : end;
  }
  return (out + story.slice(at))
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}
/** «Девушка (рыжая, в плаще) бежит» became «Девушка падает»: the card never showed her look, so it must not go away. */
function lostLooks({ shared, story, shots }: ClipPlan, now: string): string[] {
  if (now === story) return [];
  const inBrackets = plain([...story.matchAll(/\(([^()]*)\)/gu)].map(([, words]) => words).join('; '));
  const sent = plain(now);
  return shared.people.flatMap(({ name, look }) => {
    const isLost = look
      .split(/,\s*/u)
      .some((own) => inBrackets.includes(plain(own)) && !sent.includes(plain(own)));
    const isThere = shots.some(({ person, line }) =>
      [person, line?.speaker].some((own) => own && plain(own) === plain(name)),
    );
    return isLost && isThere ? [`${cap(name)}: ${ended(look)}`] : [];
  });
}

/** In doubt: his whole text, the model chooses the cuts. Only the outside view of the studio stands before it. */
function composeStory(plan: ClipPlan): string {
  const opening = openingIn(plan);
  const start = opening?.seconds ?? 0;
  const out = [`${HEADER}, several shots with hard cuts.`, ''];
  if (opening)
    out.push(
      `Shot 1 (0:00–${clock(start)}): ${SIZE_TEXT[opening.size]}, ${cameraText(opening, plan)}. ${ended(opening.action)} No people in this shot.`,
    );
  const now = storyNow(plan);
  const looks = lostLooks(plan, now);
  out.push(
    `From ${clock(start)} until ${clock(start + plan.wholeSeconds)} film this story in its own order, every event in a shot of its own, 2 to 5 seconds each, with hard cuts:`,
    now,
    '',
  );
  if (looks.length > 0) out.push(`People: ${looks.join(' ')}`);
  if (plan.keep.length > 0) out.push(`Always: ${ended(plan.keep.join(', '))}`);
  out.push(closingLines(plan, 'story'));
  return out.join('\n');
}

/** His own words for one take. The model has no field for a negative prompt, so its tail becomes short lines. */
export function singleText(text: string, { noCuts }: { noCuts: boolean }): string {
  if (text.length > ONE_PROMPT.maxTextChars) return text;
  const all = readable(text);
  const negative = negativeIn(all);
  const { keep, never } = negativeOf(negative?.items ?? []);
  const own = negative ? tidyLines(all.slice(0, negative.from) + ' ' + all.slice(negative.to)) : all;
  const wantsOne = noCuts && !ONE_TAKE.test(own);
  const lines = [
    ...(keep.length > 0 ? [ended(cap(keep.join(', ')))] : []),
    ...never.map(ended),
    ...(wantsOne ? ['One continuous shot, no cuts.'] : []),
  ];
  if (!own.trim()) return own;
  return lines.length > 0 ? `${own.trimEnd()}\n${lines.join(' ')}` : own;
}
const tidyLines = (text: string): string =>
  text
    .replace(/[^\S\n]+/gu, ' ')
    .replace(/ ?\n ?/gu, '\n')
    .trim();

// ---- a plan from the disk, or from a text model ------------------------------------------------------------------------------------------------------

const PLACES = Object.keys(CAMERA);
const SIZES = Object.keys(SIZE_TEXT);
const JOINS = ['start', 'cut', 'sound', 'movement', 'look'];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown, max: number = ONE_PROMPT.maxTextChars): value is string =>
  typeof value === 'string' && value.length <= max;
const isFlag = (value: unknown): boolean => value === undefined || typeof value === 'boolean';
const areTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => isText(item));

/** What is wrong with a plan. An empty list means that it can be used for this text. */
export function checkPlan(value: unknown, text: string): string[] {
  const faults: string[] = [];
  const need = (isTrue: boolean, fault: string) => {
    if (!isTrue) faults.push(fault);
    return isTrue;
  };
  if (!need(isRecord(value), 'plan') || !isRecord(value)) return faults;
  need(value.v === ONE_PROMPT.version, 'version');
  need(value.madeBy === 'rules' || value.madeBy === 'model', 'madeBy');
  need(value.language === 'en' || value.language === 'ru', 'language');
  need(typeof value.sure === 'boolean' && typeof value.offerOutside === 'boolean', 'flags');
  need(
    value.container === null ||
      (typeof value.container === 'string' && Object.hasOwn(EN_CONTAINER, value.container)),
    'container',
  );
  // a replacement can be longer than the word it stands for
  need(isText(value.story, 2 * ONE_PROMPT.maxTextChars), 'story');
  need([value.notes, value.keep, value.never, value.lost, value.removed].every(areTexts), 'lists');
  need(
    Array.isArray(value.cast) &&
      value.cast.every(
        (item) => isRecord(item) && isText(item.actor) && (item.name === null || isText(item.name)),
      ),
    'cast',
  );
  need(
    Number.isInteger(value.wholeSeconds) &&
      Number(value.wholeSeconds) >= ONE_PROMPT.filmSec.min &&
      Number(value.wholeSeconds) <= ONE_PROMPT.filmSec.max,
    'wholeSeconds',
  );
  need(isFlag(value.ownLength), 'ownLength');
  need(
    Array.isArray(value.changed) &&
      value.changed.every(
        (item) => isRecord(item) && isText(item.from) && isText(item.to) && isText(item.why),
      ),
    'changed',
  );
  const { shared } = value;
  need(
    isRecord(shared) &&
      [shared.style, shared.place, shared.light].every(areTexts) &&
      [shared.placeKnown, shared.crowd, shared.music].every((flag) => typeof flag === 'boolean') &&
      Array.isArray(shared.people) &&
      shared.people.every((person) => isRecord(person) && isText(person.name) && isText(person.look)),
    'shared',
  );
  const { shots } = value;
  if (
    // more shots than fit stop the take; a draft keeps them, so that what he removed stays removed
    !need(Array.isArray(shots) && shots.length > 0, 'shots') ||
    !Array.isArray(shots)
  )
    return faults;
  const words = wordsOfText(prepare(text).text);
  let from = 0;
  const ids = new Set<unknown>();
  shots.forEach((shot: unknown, i) => {
    const name = `shot ${i + 1}`;
    if (!need(isRecord(shot), name) || !isRecord(shot)) return;
    need(isText(shot.id, 20) && !ids.has(shot.id), `${name}: id`);
    ids.add(shot.id);
    const { min, max } = ONE_PROMPT.shotSec;
    need(
      Number.isInteger(shot.seconds) && Number(shot.seconds) >= min && Number(shot.seconds) <= max,
      `${name}: seconds`,
    );
    need(
      SIZES.includes(String(shot.size)) &&
        PLACES.includes(String(shot.at)) &&
        JOINS.includes(String(shot.join)),
      `${name}: camera`,
    );
    need(
      shot.move === null || (typeof shot.move === 'string' && Object.hasOwn(MOVE_TEXT, shot.move)),
      `${name}: move`,
    );
    need(
      [shot.cameraWords, shot.person].every((own) => own === null || isText(own)),
      `${name}: words`,
    );
    need(areTexts(shot.sounds) && typeof shot.edited === 'boolean', `${name}: sounds`);
    need(isFlag(shot.retold), `${name}: retold`);
    const { line } = shot;
    const hasLine =
      isRecord(line) &&
      isText(line.words, ONE_PROMPT.maxLineChars) &&
      line.words !== '' &&
      typeof line.offScreen === 'boolean' &&
      [line.speaker, line.manner].every((own) => own === null || isText(own));
    need(line === null || hasLine, `${name}: line`);
    need(
      isText(shot.action, ONE_PROMPT.maxActionChars) && (shot.action !== '' || hasLine),
      `${name}: action`,
    );
    if (!need(isText(shot.src), `${name}: src`) || typeof shot.src !== 'string') return;
    if (shot.id === 'studio') return void need(shot.src === '' && i === 0, `${name}: src`);
    // his own words, in the order of his text
    const start = placeOfWords(words, wordsOfText(shot.src), from);
    need(shot.src !== '' && start >= 0, `${name}: not in the text`);
    // «Но сначала покажи пустую улицу»: the first card may come from a later sentence
    const next: unknown = shots[i + 1];
    const isAhead =
      from === 0 &&
      isRecord(next) &&
      isText(next.src) &&
      placeOfWords(words, wordsOfText(next.src), start) < 0;
    if (!isAhead) from = Math.max(from, start);
  });
  return faults;
}
const wordsOfText = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Where these words begin, one after another, though others may stand between them; -1 when they are not there. */
function placeOfWords(words: readonly string[], own: readonly string[], from: number): number {
  const start = words.indexOf(own[0] ?? '', from);
  if (start < 0) return -1;
  let at = start;
  for (const word of own.slice(1)) {
    at = words.indexOf(word, at + 1);
    if (at < 0) return -1;
  }
  return start;
}
