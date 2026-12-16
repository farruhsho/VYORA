import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useWatchClock } from '@/components/player/useWatchClock';
import { withToken } from './engine';
import { ProgressQueue, type SendProgress } from './progress';

const result = { accepted: 1, rejected: [], autoUnlocks: [] } as unknown as Awaited<ReturnType<SendProgress>>;

describe('withToken', () => {
  it('replaces the token of a media address and nothing else', () => {
    expect(withToken('https://m.example/media/v1/old/ep/seg_1.ts?x=1', 'new')).toBe(
      'https://m.example/media/v1/new/ep/seg_1.ts?x=1',
    );
    expect(withToken('https://m.example/other/old/seg.ts', 'new')).toBe('https://m.example/other/old/seg.ts');
    expect(withToken('/media/v1/old/a', '$&')).toBe('/media/v1/$&/a');
  });
});

describe('ProgressQueue', () => {
  const event = (positionMs: number) => ({ episodeId: 'e', positionMs, watchedMs: 1000 });

  it('sends a batch every 30 seconds with the time of each report', async () => {
    let now = Date.parse('2026-12-17T00:00:00Z');
    const send = vi.fn<SendProgress>(async () => result);
    const queue = new ProgressQueue(send, undefined, () => now);
    queue.add(event(10_000));
    now += 10_000;
    queue.add(event(20_000));
    expect(send).not.toHaveBeenCalled();
    now += 20_000;
    queue.add(event(30_000));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].events.map(({ clientTs }) => clientTs.slice(17, 19))).toEqual([
      '00',
      '10',
      '30',
    ]);
    expect(queue.size).toBe(0);
  });
  it('keeps the reports of an offline time in order and drops refused ones', async () => {
    const send = vi.fn<SendProgress>();
    const queue = new ProgressQueue(send);
    send.mockRejectedValueOnce({ status: 0 });
    queue.add(event(1));
    await queue.flush();
    queue.add(event(2));
    expect(queue.size).toBe(2);
    send.mockRejectedValueOnce({ status: 403 });
    await queue.flush();
    expect(send.mock.lastCall![0].events.map(({ positionMs }) => positionMs)).toEqual([1, 2]);
    expect(queue.size).toBe(0);
  });
});

describe('useWatchClock', () => {
  const setup = () => {
    const report = vi.fn();
    const { result: hook } = renderHook(() => useWatchClock(report));
    const play = (from: number, to: number) => {
      for (let at = from; at <= to; at += 250) act(() => hook.current.tick(at, true));
    };
    return { report, play, clock: hook.current };
  };

  it('reports every 10 played seconds', () => {
    const { report, play } = setup();
    play(0, 21_000);
    expect(report.mock.calls.map(([r]) => [r.positionMs, r.watchedMs, r.final])).toEqual([
      [10_000, 10_000, false],
      [20_000, 10_000, false],
    ]);
  });
  it('does not count a seek as watched time', () => {
    const { report, play, clock } = setup();
    play(0, 4000);
    play(60_000, 63_000);
    clock.stop(63_000);
    expect(report).toHaveBeenCalledExactlyOnceWith({ positionMs: 63_000, watchedMs: 7000, final: true });
    // The tab is hidden right after the pause: nothing new to say.
    clock.stop(63_000);
    expect(report).toHaveBeenCalledTimes(1);
  });
});
