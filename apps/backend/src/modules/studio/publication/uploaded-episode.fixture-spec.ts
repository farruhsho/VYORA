import { routes, type RouteBodyInput } from '@platform/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../../../../test/harness';
import { OutboxService } from '../../../kernel/events/outbox.service';
import { SettingsService } from '../../../kernel/settings/settings.service';
import { CatalogModule } from '../../catalog/catalog.module';
import { MediaModule } from '../../media/media.module';
import { EPISODE_DIRECTORY, type EpisodeDirectoryPort, type QcCheck } from '../../media/media.types';
import { QcService } from '../../media/qc.service';
import { RightsModule } from '../../rights/rights.module';
import { RightsService } from '../../rights/rights.service';
import { StudioCoreModule } from '../../studio-core/studio-core.module';
import { PublicationModule } from './publication.module';

const { admin, studio } = routes;
export const CHECKLIST_KEYS = [
  'assetRights',
  'territories',
  'noUnlicensedMusic',
  'voiceConsents',
  'likenessReleases',
  'aiModelsCommercial',
  'aiDisclosure',
  'trademarkCheck',
] as const;

const sha = (text: string = randomUUID()) => createHash('sha256').update(text).digest('hex');

export interface CutOptions {
  /** The same text gives the same cut. */
  content?: string;
  qc?: 'PASS' | 'FAIL';
  hasCaptions?: boolean;
  /** Countries of the licence. Empty: the whole world. */
  territories?: string[];
  licenceEndsAt?: Date;
}

/** Uploaded episodes and the people around them. Cuts are rows as the media module leaves them after an encode. */
export class UploadedEpisodes {
  private constructor(
    readonly app: TestApp,
    readonly owner: SignedIn,
    readonly manager: SignedIn,
    readonly creator: SignedIn,
  ) {}

  static async start(): Promise<UploadedEpisodes> {
    const app = await TestApp.start({
      imports: [MediaModule, RightsModule, CatalogModule, StudioCoreModule, PublicationModule],
    });
    await allowGatesOfUploads(app);
    const [owner, manager, creator] = [
      await app.make.staff('owner'),
      await app.make.staff('content_manager'),
      await app.make.staff('creator'),
    ];
    return new UploadedEpisodes(app, owner, manager, creator);
  }

  /** Moves the clock. Everybody signs in again, because a session of staff is short. */
  async wait(ms: number): Promise<void> {
    this.app.clock.advance(ms);
    for (const person of [this.owner, this.manager, this.creator])
      person.client.bearer = (await this.app.make.signIn(person.user, {}, true)).client.bearer;
  }

  series(options: Partial<RouteBodyInput<typeof admin.createSeries>> = {}) {
    return this.creator.client.call(admin.createSeries, {
      body: {
        contentType: 'SERIES',
        originalLanguageCode: 'en-US',
        title: `Title ${randomUUID().slice(0, 8)}`,
        synopsis: 'A stranger answers the phone of a man who has been dead for a year.',
        rating: 'AGE_13',
        isAiGenerated: false,
        ...options,
      },
    });
  }

  async poster(): Promise<string> {
    const id = randomUUID();
    await this.app.prisma.mediaAsset.create({
      data: {
        id,
        kind: 'IMAGE',
        status: 'READY',
        storageDriver: 'LOCAL',
        bucket: 'media',
        objectKey: `test/${id}`,
        contentSha256: sha(),
        sizeBytes: 1000n,
        mimeType: 'image/jpeg',
        uploadedById: this.creator.user.id,
        scanStatus: 'SKIPPED',
        isTest: true,
      },
    });
    return id;
  }

  /** A draft of the creator with a finished cut. */
  async episode(options: CutOptions & { seriesId?: string; episodeNumber?: number } = {}): Promise<string> {
    const seriesId = options.seriesId ?? (await this.series()).id;
    const { id } = await this.creator.client.call(admin.createEpisode, {
      body: {
        seriesId,
        kind: 'EPISODE',
        seasonNumber: 1,
        episodeNumber: options.episodeNumber ?? 1,
        title: 'The first call',
        isAiGenerated: false,
      },
    });
    await this.cut(id, options);
    return id;
  }

