import { expect, it } from 'vitest';
import { LIBRARY_TABS, libraryPath, parseLibraryTab } from './tabs';

it('every tab has one address, and every other address is a 404', () => {
  for (const tab of LIBRARY_TABS) {
    const rest = libraryPath(tab).split('/').slice(2);
    expect(parseLibraryTab(rest)).toBe(tab);
  }
  expect(parseLibraryTab(undefined)).toBe('continue');
  expect(parseLibraryTab(['unlocked'])).toBeUndefined();
  expect(parseLibraryTab(['history', 'x'])).toBeUndefined();
});
