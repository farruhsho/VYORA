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
