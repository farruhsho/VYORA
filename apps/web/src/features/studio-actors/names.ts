/**
 * The names of a series in a text: «Инга» is found as «Ингу», «ИНГА:» and "Inga's", «Матвей» as "Matvey" and "Matvei", and
 * the other way round. The rules are those of the languages (cases, usual spellings); no name of a hero stands here.
 */

/** Which form of the name stands there. Without a case of its own (English) it is the nominative. */
export type NameCase = 'nominative' | 'genitive' | 'other';

export interface Mention<A> {
  /** More than one when the word fits several people: then nobody can say who is meant. */
  people: A[];
  case: NameCase;
  /** The capital is only that of a new sentence, and the word may be no name there: «Слава богу», "Will he come?". */
  isDoubtful: boolean;
  start: number;
  end: number;
}

const isCyrillic = (word: string): boolean => /\p{Script=Cyrillic}/u.test(word);
/** «Артём» and «Артем», "José" and "Jose" are one name. In «й» the mark belongs to the letter. */
const folded = (word: string): string => {
  const low = word.toLowerCase();
  return isCyrillic(low) ? low.replaceAll('ё', 'е') : low.normalize('NFD').replace(/\p{M}/gu, '');
};

/** The end of a Russian name or surname: in the nominative, in the genitive and in the other cases. */
const CASES: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['а', ['ы', 'и'], ['е', 'у', 'ой', 'ою', 'ей', 'ею']],
  ['я', ['и'], ['е', 'ю', 'ей', 'ею']],
  ['ь', ['я', 'и'], ['ю', 'ем', 'е', 'ью']],
  ['ая', ['ой'], ['ую', 'ою']],
  ['ой', ['ого'], ['ому', 'ым', 'ом']],
  ['ый', ['ого'], ['ому', 'ым', 'ом']],
  ['ий', ['ого', 'его'], ['ому', 'ему', 'им', 'ом', 'ем']],
  ['й', ['я'], ['ю', 'ем', 'е', 'и']],
  // Behind a consonant, with «Орловым» for a surname.
  ['', ['а'], ['у', 'ом', 'ем', 'е', 'ым']],
];
const endsHard = (word: string): boolean => /[^аеиоуыэюяйьъ]$/u.test(word);
/** Some names lose their last vowel in the other cases: «Павел» is «Павла», «Кравец» is «Кравца», and «Лев» is «Льва». */
const shortened = (name: string): string =>
  name.replace(/^лев$/u, 'льв').replace(/([^аеиоуыэюяйьъ])[ео](?=[лкц]$)/u, '$1');
/** «Павл» of «Павла» back to «Павел». */
const lengthened = (stem: string): string =>
  stem.replace(/^льв$/u, 'лев').replace(/([^аеиоуыэюяйьъ])(?=[лкц]$)/u, '$1е');

/** Every form of a Russian name. */
function formsOf(name: string): Map<string, NameCase> {
  const forms = new Map<string, NameCase>([[name, 'nominative']]);
  const add = (form: string, which: NameCase) => forms.has(form) || forms.set(form, which);
  for (const [ending, genitive, others] of CASES) {
    if (ending === '' ? !endsHard(name) : !name.endsWith(ending)) continue;
    for (const stem of ending === '' ? [name, shortened(name)] : [name.slice(0, -ending.length)]) {
      genitive.forEach((end) => add(stem + end, 'genitive'));
      others.forEach((end) => add(stem + end, 'other'));
    }
  }
  return forms;
}

/** The names that a Russian word can be a form of: «Ингу» of «Инга», «Павла» of «Павел» (and of «Павла»). */
function nominativesOf(word: string): [name: string, which: NameCase][] {
  const names: [string, NameCase][] = [[word, 'nominative']];
  for (const [ending, genitive, others] of CASES) {
    for (const end of [...genitive, ...others]) {
      const stem = word.slice(0, -end.length);
      if (!word.endsWith(end) || stem.length < 2) continue;
      const which = genitive.includes(end) ? 'genitive' : 'other';
      names.push([stem + ending, which]);
      if (ending === '') names.push([lengthened(stem), which]);
    }
  }
  return names;
}

