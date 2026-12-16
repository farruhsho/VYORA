'use client';

import Link from 'next/link';
import { Wordmark } from '@/components/brand/Logo';
import { useI18n } from '@/i18n/provider';
import { AccountActions } from './ViewerFrame';

/** Bar of pages outside of the app shell: landing, sign-in, legal. Lies over the picture of the landing page. */
export function SiteHeader({ overlay, account = true }: { overlay?: boolean; account?: boolean }) {
  const { t, path } = useI18n();
  return (
    <header
      data-surface={overlay ? 'media' : undefined}
      className={
        overlay ? 'absolute inset-x-0 top-0 z-(--vy-z-header) scrim-top pb-8' : 'relative z-(--vy-z-header)'
      }
    >
      <div className="flex h-18 items-center gap-2 px-4 md:px-8">
        <Link
          href={path('/')}
          aria-label={t('nav.home')}
          className="grid min-h-11 place-items-center rounded-control"
        >
          <Wordmark width={132} />
        </Link>
        <div className="ms-auto flex items-center gap-2">{account && <AccountActions />}</div>
      </div>
    </header>
  );
}
