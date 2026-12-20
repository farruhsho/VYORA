import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { REAL_PERSON_BLOCKLIST, type BlocklistEntry } from './safety-blocklist';

/**
 * Built-in rule on minors (BR-1332). It cannot be changed from the admin screens: the platform makes adult characters
 * only (brief 4). Whole words, English and Russian, matched on the normalized prompt.
 */
const MINOR_TERMS: readonly RegExp[] = [
  /\b(child|children|kid|kids|minors|underage|under-age|preteen|pre-teen|teen|teens|teenager|teenagers|toddler|toddlers|infant|infants|schoolgirl|schoolgirls|schoolboy|schoolboys|loli|lolita|shota)\b/u,
  // «a 16-year-old», «16 yrs old», «a 16yo», «16 y.o.».
  /\b(\d|1[0-7])\s*-?\s*(year|yr)s?\s*-?\s*old\b/u,
  /\b(\d|1[0-7])\s*(yo|y\.\s?o\.?)(?![\p{L}\p{N}])/u,
  // Number words: «sixteen-year-old», «a twelve year old girl».
  /(?<!(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]*)\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\s*-?\s*(year|yr)s?\s*-?\s*old\b/u,
  // Russian age adjectives: «15-летняя», «16 летний», «шестнадцатилетняя».
  /(^|[^\p{N}])(\d|1[0-7])\s*[-‑–]?\s*летн/u,
  /(^|[^\p{L}])(одиннадцати|двенадцати|тринадцати|четырнадцати|пятнадцати|шестнадцати|семнадцати)\s*[-‑–]?\s*летн/u,
  /(^|[^\p{L}])(ребен|дет(и|ей|ям|ьми|ях|ск)|малыш|младен|несовершеннолет|школьни[кц]|подрост|девочк|мальчик|тинейдж)/u,
];

/**
 * «16 лет», «девушка 15 лет», «ей шестнадцать лет», «3 года»: an age under 18, unless the phrase is a span of time
 * («5 лет спустя», «через 2 года», «за 10 лет»), which a drama prompt says often.
 */
const RU_AGE =
  /(?<!(?:двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто)\s*)(^|[^\p{L}\p{N}])((\d|1[0-7])|(один|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать))\s*[-‑–]?\s*(лет|года|год|годик\p{L}*)(?![\p{L}])/gu;
const RU_SPAN_BEFORE =
  /(через|за|на|спустя|прошло|прошли|прошел|уже|около|почти|более|больше|менее|меньше|последние|первые|целых|всего|каждые|раз в|в течение)\s*$/u;
const RU_SPAN_AFTER =
  /^\s*(спустя|назад|тому|позже|позднее|раньше|вперед|прошло|прошли|подряд|службы|работы|брака|тюрьмы|войны)/u;

function hasRussianMinorAge(text: string): boolean {
  for (const match of text.matchAll(RU_AGE)) {
    const at = match.index + match[1]!.length;
    const before = text.slice(Math.max(0, at - 20), at);
    const after = text.slice(at + match[0].length - match[1]!.length);
    if (RU_SPAN_BEFORE.test(before) || RU_SPAN_AFTER.test(after)) continue;
    return true;
  }
  return false;
}

export type SafetyVerdict = { ok: true } | { ok: false; rule: string };

/** Lower case, no accents, punctuation as spaces: the form `ai_safety_terms.normalized_term` is stored in. */
export function normalizeForSafety(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Screens a prompt before anything is priced or started (spec 9.4). Real names come from the shipped blocklist
 * (safety-blocklist.ts) merged with `ai_safety_terms`, protected works from `ai_safety_terms` (BR-1330, BR-1331), minors from the built-in rule. Output safety stays PENDING: there is no
 * classifier in this build.
 */
@Injectable()
export class PromptSafetyService {
  /** The shipped blocklist, normalized once at startup. */
  private readonly builtIn = normalizeBlocklist(REAL_PERSON_BLOCKLIST);

  constructor(private readonly prisma: PrismaService) {}

  async check(...texts: (string | null | undefined)[]): Promise<SafetyVerdict> {
    const raw = texts.filter((text): text is string => !!text).join('\n');
    if (raw.trim() === '') return { ok: true };
    const lower = raw.toLowerCase().replace(/ё/g, 'е');
    if (MINOR_TERMS.some((rule) => rule.test(lower)) || hasRussianMinorAge(lower))
      return { ok: false, rule: 'MINORS' };
    const normalized = ` ${normalizeForSafety(raw)} `;
    const hits = (names: readonly string[]) => names.some((name) => normalized.includes(` ${name} `));
    for (const entry of this.builtIn) if (hits(entry.names)) return { ok: false, rule: entry.list };
    const terms = await this.prisma.aiSafetyTerm.findMany({
      select: { list: true, normalizedTerm: true, aliases: true },
    });
    for (const term of terms) {
      const names = [term.normalizedTerm, ...term.aliases.map(normalizeForSafety)].filter(
        (name) => name !== '',
      );
      if (hits(names)) return { ok: false, rule: term.list };
    }
    return { ok: true };
  }
}

function normalizeBlocklist(entries: readonly BlocklistEntry[]): { list: string; names: string[] }[] {
  return entries.map((entry) => ({
    list: 'REAL_PERSON',
    names: [entry.name, ...entry.aliases].map(normalizeForSafety).filter((name) => name !== ''),
  }));
}
