'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Children, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { useI18n } from '@/i18n/provider';

/** A row that scrolls sideways. To the keyboard and to a screen reader it is a plain list under a heading. */
export function Rail({
  title,
  subtitle,
  seeAllHref,
  children,
}: {
  title: string;
  subtitle?: string | null;
  seeAllHref?: string | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const element = list.current;
    if (!element) return;
    // `scrollLeft` is negative in right-to-left.
    const position = Math.abs(element.scrollLeft);
    const start = position < 8;
    const end = position + element.clientWidth > element.scrollWidth - 8;
    setEdges((old) => (old.start === start && old.end === end ? old : { start, end }));
  }, []);
  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  const scroll = (direction: 1 | -1) => {
    const element = list.current;
    if (!element) return;
    const sign = getComputedStyle(element).direction === 'rtl' ? -direction : direction;
    element.scrollBy({ left: sign * element.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <section aria-labelledby={id} className="group/rail min-w-0">
      <header className="flex items-center justify-between gap-4 px-4 md:px-8">
        <div className="min-w-0">
          <h2 id={id} className="type-headline-md">
            {title}
          </h2>
          {subtitle && <p className="mt-1 text-body-sm text-fg-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center">
          {seeAllHref && (
            <Link
              href={seeAllHref}
              className="-me-1 inline-flex min-h-11 items-center gap-0.5 ps-2 text-label-lg text-fg-muted transition-colors hover:text-fg"
              aria-label={`${t('common.seeAll')}: ${title}`}
            >
              {t('common.seeAll')}
              <ChevronRight size={16} strokeWidth={1.75} className="flip-rtl shrink-0" aria-hidden />
            </Link>
          )}
          {!(edges.start && edges.end) && (
            <span className="hidden md:flex">
              <IconButton
                icon={ChevronLeft}
                size="sm"
                directional
                label={t('common.scrollBack')}
                disabled={edges.start}
                onClick={() => scroll(-1)}
              />
              <IconButton
                icon={ChevronRight}
                size="sm"
                directional
                label={t('common.scrollForward')}
                disabled={edges.end}
                onClick={() => scroll(1)}
              />
            </span>
          )}
        </div>
      </header>
      <ul
        ref={list}
        onScroll={measure}
        className="no-scrollbar mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 py-1 md:scroll-px-8 md:gap-5 md:px-8"
      >
        {Children.map(children, (child) => (
          <li className="flex shrink-0">{child}</li>
        ))}
      </ul>
    </section>
  );
}
