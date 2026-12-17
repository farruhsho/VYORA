import { routes } from '@platform/contracts';
import { Controller, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { FilesService } from './files.service';
import { UploadsService } from './upload/uploads.service';

const r = routes.media;

/** Uploads and stored files. */
@Controller()
export class MediaController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly files: FilesService,
  ) {}

  @Route(r.createUpload)
  createUpload(@CurrentUser() actor: UserActor, @Input() { body }: RouteInput<typeof r.createUpload>) {
    return this.uploads.create(actor, body);
  }

  @Route(r.listUploads)
  listUploads(@CurrentUser() actor: UserActor, @Input() { query }: RouteInput<typeof r.listUploads>) {
    return this.uploads.list(actor, query);
  }

  @Route(r.getUpload)
  getUpload(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof r.getUpload>) {
    return this.uploads.get(actor, params.uploadId);
  }

  @Route(r.createUploadPartUrls)
  createUploadPartUrls(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.createUploadPartUrls>,
  ) {
    return this.uploads.partUrls(actor, params.uploadId, body.partNumbers);
  }

  @Route(r.uploadPart)
  uploadPart(
    @CurrentUser() actor: UserActor,
    @Input() { params }: RouteInput<typeof r.uploadPart>,
    @Req() req: Request,
  ) {
    const length = req.headers['content-length'];
    return this.uploads.writePart(
      actor,
      params.uploadId,
      params.partNumber,
      req,
      length === undefined ? null : Number(length),
    );
  }

  @Route(r.completeUpload, { keyStore: 'row-state' })
  async completeUpload(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.completeUpload>,
  ) {
    await this.uploads.complete(actor, params.uploadId, body);
    return this.files.get(actor, params.uploadId);
  }

  @Route(r.abortUpload)
  abortUpload(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof r.abortUpload>) {
    return this.uploads.abort(actor, params.uploadId);
  }

  @Route(r.listAssets)
  listAssets(@CurrentUser() actor: UserActor, @Input() { query }: RouteInput<typeof r.listAssets>) {
    return this.files.list(actor, query);
  }

  @Route(r.getAsset)
  getAsset(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof r.getAsset>) {
    return this.files.get(actor, params.assetId);
  }

  @Route(r.createAssetAccessUrl)
  createAssetAccessUrl(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof r.createAssetAccessUrl>,
  ) {
    return this.files.accessUrl(actor, params.assetId, body.disposition);
  }
}
