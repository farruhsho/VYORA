import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { BrowseService } from './browse.service';
import { SearchService } from './search.service';
import { SeriesService } from './series.service';
import { StartService } from './start.service';

const api = routes.catalog;

/** Public pages of the catalog. The feed has its own controller. */
@Controller()
export class DiscoveryController {
  constructor(
    private readonly start: StartService,
    private readonly browse: BrowseService,
    private readonly searching: SearchService,
    private readonly seriesPages: SeriesService,
  ) {}

  // ---- start ----

  @Route(api.getAppConfig)
  appConfig() {
    return this.start.appConfig();
  }

  @Route(api.getLanding)
  landing(@Input() { query }: RouteInput<typeof api.getLanding>) {
    return this.start.landing(query.locale);
  }

  @Route(api.getHome)
  home(@Input() { query }: RouteInput<typeof api.getHome>) {
    return this.start.home(query.locale);
  }

  // ---- browsing ----

  @Route(api.listTrending)
  trending(@Input() { query }: RouteInput<typeof api.listTrending>) {
    return this.browse.trending(query);
  }

  @Route(api.listSeries)
  list(@Input() { query }: RouteInput<typeof api.listSeries>) {
    return this.browse.series(query);
  }

  @Route(api.listGenres)
  genres(@Input() { query }: RouteInput<typeof api.listGenres>) {
    return this.browse.genres(query.locale);
  }

  @Route(api.getGenre)
  genre(@Input() { params, query }: RouteInput<typeof api.getGenre>) {
    return this.browse.genre(params.slug, query);
  }

  @Route(api.listCollections)
  collections(@Input() { query }: RouteInput<typeof api.listCollections>) {
    return this.browse.collections(query.locale);
  }

  @Route(api.getCollection)
  collection(@Input() { params, query }: RouteInput<typeof api.getCollection>) {
    return this.browse.collection(params.slug, query);
  }

  @Route(api.listLanguages)
  languages() {
    return this.browse.languages();
  }

  @Route(api.getLanguage)
  language(@Input() { params, query }: RouteInput<typeof api.getLanguage>) {
    return this.browse.language(params.languageCode, query.locale);
  }

  // ---- search ----

  @Route(api.search)
  search(@Input() { query }: RouteInput<typeof api.search>) {
    return this.searching.search(query);
  }

  @Route(api.suggestSearch)
  suggest(@Input() { query }: RouteInput<typeof api.suggestSearch>) {
    return this.searching.suggest(query);
  }

  // ---- series and episodes ----

  @Route(api.getSeries)
  series(@Input() { params, query }: RouteInput<typeof api.getSeries>) {
    return this.seriesPages.details(params.slug, query.locale);
  }

  @Route(api.getSeriesViewerState)
  viewerState(@Input() { params }: RouteInput<typeof api.getSeriesViewerState>) {
    return this.seriesPages.viewerState(params.seriesId);
  }

  @Route(api.listEpisodes)
  episodes(@Input() { params, query }: RouteInput<typeof api.listEpisodes>) {
    return this.seriesPages.episodes(params.seriesId, query);
  }

  @Route(api.listRelatedSeries)
  related(@Input() { params, query }: RouteInput<typeof api.listRelatedSeries>) {
    return this.seriesPages.related(params.seriesId, query);
  }

  @Route(api.getEpisodePage)
  episodePage(@Input() { params, query }: RouteInput<typeof api.getEpisodePage>) {
    return this.seriesPages.episodePage(params.slug, params.episodeNumber, query.locale);
  }
}
