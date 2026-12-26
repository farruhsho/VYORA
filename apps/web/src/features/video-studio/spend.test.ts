import { ApiError } from '@platform/contracts/dist/client';
import { describe, expect, it, vi } from 'vitest';
import { AnswerLost, runTwoStep, type PendingStart, type RunAnswer, type SpendCall } from './spend';
import { job, paidEstimate } from './testing';

const lost = () => new ApiError({ code: 'NETWORK_ERROR', status: 0, message: 'x', routeId: 'ai.createJobs' });
const started: RunAnswer = { outcome: 'STARTED', jobs: [job()] };
const priced: RunAnswer = { outcome: 'ESTIMATE', estimate: paidEstimate() };

function run(second: ((input: SpendCall) => Promise<RunAnswer>)[]) {
  const starts: SpendCall[] = [];
  const pending: { current: PendingStart | null } = { current: null };
  const call = async (input: SpendCall) => {
    if (!input.estimateToken) return priced;
    starts.push(input);
    return second[starts.length - 1]!(input);
  };
  return { starts, answer: runTwoStep(call, { pending, confirm: async () => true }) };
}

describe('runTwoStep', () => {
  it('asks once more with the same key when our own answer is lost, so nothing is bought twice', async () => {
    const { starts, answer } = run([() => Promise.reject(lost()), async () => started]);
    await expect(answer).resolves.toMatchObject({ kind: 'started' });
    expect(starts).toHaveLength(2);
    expect(starts[1]).toEqual(starts[0]);
  });

  it.each([
    ['our web server lost the API', 'SERVICE_UNAVAILABLE', 503],
    ['a proxy lost it', 'INTERNAL_ERROR', 502],
    ['a proxy waited too long', 'INTERNAL_ERROR', 504],
    ['the API failed in the middle', 'INTERNAL_ERROR', 500],
    ['the answer was cut on the way', 'INVALID_RESPONSE', 200],
  ])('treats it as no answer when %s', async (_what, code, status) => {
    const unclear = () => new ApiError({ code, status, message: 'x', routeId: 'ai.createJobs' });
    const { starts, answer } = run([() => Promise.reject(unclear()), async () => started]);
    await expect(answer).resolves.toMatchObject({ kind: 'started' });
    expect(starts).toHaveLength(2);
    expect(starts[1]).toEqual(starts[0]);
    // Twice: the person looks at the takes first, instead of reading «try again in a few minutes».
    const twice = run([() => Promise.reject(unclear()), () => Promise.reject(unclear())]);
    await expect(twice.answer).rejects.toBeInstanceOf(AnswerLost);
  });

  it('gives up after the second loss and says that the takes may have started', async () => {
    const { starts, answer } = run([() => Promise.reject(lost()), () => Promise.reject(lost())]);
    await expect(answer).rejects.toBeInstanceOf(AnswerLost);
    expect(starts).toHaveLength(2);
  });

  it('knows that the first call had arrived when its key is taken by then', async () => {
    const taken = new ApiError({
      code: 'IDEMPOTENCY_CONFLICT',
      status: 409,
      message: 'x',
      routeId: 'ai.createJobs',
    });
    const { answer } = run([() => Promise.reject(lost()), () => Promise.reject(taken)]);
    await expect(answer).rejects.toBeInstanceOf(AnswerLost);
  });

  it('never repeats an answer that did arrive', async () => {
    const refused = new ApiError({ code: 'GONE', status: 410, message: 'x', routeId: 'ai.createJobs' });
    const { starts, answer } = run([() => Promise.reject(refused)]);
    await expect(answer).rejects.toBe(refused);
    expect(starts).toHaveLength(1);
  });

  it('starts nothing when the person declines', async () => {
    const call = vi.fn(async () => priced);
    const result = await runTwoStep(call, { pending: { current: null }, confirm: async () => false });
    expect(result.kind).toBe('declined');
    expect(call).toHaveBeenCalledTimes(1);
  });
});
