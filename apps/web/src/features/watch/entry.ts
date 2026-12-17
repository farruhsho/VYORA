let left = false;

/** Called when a watch screen closes: whoever opens the next one came from inside of the site. */
export function leaveWatch(): void {
  left = true;
}

/**
 * True when the browser loaded this very address: a search result or a shared link. The page then shows its text around
 * the player (V31). From inside of the site the player fills the phone at once. The server counts as a direct visit, so
 * the first render in the browser is the same.
 */
export function isDirectVisit(): boolean {
  if (typeof window === 'undefined') return true;
  if (left) return false;
  const [entry] = performance.getEntriesByType('navigation');
  return !entry || new URL(entry.name, location.href).pathname === location.pathname;
}
