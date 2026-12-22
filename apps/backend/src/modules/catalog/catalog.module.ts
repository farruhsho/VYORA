import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { EPISODE_DIRECTORY } from '../media/media.types';
import { AdminViews } from './admin-views';
import { CatalogReadService } from './catalog-read.service';
import { CatalogService } from './catalog.service';
import { EpisodeContentListeners, PublicationChecks } from './catalog.types';
import { ContentScope } from './content-scope';
import { EpisodeDirectory } from './episode-directory.service';
import { EpisodesController } from './episodes.controller';
import { EpisodesService } from './episodes.service';
import { HomeRailsService } from './home-rails.service';
import { LanguagesAdminController } from './languages-admin.controller';
import { LanguagesAdminService } from './languages-admin.service';
import { LicenceExpiryHandler, LicenceWarningHandler, LicencedEpisodes } from './licences.handler';
import { PublishDueHandler } from './publish-due.handler';
import { PublishingQueueService } from './publishing-queue.service';
import { SeriesController } from './series.controller';
import { SeriesService } from './series.service';
import { TaxonomyController } from './taxonomy.controller';
import { TaxonomyService } from './taxonomy.service';

/** Series, films, episodes, taxonomy, home rails and the state of publication (layer 3). */
@Module({
  imports: [MediaModule],
  controllers: [SeriesController, EpisodesController, TaxonomyController, LanguagesAdminController],
  providers: [
    AdminViews,
    CatalogReadService,
    CatalogService,
    ContentScope,
    EpisodeContentListeners,
    EpisodesService,
    HomeRailsService,
    LanguagesAdminService,
    LicenceExpiryHandler,
    LicenceWarningHandler,
    LicencedEpisodes,
    PublicationChecks,
    PublishDueHandler,
    PublishingQueueService,
    SeriesService,
    TaxonomyService,
    { provide: EPISODE_DIRECTORY, useClass: EpisodeDirectory },
  ],
  exports: [
    CatalogReadService,
    CatalogService,
    ContentScope,
    EpisodeContentListeners,
    EpisodesService,
    PublicationChecks,
    PublishingQueueService,
    EPISODE_DIRECTORY,
  ],
})
export class CatalogModule {}
