'use client';

import { ContinueWatchingCard } from '@/components/media/ContinueWatchingCard';
import { Rail } from '@/components/media/Rail';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { trackOpen } from './ContinueList';
import { useContinueWatching } from './queries';

/** Continue watching as one row. An extra of the profile: without data the page is complete without it. */
export function ContinueStrip() {
  const { t, path } = useI18n();
  const items = useContinueWatching().data?.pages[0]?.items.slice(0, 8) ?? [];
  if (items.length === 0) return null;
  return (
    <div className="-mx-4 mt-10 md:-mx-8">
      <Rail title={t('account.continueTitle')} seeAllHref={path('/my-list')}>
        {items.map((item) => (
          <ContinueWatchingCard
            key={item.series.id}
            item={item}
            href={path(routes.episode(item.series, item.episode.number))}
            onClick={() => trackOpen(item)}
          />
        ))}
      </Rail>
    </div>
  );
}
