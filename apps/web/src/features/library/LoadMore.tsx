'use client';

import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n/provider';

/** A button, not endless scrolling: the footer stays reachable and the keyboard stays where it was. */
export function LoadMore({
  query,
}: {
  query: Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'fetchNextPage'>;
}) {
  const { t } = useI18n();
  if (!query.hasNextPage) return null;
  return (
    <div className="mt-8 flex justify-center">
      <Button
        label={t('common.loadMore')}
        loading={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      />
    </div>
  );
}
