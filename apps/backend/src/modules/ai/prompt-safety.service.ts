import type { AiJobInput } from '@platform/contracts';
import { bareBodyIn, likenessIn, nakedIn } from '@platform/contracts/dist/casting-faces-rules';
import { minorIn } from '@platform/contracts/dist/minors';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { REAL_PERSON_BLOCKLIST, type BlocklistEntry } from './safety-blocklist';

/** `word`: what was found, as he wrote it, so that he can change it. */
export type SafetyVerdict = { ok: true } | { ok: false; rule: string; word: string };

const refused = (rule: string, word: string): SafetyVerdict => ({ ok: false, rule, word });

/** The words of a job or of the prompt of a shot. */
export interface PromptInput extends Pick<AiJobInput, 'prompt' | 'text' | 'settings'> {
  negativePrompt?: string | null | undefined;
}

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
 * (safety-blocklist.ts) merged with `ai_safety_terms`, protected works from `ai_safety_terms` (BR-1330, BR-1331). Minors are
 * stopped by the built-in rule of the contracts (BR-1332), which cannot be changed from the admin screens; nobody is drawn or
 * filmed without clothes by another one (`casting-faces-rules.ts`). Output safety stays PENDING: there is no classifier in this
 * build.
 */
@Injectable()
export class PromptSafetyService {
  /** The shipped blocklist, normalized once at startup. */
  private readonly builtIn = normalizeBlocklist(REAL_PERSON_BLOCKLIST);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Everything a person wrote for one take. His whole text counts too when another one is made from it and sent
   * (`settings.onePrompt`): a child may have been left out on the way. Only that rule is asked there, because a likeness in his
   * text has been replaced by then.
   */
  async checkInput({ prompt, negativePrompt, text, settings }: PromptInput): Promise<SafetyVerdict> {
    const minor = minorIn(settings?.onePrompt?.text ?? '');
    if (minor !== null) return refused('MINORS', minor);
    const verdict = await this.check(prompt, negativePrompt, text);
    if (!verdict.ok) return verdict;
    // Not the negative prompt: «naked» belongs there.
    const naked = nakedIn(prompt ?? '');
    if (naked !== null) return refused('NUDITY', naked);
    // Both together only for the picture of an actor: `text` is the look as he wrote it, and more is asked of a look than of a
    // film shot. The line of a voice comes alone.
    if (!prompt?.trim() || !text?.trim()) return verdict;
    const bare = bareBodyIn(text);
    if (bare !== null) return refused('NUDITY', bare);
    const likeness = likenessIn(text);
    return likeness === null ? verdict : refused('LIKENESS', likeness);
  }

  async check(...texts: (string | null | undefined)[]): Promise<SafetyVerdict> {
    const written = texts.filter((text): text is string => !!text?.trim());
    if (written.length === 0) return { ok: true };
    // One by one: an adult in the negative prompt does not make a boy in the prompt older.
    for (const text of written) {
      const minor = minorIn(text);
      if (minor !== null) return refused('MINORS', minor);
    }
    const all = written.join('\n');
    const normalized = ` ${normalizeForSafety(all)} `;
    const found = (rule: string, names: readonly RegExp[]): SafetyVerdict | null => {
      // «Илон Маск» says more than «Маск».
      const [name] = names
        .flatMap((one) => one.exec(normalized)?.[1] ?? [])
        .sort((a, b) => b.length - a.length);
      return name === undefined ? null : refused(rule, asWritten(all, name));
    };
    for (const names of this.builtIn) {
      const verdict = found('REAL_PERSON', names);
      if (verdict) return verdict;
    }
    const terms = await this.prisma.aiSafetyTerm.findMany({
      select: { list: true, normalizedTerm: true, aliases: true },
    });
    for (const term of terms) {
      const names = [term.normalizedTerm, ...term.aliases].map(normalizeForSafety);
      const verdict = found(term.list, patternsOf(names, term.list === 'REAL_PERSON'));
      if (verdict) return verdict;
    }
    return { ok: true };
  }
}

/** The found name with his own capital letters and punctuation. */
function asWritten(text: string, name: string): string {
  const words = [...text.matchAll(/\S+/g)];
  const count = name.split(' ').length;
  for (let size = 1; size <= count; size += 1) {
    for (let at = 0; at + size <= words.length; at += 1) {
      const last = words[at + size - 1]!;
      const own = text.slice(words[at]!.index, last.index + last[0].length);
      if (normalizeForSafety(own) === name) return own.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    }
  }
  return name;
}

const normalizeBlocklist = (entries: readonly BlocklistEntry[]): RegExp[][] =>
  entries.map(({ name, aliases }) => patternsOf([name, ...aliases].map(normalizeForSafety), true));

/** Finds normalized names as whole words in a normalized text with a space at both ends. */
function patternsOf(names: readonly string[], isPerson: boolean): RegExp[] {
  return names
    .filter((name) => name !== '')
    .map((name) => {
      const words = name.split(' ');
      // «похожа на Анджелину Джоли». A surname alone stays as it is listed: «маска» and «путина» are ordinary words.
      const isInflected = isPerson && words.length > 1;
      return new RegExp(` (${words.map((word) => (isInflected ? inAnyCase(word) : word)).join(' ')}) `, 'u');
    });
}

/** The endings of a Russian name in the six cases. The normalized form has «и» for «й». */
function inAnyCase(word: string): string {
  if (!/^\p{Script=Cyrillic}{3,}$/u.test(word)) return word;
  if (word === 'павел') return 'пав(?:ел|ла|лу|лом|ле)';
  if (/[иы]и$/u.test(word)) return `${word.slice(0, -2)}(?:[иы]и|ого|ому|[иы]м|ом|ия|ию|ием)`;
  if (/[ая]$/u.test(word)) return `${word.slice(0, -1)}(?:[аяыиеую]|[ое]и|[ое]ю)`;
  if (/[аеоуя]и$/u.test(word)) return `${word.slice(0, -1)}(?:и|я|ю|ем|е)`;
  if (word.endsWith('ь')) return `${word.slice(0, -1)}(?:ь|и|я|ю|е|ем|ью)`;
  return /[аеиоуыэюя]$/u.test(word) ? word : `${word}(?:а|у|е|[оеы]м)?`;
}
