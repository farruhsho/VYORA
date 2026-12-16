type Listener = (reason: unknown) => void;

const listeners = new Set<Listener>();

/** Tells the app that the server ended the session (expired, signed out elsewhere, or token reuse). */
export function announceSessionEnd(reason: unknown): void {
  for (const listener of listeners) listener(reason);
}

export function onSessionEnd(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
