import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { RightsService } from './rights.service';

/** Where files come from and what their licence allows (layer 3). */
@Module({ imports: [MediaModule], providers: [RightsService], exports: [RightsService] })
export class RightsModule {}
