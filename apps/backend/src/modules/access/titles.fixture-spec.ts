import type { EntitlementState, PlanContentAccess, PlanTier } from '@platform/contracts';
import type { Prisma, User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TestApp } from '../../../test/harness';
import type { GuestActor, UserActor } from '../../kernel/context/actor';
import { DAY, addMs } from '../../kernel/util/time';
import type { PlanBenefits } from './access.types';
import { EntitlementsService } from './entitlements.service';

/** Titles and plans for the tests of `access` and `playback`, as the catalogue, the packager and billing leave them. */

export const EPISODE_MS = 120_000;
const HEIGHTS = [1080, 720, 540, 360] as const;

export interface TestEpisode {
  id: string;
  videoId: string;
  seriesId: string;
  number: number | null;
}
export interface TestTitle {
  id: string;
  seasonId: string;
  /** In order: `episodes[0]` is episode 1. */
  episodes: TestEpisode[];
}

export interface TitleOptions {
  episodes?: number;
  series?: Partial<Prisma.SeriesUncheckedCreateInput>;
  /** By episode number. */
  overrides?: Readonly<Record<number, Partial<Prisma.EpisodeUncheckedCreateInput>>>;
  isPublished?: boolean;
}

export async function makeTitle(
  app: TestApp,
  { episodes = 12, series = {}, overrides = {}, isPublished = true }: TitleOptions = {},
): Promise<TestTitle> {
  const id = randomUUID();
  const seasonId = randomUUID();
  const at = addMs(app.clock.now(), -DAY);
  const published = isPublished
    ? { status: 'PUBLISHED' as const, publishedAt: at, firstPublishedAt: at }
    : {};
  await app.prisma.series.create({
    data: {
      id,
      slug: `title-${id}`,
      originalLanguageCode: 'en-US',
      ...published,
      ...series,
      translations: {
        create: {
          languageCode: 'en-US',
          title: `Title ${id.slice(0, 4)}`,
          synopsis: 'A test',
          reviewState: 'APPROVED',
        },
      },
    } as Prisma.SeriesUncheckedCreateInput,
  });
  await app.prisma.season.create({ data: { id: seasonId, seriesId: id, seasonNumber: 1 } });
  const made: TestEpisode[] = [];
  for (let number = 1; number <= episodes; number++) {
    made.push(
      await makeEpisode(
        app,
        { id, seasonId },
        { sequenceIndex: number, episodeNumber: number, ...overrides[number] },
        isPublished,
      ),
    );
  }
  return { id, seasonId, episodes: made };
}

/** One episode with a finished cut in all four sizes. */
export async function makeEpisode(
  app: TestApp,
  { id: seriesId, seasonId }: Pick<TestTitle, 'id' | 'seasonId'>,
  data: Partial<Prisma.EpisodeUncheckedCreateInput>,
  isPublished = true,
): Promise<TestEpisode> {
  const [id, videoId, masterId] = [randomUUID(), randomUUID(), randomUUID()];
  const at = addMs(app.clock.now(), -DAY);
  const hash = id.replaceAll('-', '').repeat(2);
  await app.prisma.episode.create({
    data: {
      id,
      seriesId,
      seasonId,
      episodeNumber: 1,
      originalLanguageCode: 'en-US',
      durationMs: EPISODE_MS,
      ...data,
    },
  });
  await app.prisma.mediaAsset.create({
    data: {
      id: masterId,
      kind: 'VIDEO',
      status: 'READY',
      storageDriver: 'LOCAL',
      bucket: 'masters',
      objectKey: `${id}.mp4`,
      contentSha256: hash,
      mimeType: 'video/mp4',
      sizeBytes: 1,
    },
  });
  await app.prisma.videoAsset.create({
    data: {
      id: videoId,
      episodeId: id,
      encodeVersion: 1,
      status: 'READY',
      streamDriver: 'LOCAL_HLS',
      sourceAssetId: masterId,
      storagePrefix: `e/${id}/v/${videoId}`,
      durationMs: data.durationMs ?? EPISODE_MS,
      width: 1080,
      height: 1920,
      contentHash: hash,
      readyAt: at,
      renditions: {
        create: HEIGHTS.map((height) => ({
          height,
          width: height,
          bitrateKbps: height,
          maxBitrateKbps: height,
          bandwidth: height * 1000,
          averageBandwidth: height * 1000,
          codecs: 'avc1.64001f',
          frameRate: 25,
          playlistPath: `e/${id}/v/${videoId}/${height}/index.m3u8`,
        })),
      },
    },
  });
  await app.prisma.episode.update({
    where: { id },
    data: {
      currentVideoAssetId: videoId,
      ...(isPublished ? { status: 'PUBLISHED', publishedAt: at, firstPublishedAt: at } : {}),
      ...(data.status ? { status: data.status } : {}),
    },
  });
  return { id, videoId, seriesId, number: data.sequenceIndex ?? null };
}

