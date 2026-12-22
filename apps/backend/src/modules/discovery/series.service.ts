import type {
  EpisodeList,
  EpisodeListQuery,
  EpisodePage,
  SeriesDetails,
  SeriesList,
  SeriesViewerState,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { ANONYMOUS } from '../../kernel/context/actor';
import { decodeCursor, encodeCursor } from '../../kernel/util/pagination';
import { iso, isoOrNull } from '../../kernel/util/time';
import { accessStateOf } from '../access/access-rules';
import { CatalogReadService } from '../catalog/catalog-read.service';
import type { EpisodeView, SeriesView } from '../catalog/catalog.types';
import { EngagementService } from '../engagement/engagement.service';
import { UsersService } from '../users/users.service';
import { matchesLanguages, unavailableBecause } from './audience';
import { Cards, episodeRef, trailer } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { FeedFeedbackService } from './feed/feed-feedback.service';
import { languageOf } from './languages';
import { listPage, type ListPosition } from './list-page';
import { LockStates } from './lock-states.service';
import { PopularityService } from './popularity/popularity.service';
import { Viewers, type DiscoveryViewer } from './viewers.service';
import { WatchStates, progressOf, resumeOf } from './watching/watch-state.service';

/** One series and its episodes (V08 to V10, V30, V31). */
@Injectable()
export class SeriesService {
  constructor(
    private readonly catalog: CatalogReadService,
    private readonly index: CatalogIndex,
    private readonly users: UsersService,
    private readonly viewers: Viewers,
    private readonly watching: WatchStates,
    private readonly locks: LockStates,
    private readonly engagement: EngagementService,
    private readonly feedback: FeedFeedbackService,
    private readonly popularity: PopularityService,
    private readonly cards: Cards,
  ) {}

  /** The same for everybody, so nothing is filtered or personal here. */
  async details(slug: string, locale?: string): Promise<SeriesDetails> {
    const viewer = await this.viewers.current(locale);
    const view = await this.bySlug(slug, viewer.locale);
    const [toCard, languages, counts] = await Promise.all([
      this.cards.mapper(),
      this.index.languages(),
      this.engagement.countsOf([view.id]),
    ]);
    const language = new Map(languages.map((item) => [item.code, languageOf(item)]));
    const { likes, favorites, follows } = counts.get(view.id)!;
    return {
      ...toCard(view),
      languages: {
        audio: view.audioLanguages.flatMap(({ code, isOriginal, isAiVoice }) => {
          const known = language.get(code);
          return known ? [{ ...known, isOriginal, isAiVoice }] : [];
        }),
        subtitles: view.subtitleLanguages.flatMap(({ code, isMachineTranslated }) => {
          const known = language.get(code);
          return known ? [{ ...known, isMachineTranslated }] : [];
        }),
      },
      tagline: view.tagline,
      synopsis: view.synopsis,
      textLanguage: view.textLanguage,
      isTextMachineTranslated: view.isTextMachineTranslated,
      originalLanguage: view.originalLanguage,
      freeEpisodeCount: view.freeEpisodeCount,
      aiDisclosure: view.aiDisclosure,
      trailer: trailer(view.trailer),
      // Approved posters of characters come with the character module (W4-2).
      characters: [],
      likeCount: likes,
      favoriteCount: favorites,
      followCount: follows,
      publishedAt: iso(view.publishedAt),
      latestEpisodePublishedAt: isoOrNull(view.latestEpisodePublishedAt),
      nextEpisodeAt: isoOrNull(view.nextEpisodeAt),
    };
  }

  async viewerState(seriesId: string): Promise<SeriesViewerState> {
    const viewer = await this.viewers.current();
    await this.requireAvailable(seriesId, viewer);
    const [states, isHidden, watched, episodes] = await Promise.all([
      this.engagement.stateOf(viewer.actor, [seriesId]),
      this.feedback.isHidden(viewer.actor, seriesId),
      this.watching.of(viewer.actor, [seriesId]),
      this.index.episodes(seriesId, viewer.locale),
    ]);
    return {
      ...states.get(seriesId)!,
      isHidden,
      resume: resumeOf(watched.get(seriesId), episodes)?.resume ?? null,
    };
  }

  async episodes(seriesId: string, query: EpisodeListQuery): Promise<EpisodeList> {
    const viewer = await this.viewers.current(query.locale);
    const view = await this.requireAvailable(seriesId, viewer);
    const all = await this.index.episodes(seriesId, viewer.locale);
    const after = decodeCursor(query.cursor)?.[0];
    const first = after === undefined ? (query.fromNumber ?? 1) : Number(after) + 1;
    const rows = all.filter(({ number }) => number! >= first).slice(0, query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const episodeIds = page.map(({ id }) => id);
    const [decisions, watched, likes, liked] = await Promise.all([
      this.locks.decide(viewer, episodeIds),
      this.watching.of(viewer.actor, [seriesId]),
      this.engagement.likesOfEpisodes(episodeIds),
      this.engagement.likedEpisodeIds(viewer.actor, episodeIds),
    ]);
    const progress = new Map(watched.get(seriesId)?.episodes.map((row) => [row.episodeId, row]));
    return {
      items: page.flatMap((episode) => {
        const decision = decisions.get(episode.id);
        // Went offline since the list was read.
        if (!decision) return [];
        return [
          {
            ...episodeRef(episode),
            seasonNumber: episode.seasonNumber,
            publishedAt: iso(episode.publishedAt),
            access: accessStateOf(decision),
            progress: progressOf(progress.get(episode.id)),
            likeCount: likes.get(episode.id)!,
            isLiked: liked.has(episode.id),
          },
        ];
      }),
      nextCursor: rows.length > page.length && last ? encodeCursor([last.number, last.id]) : null,
      totalCount: all.length,
      freeEpisodeCount: view.freeEpisodeCount,
    };
  }

  /** Titles that share genres: the primary genre counts twice, then the popular ones come first. */
  async related(
    seriesId: string,
    query: ListPosition & { locale?: string | undefined },
  ): Promise<SeriesList> {
    const viewer = await this.viewers.current(query.locale);
    const view = (await this.index.seriesByIds([seriesId], viewer.locale)).get(seriesId);
    if (!view) throw notFound('series');
    const [primary, ...others] = view.genres.map(({ id }) => id);
    const closeness = (other: SeriesView): number =>
      other.genres.reduce((sum, { id }) => sum + (id === primary ? 2 : others.includes(id) ? 1 : 0), 0);
    const candidates = (await this.viewers.visible(viewer)).filter(
      (other) =>
        other.id !== seriesId && closeness(other) > 0 && matchesLanguages(other, {}, viewer.contentLanguages),
    );
    // The sort is stable, so equally close titles keep the order of popularity.
    const sorted = (await this.popularity.sort(candidates)).sort((a, b) => closeness(b) - closeness(a));
    return listPage(sorted, query, ({ id }) => id, await this.cards.mapper());
  }

  async episodePage(slug: string, episodeNumber: number, locale?: string): Promise<EpisodePage> {
    const viewer = await this.viewers.current(locale);
    const view = await this.bySlug(slug, viewer.locale);
    const all = await this.index.episodes(view.id, viewer.locale);
    const place = all.findIndex(({ number }) => number === episodeNumber);
    const episode = all[place];
    if (!episode) throw notFound('episode');
    const [toCard, likes, isFree, topRankOf] = await Promise.all([
      this.cards.mapper(),
      this.engagement.likesOfEpisodes([episode.id]),
      this.isFreeForEverybody(episode.id),
      this.popularity.topRanker(viewer.locale),
    ]);
    const neighbour = (other: EpisodeView | undefined) => (other ? episodeRef(other) : null);
    return {
      series: toCard(view),
      seriesSynopsis: view.synopsis,
      episode: {
        ...episodeRef(episode),
        seasonNumber: episode.seasonNumber,
        publishedAt: iso(episode.publishedAt),
        isAiGenerated: episode.isAiGenerated,
        likeCount: likes.get(episode.id)!,
      },
      isFree,
      recap: episode.synopsis,
      textLanguage: episode.textLanguage,
      isTextMachineTranslated: episode.isTextMachineTranslated,
      // The text of published subtitles is behind `media`, which has no method for it yet.
      transcriptExcerpt: null,
      previous: neighbour(all[place - 1]),
      next: neighbour(all[place + 1]),
      topRank: topRankOf(view),
    };
  }

  private async bySlug(slug: string, locale: string): Promise<SeriesView> {
    const view = await this.catalog.seriesBySlug(slug, locale);
    if (!view) throw notFound('series');
    return view;
  }

  /** The reason why a title is not available is told, unlike for a title that does not exist (V08). */
  private async requireAvailable(seriesId: string, viewer: DiscoveryViewer): Promise<SeriesView> {
    const view = (await this.index.seriesByIds([seriesId], viewer.locale)).get(seriesId);
    if (!view) throw notFound('series');
    const reason = unavailableBecause(view, viewer);
    if (reason) throw new AppError(reason);
    return view;
  }

  /** What somebody without an account and from an unknown place gets: only that may be indexed (V31). */
  private async isFreeForEverybody(episodeId: string): Promise<boolean> {
    const anybody = await this.users.viewerContext(ANONYMOUS, null);
    const decision = (await this.locks.decide(anybody, [episodeId])).get(episodeId);
    return decision?.status === 'ALLOW';
  }
}
