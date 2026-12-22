'use client';

import { Monitor } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useScreensI18n } from './messages';

/**
 * The board and the generator need at least 840 px (spec 2, Shell). Below that the screen shows «Откройте на широком
 * экране» instead; between 840 and 1199 px the staff rail is already icons only.
 */
export function WideOnly({ children }: { children: ReactNode }) {
  const { x } = useScreensI18n();
  return (
    <>
      <div className="min-[840px]:hidden" data-testid="studio-narrow">
        <EmptyState
          variant="no-results"
          icon={Monitor}
          level={1}
          title={x('wide.title')}
          body={x('wide.body')}
        />
      </div>
      <div className="hidden min-h-0 flex-1 flex-col min-[840px]:flex" data-testid="studio-wide">
        {children}
      </div>
    </>
  );
}
