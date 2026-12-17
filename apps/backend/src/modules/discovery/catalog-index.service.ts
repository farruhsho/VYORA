import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { CATALOG_TAG } from '../catalog/catalog.service';
import type {
  CollectionView,
  EpisodeView,
  GenreView,
  HomeRailView,
  LanguageView,
  SeriesView,
} from '../catalog/catalog.types';

/** Together with the copies in `catalog` a title is gone everywhere within a minute (J-48). */
const TTL_SECONDS = 30;
const PAGE = 100;
const LAST_EPISODE = 10_000;
const PARALLEL = 8;

interface CollectionDates {
  startsAt: Date | null;
  endsAt: Date | null;
  updatedAt: Date;
}

/**
 * The published catalog in memory, one copy per language of the texts. Lists of this module are filters and orders of this
 * copy, so a page of the home screen, the feed or a genre costs no query of its own. Nobody may change what it returns.
 * What `catalog` already keeps itself is only passed on.
 */
@Injectable()
export class CatalogIndex {
  constructor(
    private readonly catalog: CatalogReadService,
    private readonly cache: CacheService,
    private readonly prisma: PrismaService,
  ) {}

  /** Newest first. */
  series(locale: string): Promise<readonly SeriesView[]> {
    return this.keep(`series:${locale}`, async () => {
      const all: SeriesView[] = [];
      let cursor: string | null = null;
      do {
        const page: Awaited<ReturnType<CatalogReadService['publishedSeries']>> =
          await this.catalog.publishedSeries({ sort: 'NEW', cursor, limit: PAGE, locale });
        all.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor !== null);
      return all;
    });
  }

  /** Also titles that are announced and have no episode yet, which no list shows. */
  seriesByIds(ids: readonly string[], locale: string): Promise<Map<string, SeriesView>> {
    return this.catalog.seriesByIds(ids, locale);
  }

  /** Published episodes of a series in order, without trailers. */
  episodes(seriesId: string, locale: string): Promise<readonly EpisodeView[]> {
    return this.keep(`episodes:${seriesId}:${locale}`, () =>
      this.catalog.episodesOf(seriesId, { from: 1, to: LAST_EPISODE }, locale),
    );
  }

  async episodesOfMany(
    seriesIds: readonly string[],
    locale: string,
  ): Promise<Map<string, readonly EpisodeView[]>> {
    const found = new Map<string, readonly EpisodeView[]>();
    for (let start = 0; start < seriesIds.length; start += PARALLEL) {
      const part = seriesIds.slice(start, start + PARALLEL);
      const lists = await Promise.all(part.map((id) => this.episodes(id, locale)));
      part.forEach((id, index) => found.set(id, lists[index]!));
    }
    return found;
  }

  genres(locale: string): Promise<readonly GenreView[]> {
    return this.catalog.genres(locale);
  }

  /** Collections that run now. The countries are checked by the caller. */
  collections(locale: string): Promise<readonly CollectionView[]> {
    return this.catalog.collections(locale);
  }

  /**
   * Start, end and last edit by slug, also of collections that do not run now: an ended one is GONE, a coming one is not
   * found. Belongs into `CollectionView`, which does not carry the dates yet.
   */
  collectionDates(): Promise<ReadonlyMap<string, CollectionDates>> {
    return this.keep('collection-dates', async () => {
      const rows = await this.prisma.collection.findMany({
        where: { isActive: true },
        select: { slug: true, startsAt: true, endsAt: true, updatedAt: true },
      });
      return new Map(rows.map(({ slug, ...dates }) => [slug, dates]));
    });
  }

  languages(): Promise<readonly LanguageView[]> {
    return this.catalog.languages();
  }

  homeRails(locale: string): Promise<readonly HomeRailView[]> {
    return this.catalog.homeRails(locale);
  }

  private keep<T>(key: string, load: () => Promise<T>): Promise<T> {
    return this.cache.wrap(`discovery:${key}`, TTL_SECONDS, load, [CATALOG_TAG]);
  }
}
