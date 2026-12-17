import type { SeriesCard, SeriesDetails } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { cache } from 'react';
import { cached, publicApi } from '@/lib/api/server';
import { orNotFound } from '@/lib/seo/catalogPage';

/** The public series page. Metadata and page share one call. */
export const loadSeries = cache(async (slug: string, locale: string): Promise<SeriesDetails> => {
  const api = await publicApi({ catalog: catalogRoutes });
  return orNotFound(api.catalog.getSeries({ params: { slug }, query: { locale } }, cached()));
});

/** An extra of the page: without it the page is still complete. */
export async function loadRelated(seriesId: string, locale: string): Promise<SeriesCard[]> {
  const api = await publicApi({ catalog: catalogRoutes });
  try {
    const { items } = await api.catalog.listRelatedSeries(
      { params: { seriesId }, query: { locale } },
      cached(),
    );
    return items;
  } catch {
    return [];
  }
}
