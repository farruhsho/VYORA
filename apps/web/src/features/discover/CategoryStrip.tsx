'use client';

import type { CatalogGenre, HomeRail } from '@platform/contracts';
import Link from 'next/link';
import { LinkPending } from '@/components/media/LinkPending';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { categoryLook } from './categories';

export interface Category {
  /** `top`, `new`, `films`, `all` or the slug of a genre: it picks the colour and the icon. */
  key: string;
  label: string;
  href: string;
  /** Titles in it, when known. */
  count?: number;
}

/**
 * The coloured row of categories under the top of the home and the catalog. It lists only what has titles: the genres
 * come from the catalog, which leaves out a genre without a published title, and the other entries from rails that
 * have items.
 */
export function CategoryStrip({ categories }: { categories: readonly Category[] }) {
  const { t, format } = useI18n();
  if (categories.length === 0) return null;
  return (
    <nav aria-label={t('viewer.categories')} className="min-w-0" data-testid="app-category-strip">
      <ul className="no-scrollbar flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 py-1 md:scroll-px-8 md:gap-3 md:px-8">
        {categories.map(({ key, label, href, count }) => {
          const { icon: Icon, style } = categoryLook(key);
          return (
            <li key={key} className="flex shrink-0 snap-start">
              <Link
                href={href}
                style={style}
                data-category={key}
                className="group relative flex h-16 w-max max-w-56 min-w-34 flex-col justify-between overflow-hidden rounded-xl bg-linear-135 from-(--from) to-(--to) px-3 py-2.5 text-white shadow-sm outline-offset-4 transition-[filter,transform] duration-(--vy-duration-fast) hover:brightness-110 active:scale-[0.97] md:h-18 md:min-w-40"
              >
                <LinkPending />
                {/* A large faint copy of the icon gives every tile its own picture without an image. */}
                <Icon
                  aria-hidden
                  strokeWidth={1.5}
                  className="pointer-events-none absolute -end-2 -bottom-3 size-14 rotate-[-12deg] opacity-20 md:size-16"
                />
                <Icon aria-hidden className="size-4.5 drop-shadow-sm" strokeWidth={2.25} />
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate text-label-lg font-semibold" dir="auto">
                    {label}
                  </span>
                  {count !== undefined && (
                    <>
                      <span aria-hidden className="shrink-0 text-caption text-white/80">
                        {format.number(count)}
                      </span>
                      <span className="sr-only">, {t('viewer.titleCount', { n: count })}</span>
                    </>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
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
