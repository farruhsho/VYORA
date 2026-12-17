'use client';

import type { HistoryItem } from '@platform/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { QueryView } from '@/features/account/QueryView';
import { asAction } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { byDay } from './days';
import { LoadMore } from './LoadMore';
import { LIBRARY_KEY, libraryApi, useForget, useHistory } from './queries';
import { useRemoval } from './useRemoval';

const idOf = (item: HistoryItem) => item.episode.id;
const GROUP = {
  today: 'account.today',
  yesterday: 'account.yesterday',
  week: 'account.thisWeek',
  earlier: 'account.earlier',
} as const;

/** V19. What was watched, and how to make the platform forget it. */
export function History() {
  const { t, path } = useI18n();
  const client = useQueryClient();
  const query = useHistory();
  const [asking, setAsking] = useState(false);
  const { remove, isHidden, bar } = useRemoval({
    send: (episodeId, init) => libraryApi.playback.deleteHistoryItem({ params: { episodeId } }, { init }),
    onRemoved: useForget('history', idOf),
    track: (episodeId) => track('history_item_remove', { episodeId }),
  });
  const clear = useMutation({
    ...asAction,
    mutationFn: () => libraryApi.playback.clearHistory(),
    onSuccess: () => {
      track('history_clear_all', {});
      setAsking(false);
      return client.invalidateQueries({ queryKey: LIBRARY_KEY });
    },
  });

  return (
    <>
      <QueryView
        query={query}
        skeleton={
          <LoadingRegion className="grid max-w-190 gap-4">
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} shape="row" />
            ))}
          </LoadingRegion>
        }
      >
        {(data) => {
          const items = data.pages.flatMap((page) => page.items).filter((item) => !isHidden(idOf(item)));
          if (items.length === 0) {
            return clear.isSuccess ? (
              <EmptyState
                variant="cleared"
                title={t('account.historyClearedTitle')}
                body={t('account.historyClearedBody')}
              />
            ) : (
              <EmptyState
                title={t('account.historyEmptyTitle')}
                body={t('account.historyEmptyBody')}
                action={{ label: t('account.browse'), href: path(routes.discover) }}
              />
            );
          }
          return (
            <div className="grid max-w-190 gap-10">
              {byDay(items, new Date(query.dataUpdatedAt)).map(({ group, items: rows }) => (
                <section key={group} aria-labelledby={`history-${group}`}>
                  <h2 id={`history-${group}`} className="mb-2 type-title-lg">
                    {t(GROUP[group])}
                  </h2>
                  <ul className="divide-y divide-line-subtle border-y border-line-subtle">
                    {rows.map((item) => (
                      <Entry
                        key={idOf(item)}
                        item={item}
                        onRemove={() => remove([idOf(item)], t('account.removedFromHistory'))}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              <LoadMore query={query} />
              <div>
                <Button label={t('account.historyClear')} onClick={() => setAsking(true)} />
              </div>
            </div>
          );
        }}
      </QueryView>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t('account.historyClearTitle')}
        body={t('account.historyClearBody')}
        confirmLabel={t('account.historyClear')}
        danger
        loading={clear.isPending}
        onConfirm={() => clear.mutate()}
      />
      {bar}
    </>
  );
}

function Entry({ item, onRemove }: { item: HistoryItem; onRemove: () => void }) {
  const { t, format, path } = useI18n();
  const { series, episode, positionMs, durationMs, completed, watchedAt } = item;
  const share = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  // One video is the whole film, so it has no episode number (BR-113).
  const name = series.contentType === 'FILM' ? t('access.film') : t('access.episode', { n: episode.number });
  return (
    <li className="flex items-center gap-2">
      <Link
        href={path(routes.episode(series, episode.number))}
        className="group flex min-w-0 flex-1 items-center gap-4 rounded-frame py-3"
      >
        <span className="relative block aspect-poster w-16 shrink-0 overflow-hidden rounded-frame bg-(--vy-poster-placeholder) md:w-18">
          <MediaImage image={episode.thumbnail ?? series.poster} alt="" sizes="72px" />
          <span className="absolute inset-x-0 bottom-0 h-[3px] bg-track" aria-hidden>
            <span
              className="block h-full bg-played"
              style={{ width: `${completed ? 100 : Math.round(share * 100)}%` }}
            />
          </span>
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 type-title-sm group-hover:underline" dir="auto">
            {series.title}
          </span>
          <span className="mt-0.5 block text-body-sm text-fg-muted">
            {name}
            {' · '}
            {completed ? t('access.watched') : t('access.watchedPercent', { percent: format.percent(share) })}
          </span>
          <time dateTime={watchedAt} className="mt-0.5 block text-caption text-fg-subtle">
            {format.date(watchedAt, 'dateTime')}
          </time>
          {series.isAiGenerated && (
            <span className="mt-0.5 block text-caption text-ai">{t('common.aiGenerated')}</span>
          )}
        </span>
      </Link>
      <IconButton
        icon={X}
        label={t('account.removeEntry', { title: series.title, episode: name })}
        onClick={onRemove}
      />
    </li>
  );
}
