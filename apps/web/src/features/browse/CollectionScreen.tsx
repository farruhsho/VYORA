'use client';

import type { CatalogCollectionPage } from '@platform/contracts';
import Link from 'next/link';
import { useEffect } from 'react';
import { LinkPending } from '@/components/media/LinkPending';
import { MediaImage } from '@/components/media/MediaImage';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { EmptyState } from '@/components/ui/EmptyState';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { COLLECTION_PAGE } from './filters';
import { CollectionList, Intro, PageLinks, type IntroText } from './links';
import { PageHead } from './SeriesGrid';
import { browseApi, useBrowseFilters, usePersonal } from './useBrowse';

/** V07 and V33: titles that an editor put together, with the reason to watch each one. */
export function CollectionScreen({
  published,
  intro,
}: {
  published: CatalogCollectionPage;
  intro: IntroText | null;
}) {
  const { t, locale, path, format } = useI18n();
  const { filters, set } = useBrowseFilters();
  const { page, allLanguages } = filters;
  const { slug } = published.collection;
  const query = { locale: locale.code, limit: COLLECTION_PAGE, page, allLanguages };
  const { collection, items, related } = usePersonal(['collection', slug, query], published, (signal) =>
    browseApi.catalog.getCollection({ params: { slug }, query }, { signal }),
  );
  useEffect(() => track('category_view', { slug, type: 'COLLECTION' }), [slug]);
  const address = path(routes.collection(slug));

  return (
    <div className="pb-10">
      {collection.cover && (
        <div className="relative aspect-landscape max-h-[46svh] w-full overflow-hidden">
          <MediaImage image={collection.cover} alt="" sizes="100vw" className="*:object-[50%_25%]" priority />
        </div>
      )}
      <div className="px-4 md:px-8">
        <PageHead title={collection.title}>
          {collection.subtitle && (
            <p className="mt-2 text-body-lg" dir="auto">
              {collection.subtitle}
            </p>
          )}
          <p className="mt-2 text-body-sm text-fg-muted">
            {t('viewer.byEditors', { date: format.date(collection.updatedAt) })}
          </p>
        </PageHead>
        {intro && page === 1 && <Intro {...intro} />}

        {items.length > 0 ? (
          <ol className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-2" data-testid="app-collection">
            {items.map(({ series, editorNote }, position) => (
              <li key={series.id}>
                <Link
                  href={path(routes.series(series))}
                  onClick={() =>
                    track('home_item_click', { seriesId: series.id, railId: 'category', position })
                  }
                  className="group flex gap-4 rounded-frame outline-offset-4 md:gap-6"
                >
                  <span className="relative block aspect-poster w-28 shrink-0 self-start overflow-hidden rounded-frame bg-surface-2 transition-[filter] group-hover:brightness-110 md:w-36">
                    <LinkPending />
                    <MediaImage image={series.poster} alt="" sizes="(min-width: 840px) 144px, 112px" />
                  </span>
                  <span className="min-w-0 pt-1">
                    <span className="block type-title-lg" dir="auto">
                      {series.title}
                    </span>
                    <span className="mt-1 block text-body-sm text-fg-muted">
                      {[
                        series.genres[0]?.name,
                        series.contentType === 'FILM'
                          ? t('access.film')
                          : t('access.episodeCount', { n: series.episodeCount }),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {series.isAiGenerated && (
                      <span className="mt-0.5 block text-body-sm text-ai">{t('common.aiGenerated')}</span>
                    )}
                    {editorNote && (
                      <span className="mt-2 block text-body-md" dir="auto">
                        {editorNote}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            variant="no-results"
            title={t('viewer.noTitlesHere')}
            body={t('viewer.noTitlesBody')}
            action={{ label: t('viewer.allLanguages'), onClick: () => set({ all: '1', page: '' }) }}
          />
        )}
        <PageLinks
          page={page}
          pageCount={Math.ceil(collection.seriesCount / COLLECTION_PAGE)}
          hrefOf={(target) => (target > 1 ? `${address}?page=${target}` : address)}
        />

        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="mb-4 type-headline-md">{t('viewer.otherCollections')}</h2>
            <CollectionList collections={related} />
          </section>
        )}
        <div className="mt-10">
          <Breadcrumbs
            label={t('viewer.breadcrumbs')}
            items={[
              { label: t('viewer.discoverTitle'), href: path(routes.discover) },
              { label: t('viewer.tabExplore'), href: path(routes.explore) },
              { label: collection.title },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
