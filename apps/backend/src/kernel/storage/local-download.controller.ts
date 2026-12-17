import { Controller, Get, NotFoundException, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { InternalRoute } from '../http/route.decorator';
import { LocalStorage } from './local.storage';
import { StorageService, attachment, type StorageBucket } from './storage.service';

/** Serves signed download links of the development storage. With R2 the links go to R2, and this answers 404. */
@Controller('media')
export class LocalDownloadController {
  constructor(private readonly storage: StorageService) {}

  @InternalRoute()
  @Get('download')
  async download(@Query('grant') token: unknown, @Res() res: Response): Promise<void> {
    if (!(this.storage instanceof LocalStorage) || typeof token !== 'string') throw new NotFoundException();
    const grant = this.storage.openGrant(token);
    if (!grant) throw new NotFoundException();
    const file = await this.storage.get({ bucket: grant.bucket as StorageBucket, key: grant.key });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (grant.filename !== null) res.setHeader('Content-Disposition', attachment(grant.filename));
    await pipeline(file.body, res);
  }
}
