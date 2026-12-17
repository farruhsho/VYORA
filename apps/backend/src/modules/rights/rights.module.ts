import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { ASSET_RIGHTS } from '../media/media.types';
import { RightsController } from './rights.controller';
import { RightsService } from './rights.service';

/** Where files come from and what their licence allows (layer 3). */
@Module({
  imports: [MediaModule],
  controllers: [RightsController],
  providers: [RightsService, { provide: ASSET_RIGHTS, useExisting: RightsService }],
  exports: [RightsService],
})
export class RightsModule {}
