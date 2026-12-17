import { clientEvent } from '@platform/contracts/dist/events';
import { analyticsRoutes } from '@platform/contracts/dist/routes/analytics.routes';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { apiFor } from '@/lib/api/client';
import { newId } from '@/lib/utils/id';
import type { NotedEvent } from './track';

const api = apiFor({ analytics: analyticsRoutes, users: usersRoutes });
const MAX_BATCH = 100;
const ASK_AGAIN_MS = 5 * 60_000;

const appSessionId = newId();
let consent: { allowed: boolean; at: number } | undefined;

/**
 * The same rule as on the server: a decision of the person counts, and without one the region decides. When the state
 * cannot be read, nothing is sent.
 */
async function mayRecord(): Promise<boolean> {
  if (consent && Date.now() - consent.at < ASK_AGAIN_MS) return consent.allowed;
  try {
    const state = await api.users.getConsents();
    const decision = state.consents.find(({ purpose }) => purpose === 'ANALYTICS');
    consent = { allowed: decision ? decision.granted : !state.cmpRequired, at: Date.now() };
    return consent.allowed;
  } catch {
    return false;
  }
}

/** Call it after the person changed the decision: the next event asks again. */
export function forgetConsent(): void {
  consent = undefined;
}

export async function sendEvents(events: readonly NotedEvent[], leaving: boolean): Promise<void> {
  if (!(await mayRecord())) return;
  for (let start = 0; start < events.length; start += MAX_BATCH) {
    const batch = events
      .slice(start, start + MAX_BATCH)
      .map(({ name, properties, at }) => clientEvent(newId(), name, properties, at));
    // Lost statistics are no reason to disturb anybody, and repeating them would only add load to a busy API.
    await api.analytics
      .ingestEvents(
        { body: { appSessionId, locale: document.documentElement.lang, events: batch } },
        { init: { keepalive: leaving } },
      )
      .catch(() => {});
  }
}
