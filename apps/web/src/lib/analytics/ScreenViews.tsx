'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { splitLocale } from '@/i18n/locales';
import { useSession } from '@/lib/session/provider';
import { noteLanding, reportLanding } from './landing';
import { flushEvents, openAnalytics, track } from './track';

const SCREENS: readonly [RegExp, string][] = [
  [/^\/feed$/, 'V02'],
  [/^\/discover$/, 'V03'],
  [/^\/discover\/trending$/, 'V04'],
  [/^\/discover\/explore$/, 'V05'],
  [/^\/search$/, 'V06'],
  [/^\/discover\/(genre|collection)\//, 'V07'],
  [/^\/discover\/language\//, 'V34'],
  [/^\/series\/[^/]+$/, 'V08'],
  [/^\/series\/[^/]+\/episodes$/, 'V09'],
  [/^\/series\/[^/]+\/ep\//, 'V10'],
];

/** Notes each screen once, says where the visit came from, and sends what is waiting when the page goes away. */
export function ScreenViews() {
  const { ready } = useSession();
  const { path } = splitLocale(usePathname());
  const screen = SCREENS.find(([pattern]) => pattern.test(path))?.[1];
  const last = useRef<string>(undefined);

  useEffect(noteLanding, []);
  useEffect(() => {
    if (!ready) return;
    openAnalytics();
    reportLanding();
  }, [ready]);
  useEffect(() => {
    if (!screen || screen === last.current) return;
    track('screen_view', { screenId: screen, referrerScreen: last.current });
    last.current = screen;
  }, [screen]);
  useEffect(() => {
    const leave = () => {
      if (document.visibilityState === 'hidden') void flushEvents(true);
    };
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, []);
  return null;
}
