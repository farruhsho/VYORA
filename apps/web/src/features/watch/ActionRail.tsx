'use client';

import type { SeriesCard } from '@platform/contracts';
import { Bookmark, Heart, Send } from 'lucide-react';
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

/**
 * Like, save, share and what the screen adds (episodes, more): thin white glyphs in a narrow column over the picture on
 * a phone, as in a feed of short videos; beside the column on a desktop.
 */
export function ActionRail({ like, favorite, onShare, children }: ActionRailProps) {
  const { t, format } = useI18n();
  return (
    <>
      {like && (
        <IconButton
          icon={Heart}
          variant="rail"
          label={t('player.like')}
          // Until the state is known the heart is an action: a switch would show "not liked" without knowing it.
          selected={like.known ? like.on : undefined}
          selectedClassName="animate-like text-like"
          count={like.count ? format.compact(like.count) : undefined}
          countLabel={like.count ? t('player.likes', { n: like.count }) : undefined}
          disabled={like.disabled}
          onClick={() => like.set(!like.on)}
          testId="app-like"
        />
      )}
      <IconButton
        icon={Bookmark}
        variant="rail"
        label={t('player.save')}
        selected={favorite.on}
        disabled={favorite.disabled}
        onClick={() => favorite.set(!favorite.on)}
        testId="app-save"
      />
      <IconButton icon={Send} variant="rail" label={t('player.share')} onClick={onShare} testId="app-share" />
      {children}
    </>
  );
}
