import { Module } from '@nestjs/common';
import { PROJECT_SCOPE } from '../../kernel/ports/ports';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { RightsModule } from '../rights/rights.module';
import { EpisodeGates } from './episode-gates';
import { GatesService } from './gates.service';
import { ProjectsService } from './projects.service';
import { RightsChecklistController } from './rights-checklist.controller';
import { RightsChecklistService } from './rights-checklist.service';
import { ArtifactDependants, ArtifactSources } from './studio-core.types';

/** Productions, gates and rights checklists: what an approval means (layer 4). */
@Module({
  imports: [CatalogModule, MediaModule, RightsModule],
  controllers: [RightsChecklistController],
  providers: [
    ArtifactDependants,
    ArtifactSources,
    EpisodeGates,
    GatesService,
    ProjectsService,
    RightsChecklistService,
    { provide: PROJECT_SCOPE, useExisting: ProjectsService },
  ],
  exports: [
    ArtifactDependants,
    ArtifactSources,
    EpisodeGates,
    GatesService,
    ProjectsService,
    RightsChecklistService,
    PROJECT_SCOPE,
  ],
})
export class StudioCoreModule {}
