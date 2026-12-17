/** Tabs of My List, the first one is the page itself. "Unlocked" joins with the unlocks (W2-4). */
export const LIBRARY_TABS = ['continue', 'favorites', 'following', 'history'] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

export const libraryPath = (tab: LibraryTab): string => (tab === 'continue' ? '/my-list' : `/my-list/${tab}`);

/** The rest of the address after `/my-list`. `undefined` = there is no such page. */
export function parseLibraryTab(rest: readonly string[] | undefined): LibraryTab | undefined {
  if (!rest?.length) return 'continue';
  return rest.length === 1 ? LIBRARY_TABS.find((tab) => tab === rest[0]) : undefined;
}
