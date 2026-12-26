/**
 * How a search text and a title are compared (SRCH-001). Pure functions, so that the SQL search, the typing-error
 * fallback and the tests fold text the same way: capital and small letters are equal, and so are «ё» and «е».
 */

/** Letters and digits make words; everything else (spaces, colons, dashes, quotes) only separates them. */
const SEPARATORS = /[^\p{L}\p{N}]+/u;

/** NFKC, small letters, «ё» as «е». Keeps the length of the text the same as `lowered` does. */
export const fold = (text: string): string => lowered(text).replaceAll('ё', 'е');

/** NFKC and small letters only: what a correction shows to the person, «ё» kept. */
const lowered = (text: string): string => text.normalize('NFKC').toLocaleLowerCase().trim();

/** The folded words of a text, in order. */
export const wordsOf = (text: string): string[] => fold(text).split(SEPARATORS).filter(Boolean);

/** The folded words joined by single spaces: the form in which the SQL search compares a text with a title. */
export const searchPhrase = (text: string): string => wordsOf(text).join(' ');

/** True when a word of the title starts with the text, or the whole title does. */
export function startsAWord(title: string, text: string): boolean {
  const wanted = fold(text);
  if (wanted === '') return false;
  const name = fold(title);
  return name.startsWith(wanted) || name.split(SEPARATORS).some((word) => word.startsWith(wanted));
}

// ---- typing errors -----------------------------------------------------------------------------

/**
 * People drop or add the soft and the hard sign («пепль», «пепел»), so the fuzzy comparison ignores them. Every
 * other letter counts.
 */
const fuzzyKey = (word: string): string => word.replace(/[ьъ]/g, '');

/** One mistake in a word of four letters or more. Shorter words must be right: «кот» is one letter from too much. */
const allowedErrors = (key: string): number => (key.length >= 4 ? 1 : 0);

/** A word that only begins a longer title word costs a little more than the whole word. */
const PREFIX_COST = 0.5;

/** At most this many different words of a search text are compared: a title has few, and a longer text is no typo. */
const MAX_FUZZY_WORDS = 6;
/** A longer word is nobody's typing error of a title word, and comparing it only costs time. */
const MAX_FUZZY_WORD = 30;

/** Keyboard rows, Russian and Latin. A key touches its neighbours in the row and two keys of each next row. */
const KEYBOARDS = [
  ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'],
  ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
];
/**
 * Letters that sound alike and are mixed up when spelling, not only when typing: unstressed vowels and voiced and
 * voiceless consonants («ранк» for «ранг»).
 */
const SOUND_ALIKE = ['ао', 'еи', 'иы', 'еэ', 'бп', 'вф', 'гк', 'дт', 'жш', 'зс'];

const NEAR = (() => {
  const near = new Map<string, Set<string>>();
  const link = (a: string | undefined, b: string | undefined) => {
    if (a === undefined || b === undefined) return;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = near.get(x) ?? new Set<string>();
      set.add(y);
      near.set(x, set);
    }
  };
  for (const rows of KEYBOARDS) {
    rows.forEach((row, r) => {
      const keys = [...row];
      const below = [...(rows[r + 1] ?? '')];
      keys.forEach((key, i) => {
        link(key, keys[i + 1]);
        // A key of the next row sits between two keys of this row.
        link(key, below[i - 1]);
        link(key, below[i]);
      });
    });
  }
  for (const [a, b] of SOUND_ALIKE) link(a, b);
  return near;
})();

/** True when one letter is easily typed or spelled for the other: the same letter, a neighbouring key or a similar sound. */
const close = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && (a === b || (NEAR.get(a)?.has(b) ?? false));

/**
 * 0 when the words are equal, 1 when the search word has one plausible typing error, otherwise null. A plausible error
 * is a letter swapped with its neighbour, a missing letter, an extra letter next to the same or a neighbouring key,
 * or a wrong letter that is a neighbouring key or sounds alike. Any other single difference usually makes another
 * real word («печаль» and «печать», «голод» and «голос»), so it is not taken for a typing error.
 */
export function typingErrors(wanted: string, word: string): 0 | 1 | null {
  if (wanted === word) return 0;
  const a = [...wanted];
  const b = [...word];
  if (a.length === b.length) {
    let i = 0;
    while (a[i] === b[i]) i++;
    if (a.slice(i + 1).join('') === b.slice(i + 1).join('')) return close(a[i], b[i]) ? 1 : null;
    const swapped =
      a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2).join('') === b.slice(i + 2).join('');
    return swapped ? 1 : null;
  }
  if (a.length === b.length - 1) {
    // A letter is missing from the search word.
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i).join('') === b.slice(i + 1).join('') ? 1 : null;
  }
  if (a.length === b.length + 1) {
    // The search word has an extra letter. With a doubled letter several places explain it; any of them will do.
    for (let i = 0; i < a.length; i++) {
      if (i > 0 && a[i - 1] !== b[i - 1]) break;
      if (a.slice(i + 1).join('') !== b.slice(i).join('')) continue;
      if (close(a[i], a[i - 1]) || close(a[i], a[i + 1])) return 1;
    }
  }
  return null;
}

