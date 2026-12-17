import { routes, type MediaAsset, type UploadKind } from '@platform/contracts';
import { Injectable, Module } from '@nestjs/common';
import { NestApplication } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { TestApp, type SignedIn, type TestAppOptions, type TestClient } from '../../../test/harness';
import type { DomainEvents } from '../../kernel/events/domain-events';
import { OnDomainEvent } from '../../kernel/events/outbox.service';
import { PROJECT_SCOPE, type ProjectScopePort } from '../../kernel/ports/ports';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
// eslint-disable-next-line platform/layers -- a test assembles the modules above, as the root module does
import { RightsModule } from '../rights/rights.module';
import { MediaModule } from './media.module';
import {
  EPISODE_DIRECTORY,
  type EpisodeDirectoryPort,
  type EpisodeMediaFacts,
  type PlaybackClaims,
  type StreamSource,
} from './media.types';
import { StreamService } from './stream.service';

const { media } = routes;

export const sha256 = (content: Buffer | string) => createHash('sha256').update(content).digest('hex');

/** The part of `catalog` that media needs, on the real table. It remembers which cuts viewers got. */
@Injectable()
export class TestEpisodes implements EpisodeDirectoryPort {
  readonly cuts: { episodeId: string; videoAssetId: string; isSameCut: boolean }[] = [];

  constructor(private readonly prisma: PrismaService) {}

  async find(episodeId: string, tx?: Tx): Promise<EpisodeMediaFacts | null> {
    if (tx) await tx.$queryRaw`SELECT id FROM episodes WHERE id = ${episodeId}::uuid FOR UPDATE`;
    const episode = await (tx ?? this.prisma).episode.findUnique({
      where: { id: episodeId },
      include: { series: { select: { ownerUserId: true, productionProject: { select: { id: true } } } } },
    });
    if (!episode) return null;
    const { seriesId, series, originalLanguageCode, status, currentVideoAssetId } = episode;
    return {
      episodeId,
      seriesId,
      projectId: series.productionProject?.id ?? null,
      ownerUserId: series.ownerUserId,
      originalLanguageCode,
      status,
      currentVideoAssetId,
    };
  }

  async setCurrentVideo(
    tx: Tx,
    episodeId: string,
    cut: { videoAssetId: string; contentHash: string; durationMs: number; isSameCut: boolean },
  ): Promise<void> {
    const { videoAssetId, durationMs, isSameCut } = cut;
    await tx.episode.update({
      where: { id: episodeId },
      data: { currentVideoAssetId: videoAssetId, durationMs },
    });
    this.cuts.push({ episodeId, videoAssetId, isSameCut });
  }

  async setPoster(tx: Tx, episodeId: string, assetId: string): Promise<void> {
    await tx.episode.update({ where: { id: episodeId }, data: { posterAssetId: assetId } });
  }
}

/** The part of `studio-core` that media needs: the owner is the only member of a project. */
@Injectable()
class TestProjects implements ProjectScopePort {
  constructor(private readonly prisma: PrismaService) {}

  requireMember(): Promise<void> {
    throw new Error('Media asks for the list of projects');
  }

  async memberProjectIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.productionProject.findMany({
      where: { ownerId: userId },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  }
}

/** Another module that waits for files and renders. */
@Injectable()
export class Heard {
  readonly rejected: DomainEvents['upload.rejected'][] = [];
  readonly ready: DomainEvents['upload.ready'][] = [];
  readonly rendered: DomainEvents['render.finished'][] = [];

  @OnDomainEvent('upload.rejected', { id: 'test.rejected' })
  async onRejected(event: DomainEvents['upload.rejected']): Promise<void> {
    this.rejected.push(event);
  }
  @OnDomainEvent('upload.ready', { id: 'test.ready' })
  async onReady(event: DomainEvents['upload.ready']): Promise<void> {
    this.ready.push(event);
  }
  @OnDomainEvent('render.finished', { id: 'test.rendered' })
  async onRendered(event: DomainEvents['render.finished']): Promise<void> {
    this.rendered.push(event);
  }
}

@Module({
  providers: [
    Heard,
    { provide: EPISODE_DIRECTORY, useClass: TestEpisodes },
    { provide: PROJECT_SCOPE, useClass: TestProjects },
  ],
})
class ModulesAbove {}

const TYPES = {
  VIDEO: 'video/mp4',
  AUDIO: 'audio/wav',
  IMAGE: 'image/png',
  SUBTITLE: 'text/vtt',
  DOCUMENT: 'application/pdf',
} as const satisfies Record<UploadKind, string>;

export interface UploadOptions {
  mimeType?: 'video/mp4' | 'video/quicktime' | 'audio/wav' | 'image/png' | 'text/vtt' | 'application/pdf';
  projectId?: string;
  sha256?: string;
  filename?: string;
}
export interface TestEpisode {
  id: string;
  seriesId: string;
  projectId: string;
  owner: SignedIn;
}

/** The module in a real application, with people who upload files over HTTP. */
export class MediaTestApp {
  private constructor(readonly app: TestApp) {}

  static async start({ imports = [], ...options }: TestAppOptions = {}): Promise<MediaTestApp> {
    const restore = keepApiPrefix();
    try {
      const all = [MediaModule, RightsModule, ModulesAbove, ...imports];
      return new MediaTestApp(await TestApp.start({ ...options, imports: all }));
    } finally {
      restore();
    }
  }

  close(): Promise<void> {
    return this.app.close();
  }

