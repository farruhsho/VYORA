'use client';

import type { CatalogGenre, HomeRail } from '@platform/contracts';
import { clsx } from 'clsx';
import Link from 'next/link';
import { LinkPending } from '@/components/media/LinkPending';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

export interface Category {
  /** `top`, `new`, `films`, `all` or the slug of a genre. */
  key: string;
  label: string;
  href: string;
  /** Titles in it, when known. */
  count?: number;
}

/**
 * The row of categories: plain words, so the pictures of the titles carry the colour of the page. It lists only what has
 * titles: the genres come from the catalog, which leaves out a genre without a published title, and the other entries
 * from rails that have items.
 */
export function CategoryStrip({
  categories,
  current,
}: {
  categories: readonly Category[];
  /** The key of the page the row stands on. */
  current?: string;
}) {
  const { t, format } = useI18n();
  if (categories.length === 0) return null;
  return (
    <nav aria-label={t('viewer.categories')} className="min-w-0" data-testid="app-category-strip">
      <ul className="no-scrollbar flex snap-x scroll-px-1 overflow-x-auto px-1 md:scroll-px-5 md:px-5">
        {categories.map(({ key, label, href, count }) => (
          <li key={key} className="flex shrink-0 snap-start">
            <Link
              href={href}
              data-category={key}
              aria-current={key === current ? 'page' : undefined}
              className={clsx(
                'relative flex min-h-11 items-center gap-1.5 px-3 text-[0.9375rem] font-medium whitespace-nowrap transition-colors hover:text-fg',
                key === current
                  ? 'text-fg after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:bg-fg'
                  : 'text-fg-muted',
              )}
            >
              <LinkPending />
              <span dir="auto">{label}</span>
              {count !== undefined && (
                <>
                  <span aria-hidden className="text-caption text-fg-subtle tabular-nums">
                    {format.number(count)}
                  </span>
                  <span className="sr-only">, {t('viewer.titleCount', { n: count })}</span>
                </>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Genres in the order of the editors, each with its number of titles. */
export function genreCategories(genres: readonly CatalogGenre[], path: (href: string) => string): Category[] {
  return genres
    .filter(({ seriesCount }) => seriesCount > 0)
    .map(({ slug, name, seriesCount }) => ({
      key: slug,
      label: name,
      href: path(routes.genre(slug)),
      count: seriesCount,
    }));
}

/** Top, new and films: only when their rail on the home has titles, and to the same place as its "See all". */
export function railCategories(
  rails: readonly HomeRail[],
  t: (key: 'viewer.categoryTop' | 'viewer.categoryNew' | 'viewer.categoryFilms') => string,
  path: (href: string) => string,
): Category[] {
  const entries = [
    ['TOP_10', 'top', t('viewer.categoryTop')],
    ['NEW_RELEASES', 'new', t('viewer.categoryNew')],
    ['FILMS', 'films', t('viewer.categoryFilms')],
  ] as const;
  return entries.flatMap(([kind, key, label]) => {
    const rail = rails.find((one) => one.kind === kind && one.items.length > 0 && one.path);
    return rail?.path ? [{ key, label, href: path(rail.path) }] : [];
  });
}
