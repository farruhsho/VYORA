'use client';

import type { ReactNode } from 'react';

/** The rows of the board need at least 840 px (spec 2, Shell). Below that the screen shows `narrow`, a simpler form of the same. */
export function WideOnly({ children, narrow }: { children: ReactNode; narrow: ReactNode }) {
  return (
    <>
      <div className="min-[840px]:hidden" data-testid="studio-narrow">
        {narrow}
      </div>
      <div className="hidden min-h-0 flex-1 flex-col min-[840px]:flex" data-testid="studio-wide">
        {children}
      </div>
    </>
  );
}