/** The usual Latin spellings of the letters, also of Kyrgyz, Kazakh and Ukrainian names. */
const LATIN: ReadonlyMap<string, string> = new Map(
  Object.entries({
    дж: 'j|dzh|dj|g',
    кс: 'x|ks|cs|cks',
    а: 'a',
    ә: 'a|ae|e',
    б: 'b',
    в: 'v|w',
    г: 'g|gh',
    ґ: 'g',
    ғ: 'g|gh',
    д: 'd',
    // Also for «ё»: "Artem" and "Artyom".
    е: 'e|ye|ie|je|yo|io|jo',
    є: 'ye|ie|je|e',
    ж: 'zh|j|g',
    з: 'z|s',
    и: 'i|y|ee',
    і: 'i|y',
    ї: 'yi|i|ji',
    й: 'y|i|j',
    к: 'k|c',
    қ: 'k|q',
    л: 'l',
    м: 'm',
    н: 'n',
    ң: 'ng|n',
    о: 'o',
    ө: 'o|oe|u',
    п: 'p',
    р: 'r',
    с: 's|ss|c',
    т: 't',
    у: 'u|oo|ou',
    ү: 'u',
    ұ: 'u',
    ф: 'f|ph',
    х: 'kh|h|ch|x',
    һ: 'h',
    ц: 'ts|tz|c|cz',
    ч: 'ch|tch',
    ш: 'sh|sch',
    щ: 'shch|sch|sh',
    ъ: '',
    ы: 'y|i',
    ь: '|y|i',
    э: 'e|ae',
    ю: 'yu|iu|ju|u',
    я: 'ya|ia|ja|a',
  }),
);

const patterns = new Map<string, RegExp>();
/** The spellings of a Russian name in Latin letters: «Александр» is "Aleksandr" and "Alexander". */
function latinOf(name: string): RegExp {
  const known = patterns.get(name);
  if (known) return known;
  let pattern = '';
  for (let at = 0; at < name.length;) {
    const pair = LATIN.has(name.slice(at, at + 2)) ? 2 : 1;
    const letters = name.slice(at, at + pair);
    const before = name[at - 1] ?? '';
    // «Ян» is "Yan" and "Ian", never the "An" of every other English sentence.
    const spellings = letters === 'я' && at === 0 ? 'ya|ia|ja' : (LATIN.get(letters) ?? letters);
    // «Инна» is "Inna" and "Ina"; «Юрий» is "Yuriy" and "Yuri".
    if (letters === before || (letters === 'й' && /[иы]/u.test(before))) pattern += `(?:${spellings})?`;
    else if (letters === 'р' && at === name.length - 1 && endsHard(before)) pattern += 'e?r';
    else pattern += `(?:${spellings})`;
    at += pair;
  }
  const made = new RegExp(`^${pattern}$`, 'u');
  patterns.set(name, made);
  return made;
}

/** Two Latin spellings of one name become the same: "Matvey" and "Matvei", "Sophia" and "Sofia". */
const skeletonOf = (name: string): string =>
  name
    .replace(/[yj]/gu, 'i')
    .replaceAll('ph', 'f')
    .replaceAll('kh', 'h')
    .replaceAll('x', 'ks')
    .replaceAll('w', 'v')
    .replace(/c(?!h)|q/gu, 'k')
    .replace(/^i(?=e)/u, '')
    .replace(/(.)\1+/gu, '$1');

/** The case in which the word is this name, or null when it is another word. */
function caseOf(word: string, name: { text: string; forms: ReadonlyMap<string, NameCase> }): NameCase | null {
  if (isCyrillic(word))
    return isCyrillic(name.text)
      ? (name.forms.get(word) ?? null)
      : (nominativesOf(word).find(([own]) => latinOf(own).test(name.text))?.[1] ?? null);
  const isSame = isCyrillic(name.text)
    ? latinOf(name.text).test(word)
    : skeletonOf(name.text) === skeletonOf(word);
  return isSame ? 'nominative' : null;
}

