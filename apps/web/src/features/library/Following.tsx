'use client';

import type { FollowItem } from '@platform/contracts';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { authPaths } from '@/features/auth/addresses';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { useSession } from '@/lib/session/provider';
import { LoadMore } from './LoadMore';
import { libraryApi, useFollowing, useForget } from './queries';
import { libraryPath } from './tabs';
import { useRemoval } from './useRemoval';

const idOf = (item: FollowItem) => item.series.id;

/** V20, followed series. There is no switch for alerts, because no alert can be sent yet. */
export function Following() {
  const { t, path } = useI18n();
  const { status } = useSession();
  const query = useFollowing(status === 'user');
  const { remove, isHidden, bar } = useRemoval({
    send: (seriesId, init) => libraryApi.engagement.unfollowSeries({ params: { seriesId } }, { init }),
    onRemoved: useForget('following', idOf),
    track: (seriesId) => track('follow_toggle', { seriesId, on: false, notify: false }),
  });

  if (status === 'guest') {
    const here = path(libraryPath('following'));
    return (
      <EmptyState
        variant="permission"
        title={t('account.followGuestTitle')}
        body={t('account.followGuestBody')}
        action={{
          variant: 'primary',
          label: t('auth.createAccount'),
          href: path(authPaths.register(here, 'follow')),
        }}
        secondaryAction={{ label: t('nav.signIn'), href: path(authPaths.login(here, 'follow')) }}
      />
    );
  }
  return (
    <>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className="grid max-w-160 gap-4">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        }
      >
        {(data) => {
          const items = data.pages.flatMap((page) => page.items).filter((item) => !isHidden(idOf(item)));
          if (items.length === 0) {
            return (
              <EmptyState
                title={t('account.followingEmptyTitle')}
                body={t('account.followingEmptyBody')}
                action={{ label: t('account.browse'), href: path(routes.discover) }}
              />
            );
          }
          return (
            <>
              <ul className="max-w-160 divide-y divide-line-subtle border-y border-line-subtle">
                {items.map((item) => (
                  <li key={idOf(item)} className="flex items-center gap-4 py-1">
                    <div className="min-w-0 flex-1">
                      <SeriesPoster
                        series={item.series}
                        variant="row"
                        href={path(routes.series(item.series))}
                      />
                    </div>
                    <Button
                      size="sm"
                      label={t('account.unfollow')}
                      ariaLabel={t('account.unfollowOf', { title: item.series.title })}
                      onClick={() =>
                        remove([idOf(item)], t('account.unfollowed', { title: item.series.title }))
                      }
                    />
                  </li>
                ))}
              </ul>
              <LoadMore query={query} />
            </>
          );
        }}
      </QueryView>
      {bar}
    </>
  );
}
