import { Module } from '@nestjs/common';
import { CatalogModule } from '../../catalog/catalog.module';
import { MediaModule } from '../../media/media.module';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { StoryAccess } from './story-access';
import { StoryCarryOver } from './story-carry-over.service';
import { StoryController } from './story.controller';
import { StoryEpisodesService } from './story-episodes.service';
import { StoryGatesService } from './story-gates.service';
import { StoryProjectsService } from './story-projects.service';
import { StoryScenesService } from './story-scenes.service';
import { StoryScriptsService } from './story-scripts.service';
import { StoryViews } from './story-views';

/**
 * The story subset of the Creator Studio (W4-2, layer 7 "studio"): projects with the sandbox convention, episodes,
 * script drafts and versions, hand-made scenes, the pipeline view and the decisions of gates G1 and G4.
 * It registers the artifact sources SCRIPT_VERSION and SCENE with studio-core.
 */
@Module({
  imports: [CatalogModule, MediaModule, StudioCoreModule],
  controllers: [StoryController],
  providers: [
    StoryAccess,
    StoryCarryOver,
    StoryEpisodesService,
    StoryGatesService,
    StoryProjectsService,
    StoryScenesService,
    StoryScriptsService,
    StoryViews,
  ],
  exports: [StoryAccess, StoryViews],
})
export class StudioStoryModule {}
