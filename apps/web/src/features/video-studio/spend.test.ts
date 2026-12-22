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

  it('gives up after the second loss and says that the takes may have started', async () => {
    const { starts, answer } = run([() => Promise.reject(lost()), () => Promise.reject(lost())]);
    await expect(answer).rejects.toBeInstanceOf(AnswerLost);
    expect(starts).toHaveLength(2);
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
