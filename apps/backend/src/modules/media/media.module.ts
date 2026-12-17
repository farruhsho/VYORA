import { Module } from '@nestjs/common';
import { MediaAssetsService } from './media-assets.service';
import { RenderHandlers } from './media.types';
import { QcService } from './qc.service';
import { RenderService } from './render.service';
import { StreamService } from './stream.service';
import { TracksService } from './tracks.service';

/** Files, encodes, tracks and the protected stream (layer 2). */
@Module({
  providers: [MediaAssetsService, QcService, RenderHandlers, RenderService, StreamService, TracksService],
  exports: [MediaAssetsService, QcService, RenderHandlers, RenderService, StreamService, TracksService],
})
export class MediaModule {}
