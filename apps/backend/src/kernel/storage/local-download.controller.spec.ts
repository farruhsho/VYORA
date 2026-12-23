import express, { type Express, type Request, type Response } from 'express';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { AppConfig } from '../../config/app-config.service';
import type { CryptoService } from '../crypto/crypto.service';
import { LocalDownloadController } from './local-download.controller';
import { LocalStorage } from './local.storage';

const VIDEO = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));

describe('LocalDownloadController', () => {
  let root: string;
  let storage: LocalStorage;
  let app: Express;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'local-download-'));
    const config = {
      get: (key: string) => (key === 'STORAGE_LOCAL_DIR' ? root : 'http://192.168.0.2:4000/media'),
    } as unknown as AppConfig;
    const crypto = {
      mac: (purpose: string, text: string) => createHmac('sha256', purpose).update(text).digest(),
      safeEqual: (a: string, b: string) => a === b,
    } as unknown as CryptoService;
    storage = new LocalStorage(config, crypto);
    await storage.put({ bucket: 'private', key: 'takes/a.mp4' }, VIDEO, { contentType: 'video/mp4' });

    const controller = new LocalDownloadController(storage);
    app = express();
    // What helmet sets for every other answer of the API.
    app.use((_req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      next();
    });
    app.get('/media/download', (req: Request, res: Response) => {
      controller.download(req.query.grant, req, res).catch(() => res.status(404).end());
    });
  });

  afterAll(() => rm(root, { recursive: true, force: true }));

  const link = async (opts: { ttlSeconds?: number; filename?: string; key?: string } = {}) => {
    const { ttlSeconds = 60, filename, key = 'takes/a.mp4' } = opts;
    const url = new URL(await storage.presignDownload({ bucket: 'private', key }, { ttlSeconds, filename }));
    return `${url.pathname}${url.search}`;
  };

  it('lets the web app on another port play the file', async () => {
    const answer = await request(app)
      .get(await link())
      .expect(200);
    expect(answer.headers).toMatchObject({
      'cross-origin-resource-policy': 'cross-origin',
      'accept-ranges': 'bytes',
      'content-type': 'video/mp4',
      'content-length': '1000',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
    expect(answer.body).toEqual(VIDEO);
  });

  it('answers one range, so a player can jump to another second', async () => {
    const answer = await request(app)
      .get(await link())
      .set('Range', 'bytes=900-')
      .expect(206);
    expect(answer.headers).toMatchObject({ 'content-range': 'bytes 900-999/1000', 'content-length': '100' });
    expect(answer.body).toEqual(VIDEO.subarray(900));
  });

  it('refuses a range behind the end', async () => {
    const answer = await request(app)
      .get(await link())
      .set('Range', 'bytes=1000-')
      .expect(416);
    expect(answer.headers['content-range']).toBe('bytes */1000');
  });

  it('answers HEAD without the file', async () => {
    const answer = await request(app)
      .head(await link())
      .expect(200);
    expect(answer.headers['content-length']).toBe('1000');
  });

  it('names the file of a download', async () => {
    const answer = await request(app)
      .get(await link({ filename: 'take 1.mp4' }))
      .expect(200);
    expect(answer.headers['content-disposition']).toContain('attachment; filename="take_1.mp4"');
  });

  it('gives nothing without a valid grant', async () => {
    const good = await link();
    for (const url of [
      '/media/download',
      '/media/download?grant=x.y',
      `${good}0`,
      await link({ ttlSeconds: -1 }),
      await link({ key: 'takes/missing.mp4' }),
    ]) {
      await request(app).get(url).expect(404);
    }
  });
});
