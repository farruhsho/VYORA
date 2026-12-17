import { Module } from '@nestjs/common';
import { CatalogReadService } from './catalog-read.service';
import { CatalogService } from './catalog.service';
import { PublicationChecks } from './catalog.types';

/** Series, films, episodes, taxonomy, home rails and the state of publication (layer 3). */
@Module({
  providers: [CatalogReadService, CatalogService, PublicationChecks],
  exports: [CatalogReadService, CatalogService, PublicationChecks],
})
export class CatalogModule {}
