import type { CompleteUploadRequest, CreateUploadRequest, UploadSession } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaKind } from '@prisma/client';
import type { UserActor } from '../../kernel/context/actor';
import type { Tx } from '../../prisma/prisma.service';
import type { ImageView, MediaAssetView } from './media.types';

/* eslint-disable @typescript-eslint/no-unused-vars -- signatures first, the bodies follow in this package */
const open = (): never => {
  throw new Error('Being written');
};

@Injectable()
export class MediaAssetsService {
  createUpload(actor: UserActor, req: CreateUploadRequest): Promise<UploadSession> {
    return open();
  }
  completeUpload(actor: UserActor, uploadId: string, parts: CompleteUploadRequest): Promise<void> {
    return open();
  }
  importGenerated(cmd: {
    url?: string;
    bytes?: Buffer;
    allowedHosts: readonly string[];
    kind: MediaKind;
    projectId: string | null;
    isTest: boolean;
  }): Promise<MediaAssetView> {
    return open();
  }
  /** FILE_QUARANTINED when the file is not READY. */
  requireReady(assetId: string, tx?: Tx): Promise<MediaAssetView> {
    return open();
  }
  views(assetIds: readonly string[]): Promise<Map<string, MediaAssetView>> {
    return open();
  }
  signedReadUrl(assetId: string, ttlSeconds: number): Promise<string> {
    return open();
  }
  /** Pictures for viewers (poster, cover): stable addresses. Unknown, deleted and unfinished files are missing. */
  images(assetIds: readonly string[], maxWidth?: number): Promise<Map<string, ImageView>> {
    return open();
  }
}
