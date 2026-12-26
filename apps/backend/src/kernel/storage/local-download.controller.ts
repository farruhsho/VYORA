import { Controller, Get, NotFoundException, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { InternalRoute } from '../http/route.decorator';
import { byteRange } from './byte-range';
import { LocalStorage } from './local.storage';
import { StorageService, attachment, type StorageBucket } from './storage.service';

/** Serves signed download links of the development storage. With R2 the links go to R2, and this answers 404. */
@Controller('media')
export class LocalDownloadController {
  constructor(private readonly storage: StorageService) {}

  @InternalRoute()
  @Get('download')
  async download(@Query('grant') token: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    if (!(this.storage instanceof LocalStorage) || typeof token !== 'string') throw new NotFoundException();
    const grant = this.storage.openGrant(token);
    if (!grant) throw new NotFoundException();
    const ref = { bucket: grant.bucket as StorageBucket, key: grant.key };
    const info = await this.storage.head(ref);
    if (!info) throw new NotFoundException();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    // The signed grant is the permission. The web app runs on another port, and a browser treats two ports of an IP
    // address as two sites, so `same-site` would keep every video of the studio from playing.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    // A video can only be moved to another second when the file is served in ranges.
    res.setHeader('Accept-Ranges', 'bytes');
    const range = byteRange(req.headers.range, info.sizeBytes);
    if (range === 'UNSATISFIABLE') {
      res.setHeader('Content-Range', `bytes */${info.sizeBytes}`);
      res.status(416).end();
      return;
    }
    res.setHeader('Content-Type', info.contentType);
    res.setHeader('Content-Length', String(range ? range.end - range.start + 1 : info.sizeBytes));
    if (range) res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${info.sizeBytes}`);
    if (grant.filename !== null) res.setHeader('Content-Disposition', attachment(grant.filename));
    res.status(range ? 206 : 200);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const { body } = await this.storage.get(ref, range ?? undefined);
    try {
      await pipeline(body, res);
    } catch (error) {
      // A player closes the connection when it moves to another second.
      if (!res.closed && !res.destroyed) throw error;
    }
  }
}
