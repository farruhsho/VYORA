'use client';

import { useState } from 'react';

/**
 * Previous and next over an API that only knows the next cursor. Pass everything that changes the list as `listKey`:
 * a new filter starts at page one again.
 */
export function useCursorPages(listKey: string) {
  const [state, setState] = useState<{ listKey: string; cursors: readonly string[] }>({
    listKey,
    cursors: [],
  });
  const cursors = state.listKey === listKey ? state.cursors : [];
  return {
    cursor: cursors.at(-1),
    page: cursors.length + 1,
    hasPrevious: cursors.length > 0,
    next: (cursor: string | null | undefined) => {
      if (cursor) setState({ listKey, cursors: [...cursors, cursor] });
    },
    previous: () => setState({ listKey, cursors: cursors.slice(0, -1) }),
  };
}
