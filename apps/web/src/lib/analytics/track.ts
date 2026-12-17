import type { ClientEventName, EventProperties } from '@platform/contracts';

/**
 * Product events of the viewer (SCREENS 2). All of them are optional: nothing leaves the browser before the person, or
 * the rule of the region, allows it (see `sender.ts`). `track` only notes the event, so a screen never waits for it and
 * never breaks because of it.
 */
export interface NotedEvent<N extends ClientEventName = ClientEventName> {
  name: N;
  properties: EventProperties<N>;
  at: Date;
}

const FLUSH_AFTER_MS = 4000;
/** More than this is a loop, not a person. */
const MAX_WAITING = 200;

let waiting: NotedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** Closed until the session exists: the API needs to know who sends. */
let open = false;

export function track<N extends ClientEventName>(name: N, properties: EventProperties<N>): void {
  if (typeof window === 'undefined' || waiting.length >= MAX_WAITING) return;
  waiting.push({ name, properties, at: new Date() } as unknown as NotedEvent);
  schedule();
}

export function openAnalytics(): void {
  open = true;
  if (waiting.length > 0) schedule();
}

function schedule() {
  if (open) timer ??= setTimeout(() => void flushEvents(), FLUSH_AFTER_MS);
}

/** `leaving`: the page goes away, so the request has to outlive it. */
export async function flushEvents(leaving = false): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (!open || waiting.length === 0) return;
  const events = waiting;
  waiting = [];
  // Loaded on first use: the event schemas are not needed to show a page.
  const { sendEvents } = await import('./sender');
  await sendEvents(events, leaving);
}

/** For tests. */
export function resetAnalytics(): void {
  clearTimeout(timer);
  timer = undefined;
  waiting = [];
  open = false;
}
