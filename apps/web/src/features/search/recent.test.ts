import { beforeEach, describe, expect, it, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  return import('./recent');
}
beforeEach(() => localStorage.clear());

describe('recent searches', () => {
  it('keeps the last eight on the device, the newest first and each once', async () => {
    const { addRecent, readRecent } = await fresh();
    for (let n = 1; n <= 9; n += 1) addRecent(`story ${n}`);
    addRecent('STORY 5');
    expect(readRecent()).toHaveLength(8);
    expect(readRecent().slice(0, 2)).toEqual(['STORY 5', 'story 9']);
    expect(readRecent().filter((text) => text.toLowerCase() === 'story 5')).toHaveLength(1);
    // After the next visit too.
    expect((await fresh()).readRecent()[0]).toBe('STORY 5');
  });

  it('starts empty when the storage holds something else', async () => {
    localStorage.setItem('app-recent-searches', '{"not":"a list"}');
    expect((await fresh()).readRecent()).toEqual([]);
    localStorage.setItem('app-recent-searches', 'broken');
    expect((await fresh()).readRecent()).toEqual([]);
  });

  it('removes one, and all of them', async () => {
    const { addRecent, clearRecent, readRecent, removeRecent, subscribeRecent } = await fresh();
    const changed = vi.fn();
    subscribeRecent(changed);
    addRecent('a');
    addRecent('b');
    removeRecent('a');
    expect(readRecent()).toEqual(['b']);
    clearRecent();
    expect(readRecent()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(4);
  });
});
