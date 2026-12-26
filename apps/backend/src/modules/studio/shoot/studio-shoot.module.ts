import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { AuthModule } from '../../auth/auth.module';
import { MediaModule } from '../../media/media.module';
import { StudioShotsModule } from '../shots/studio-shots.module';
import { StudioStoryModule } from '../story/studio-story.module';
import { FilmPlans } from '../timeline/film-plans.service';
import { LastFrames } from './last-frame.service';
import { ShootJobEvents, StudioStageHandler } from './shoot-events';
import { ShootRunner } from './shoot-runner.service';
import { ShootsController } from './shoots.controller';
import { ShootsService } from './shoots.service';

/**
 * An episode shot scene after scene (layer 7 "studio", D-048): one yes for a list of takes, bought one after another, each
 * from the last frame of the one before. `FilmPlans` only reads the board, so a second instance is harmless.
 */
@Module({
  imports: [AiModule, AuthModule, MediaModule, StudioShotsModule, StudioStoryModule],
  controllers: [ShootsController],
  providers: [FilmPlans, LastFrames, ShootJobEvents, ShootRunner, ShootsService, StudioStageHandler],
})
export class StudioShootModule {}
