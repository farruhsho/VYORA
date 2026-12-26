import { Module } from '@nestjs/common';
import { EpisodeMediaController } from './episode-media.controller';
import { EpisodeMediaService } from './episode-media.service';
import { MediaTools } from './ffmpeg/media-tools';
import { FilesService } from './files.service';
import { PurgeJob, RenderJobRunner, ScanJob, SweepJob } from './jobs/media.jobs';
import { MediaAssetsService } from './media-assets.service';
import { MediaGateController } from './media-gate.controller';
import { MediaController } from './media.controller';
import { RenderHandlers } from './media.types';
import { QcService } from './qc.service';
import { RenderService } from './render.service';
import { AudioPackageHandler } from './render/audio-package.handler';
import { EpisodePictures } from './render/episode-pictures.service';
import { PreviewClipHandler, ThumbnailsHandler } from './render/pictures.handler';
import { QcAnalysisHandler } from './render/qc-analysis.handler';
import { RenderRequests } from './render/render-requests.service';
import { SubtitlePackageHandler } from './render/subtitle-package.handler';
import { VideoPackageHandler } from './render/video-package.handler';
import { StreamService } from './stream.service';
import { TracksService } from './tracks.service';
import { FileAccessService } from './upload/file-access.service';
import { FileInspector } from './upload/inspector';
import { IntakeService } from './upload/intake.service';
import { MalwareScanner } from './upload/malware-scanner';
import { UploadsService } from './upload/uploads.service';

/** Files, encodes, tracks and the protected stream (layer 2). */
@Module({
  controllers: [MediaController, EpisodeMediaController, MediaGateController],
  providers: [
    // Files
    FileAccessService,
    FileInspector,
    FilesService,
    IntakeService,
    MalwareScanner,
    MediaAssetsService,
    MediaTools,
    UploadsService,
    // Encodes
    AudioPackageHandler,
    EpisodePictures,
    PreviewClipHandler,
    QcAnalysisHandler,
    RenderHandlers,
    RenderRequests,
    RenderService,
    SubtitlePackageHandler,
    ThumbnailsHandler,
    VideoPackageHandler,
    // Episodes and viewers
    EpisodeMediaService,
    QcService,
    StreamService,
    TracksService,
    // Jobs
    PurgeJob,
    RenderJobRunner,
    ScanJob,
    SweepJob,
  ],
  exports: [
    EpisodeMediaService,
    EpisodePictures,
    MediaAssetsService,
    MediaTools,
    QcService,
    RenderHandlers,
    RenderService,
    StreamService,
    TracksService,
  ],
})
export class MediaModule {}
