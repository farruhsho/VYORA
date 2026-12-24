import { Module } from '@nestjs/common';
import { MediaModule } from '../../media/media.module';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { StudioStoryModule } from '../story/studio-story.module';
import { AssemblyHandler } from './assembly.handler';
import { FilmJobEvents } from './film-events';
import { FilmLimits } from './film-limits';
import { FilmPlans } from './film-plans.service';
import { FilmViews } from './film-views';
import { FilmsController } from './films.controller';
import { FilmsService } from './films.service';

/**
 * The film of an episode (layer 7 "studio"): its takes joined in the order of the script by the render job
 * `EPISODE_ASSEMBLY`, on this computer and for free. Design: docs/design/one-prompt/join.md.
 */
@Module({
  imports: [MediaModule, StudioCoreModule, StudioStoryModule],
  controllers: [FilmsController],
  providers: [AssemblyHandler, FilmJobEvents, FilmLimits, FilmPlans, FilmViews, FilmsService],
})
export class StudioTimelineModule {}
