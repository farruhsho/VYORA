import type { ContentType } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type {
  CollectionView,
  EpisodeView,
  GenreView,
  HomeRailView,
  LanguageView,
  SeriesView,
} from './catalog.types';

export interface PublishedSeriesQuery {
  genreSlug?: string | undefined;
  collectionSlug?: string | undefined;
  languageCode?: string | undefined;
  contentType?: ContentType | undefined;
  sort: 'NEW' | 'TITLE';
  cursor: string | null;
  limit: number;
  locale: string;
}

@Injectable()
export class CatalogReadService {
  /** `slug` can be the internal handle or any public slug: the short id at its end decides (NAVIGATION 5.1). */
  async seriesBySlug(_slug: string, _locale?: string): Promise<SeriesView | null> {
    throw new Error('The body of this method is being written');
  }
  async seriesByIds(_ids: readonly string[], _locale: string): Promise<Map<string, SeriesView>> {
    throw new Error('The body of this method is being written');
  }
  async publishedSeries(
    _q: PublishedSeriesQuery,
  ): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    throw new Error('The body of this method is being written');
  }
  async searchTitles(_q: {
    text: string;
    locale: string;
    cursor: string | null;
    limit: number;
  }): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    throw new Error('The body of this method is being written');
  }
  /** Published episodes by their position in the series, both ends included. */
  async episodesOf(
    _seriesId: string,
    _range: { from: number; to: number },
    _locale: string,
  ): Promise<EpisodeView[]> {
    throw new Error('The body of this method is being written');
  }
  /** Published episodes and trailers. Unknown and hidden ids are missing in the answer. */
  async episodesByIds(_ids: readonly string[], _locale: string): Promise<Map<string, EpisodeView>> {
    throw new Error('The body of this method is being written');
  }
  async genres(_locale: string): Promise<GenreView[]> {
    throw new Error('The body of this method is being written');
  }
  async collections(_locale: string): Promise<CollectionView[]> {
    throw new Error('The body of this method is being written');
  }
  async homeRails(_locale: string): Promise<HomeRailView[]> {
    throw new Error('The body of this method is being written');
  }
  /** Enabled languages with the number of published series that have tracks in them. */
  async languages(): Promise<LanguageView[]> {
    throw new Error('The body of this method is being written');
  }
}
