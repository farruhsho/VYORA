'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { Button } from './Button';
import { IconButton } from './IconButton';

/** For lists the API pages with a cursor. Loads by itself near the end; the button stays for the keyboard. */
export function LoadMore({
  hasMore,
  onLoadMore,
  loading,
  loadedCount,
  auto = true,
}: {
  hasMore: boolean;
  onLoadMore: () => void;
  loading: boolean;
  /** Number of items on screen: its growth is announced. */
  loadedCount: number;
  auto?: boolean;
}) {
  const { t } = useI18n();
  const sentinel = useRef<HTMLDivElement>(null);
  const load = useRef(onLoadMore);
  const [seen, setSeen] = useState(loadedCount);
  const [added, setAdded] = useState(0);
  if (loadedCount !== seen) {
    setSeen(loadedCount);
    setAdded(Math.max(0, loadedCount - seen));
  }

  useEffect(() => {
    load.current = onLoadMore;
  });
  useEffect(() => {
    const element = sentinel.current;
    if (!auto || !hasMore || loading || !element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && load.current(), {
      rootMargin: '600px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [auto, hasMore, loading]);

  return (
    <div ref={sentinel} className="flex justify-center py-6">
      {hasMore && <Button label={t('common.loadMore')} onClick={onLoadMore} loading={loading} />}
      <span role="status" className="sr-only">
        {added > 0 ? t('common.loadedMore', { n: added }) : ''}
      </span>
    </div>
  );
}

/** Steps through a cursor list in a staff table, where the API gives no total. */
export function CursorPager({
  page,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  loading,
}: {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  loading?: boolean;
}) {
  const { t, format } = useI18n();
  return (
    <nav aria-label={t('common.pagination')} className="flex items-center justify-end gap-1">
      <IconButton
        icon={ChevronLeft}
        size="sm"
        directional
        label={t('common.previousPage')}
        disabled={!hasPrevious || loading}
        onClick={onPrevious}
      />
      <span className="min-w-8 text-center text-label-lg tabular-nums" aria-current="page">
        {format.number(page)}
      </span>
      <IconButton
        icon={ChevronRight}
        size="sm"
        directional
        label={t('common.nextPage')}
        disabled={!hasNext || loading}
        onClick={onNext}
      />
    </nav>
  );
}
