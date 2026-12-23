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

/** Keys of `sessionStorage` that hold words a person typed and has not sent yet. The id of the person follows. */
export const TAB_DRAFTS = 'video-studio.draft.';

/** At the sign-out: the next person at this computer finds nothing of them, not even in the storage of the tab. */
export function forgetTabDrafts(): void {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(TAB_DRAFTS)) sessionStorage.removeItem(key);
    }
  } catch {
    // Blocked storage: then nothing was kept.
  }
}
