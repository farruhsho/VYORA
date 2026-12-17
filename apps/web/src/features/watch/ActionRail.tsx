'use client';

import type { SeriesCard } from '@platform/contracts';
import { Bookmark, Heart, Share2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import type { Toggle } from '@/features/series/useSeriesActions';
import { useI18n } from '@/i18n/provider';

export interface ActionRailProps {
  series: Pick<SeriesCard, 'id' | 'title'>;
  like?: Toggle & { count?: number };
  favorite: Toggle;
  onShare: () => void;
  children?: ReactNode;
}

/** Like, save, share: over the picture on a phone, beside the column on a desktop. */
export function ActionRail({ like, favorite, onShare, children }: ActionRailProps) {
  const { t, format } = useI18n();
  return (
    <>
      {like && (
        <IconButton
          icon={Heart}
          variant="rail"
          label={t('player.like')}
          selected={like.on}
          selectedClassName="animate-like text-like"
          count={like.count ? format.compact(like.count) : undefined}
          countLabel={like.count ? t('player.likes', { n: like.count }) : undefined}
          onClick={() => like.set(!like.on)}
          testId="app-like"
        />
      )}
      <IconButton
        icon={Bookmark}
        variant="rail"
        label={t('player.save')}
        selected={favorite.on}
        onClick={() => favorite.set(!favorite.on)}
        testId="app-save"
      />
      {children}
      <IconButton
        icon={Share2}
        variant="rail"
        label={t('player.share')}
        onClick={onShare}
        testId="app-share"
      />
    </>
  );
}
