'use client';

import type { EpisodeListItem } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery } from '@tanstack/react-query';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';

const api = apiFor({ catalog: catalogRoutes });
const PAGE = 200;

export interface Episodes {
  items: EpisodeListItem[];
  totalCount: number;
  freeEpisodeCount: number;
}

/** Every published episode with what this person may do with it. The longest series need more than one request. */
export function useEpisodes(seriesId: string, enabled = true) {
  const { locale } = useI18n();
  const { ready } = useSession();
  return useQuery<Episodes>({
    queryKey: ['series', 'episodes', seriesId, locale.code],
    enabled: ready && enabled,
    queryFn: async ({ signal }) => {
      const load = (cursor?: string) =>
        api.catalog.listEpisodes(
          { params: { seriesId }, query: { locale: locale.code, limit: PAGE, cursor } },
          { signal },
        );
      let page = await load();
      const { totalCount, freeEpisodeCount } = page;
      const items = [...page.items];
      while (page.nextCursor && items.length < totalCount) {
        page = await load(page.nextCursor);
        items.push(...page.items);
      }
      return { items, totalCount, freeEpisodeCount };
    },
  });
}
