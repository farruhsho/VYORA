/**
 * The two-step spend rule (spec 1.5), even at $0: the first call has no `estimateToken` and only prices the action; the
 * second call sends that token with a NEW idempotency key. A $0 estimate goes on to step 2 by itself; above $0 the caller
 * asks the person first (the CostEstimate dialog). All money logic stays on the server: the client only forwards the token.
 */
import type { AiEstimate, AiJobSummary } from '@platform/contracts';
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';

export type RunAnswer =
  | { outcome: 'ESTIMATE'; estimate: AiEstimate }
  | { outcome: 'STARTED' | 'PENDING_APPROVAL'; jobs: AiJobSummary[] };

export interface SpendCall {
  estimateToken?: string;
  idempotencyKey: string;
}

export type SpendResult =
  | {
      kind: 'started';
      outcome: 'STARTED' | 'PENDING_APPROVAL';
      jobs: AiJobSummary[];
      estimate: AiEstimate | null;
    }
  | { kind: 'blocked'; estimate: AiEstimate }
  | { kind: 'declined'; estimate: AiEstimate };

/** The key of step 2, kept per token: trying the same token again reuses it, a new estimate gets a new key. */
export interface PendingStart {
  token: string;
  key: string;
}

/** $0 and nothing to approve: the client may start without asking (never for a paid action). */
export const isFreeEstimate = (estimate: AiEstimate): boolean =>
  estimate.totalMicrosUsd === 0 && !estimate.approval.required;

/** Nobody can say whether step 2 went through, twice. The takes may have started, so the screen says to look first. */
export class AnswerLost extends Error {
  override readonly name = 'AnswerLost';
}
/**
 * Statuses that do not say whether step 2 went through: no connection (0), a fault in the middle of the work (500), and what
 * our own web server or a proxy says when the API breaks off, also after the API has already committed the takes. Every
 * refusal of the API itself has a 4xx status.
 */
const UNCLEAR: ReadonlySet<number> = new Set([0, 500, 502, 503, 504]);
const noAnswer = (error: unknown): boolean =>
  // INVALID_RESPONSE is a success whose text was cut on the way.
  error instanceof ApiError && (UNCLEAR.has(error.status) || error.code === 'INVALID_RESPONSE');

/**
 * Step 2 with the same token and the same key once more when no clear answer came: the server recognizes the key and
 * answers with the takes it already started (BR-1227). A new estimate would be a second paid action.
 */
async function start(call: () => Promise<RunAnswer>): Promise<RunAnswer> {
  try {
    return await call();
  } catch (error) {
    if (!noAnswer(error)) throw error;
  }
  try {
    return await call();
  } catch (error) {
    // «This key was used» for another text of the shot: the first call had arrived, and the shot was changed after it.
    const hasStarted = error instanceof ApiError && error.is('IDEMPOTENCY_CONFLICT');
    throw noAnswer(error) || hasStarted ? new AnswerLost() : error;
  }
}

export async function runTwoStep(
  call: (input: SpendCall) => Promise<RunAnswer>,
  options: {
    pending: { current: PendingStart | null };
    /** Shown only above $0. Resolves true when the person accepts the price. */
    confirm: (estimate: AiEstimate) => Promise<boolean>;
  },
): Promise<SpendResult> {
  const first = await call({ idempotencyKey: newIdempotencyKey() });
  if (first.outcome !== 'ESTIMATE')
    return { kind: 'started', outcome: first.outcome, jobs: first.jobs, estimate: null };
  const { estimate } = first;
  if (estimate.blockers.length > 0 || !estimate.estimateToken) return { kind: 'blocked', estimate };
  if (!isFreeEstimate(estimate) && !(await options.confirm(estimate))) return { kind: 'declined', estimate };

  const token = estimate.estimateToken;
  if (options.pending.current?.token !== token) options.pending.current = { token, key: newIdempotencyKey() };
  const { key } = options.pending.current;
  const second = await start(() => call({ estimateToken: token, idempotencyKey: key }));
  options.pending.current = null;
  if (second.outcome === 'ESTIMATE') return { kind: 'blocked', estimate: second.estimate };
  return { kind: 'started', outcome: second.outcome, jobs: second.jobs, estimate };
}
