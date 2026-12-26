import type { EconomyText } from './text';

/** The name of a switch, as its page and the log of actions show it. */
export function flagLabel(e: EconomyText, key: string, description = key): string {
  const own = `flag_${key.replaceAll('.', '_')}`;
  return e.has(own) ? e(own) : description;
}