interface TitleWord {
  /** As the title writes it, in small letters. */
  shown: string;
  key: string;
}

/** The cost of a search word against a title word, or null when they are too far apart. */
function wordCost(wanted: string, word: TitleWord): number | null {
  const allowed = allowedErrors(wanted);
  const whole = typingErrors(wanted, word.key);
  let best = whole !== null && whole <= allowed ? whole : null;
  if (best === 0 || wanted.length < 2) return best;
  const size = [...wanted].length;
  const letters = [...word.key];
  for (let length = size - allowed; length <= size + allowed; length++) {
    if (length < 1 || length >= letters.length) continue;
    const distance = typingErrors(wanted, letters.slice(0, length).join(''));
    if (distance !== null && distance <= allowed && (best === null || distance + PREFIX_COST < best))
      best = distance + PREFIX_COST;
  }
  return best;
}

export interface FuzzyTitle {
  seriesId: string;
  title: string;
}

export interface FuzzyHit {
  seriesId: string;
  /** Sum of the mistakes in every word; lower is closer. */
  cost: number;
  /** The search text as the title spells it, for "Did you mean". */
  correction: string;
}

/** Above this many titles the fallback reads only the first ones: it is a last resort, not a second index. */
export const MAX_FUZZY_TITLES = 5000;

interface PreparedTitle {
  seriesId: string;
  title: string;
  words: TitleWord[];
}

/** The words of each title, split once per list: the list comes from a cache and is the same object until it expires. */
const prepared = new WeakMap<readonly FuzzyTitle[], PreparedTitle[]>();

function prepare(titles: readonly FuzzyTitle[]): PreparedTitle[] {
  const known = prepared.get(titles);
  if (known) return known;
  const result = titles.slice(0, MAX_FUZZY_TITLES).map(({ seriesId, title }) => ({
    seriesId,
    title,
    words: lowered(title)
      .split(SEPARATORS)
      .filter(Boolean)
      .map((word) => ({ shown: word, key: fuzzyKey(word.replaceAll('ё', 'е')) })),
  }));
  prepared.set(titles, result);
  return result;
}

/**
 * Titles in which every word of the text appears with at most one typing error (SRCH-002), closest first, one hit per
 * series (its closest title in any language). A text that is too far from every title finds nothing, and so does a
 * text of more than `MAX_FUZZY_WORDS` different words or with a word longer than any title word could be.
 */
export function fuzzyMatches(text: string, titles: readonly FuzzyTitle[]): FuzzyHit[] {
  const wanted = [...new Set(wordsOf(text).map(fuzzyKey).filter(Boolean))];
  if (wanted.length === 0 || wanted.length > MAX_FUZZY_WORDS) return [];
  if (wanted.some((word) => word.length > MAX_FUZZY_WORD)) return [];
  const best = new Map<string, FuzzyHit & { title: string }>();
  // Titles share most of their words: each pair of words is compared once.
  const costs = wanted.map(() => new Map<string, number | null>());
  for (const { seriesId, title, words } of prepare(titles)) {
    let cost = 0;
    const correction: string[] = [];
    for (const [index, one] of wanted.entries()) {
      const known = costs[index]!;
      let closest: { cost: number; word: TitleWord } | null = null;
      for (const word of words) {
        let found = known.get(word.key);
        if (found === undefined) {
          found = wordCost(one, word);
          known.set(word.key, found);
        }
        if (found !== null && (closest === null || found < closest.cost)) closest = { cost: found, word };
        if (closest?.cost === 0) break;
      }
      if (closest === null) {
        cost = Number.POSITIVE_INFINITY;
        break;
      }
      cost += closest.cost;
      correction.push(closest.word.shown);
    }
    if (!Number.isFinite(cost)) continue;
    const before = best.get(seriesId);
    if (!before || cost < before.cost)
      best.set(seriesId, { seriesId, cost, correction: correction.join(' '), title });
  }
  return [...best.values()]
    .sort((a, b) => a.cost - b.cost || a.title.localeCompare(b.title) || a.seriesId.localeCompare(b.seriesId))
    .map(({ seriesId, cost, correction }) => ({ seriesId, cost, correction }));
}
