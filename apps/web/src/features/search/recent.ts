const KEY = 'app-recent-searches';
const MOST = 8;

/** What this person searched for. It stays on the device and is never sent as a list (SRCH-003). */
let cache: readonly string[] | undefined;
const listeners = new Set<() => void>();

export function readRecent(): readonly string[] {
  if (cache) return cache;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    cache = Array.isArray(saved) ? saved.filter((item) => typeof item === 'string').slice(0, MOST) : [];
  } catch {
    cache = [];
  }
  return cache;
}

export function subscribeRecent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function write(list: readonly string[]): void {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // A full or forbidden storage: the list then lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export const addRecent = (text: string): void =>
  write([text, ...readRecent().filter((other) => !same(other, text))].slice(0, MOST));
export const removeRecent = (text: string): void => write(readRecent().filter((other) => other !== text));
export const clearRecent = (): void => write([]);
