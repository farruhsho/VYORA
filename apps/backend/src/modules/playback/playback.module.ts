import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { WATCHED_EPISODES } from '../access/access.types';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { UsersModule } from '../users/users.module';
import { ContinueService } from './continue.service';
import { HistoryService } from './history.service';
import { PlaybackReads } from './playback-reads.service';
import { PlaybackController } from './playback.controller';
import { PlaybackData } from './playback.data';
import { PlaybackService } from './playback.service';
import { ProgressService } from './progress.service';
import { StreamsService } from './streams.service';

/** Playback tokens, stream leases, progress and history (layer 6). */
@Module({
  imports: [AuthModule, UsersModule, AccessModule, CatalogModule, MediaModule, AnalyticsModule],
  controllers: [PlaybackController],
  providers: [
    ContinueService,
    HistoryService,
    PlaybackData,
    PlaybackReads,
    PlaybackService,
    ProgressService,
    StreamsService,
    { provide: WATCHED_EPISODES, useExisting: ProgressService },
  ],
  exports: [PlaybackService, ProgressService],
})
export class PlaybackModule {}