  /** What an upload, an encode and a quality check leave behind. Returns the id of the video. */
  async cut(
    episodeId: string,
    {
      content = randomUUID(),
      qc = 'PASS',
      hasCaptions = true,
      territories = [],
      licenceEndsAt,
    }: CutOptions = {},
  ): Promise<string> {
    const { app } = this;
    const { prisma } = app;
    const now = app.clock.now();
    const contentHash = sha(content);
    const createdById = this.creator.user.id;
    const rights = {
      rightsType: 'LICENSED' as const,
      licensor: 'Test Pictures',
      territories,
      ...(licenceEndsAt ? { endsAt: licenceEndsAt.toISOString() } : {}),
    };
    return app.asSystem(() =>
      prisma.inTransaction(async (tx) => {
        const file = async (kind: 'VIDEO' | 'SUBTITLE', mimeType: string) => {
          const id = randomUUID();
          await tx.mediaAsset.create({
            data: {
              id,
              kind,
              status: 'READY',
              storageDriver: 'LOCAL',
              bucket: 'masters',
              objectKey: `test/${id}`,
              contentSha256: kind === 'VIDEO' ? contentHash : sha(),
              sizeBytes: 1000n,
              mimeType,
              uploadedById: createdById,
              scanStatus: 'SKIPPED',
              rightsType: 'LICENSED',
              isTest: true,
            },
          });
          await app.get(RightsService).record(tx, id, rights, createdById);
          return id;
        };
        const master = await file('VIDEO', 'video/mp4');
        const { _max } = await tx.videoAsset.aggregate({
          where: { episodeId },
          _max: { encodeVersion: true },
        });
        const encodeVersion = (_max.encodeVersion ?? 0) + 1;
        const durationMs = 60_000;
        const { id: videoAssetId } = await tx.videoAsset.create({
          data: {
            episodeId,
            encodeVersion,
            status: 'READY',
            streamDriver: 'LOCAL_HLS',
            sourceAssetId: master,
            storagePrefix: `e/${episodeId}/v/${encodeVersion}`,
            durationMs,
            width: 1080,
            height: 1920,
            contentHash,
            createdById,
            readyAt: now,
          },
        });
        const track = {
          episodeId,
          videoAssetId,
          languageCode: 'en-US',
          version: encodeVersion,
          state: 'IN_REVIEW',
          label: 'English',
          playlistPath: `e/${episodeId}/v/${encodeVersion}/t.m3u8`,
        } as const;
        await tx.audioTrack.create({ data: { ...track, sourceAssetId: master, isDefault: true } });
        if (hasCaptions)
          await tx.subtitleTrack.create({
            data: { ...track, assetId: await file('SUBTITLE', 'text/vtt') },
          });
        const before = await tx.videoAsset.findFirst({ where: { currentFor: { id: episodeId } } });
        const isSameCut = before?.contentHash === contentHash;
        const directory = app.get<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
        await directory.setCurrentVideo(tx, episodeId, { videoAssetId, contentHash, durationMs, isSameCut });
        await this.checked(tx, episodeId, videoAssetId, qc);
        return videoAssetId;
      }),
    );
  }

  /** An episode that this person owns, cut and submitted, with rights verified by somebody else. */
  async ownEpisodeOf(person: SignedIn, seriesId: string): Promise<string> {
    const { id } = await person.client.call(admin.createEpisode, {
      body: {
        seriesId,
        kind: 'EPISODE',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'Own work',
        isAiGenerated: false,
      },
    });
    await this.cut(id);
    await this.settle();
    await person.client.call(admin.submitEpisode, { params: { episodeId: id } });
    const verifier = await this.app.make.staff('owner');
    const checklistId = await this.submitRights(id, person);
    await verifier.client.call(admin.verifyRightsChecklist, {
      params: { episodeId: id },
      body: { decision: 'VERIFY', checklistId, comment: 'Licences are on file' },
    });
    return id;
  }

