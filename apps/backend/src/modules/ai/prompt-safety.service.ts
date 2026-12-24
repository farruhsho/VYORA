import type { AiJobInput } from '@platform/contracts';
import { minorIn } from '@platform/contracts/dist/minors';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { REAL_PERSON_BLOCKLIST, type BlocklistEntry } from './safety-blocklist';

/** `word`: what was found, as he wrote it, so that he can change it. */
export type SafetyVerdict = { ok: true } | { ok: false; rule: string; word: string };

const minors = (word: string): SafetyVerdict => ({ ok: false, rule: 'MINORS', word });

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
 * stopped by the built-in rule of the contracts (BR-1332), which cannot be changed from the admin screens. Output safety
 * stays PENDING: there is no classifier in this build.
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
    if (minor !== null) return minors(minor);
    return this.check(prompt, negativePrompt, text);
  }

  async check(...texts: (string | null | undefined)[]): Promise<SafetyVerdict> {
    const written = texts.filter((text): text is string => !!text?.trim());
    if (written.length === 0) return { ok: true };
    // One by one: an adult in the negative prompt does not make a boy in the prompt older.
    for (const text of written) {
      const minor = minorIn(text);
      if (minor !== null) return minors(minor);
    }
    const all = written.join('\n');
    const normalized = ` ${normalizeForSafety(all)} `;
    const found = (rule: string, names: readonly string[]): SafetyVerdict | null => {
      // «Илон Маск» says more than «Маск».
      const [name] = names
        .filter((one) => normalized.includes(` ${one} `))
        .sort((a, b) => b.length - a.length);
      return name === undefined ? null : { ok: false, rule, word: asWritten(all, name) };
    };
    for (const entry of this.builtIn) {
      const verdict = found(entry.list, entry.names);
      if (verdict) return verdict;
    }
    const terms = await this.prisma.aiSafetyTerm.findMany({
      select: { list: true, normalizedTerm: true, aliases: true },
    });
    for (const term of terms) {
      const names = [term.normalizedTerm, ...term.aliases.map(normalizeForSafety)].filter(
        (name) => name !== '',
      );
      const verdict = found(term.list, names);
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

function normalizeBlocklist(entries: readonly BlocklistEntry[]): { list: string; names: string[] }[] {
  return entries.map((entry) => ({
    list: 'REAL_PERSON',
    names: [entry.name, ...entry.aliases].map(normalizeForSafety).filter((name) => name !== ''),
  }));
}