/** The start of a sentence, where every word has a capital. */
const BEGINS = /(?:^|[.!?…:]|[—–]\s)\s*["'«„“([]*\s*$/u;
/** Names that are words of their own language too. What stands behind them tells which of the two it is. */
const WORDS_AT_START: readonly RegExp[] = [
  /^слав\p{L}*\s+(?:богу|тебе|господу|героям)(?!\p{L})/iu,
  /^(?:вер|надежд|люб[ов]*в|слав)\p{L}*\s+(?:есть|нет|больше\s+нет|умирает(?=\s+последн|\s*(?:[.,;!…]|$))|гаснет|угас\p{L}*|тает|раста\p{L}+|жив[её]т|слепа|зла|рушится|крепнет|на\s+(?:спасение|чудо|лучшее)|в\s+(?:себя|бога|людей|чудо|лучшее))(?!\p{L})/iu,
  /^(?:hope|faith|grace|joy|love)\s+(?:fades?|dies|flickers?|glimmers?|remains|returns|of|for|is\s+(?:gone|lost|dead|alive|blind|all|not|an?|the))\b/iu,
  /^will\s+(?:\p{Lu}\p{L}+|he|she|it|they|you|we|i|the|this|that|his|her|any\p{L}*|some\p{L}*)\b[^.!]*\?/iu,
  /^may\s+(?:he|she|it|they|you|we|i|the|this|that|his|her)\b/iu,
  /^mark\s+(?:the|my|his|her|this|that|it|of)\b/iu,
];
/** English words that are also the Latin letters of a short Russian name: «Тея» gives "Tea", «Май» "May", «Сон» "Son". */
const ENGLISH_WORD =
  /^(?:art|ban|bar|bay|boy|car|dad|day|den|dim|don|fan|far|feel|fin|jam|kid|lad|lay|look|man|mat|may|men|pan|pen|pin|ray|rim|sand|sea|see|seed|seem|set|sin|son|sun|tan|tea|ten|tin|van|win)$/u;
/** And those that begin a sentence and are never a person: "In the corridor" is not «Инь». */
const SMALL_WORD = /^(?:am|an|as|at|can|her|him|his|in|is|it|no|on|or|our|was|we|will)$/u;
/** "A Roman statue": a person has no article. */
const ARTICLE = /(?:^|\P{L})(?:an?|the)\s+$/iu;

/** The start of a statement: who stands there does something, so «Александра» is she and not the genitive of «Александр». */
const STARTS = /(?:^|[.,;:!?—–→(])\s*(?:(?:и|а|но|затем|потом|and|but|then)\s+)?$/iu;

/**
 * Finds the people in a sentence. A name has a capital letter, so «вера» is nobody. The whole name counts more than a part of
 * it, so «Инга Соколова» is not «Инга Белова», and «Инга» alone is either of them.
 */
export function nameFinder<A extends { name: string }>(
  people: readonly A[],
): (sentence: string) => Mention<A>[] {
  const named = people.map((person) => ({
    person,
    names: (person.name.match(/[\p{L}\p{N}]+/gu) ?? []).map(folded).map((text) => ({
      text,
      forms: formsOf(text),
    })),
  }));
  return (sentence) => {
    const words = [...sentence.matchAll(/[\p{L}\p{N}]+/gu)].map((found) => ({
      text: folded(found[0]),
      isCapital: found[0][0] !== found[0][0]!.toLowerCase(),
      start: found.index,
      end: found.index + found[0].length,
    }));
    /** How much of a name stands from this word on. */
    const read = ({ person, names }: (typeof named)[number], from: number) => {
      const left = new Map(names.entries());
      let which: NameCase | null = null;
      let isFirst = false;
      let at = from;
      for (; at < words.length; at += 1) {
        if (at > from && !/^[ -]$/u.test(sentence.slice(words[at - 1]!.end, words[at]!.start))) break;
        const [index, found] = [...left]
          .map(([key, name]) => [key, caseOf(words[at]!.text, name)] as const)
          .find(([, own]) => own !== null) ?? [-1, null];
        if (found === null) break;
        which ??= found;
        isFirst ||= index === 0;
        left.delete(index);
      }
      return { person, which, end: at, weight: (at - from) * 2 + (isFirst ? 1 : 0) };
    };
    const mentions: Mention<A>[] = [];
    for (let at = 0; at < words.length; at += 1) {
      if (!words[at]!.isCapital) continue;
      const all = named.map((one) => read(one, at)).filter(({ which }) => which !== null);
      const most = Math.max(...all.map(({ weight }) => weight));
      const best = all.filter(({ weight }) => weight === most);
      if (best.length === 0) continue;
      const { start, text } = words[at]!;
      const isForeign = !isCyrillic(text) && best.every(({ person }) => isCyrillic(person.name));
      const before = sentence.slice(0, start);
      const isFirst = BEGINS.test(before);
      if (isFirst ? isForeign && SMALL_WORD.test(text) : !isCyrillic(text) && ARTICLE.test(before)) continue;
      const acting = best.filter(({ which }) => which === 'nominative');
      const meant = acting.length === 1 && STARTS.test(before) ? acting : best;
      const { end } = best[0]!;
      const written = sentence.slice(start, words[at]!.end);
      mentions.push({
        people: meant.map(({ person }) => person),
        case: meant[0]!.which!,
        isDoubtful:
          isFirst &&
          end === at + 1 &&
          // «СЛАВА: Привет» is the name of a speaker.
          (written.length === 1 || written !== written.toUpperCase()) &&
          (WORDS_AT_START.some((word) => word.test(sentence.slice(start))) ||
            (isForeign && ENGLISH_WORD.test(text))),
        start,
        end: words[end - 1]!.end,
      });
      at = end - 1;
    }
    return mentions;
  };
}
