/**
 * The two-step spend rule (spec 1.5), even at $0: the first call has no `estimateToken` and only prices the action; the
 * second call sends that token with a NEW idempotency key. A $0 estimate goes on to step 2 by itself; above $0 the caller
 * asks the person first (the CostEstimate dialog). All money logic stays on the server: the client only forwards the token.
 */
import type { AiEstimate, AiJobSummary } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';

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
  const second = await call({ estimateToken: token, idempotencyKey: options.pending.current.key });
  options.pending.current = null;
  if (second.outcome === 'ESTIMATE') return { kind: 'blocked', estimate: second.estimate };
  return { kind: 'started', outcome: second.outcome, jobs: second.jobs, estimate };
}