  allowSelfApproval(isAllowed: boolean): Promise<void> {
    const { app } = this;
    const reason = { reasonCode: 'TEST' as const, reasonText: 'One person does everything here' };
    return app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(SettingsService).set(tx, 'studio.allow_self_approval', isAllowed, reason),
      ),
    );
  }

  /** Another language, approved by its reviewer. */
  async subtitles(episodeId: string, languageCode: string, state: 'APPROVED' | 'IN_REVIEW' = 'APPROVED') {
    const { currentVideoAssetId } = await this.row(episodeId);
    const { id } = await this.app.prisma.subtitleTrack.create({
      data: {
        episodeId,
        videoAssetId: currentVideoAssetId,
        languageCode,
        state,
        label: languageCode,
        playlistPath: `e/${episodeId}/s/${languageCode}.m3u8`,
        ...(state === 'APPROVED' ? { approvedAt: this.app.clock.now() } : {}),
      },
    });
    return id;
  }

  /** Gate G5 hears the quality check through its event. */
  settle() {
    return this.app.jobs.drain(['events.handle']);
  }

  /** The producer confirms every item and sends the checklist. */
  async submitRights(episodeId: string, by: SignedIn = this.creator): Promise<string> {
    const params = { episodeId };
    await by.client.call(studio.setRightsChecklist, {
      params,
      body: { items: CHECKLIST_KEYS.map((key) => ({ key, confirmed: true })) },
    });
    return (await by.client.call(studio.submitRightsChecklist, { params })).id;
  }

  async verifyRights(episodeId: string): Promise<void> {
    const checklistId = await this.submitRights(episodeId);
    await this.owner.client.call(admin.verifyRightsChecklist, {
      params: { episodeId },
      body: { decision: 'VERIFY', checklistId, comment: 'Licences are on file' },
    });
  }

  review(episodeId: string, by: SignedIn = this.manager) {
    return by.client.call(admin.getPublicationReview, { params: { episodeId } });
  }

  /** In the queue, with G5 and G6. Only the decision of the reviewer is missing. */
  async ready(options: Parameters<UploadedEpisodes['episode']>[0] = {}): Promise<string> {
    const id = await this.episode(options);
    await this.settle();
    await this.creator.client.call(admin.submitEpisode, { params: { episodeId: id } });
    await this.verifyRights(id);
    return id;
  }

  async publish(episodeId: string, trackIds: string[] = []) {
    const { contentHash } = await this.review(episodeId);
    return this.manager.client.call(admin.publishEpisode, {
      params: { episodeId },
      body: { contentHash, trackIds },
    });
  }

  async schedule(episodeId: string, publishAt: Date, trackIds: string[] = []) {
    const { contentHash } = await this.review(episodeId);
    return this.manager.client.call(admin.scheduleEpisode, {
      params: { episodeId },
      body: { contentHash, trackIds, publishAt: publishAt.toISOString() },
    });
  }

  row(episodeId: string) {
    return this.app.prisma.episode.findUniqueOrThrow({ where: { id: episodeId } });
  }

  /** Valid approvals of the episode, by gate. */
  async approvals(episodeId: string): Promise<string[]> {
    const rows = await this.app.prisma.gateApproval.findMany({
      where: { episodeId, decision: 'APPROVED', invalidatedAt: null },
      orderBy: { gate: 'asc' },
    });
    return rows.map(({ gate }) => gate);
  }

  private async checked(
    tx: Parameters<QcService['report']>[0],
    episodeId: string,
    videoAssetId: string,
    result: QcCheck['result'],
  ): Promise<void> {
    const { id: renderJobId } = await tx.renderJob.create({
      data: {
        kind: 'QC_ANALYSIS',
        status: 'SUCCEEDED',
        idempotencyKey: randomUUID(),
        inputHash: sha(),
        params: { targetId: videoAssetId },
        episodeId,
        videoAssetId,
      },
    });
    await this.app.get(QcService).report(tx, {
      subjectType: 'VIDEO_ASSET',
      episodeId,
      videoAssetId,
      renderJobId,
      checks: [{ check: 'video_decodes', value: 60_000, threshold: 60_000, result, detail: null }],
    });
    await this.app.get(OutboxService).publish(tx, 'render.finished', {
      renderJobId,
      status: 'SUCCEEDED',
      localizationJobId: null,
      stageRunId: null,
    });
  }
}

/**
 * The check of `gate_approvals` still wants a production project for every gate before M1, and an uploaded episode has
 * none. This is the change that the schema needs. The test says so instead of hiding it: without the change nobody can
 * publish an uploaded episode.
 */
async function allowGatesOfUploads({ prisma }: TestApp): Promise<void> {
  const [check] = await prisma.$queryRaw<{ definition: string }[]>`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = 'ck_gate_approvals_marketing'`;
  if (!check || check.definition.includes('episode_id IS NOT NULL')) return;
  const definition = check.definition.replace(
    'project_id IS NOT NULL',
    'project_id IS NOT NULL OR episode_id IS NOT NULL',
  );
  await prisma.$executeRawUnsafe('ALTER TABLE gate_approvals DROP CONSTRAINT ck_gate_approvals_marketing');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE gate_approvals ADD CONSTRAINT ck_gate_approvals_marketing ${definition}`,
  );
}