/** Sound and subtitles that viewers can choose. */
export async function makeTracks(
  app: TestApp,
  { id: episodeId, videoId }: TestEpisode,
  { audio = [], subtitles = [] }: { audio?: readonly string[]; subtitles?: readonly string[] },
): Promise<void> {
  const at = app.clock.now();
  const published = {
    state: 'PUBLISHED' as const,
    publishedAt: at,
    approvedAt: at,
    episodeId,
    videoAssetId: videoId,
  };
  for (const [index, languageCode] of audio.entries()) {
    const id = randomUUID();
    await app.prisma.audioTrack.create({
      data: {
        ...published,
        id,
        languageCode,
        label: languageCode,
        kind: index === 0 ? 'ORIGINAL' : 'DUB',
        isDefault: index === 0,
        playlistPath: `e/${episodeId}/a/${id}/index.m3u8`,
      },
    });
  }
  for (const languageCode of subtitles) {
    const id = randomUUID();
    await app.prisma.subtitleTrack.create({
      data: {
        ...published,
        id,
        languageCode,
        label: languageCode,
        playlistPath: `e/${episodeId}/s/${id}/index.m3u8`,
      },
    });
  }
}

export const benefits = (tier: PlanTier, over: Partial<PlanBenefits> = {}): PlanBenefits => {
  const content: Partial<Record<PlanTier, PlanContentAccess>> = { STANDARD: 'STANDARD', BASIC: 'FREE_ONLY' };
  return {
    tier,
    contentAccess: content[tier] ?? 'ALL',
    adExperience: 'AD_FREE',
    earlyAccess: tier === 'PREMIUM',
    maxQualityHeight: 1080,
    maxStreams: tier === 'PREMIUM' ? 4 : 2,
    maxDevices: 5,
    downloadsAllowed: false,
    ...over,
  };
};

export interface PlanOptions {
  subscriptionId?: string;
  to?: EntitlementState;
  until?: Date;
  autoRenew?: boolean;
  over?: Partial<PlanBenefits>;
}

/** A store subscription as billing hands it over. Call it again with the same id for the next state. */
export async function givePlan(
  app: TestApp,
  user: User,
  tier: PlanTier,
  {
    subscriptionId,
    to = 'ACTIVE',
    until = addMs(app.clock.now(), 30 * DAY),
    autoRenew = true,
    over,
  }: PlanOptions = {},
): Promise<string> {
  const now = app.clock.now();
  const plan = await app.prisma.subscriptionPlan.findFirstOrThrow({ where: { tier } });
  const id = subscriptionId ?? randomUUID();
  if (!subscriptionId) {
    await app.prisma.subscription.create({
      data: {
        id,
        userId: user.id,
        planId: plan.id,
        planGroup: plan.planGroup,
        provider: 'GOOGLE',
        providerSubscriptionId: id,
        storeProductId: plan.code,
        currentPeriodStart: now,
        currentPeriodEnd: until,
        environment: 'PRODUCTION',
      },
    });
  }
  await app.asSystem(() =>
    app.prisma.inTransaction((tx) =>
      app.get(EntitlementsService).apply(tx, {
        userId: user.id,
        source: 'SUBSCRIPTION',
        subscriptionId: id,
        planId: plan.id,
        paymentId: null,
        promotionId: null,
        to,
        startsAt: addMs(now, -DAY),
        periodEnd: until,
        graceEndsAt: to === 'GRACE' ? until : null,
        accessUntil: to === 'ACTIVE' || to === 'GRACE' ? until : null,
        autoRenew,
        benefits: benefits(tier, over),
        event: 'RENEWED',
        webhookEventId: null,
        actor: { type: 'WEBHOOK', id: null },
        isTest: false,
      }),
    ),
  );
  return id;
}

/** The actor of a signed-in person, for tests that call the services directly. */
export const actorOf = (user: User, over: Partial<UserActor> = {}): UserActor => ({
  kind: 'user',
  userId: user.id,
  sessionId: randomUUID(),
  deviceId: null,
  status: user.status,
  isTestAccount: user.isTestAccount,
  emailVerified: true,
  authenticatedAt: new Date(),
  isStaffSession: false,
  mfaVerifiedAt: null,
  roles: [],
  permissions: [],
  ...over,
});

export async function makeGuest(app: TestApp): Promise<GuestActor> {
  const { id } = await app.prisma.guestSession.create({
    data: {
      tokenHash: randomUUID().replaceAll('-', '').repeat(2),
      platform: 'ANDROID',
      expiresAt: addMs(app.clock.now(), 90 * DAY),
    },
  });
  return { kind: 'guest', guestSessionId: id, deviceId: null };
}

interface Operation {
  action: string;
  modelName?: string;
}
/**
 * What `work` asks the database for. Every call of the Prisma client goes through this method of its engine, and a raw
 * query is exactly one statement.
 */
export async function countOperations<T>(
  app: TestApp,
  work: () => Promise<T>,
): Promise<{ result: T; operations: string[] }> {
  const { _engine: engine } = app.prisma as unknown as {
    _engine: Record<'request' | 'requestBatch', (query: Operation | Operation[]) => Promise<unknown>>;
  };
  const spies = [jest.spyOn(engine, 'request'), jest.spyOn(engine, 'requestBatch')];
  try {
    const result = await work();
    const operations = spies
      .flatMap((spy) => spy.mock.calls.flatMap(([query]) => query))
      .map(({ action, modelName }) => (modelName ? `${modelName}.${action}` : action));
    return { result, operations };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}
