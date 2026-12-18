import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EngagementModule } from '../engagement/engagement.module';
import { SERIES_SHELF } from '../engagement/engagement.types';
import { UsersModule } from '../users/users.module';
import { BrowseService } from './browse.service';
import { Cards } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { CountersHandler } from './counters.job';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryData } from './discovery.data';
import { AffinityService } from './feed/affinity.service';
import { FeedController } from './feed/feed.controller';
import { FeedFeedbackService } from './feed/feed-feedback.service';
import { FeedRanking } from './feed/feed-ranking.service';
import { FeedService } from './feed/feed.service';
import { RankingConfigs } from './feed/ranking-config.service';
import { LockStates } from './lock-states.service';
import { PopularityService } from './popularity/popularity.service';
import { DailySeriesStats, SeriesStats } from './popularity/series-stats';
import { Rails } from './rails.service';
import { SearchService } from './search.service';
import { SeriesService } from './series.service';
import { SeriesShelf } from './shelf.service';
import { StartService } from './start.service';
import { Viewers } from './viewers.service';
import { PlaybackWatchRecords, WatchRecords } from './watching/watch-records';
import { WatchStates } from './watching/watch-state.service';

/** Feed, home, browsing, search and series pages (layer 7). Reads the catalog, writes only what people told the feed. */
@Module({
  imports: [AnalyticsModule, AuthModule, UsersModule, CatalogModule, AccessModule, EngagementModule],
  controllers: [DiscoveryController, FeedController],
  providers: [
    AffinityService,
    BrowseService,
    Cards,
    CatalogIndex,
    CountersHandler,
    DiscoveryData,
    FeedFeedbackService,
    FeedRanking,
    FeedService,
    LockStates,
    PopularityService,
    Rails,
    RankingConfigs,
    SearchService,
    SeriesService,
    SeriesShelf,
    StartService,
    Viewers,
    WatchStates,
    { provide: SERIES_SHELF, useExisting: SeriesShelf },
    { provide: SeriesStats, useClass: DailySeriesStats },
    { provide: WatchRecords, useClass: PlaybackWatchRecords },
  ],
})
export class DiscoveryModule {}
