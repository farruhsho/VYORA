'use client';

import { Monitor } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useScreensI18n } from './messages';

/**
 * The board needs at least 840 px (spec 2, Shell). Below that the screen shows `narrow`, a simpler form of the same, or
 * «Откройте на широком экране» when there is none.
 */
export function WideOnly({ children, narrow }: { children: ReactNode; narrow?: ReactNode }) {
  const { x } = useScreensI18n();
  return (
    <>
      <div className="min-[840px]:hidden" data-testid="studio-narrow">
        {narrow || (
          <EmptyState
            variant="no-results"
            icon={Monitor}
            level={2}
            title={x('wide.title')}
            body={x('wide.body')}
          />
        )}
      </div>
      <div className="hidden min-h-0 flex-1 flex-col min-[840px]:flex" data-testid="studio-wide">
        {children}
      </div>
    </>
  );
}
