import { Module } from '@nestjs/common';
import { CatalogModule } from '../../catalog/catalog.module';
import { MediaModule } from '../../media/media.module';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { ProductionCheck } from './production-check';
import { PublicationController } from './publication.controller';
import { PublicationService } from './publication.service';

/** The publishing queue and the decisions G6 and G8 of the panel (layer 7). */
@Module({
  imports: [CatalogModule, MediaModule, StudioCoreModule],
  controllers: [PublicationController],
  providers: [ProductionCheck, PublicationService],
})
export class PublicationModule {}
