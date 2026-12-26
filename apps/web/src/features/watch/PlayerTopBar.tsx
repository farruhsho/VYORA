'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/Logo';
import { IconButton } from '@/components/ui/IconButton';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

/**
 * The name over the picture on a phone, where the site has no top bar: white, half transparent, with a soft shadow, a
 * slim line of its own above the bar of the screen. It leads to the catalog, where the tabs and the account are. A
 * phone held sideways has no room for the line.
 */
export function PlayerWordmark() {
  const { t, path } = useI18n();
  return (
    <div className="pointer-events-none flex justify-center pt-[calc(env(safe-area-inset-top,0px)+0.375rem)] player-frame:hidden low:hidden">
      <Link
        href={path(routes.discover)}
        aria-label={t('nav.home')}
        className="pointer-events-auto grid min-h-6 place-items-center rounded-control px-2 text-media-fg hit-area opacity-80 drop-shadow-[0_1px_3px_rgb(0_0_0/0.65)] transition-opacity duration-(--vy-duration-fast) hover:opacity-100"
        data-testid="app-player-wordmark"
      >
        <Wordmark width={84} />
      </Link>
    </div>
  );
}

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
    <div>
      <PlayerWordmark />
      <div className="flex min-h-14 items-center gap-1 px-1 player-frame:pt-[env(safe-area-inset-top,0px)] low:px-[max(0.25rem,env(safe-area-inset-left,0px))] low:pt-[env(safe-area-inset-top,0px)]">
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
            className="block truncate type-title-lg font-bold text-media-fg [text-shadow:0_1px_3px_rgb(0_0_0/0.6)]"
            dir="auto"
          >
            {title}
          </Link>
          {line && (
            <p className="truncate text-body-sm text-media-fg-muted [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
              {line}
            </p>
          )}
        </div>
        {end}
      </div>
    </div>
  );
}
