'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { useI18n } from '@/i18n/provider';

/** Way back and the name of the series, over the picture. */
export function PlayerTopBar({
  title,
  href,
  line,
  onBack,
  end,
}: {
  title: string;
  /** Page of the series. */
  href: string;
  /** "Episode 3 of 12" */
  line?: string;
  onBack?: () => void;
  end?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-14 items-center gap-1 px-1 pt-[env(safe-area-inset-top,0px)]">
      <IconButton
        icon={ArrowLeft}
        variant="player"
        directional
        label={t('common.back')}
        href={onBack ? undefined : href}
        onClick={onBack}
        testId="app-player-back"
      />
      <div className="min-w-0 flex-1">
        <Link
          href={href}
          className="block truncate type-title-md text-media-fg [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]"
          dir="auto"
        >
          {title}
        </Link>
        {line && <p className="truncate text-body-sm text-media-fg-muted">{line}</p>}
      </div>
      {end}
    </div>
  );
}
