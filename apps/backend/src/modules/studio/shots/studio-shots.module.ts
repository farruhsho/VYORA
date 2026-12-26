import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { PromptSafetyService } from '../../ai/prompt-safety.service';
import { MediaModule } from '../../media/media.module';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { StudioStoryModule } from '../story/studio-story.module';
import { ShotAccess } from './shot-access';
import { ShotsController } from './shots.controller';
import { ShotsJobEvents } from './shots-events';
import { ShotsGenerationService } from './shots-generation.service';
import { ShotsTakesService } from './shots-takes.service';
import { ShotsService } from './shots.service';

/**
 * The shots slice of the Creator Studio (W4-4, layer 7 "studio"): shots, their prompt and frames, takes, the choice of a
 * take and the generation of shots and scenes through the AI gateway, after the gates G1 and G2 are checked here.
 *
 * `PromptSafetyService` is provided here as well, because AiModule does not export it; it only reads the safety rules,
 * so a second instance is harmless. Drop it from `providers` once AiModule exports it.
 */
@Module({
  imports: [AiModule, MediaModule, StudioCoreModule, StudioStoryModule],
  controllers: [ShotsController],
  providers: [
    PromptSafetyService,
    ShotAccess,
    ShotsGenerationService,
    ShotsJobEvents,
    ShotsService,
    ShotsTakesService,
  ],
  exports: [ShotsGenerationService, ShotsTakesService],
})
export class StudioShotsModule {}
