'use client';

import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

/** The way back from the top and the catalog to «Обзор», which the bottom tab and the category strip lead from. */
export function DiscoverCrumbs({ current }: { current: 'trending' | 'explore' }) {
  const { t, path } = useI18n();
  return (
    <div className="px-4 pt-2 md:px-8">
      <Breadcrumbs
        label={t('viewer.breadcrumbs')}
        items={[
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          { label: current === 'trending' ? t('viewer.categoryTop') : t('viewer.tabExplore') },
        ]}
      />
    </div>
  );
}
