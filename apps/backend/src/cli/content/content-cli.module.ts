import { Module } from '@nestjs/common';
import { AppModule } from '../../app.module';
import { AccessModule } from '../../modules/access/access.module';
import { CatalogModule } from '../../modules/catalog/catalog.module';
import { MediaModule } from '../../modules/media/media.module';
import { RightsModule } from '../../modules/rights/rights.module';
import { PublicationModule } from '../../modules/studio/publication/publication.module';
import { StudioCoreModule } from '../../modules/studio-core/studio-core.module';

/** The modules that an import goes through. */
export const CONTENT_MODULES = [
  MediaModule,
  CatalogModule,
  RightsModule,
  StudioCoreModule,
  PublicationModule,
  AccessModule,
];

@Module({ imports: [AppModule, ...CONTENT_MODULES] })
export class ContentCliModule {}
