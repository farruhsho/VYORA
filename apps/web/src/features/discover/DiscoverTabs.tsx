'use client';

import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

export type DiscoverTab = 'home' | 'trending' | 'explore';

/** V03, V04 and V05 are three addresses under one tab of the app. */
export function DiscoverTabs({ current }: { current: DiscoverTab }) {
  const { t, path } = useI18n();
  return (
    <div className="px-4 py-2 md:px-8">
      <Tabs
        variant="pill"
        label={t('nav.sections')}
        value={current}
        items={[
          { id: 'home', label: t('viewer.tabHome'), href: path(routes.discover) },
          { id: 'trending', label: t('viewer.tabTrending'), href: path(routes.trending) },
          { id: 'explore', label: t('viewer.tabExplore'), href: path(routes.explore) },
        ]}
      />
    </div>
  );
}
