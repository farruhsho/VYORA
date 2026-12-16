'use client';

import { ChevronDown, ChevronUp } from 'lucide-react';
import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { useI18n } from '@/i18n/provider';

export interface PagerSlot {
  /** On screen: it plays. */
  active: boolean;
  /** The next one: it loads its first seconds. */
  preload: boolean;
}

export interface PlayerPagerProps<Item> {
  items: readonly Item[];
  itemKey: (item: Item) => string;
  index: number;
  onIndexChange: (index: number) => void;
  /** Called for the current item and its two neighbours only: never more than three players (NFR-PERF-10). */
  renderItem: (item: Item, slot: PagerSlot) => ReactNode;
  /** Close to the end of `items`: load the next page. */
  onNearEnd?: () => void;
  /** Name of the list for screen readers. */
  label: string;
}

/**
 * Vertical film strip of the feed and of a series. The browser does the scrolling and the snapping; an item becomes
 * current when at least half of it is visible (FEED-002). Arrow keys and, on desktop, two buttons do the same.
 */
export function PlayerPager<Item>({
  items,
  itemKey,
  index,
  onIndexChange,
  renderItem,
  onNearEnd,
  label,
}: PlayerPagerProps<Item>) {
  const { t } = useI18n();
  const strip = useRef<HTMLOListElement>(null);
  const current = useRef(index);

  const scrollTo = useCallback((target: number, behavior: ScrollBehavior) => {
    const element = strip.current;
    // Only the strip: `scrollIntoView` would move the page around it too.
    element?.scrollTo?.({ top: target * element.clientHeight, behavior });
  }, []);

  useEffect(() => {
    const element = strip.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const position = Number((entry.target as HTMLElement).dataset.index);
          if (entry.intersectionRatio >= 0.5 && position !== current.current) {
            current.current = position;
            onIndexChange(position);
          }
        }
      },
      { root: element, threshold: [0.5] },
    );
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [items.length, onIndexChange]);

  // The owner chose another episode (the episode list, "next episode").
  useEffect(() => {
    if (current.current === index) return;
    current.current = index;
    scrollTo(index, 'instant');
  }, [index, scrollTo]);
  useEffect(() => {
    if (index > 0) scrollTo(index, 'instant');
    // Only where the strip starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (items.length > 0 && index >= items.length - 3) onNearEnd?.();
  }, [index, items.length, onNearEnd]);

  const go = (step: 1 | -1) => {
    const target = index + step;
    if (target < 0 || target >= items.length) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollTo(target, calm ? 'instant' : 'smooth');
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    go(event.key === 'ArrowDown' ? 1 : -1);
  };

  return (
    <div className="relative size-full" onKeyDown={onKeyDown}>
      <ol
        ref={strip}
        aria-label={label}
        className="no-scrollbar size-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
        data-testid="app-pager"
      >
        {items.map((item, position) => {
          const near = Math.abs(position - index) <= 1;
          return (
            <li
              key={itemKey(item)}
              data-index={position}
              // An item off screen is not reachable: its controls would scroll the strip.
              inert={position !== index}
              className="size-full snap-start snap-always overflow-hidden md:rounded-(--vy-radius-lg)"
            >
              {near && renderItem(item, { active: position === index, preload: position === index + 1 })}
            </li>
          );
        })}
      </ol>
      <div className="absolute start-full bottom-1/2 ms-4 hidden translate-y-1/2 flex-col gap-2 lg:flex">
        <IconButton
          icon={ChevronUp}
          variant="tonal"
          label={t('player.previous')}
          disabled={index === 0}
          onClick={() => go(-1)}
        />
        <IconButton
          icon={ChevronDown}
          variant="tonal"
          label={t('player.next')}
          disabled={index >= items.length - 1}
          onClick={() => go(1)}
        />
      </div>
    </div>
  );
}
