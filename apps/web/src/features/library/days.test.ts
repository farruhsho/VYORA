import { describe, expect, it } from 'vitest';
import { byDay, dayGroup } from './days';

const at = (...parts: [number, number, number, number?, number?]) => new Date(...parts).toISOString();
const NOW = new Date(2026, 11, 17, 0, 10);

describe('dayGroup', () => {
  it('counts calendar days of the reader, not hours', () => {
    expect(dayGroup(at(2026, 11, 17, 0, 5), NOW)).toBe('today');
    expect(dayGroup(at(2026, 11, 16, 23, 50), NOW)).toBe('yesterday');
    expect(dayGroup(at(2026, 11, 15, 12), NOW)).toBe('week');
    expect(dayGroup(at(2026, 11, 11, 0, 1), NOW)).toBe('week');
    expect(dayGroup(at(2026, 11, 10, 23, 59), NOW)).toBe('earlier');
  });
  it('takes a clock that runs a little ahead for today', () => {
    expect(dayGroup(at(2026, 11, 18, 0, 1), NOW)).toBe('today');
  });
  it('keeps the order inside of a group', () => {
    const items = [
      { id: 1, watchedAt: at(2026, 11, 17, 0, 5) },
      { id: 2, watchedAt: at(2026, 11, 17, 0, 1) },
      { id: 3, watchedAt: at(2026, 10, 1) },
    ];
    expect(byDay(items, NOW).map(({ group, items }) => [group, items.map(({ id }) => id)])).toEqual([
      ['today', [1, 2]],
      ['earlier', [3]],
    ]);
  });
});
