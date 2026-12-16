// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { safeNext } from './next-path';

describe('safeNext', () => {
  it('returns to a page of ours', () => {
    expect(safeNext('/ru/series/x?ep=3', '/ru')).toBe('/ru/series/x?ep=3');
  });
  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
    '/a\n/b',
    ['/a', '/b'],
    undefined,
    '',
  ])('falls back for %s', (value) => {
    expect(safeNext(value, '/ru')).toBe('/ru');
  });
});
