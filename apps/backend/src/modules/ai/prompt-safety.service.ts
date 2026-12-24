import type { AiJobInput } from '@platform/contracts';
import { mentionsMinor } from '@platform/contracts/dist/minors';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { REAL_PERSON_BLOCKLIST, type BlocklistEntry } from './safety-blocklist';

export type SafetyVerdict = { ok: true } | { ok: false; rule: string };

const MINORS: SafetyVerdict = { ok: false, rule: 'MINORS' };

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
    if (mentionsMinor(settings?.onePrompt?.text ?? '')) return MINORS;
    return this.check(prompt, negativePrompt, text);
  }

  async check(...texts: (string | null | undefined)[]): Promise<SafetyVerdict> {
    const written = texts.filter((text): text is string => !!text?.trim());
    if (written.length === 0) return { ok: true };
    // One by one: an adult in the negative prompt does not make a boy in the prompt older.
    if (written.some(mentionsMinor)) return MINORS;
    const normalized = ` ${normalizeForSafety(written.join('\n'))} `;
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