  get episodes(): TestEpisodes {
    return this.app.get<TestEpisodes>(EPISODE_DIRECTORY);
  }

  /** What other modules were told so far. */
  async heard(): Promise<Heard> {
    await this.app.jobs.drain(['events.handle']);
    return this.app.get(Heard);
  }

  /** An episode of a creator who reaches only his own work. */
  async episode(): Promise<TestEpisode> {
    const { app } = this;
    const owner = await app.make.staff('creator');
    const series = await app.prisma.series.create({
      data: { slug: `s-${randomUUID()}`, originalLanguageCode: 'en-US', ownerUserId: owner.user.id },
    });
    const project = await app.prisma.productionProject.create({
      data: {
        title: 'The last call',
        seriesId: series.id,
        originalLanguageCode: 'en-US',
        ownerId: owner.user.id,
      },
    });
    const episode = await app.prisma.episode.create({
      data: { seriesId: series.id, episodeNumber: 1, originalLanguageCode: 'en-US' },
    });
    return { id: episode.id, seriesId: series.id, projectId: project.id, owner };
  }

  /** Opens an upload without sending anything. */
  create(client: TestClient, kind: UploadKind, sizeBytes: number, options: UploadOptions = {}) {
    const { mimeType = TYPES[kind], filename = 'file', ...rest } = options;
    return client.call(media.createUpload, {
      body: {
        kind,
        filename,
        mimeType,
        sizeBytes,
        rights: { rightsType: 'OWNED_UPLOAD', territories: [] },
        ...rest,
      },
    });
  }

  /** Sends a file in parts, as a browser does. It is not checked yet. Returns its id. */
  async send(
    client: TestClient,
    kind: UploadKind,
    content: Buffer,
    options: UploadOptions = {},
  ): Promise<string> {
    const { uploadId, partSizeBytes, partCount } = await this.create(client, kind, content.length, options);
    const parts: { partNumber: number; etag: string }[] = [];
    for (let partNumber = 1; partNumber <= partCount; partNumber++) {
      const rawBody = content.subarray((partNumber - 1) * partSizeBytes, partNumber * partSizeBytes);
      const { etag } = await client.call(media.uploadPart, { params: { uploadId, partNumber }, rawBody });
      parts.push({ partNumber, etag });
    }
    await client.call(media.completeUpload, { params: { uploadId }, body: { parts } });
    return uploadId;
  }

  /** Sends a file and waits for its check. */
  async upload(
    client: TestClient,
    kind: UploadKind,
    content: Buffer,
    options: UploadOptions = {},
  ): Promise<MediaAsset> {
    const assetId = await this.send(client, kind, content, options);
    await this.app.jobs.drain(['media.scan']);
    return client.call(media.getAsset, { params: { assetId } });
  }

  /** Runs encodes and what follows from them. Fails the test when a job fails. */
  async render(): Promise<void> {
    const { failed } = await this.app.jobs.drain(['media.render']);
    if (failed.length > 0) throw new Error(`Jobs failed: ${JSON.stringify(failed)}`);
  }

  /** Calls services as another module does: inside a transaction. */
  inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.app.asSystem(() => this.app.prisma.inTransaction(fn));
  }

  claims(episodeId: string, videoAssetId: string, patch: Partial<PlaybackClaims> = {}): PlaybackClaims {
    const iat = Math.floor(this.app.clock.now().getTime() / 1000);
    return {
      jti: randomUUID(),
      sid: randomUUID(),
      sub: `u:${randomUUID()}`,
      ep: episodeId,
      va: videoAssetId,
      h: 1080,
      iat,
      exp: iat + 600,
      ...patch,
    };
  }

  /** What `playback` gives an allowed viewer, with the addresses of the test server. */
  async stream(episodeId: string, patch: Partial<PlaybackClaims> = {}): Promise<StreamSource> {
    const { currentVideoAssetId } = await this.app.prisma.episode.findUniqueOrThrow({
      where: { id: episodeId },
    });
    const streams = this.app.get(StreamService);
    const video = await streams.video(currentVideoAssetId!);
    const source = await streams.source(video!, this.claims(episodeId, video!.id, patch));
    const here = (url: string) => url.replace('http://localhost:4000', this.app.url);
    return {
      ...source,
      manifestUrl: here(source.manifestUrl),
      thumbnailsUrl: source.thumbnailsUrl && here(source.thumbnailsUrl),
      subtitles: source.subtitles.map((track) => ({ ...track, url: here(track.url) })),
    };
  }
}

/**
 * `http-app.ts` takes every path below `media/` out of `/api/v1`, and with the gate also the contract routes such as
 * `/media/uploads`. Only the gate and signed downloads belong outside. Remove this when `http-app.ts` says so itself.
 */
function keepApiPrefix(): () => void {
  const original = NestApplication.prototype.setGlobalPrefix;
  const spy = jest.spyOn(NestApplication.prototype, 'setGlobalPrefix').mockImplementation(function (
    this: NestApplication,
    prefix,
    options,
  ) {
    const exclude = (options?.exclude ?? []).flatMap((item) =>
      item === 'media/{*path}' ? ['media/v1/{*path}', 'media/public/{*path}', 'media/download'] : [item],
    );
    return original.call(this, prefix, { ...options, exclude });
  });
  return () => spy.mockRestore();
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The gate answered ${response.status}`);
  return response.text();
}
export async function fetchBytes(url: string): Promise<Buffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The gate answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
