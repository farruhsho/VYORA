import { Module } from '@nestjs/common';
import { PromptSafetyService } from '../../ai/prompt-safety.service';
import { MediaModule } from '../../media/media.module';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { StudioStoryModule } from '../story/studio-story.module';
import { CharacterAccess } from './character-access';
import { CharacterReferencesService } from './character-references.service';
import { CharacterViews } from './character-views';
import { CharactersController } from './characters.controller';
import { CharactersService } from './characters.service';

/**
 * Characters of a project, called «Актёры» on the screens (brief 4, the smallest useful set): list, create, read, edit and
 * remove a character, and its pictures with one main picture per kind. Outfits, voices and approved looks (G2) wait.
 *
 * `PromptSafetyService` is provided here as in StudioShotsModule, because AiModule does not export it; it only reads the
 * safety rules.
 */
@Module({
  imports: [MediaModule, StudioCoreModule, StudioStoryModule],
  controllers: [CharactersController],
  providers: [
    PromptSafetyService,
    CharacterAccess,
    CharacterReferencesService,
    CharacterViews,
    CharactersService,
  ],
})
export class StudioCharactersModule {}
