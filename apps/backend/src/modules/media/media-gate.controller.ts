import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { isAppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { InternalRoute } from '../../kernel/http/route.decorator';
import { StorageService, type ObjectRef } from '../../kernel/storage/storage.service';
import { byteRange, openGate, publicObject } from './gate/media-gate';
import { StreamService } from './stream.service';

/** Packages are written once and never changed. */
const FOREVER = 'public, max-age=31536000, immutable';

/**
 * Serves packages and public pictures without a Worker. Refusals are short answers without a body and without a log
 * line of their own, because the path contains a token.
 */
@Controller('media')
export class MediaGateController {
  private readonly secrets: string[];

  constructor(
    config: AppConfig,
    private readonly clock: Clock,
    private readonly storage: StorageService,
    private readonly streams: StreamService,
  ) {
    const previous = config.get('PLAYBACK_TOKEN_SECRET_PREVIOUS');
    this.secrets = [config.get('PLAYBACK_TOKEN_SECRET'), ...(previous ? [previous] : [])];
  }

  @InternalRoute()
  @Get('v1/*path')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    const answer = await openGate(rawPath(req, '/media/v1/'), this.secrets, this.clock.now());
    if (answer.kind === 'REFUSED') return refuse(res, answer.status);
    if (answer.kind === 'OBJECT') {
      return this.send(req, res, { bucket: 'media', key: answer.key }, answer.contentType);
    }
    const playlist = await this.streams.master(answer.claims);
    if (playlist === null) return refuse(res, 404);
    headers(res, 'application/vnd.apple.mpegurl', 'private, no-store');
    res.status(200).send(playlist);
  }

  @InternalRoute()
  @Get('public/*path')
  async picture(@Req() req: Request, @Res() res: Response): Promise<void> {
    const object = publicObject(rawPath(req, '/media/public/'));
    if (!object) return refuse(res, 404);
    return this.send(req, res, { bucket: 'public', key: object.key }, object.contentType);
  }

  private async send(req: Request, res: Response, ref: ObjectRef, contentType: string): Promise<void> {
    const info = await this.storage.head(ref);
    if (!info) return refuse(res, 404);
    const range = byteRange(req.headers.range, info.sizeBytes);
    if (range === 'UNSATISFIABLE') {
      res.setHeader('Content-Range', `bytes */${info.sizeBytes}`);
      return refuse(res, 416);
    }
    headers(res, contentType, FOREVER);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(range ? range.end - range.start + 1 : info.sizeBytes));
    if (range) res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${info.sizeBytes}`);
    res.status(range ? 206 : 200);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    try {
      const { body } = await this.storage.get(ref, range ?? undefined);
      await pipeline(body, res);
    } catch (error) {
      // A viewer who swipes on closes the connection in the middle of a segment.
      if (res.closed || res.destroyed) return;
      if (isAppError(error, 'NOT_FOUND') && !res.headersSent) return refuse(res, 404);
      throw error;
    }
  }
}

/** The path as it was sent. Express would decode it, and then an encoded slash would look like a real one. */
const rawPath = (req: Request, prefix: string) => req.originalUrl.split('?', 1)[0]!.slice(prefix.length);

function headers(res: Response, contentType: string, cacheControl: string): void {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Players on phones and link previews load these files without the headers of a browser request.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

function refuse(res: Response, status: number): void {
  res.removeHeader('Content-Length');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).end();
}
