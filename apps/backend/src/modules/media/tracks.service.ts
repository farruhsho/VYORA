import { Injectable } from '@nestjs/common';
import type { TrackState } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import type { CreateTrackVersion, PublishedTracks, TrackRef, TrackTransitionActor } from './media.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class TracksService {
  createVersion(tx: Tx, cmd: CreateTrackVersion): Promise<{ trackId: string; version: number }> {
    return open();
  }
  transition(tx: Tx, track: TrackRef, to: TrackState, by: TrackTransitionActor): Promise<void> {
    return open();
  }
  /** Sound and captions in the original language go live with the approval of the episode itself (G8). */
  publishOriginal(tx: Tx, episodeId: string, approvedById: string | null): Promise<void> {
    return open();
  }
  /** What viewers can choose, per episode. An episode without published tracks is missing. */
  published(episodeIds: readonly string[]): Promise<Map<string, PublishedTracks>> {
    return open();
  }
}
