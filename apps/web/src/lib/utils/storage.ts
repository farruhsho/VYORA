/**
 * `localStorage` that never throws: with blocked cookies every access raises a SecurityError, and a full store raises
 * one on writing. What is kept here is a convenience, so the page works without it.
 */
export function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or no space left.
  }
}

/** Keys of the storage that hold words a person typed and has not sent yet. The id of the person follows. */
export const DRAFTS = 'video-studio.draft.';

/** At the sign-out: the next person at this computer finds nothing of them. */
export function forgetDrafts(): void {
  try {
    // The tab has a copy of its own.
    for (const store of [localStorage, sessionStorage]) {
      for (const key of Object.keys(store)) if (key.startsWith(DRAFTS)) store.removeItem(key);
    }
  } catch {
    // Blocked storage: then nothing was kept.
  }
}
