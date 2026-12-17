import { Injectable } from '@nestjs/common';
import type { PlaybackClaims, StreamSource, VideoAssetView } from './media.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class StreamService {
  /** A cut that can be played. Null when it does not exist or is not READY. */
  video(videoAssetId: string): Promise<VideoAssetView | null> {
    return open();
  }
  /**
   * Addresses for an allowed viewer. Signs the claims, so `playback` needs no key of its own. `claims.pv` lists finished
   * tracks that are not published.
   */
  source(video: VideoAssetView, claims: PlaybackClaims): Promise<StreamSource> {
    return open();
  }
}
