import type {
  CatalogImage,
  EpisodeRef,
  SeriesBadge,
  SeriesCard,
  SeriesRef,
  SeriesTrailer,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { DAY, iso } from '../../kernel/util/time';
import type { EpisodeView, ImageView, SeriesView, TrailerView } from '../catalog/catalog.types';
import { PopularityService } from './popularity/popularity.service';

/** The same two weeks that make a title "new" for the feed (BR-901). */
export const NEW_FOR_MS = 14 * DAY;
const HOT_PLACES = 10;

export type ToCard = (view: SeriesView) => SeriesCard;

/** Turns titles into the cards of every list. The badges are chosen here, so all screens agree. */
@Injectable()
export class Cards {
  private readonly logger = new Logger(Cards.name);

  constructor(
    private readonly clock: Clock,
    private readonly popularity: PopularityService,
  ) {}

  async mapper(): Promise<ToCard> {
    const hot = await this.hotIds();
    const now = this.clock.now().getTime();
    return (view) => ({
      ...seriesRef(view),
      cover: image(view.cover),
      genres: view.genres.map(({ slug, name }) => ({ slug, name })),
      rating: view.rating,
      completion: view.completion,
      episodeCount: view.publishedEpisodeCount,
      accessTier: view.accessTier,
      badges: badgesOf(view, { isHot: hot.has(view.id), now }),
      audioLanguages: view.audioLanguages.map(({ code }) => code),
      subtitleLanguages: view.subtitleLanguages.map(({ code }) => code),
    });
  }

  /** Only real viewers make a title hot. A missing badge is no reason to fail a page. */
  private async hotIds(): Promise<Set<string>> {
    try {
      const { ranking, scores, computedAt } = await this.popularity.current();
      const hot = computedAt === null ? [] : ranking.slice(0, HOT_PLACES);
      return new Set(hot.filter(({ seriesId }) => scores[seriesId]! > 0).map(({ seriesId }) => seriesId));
    } catch (error) {
      this.logger.warn({ err: error }, 'The badges are shown without popularity');
      return new Set();
    }
  }
}

/** At most two. What a title costs comes first. */
function badgesOf(view: SeriesView, { isHot, now }: { isHot: boolean; now: number }): SeriesBadge[] {
  const isFree =
    view.contentType === 'SERIES' &&
    view.accessTier === 'STANDARD' &&
    view.publishedEpisodeCount > 0 &&
    view.freeEpisodeCount >= view.publishedEpisodeCount;
  const badges: SeriesBadge[] = [
    ...(view.accessTier === 'PREMIUM_ONLY' ? (['PREMIUM'] as const) : []),
    ...(isFree ? (['FREE'] as const) : []),
    ...(isHot ? (['HOT'] as const) : []),
    ...(now - view.publishedAt.getTime() <= NEW_FOR_MS ? (['NEW'] as const) : []),
  ];
  return badges.slice(0, 2);
}

export const seriesRef = (view: SeriesView): SeriesRef => ({
  id: view.id,
  contentType: view.contentType,
  slug: view.slug,
  title: view.title,
  poster: image(view.poster),
  isAiGenerated: view.isAiGenerated,
});

export const image = (view: ImageView | null): CatalogImage | null =>
  view && {
    url: view.url,
    width: view.width,
    height: view.height,
    dominantColor: view.dominantColor,
    focus: view.focus,
  };

/** Only for episodes of `CatalogIndex.episodes`, which all have a position in the series. */
export const episodeRef = (view: EpisodeView): EpisodeRef => ({
  id: view.id,
  number: view.number!,
  title: view.title,
  durationMs: view.durationMs,
  thumbnail: image(view.thumbnail),
});

/** `contentUrl` stays empty: a public trailer file is made with the brand assets (W5-1), streams need a token. */
export const trailer = (view: TrailerView | null): SeriesTrailer | null =>
  view && {
    episodeId: view.episodeId,
    title: view.title,
    durationMs: view.durationMs,
    poster: image(view.poster),
    publishedAt: iso(view.publishedAt),
    contentUrl: null,
  };
