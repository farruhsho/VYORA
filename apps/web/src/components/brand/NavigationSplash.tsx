'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { BrandSplash } from './BrandLoader';

/** A navigation still waiting after this long gets the brand splash. Shorter ones never show it. */
export const NAVIGATION_SPLASH_DELAY_MS = 450;
/** Never stuck: a navigation that has not landed after this long gives the page back. */
const GIVE_UP_MS = 10_000;
/** Something the tap opened in place of a page (a sheet, a dialog): then there is no page to wait for. */
const OPENED_IN_PLACE = '[role="dialog"][aria-modal="true"], [role="alertdialog"], dialog[open]';

/** The page a tap on this anchor opens in this tab, or null when it opens nothing new here. */
export function navigationTarget(event: MouseEvent, here: URL): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  const to = new URL(anchor.href, here);
  if (to.origin !== here.origin) return null;
  // The same page (a hash, or only its query): the screen stays, so nothing to cover.
  if (to.pathname === here.pathname) return null;
  return to.pathname;
}

/**
 * Public pages have no loading.tsx, because a page sent in parts can no longer answer 404 or 308 (SCREENS, N-D5).
 * So the wait between a tap and the next page is covered here: after a short delay the brand splash covers the old
 * page until the new path arrives. Programmatic navigations are not seen.
 *
 * It never covers a tap that went nowhere: the tap is read in the capture phase (before the Link handler cancels the
 * browser's own navigation) but only counts once it has bubbled up to the window, so a handler that stopped it (the
 * watch page wakes its hidden bars that way) leaves no splash. A tap that opened a sheet or a dialog instead of a
 * page is dropped when the delay ends. Back, a tap on the splash or 10 s also clear it.
 */
export function NavigationSplash() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [pending, setPending] = useState<{ from: string } | null>(null);
  const [shown, setShown] = useState(false);
  // The path as Next spells it, so the comparison below is not fooled by percent-encoding.
  const here = useRef(pathname);
  useEffect(() => {
    here.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let candidate: MouseEvent | null = null;
    const onCapture = (event: MouseEvent) => {
      // Capture runs before the Link handler: read the anchor now, then let the page decide.
      candidate = navigationTarget(event, new URL(window.location.href)) ? event : null;
    };
    const onBubble = (event: MouseEvent) => {
      if (event === candidate) setPending({ from: here.current });
      candidate = null;
    };
    const clear = () => setPending(null);
    document.addEventListener('click', onCapture, true);
    window.addEventListener('click', onBubble);
    window.addEventListener('popstate', clear);
    window.addEventListener('pagehide', clear);
    return () => {
      document.removeEventListener('click', onCapture, true);
      window.removeEventListener('click', onBubble);
      window.removeEventListener('popstate', clear);
      window.removeEventListener('pagehide', clear);
    };
  }, []);

  // The new path has landed: give the screen back (state adjusted during render, as React advises for a prop change).
  if (pending && pathname !== pending.from) setPending(null);
  if (!pending && shown) setShown(false);

  useEffect(() => {
    if (!pending) return;
    const show = window.setTimeout(() => {
      if (document.querySelector(OPENED_IN_PLACE)) setPending(null);
      else setShown(true);
    }, NAVIGATION_SPLASH_DELAY_MS);
    const giveUp = window.setTimeout(() => setPending(null), GIVE_UP_MS);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(giveUp);
    };
  }, [pending]);

  if (!pending || !shown || pathname !== pending.from) return null;
  return (
    <div className="contents" onClick={() => setPending(null)}>
      <BrandSplash cover="screen" delayMs={0} label={t('common.loading')} />
    </div>
  );
}
