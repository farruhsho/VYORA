/** Crockford's base 32: no letters that people confuse. */
const BASE32 = '0123456789abcdefghjkmnpqrstvwxyz';
const SHORT_ID_LENGTH = 6;
const SHORT_ID = /(?:^|-)([0-9a-hjkmnp-tv-z]{6})$/;
/** The public slug may have 160 characters. */
const TITLE_LENGTH = 120;

// prettier-ignore
const CYRILLIC: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'iu', я: 'ia', ө: 'o', ү: 'u', ң: 'ng', қ: 'q', ғ: 'gh', ә: 'a', ұ: 'u', і: 'i',
  һ: 'h', ў: 'o',
};

/** Latin handle of a title for links inside the panel and for files. Empty when nothing of it can be written in Latin. */
export const latinSlug = (title: string): string =>
  Array.from(title.toLowerCase(), (char) => CYRILLIC[char] ?? char)
    .join('')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 100)
    .replace(/^-+|-+$/g, '');

/** The 30 random bits at the end of a UUIDv7. Its beginning is a time, which series made together share. */
export const shortIdNumber = (id: string): number => parseInt(id.slice(-8), 16) & 0x3fffffff;

/** Six characters that name a series in its public address (NAVIGATION 5.1). */
export function shortId(id: string): string {
  let value = shortIdNumber(id);
  let text = '';
  for (let i = 0; i < SHORT_ID_LENGTH; i++) {
    text = BASE32[value & 31]! + text;
    value >>>= 5;
  }
  return text;
}

/** The number behind the short id at the end of a public slug, or null. */
export function shortIdNumberOf(slug: string): number | null {
  const text = SHORT_ID.exec(slug)?.[1];
  return text ? Array.from(text).reduce((value, char) => value * 32 + BASE32.indexOf(char), 0) : null;
}

/** Public slug of a title in its own letters: `рассвет-над-городом-4k2m9x`. */
export function publicSlug(title: string, id: string): string {
  const words = title
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-');
  const cut = Array.from(words)
    .slice(0, TITLE_LENGTH)
    .join('')
    .replace(/^-+|-+$/g, '');
  return cut ? `${cut}-${shortId(id)}` : shortId(id);
}
