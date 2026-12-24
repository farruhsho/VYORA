import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { useGpuStatus } from './hooks';
import { STUDIO_PERMISSIONS, modelOptions, page, provider, renderStudio } from './testing';

const TEST = 'POST /api/v1/admin/ai/providers/p-local/test';
const ADMIN = [...STUDIO_PERMISSIONS, 'ai.registry.read' as const, 'ai.registry.edit' as const];

function Form() {
  const gpu = useGpuStatus();
  return (
    <>
      <output data-testid="gpu">{gpu.checking ? 'checking' : gpu.state}</output>
      <button onClick={gpu.recheck}>again</button>
    </>
  );
}

const up = () =>
  json({ checkedAt: '2026-12-24T10:00:00.000Z', latencyMs: 5, errorClass: null, ok: true, message: null });

function server() {
  const state = {
    keys: 0,
    answer: up as () => Response | Promise<Response>,
  };
  const calls = stubApi(({ route }) => {
    if (route.startsWith('GET /api/v1/admin/ai/providers?'))
      return json(page([provider({ activeKeyCount: state.keys })]));
    if (route === TEST) return state.answer();
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([]));
    return json(page([]));
  });
  return Object.assign(state, { tests: () => calls.filter(({ route }) => route === TEST).length });
}
const down = () =>
  json({
    checkedAt: '2026-12-24T10:00:00.000Z',
    latencyMs: null,
    errorClass: 'TRANSIENT',
    ok: false,
    message: 'ComfyUI not running',
  });

/** A page that is loaded anew: nothing is left in its memory. */
const open = () => renderStudio(<Form />, { permissions: ADMIN });
const says = (state: string) => waitFor(() => expect(screen.getByTestId('gpu')).toHaveTextContent(state));
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => vi.useRealTimers());

describe('the connection test', () => {
  it('is made once for many forms, and again after five minutes', async () => {
    const api = server();
    for (let n = 0; n < 12; n += 1) {
      const { unmount } = open();
      await says('ready');
      unmount();
    }
    expect(api.tests()).toBe(1);
    later(6);
    open();
    await waitFor(() => expect(api.tests()).toBe(2));
  });

  it('is not lost when the form is closed before the answer', async () => {
    const api = server();
    let answer = () => {};
    api.answer = () =>
      new Promise((resolve) => {
        answer = () => resolve(up());
      });
    const { unmount } = open();
    await waitFor(() => expect(api.tests()).toBe(1));
    unmount();
    answer();
    await waitFor(() => expect(localStorage.length).toBe(1));
    open();
    await says('ready');
    expect(api.tests()).toBe(1);
  });

  it('is made again soon after a failure, and at the next form when the server gave no answer', async () => {
    const api = server();
    api.answer = down;
    const first = open();
    await says('down');
    first.unmount();
    const second = open();
    await says('down');
    second.unmount();
    expect(api.tests()).toBe(1);
    later(0.5);
    api.answer = () => apiError('RATE_LIMITED', 429);
    const third = open();
    await waitFor(() => expect(api.tests()).toBe(2));
    await says('down');
    third.unmount();
    api.answer = up;
    open();
    await says('ready');
    expect(api.tests()).toBe(3);
  });

  it('is made again by the button and when the key was changed', async () => {
    const api = server();
    const first = open();
    await says('ready');
    screen.getByRole('button').click();
    await waitFor(() => expect(api.tests()).toBe(2));
    first.unmount();
    api.keys = 1;
    open();
    await waitFor(() => expect(api.tests()).toBe(3));
  });
});
