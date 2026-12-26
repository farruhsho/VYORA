'use client';

import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Switch } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import { api, keys, Thumb } from './parts';

/**
 * Chooses a stored picture for a poster or a cover. Only pictures that passed validation are offered; uploading a new
 * one happens in the Studio, so this list shows only what exists.
 */
export function ImagePicker({
  seriesId,
  title,
  saving,
  onPick,
  onClose,
}: {
  seriesId: string;
  title: string;
  saving: boolean;
  onPick: (assetId: string) => void;
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  const [onlyThis, setOnlyThis] = useState(true);
  const [chosen, setChosen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...keys.assets, 'images', onlyThis ? seriesId : 'all'],
    queryFn: ({ signal }) =>
      api.media.listAssets(
        {
          query: {
            kind: ['IMAGE'],
            status: ['READY'],
            seriesId: onlyThis ? seriesId : undefined,
            limit: 60,
          },
        },
        { signal },
      ),
  });
  const items = query.data?.items;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={title}
      dismissible={!saving}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: t('content.useThisPicture'),
        disabled: !chosen,
        loading: saving,
        onClick: () => chosen && onPick(chosen),
      }}
    >
      <div className="grid gap-4">
        <Switch label={t('content.onlyThisSeries')} checked={onlyThis} onChange={setOnlyThis} />
        {query.isError && !items ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !items ? (
          <LoadingRegion className="grid gap-2">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        ) : items.length === 0 ? (
          <EmptyState compact title={t('content.noPicturesTitle')} body={t('content.noPicturesBody')} />
        ) : (
          // Plain toggle buttons: the focused button itself says whether it is the chosen picture.
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5" aria-label={title}>
            {items.map((asset) => (
              <li key={asset.id}>
                <button
                  type="button"
                  aria-pressed={chosen === asset.id}
                  onClick={() => setChosen(asset.id)}
                  className={clsx(
                    'grid w-full gap-1 rounded-card p-1 text-start',
                    chosen === asset.id ? 'ring-2 ring-accent' : 'hover:bg-surface-1',
                  )}
                >
                  <Thumb url={asset.thumbnailUrl} alt={asset.originalFilename ?? ''} size="fluid" />
                  <span className="line-clamp-1 text-caption text-fg-muted">
                    {asset.width && asset.height
                      ? `${asset.width}×${asset.height}`
                      : format.date(asset.createdAt, 'date')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
