/**
 * The limits of a divided prompt. A file of its own, because the schema of the stored plan needs them and travels with
 * index.ts, while one-prompt.ts (343 KB minified) is loaded by the clip form only when it is needed.
 */
export const ONE_PROMPT = {
  version: 1,
  maxTextChars: 4_000,
  maxShots: 22,
  shotSec: { min: 2, max: 10 },
  filmSec: { min: 2, max: 45 },
  maxActionChars: 400,
  maxLineChars: 300,
} as const;
