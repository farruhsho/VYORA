import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import {
  DEV_MOCK_VIDEO_KEY,
  KLEIN_KEY,
  WAN_5B_KEY,
  defaultRegistryPath,
  seedAiRegistry,
} from '../../prisma/seed/ai-registry';
import { createDatabase, dropDatabase } from '../harness/database';
import { databaseName } from '../harness/test-app';

describe('seedAiRegistry', () => {
  let prisma: PrismaClient;
  const registry = JSON.parse(readFileSync(defaultRegistryPath(), 'utf8')) as {
    models: { key: string; provider: string; status: string; pricing: unknown[] }[];
  };

  beforeAll(async () => {
    await createDatabase(databaseName());
    prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await dropDatabase(databaseName());
  });

  it('loads the registry: local models at $0, paid ones off and waiting, rejected ones skipped', async () => {
    const result = await seedAiRegistry(prisma, { comfyuiUrl: null, devMock: false });
    const rejected = registry.models.filter((model) => model.status === 'rejected').map(({ key }) => key);
    expect(result.skipped).toEqual(expect.arrayContaining(rejected));
    expect(await prisma.aiModel.count({ where: { key: { in: rejected } } })).toBe(0);

    const providers = await prisma.aiProvider.findMany({ orderBy: { key: 'asc' } });
    expect(providers.find(({ key }) => key === 'local-oss')).toMatchObject({
      adapterKey: 'comfyui',
      status: 'AWAITING_CONFIGURATION',
    });
    for (const provider of providers.filter(({ key }) => key !== 'local-oss')) {
      expect(provider).toMatchObject({
        status: 'AWAITING_CONFIGURATION',
        adapterKey: provider.key,
        isMock: false,
      });
    }
    expect(providers.some(({ key }) => key === 'dev-mock')).toBe(false);

    const models = await prisma.aiModel.findMany({ include: { provider: true, prices: true } });
    for (const model of models.filter(({ provider }) => provider.key !== 'local-oss')) {
      expect({ key: model.key, isEnabled: model.isEnabled }).toEqual({ key: model.key, isEnabled: false });
    }
    for (const model of models.filter(({ provider }) => provider.key === 'local-oss')) {
      expect(model.prices).toHaveLength(1);
      expect(model.prices[0]!.amountMicrosUsd).toBe(0n);
    }
    // Paid list prices are real numbers above zero, never a guessed zero.
    const paidPrices = models
      .filter(({ provider }) => provider.key !== 'local-oss')
      .flatMap(({ prices }) => prices);
    expect(paidPrices.length).toBeGreaterThan(0);
    expect(paidPrices.every(({ amountMicrosUsd }) => amountMicrosUsd > 0n)).toBe(true);

    const enabled = models
      .filter(({ isEnabled }) => isEnabled)
      .map(({ key }) => key)
      .sort();
    // The weights of Wan 2.2 5B were deleted (D-038): it stays in the registry with its measurements, switched off.
    expect(enabled).toEqual([KLEIN_KEY]);
    const wan = models.find(({ key }) => key === WAN_5B_KEY)!;
    expect(wan).toMatchObject({
      isEnabled: false,
      taskTypes: ['VIDEO_GENERATION'],
      maxConcurrency: 1,
      wallTimeoutSec: 1800,
      commercialUseAllowed: true,
      costClass: 'EXPENSIVE',
    });
    const caps = wan.capabilities as Record<string, unknown> & {
      recipe: Record<string, unknown> & {
        loras: { name: string; strength: number }[];
        files: { name: string }[];
      };
      timings: { etaSec: { sec: number }[] };
    };
    expect(caps.recipe).toMatchObject({ steps: 4, cfg: 1, shift: 5, frames: 73, fps: 24, vaeTile: 512 });
    expect(caps.recipe.loras.map(({ strength }) => strength)).toEqual([1, 0.5]);
    expect(caps.recipe.files.length).toBeGreaterThan(0);
    expect(caps.timings.etaSec[0]).toMatchObject({ width: 704, height: 1280, frames: 73, sec: 100 });
    expect(caps.fitsThisMachine).toBe('yes');
    expect(models.find(({ key }) => key === KLEIN_KEY)).toMatchObject({
      wallTimeoutSec: 300,
      taskTypes: ['IMAGE_GENERATION'],
    });

    const routing = await prisma.aiConfiguration.findMany({
      include: { defaultModel: { select: { key: true } } },
    });
    expect(routing.map(({ taskType, defaultModel }) => [taskType, defaultModel?.key])).toEqual([
      ['IMAGE_GENERATION', KLEIN_KEY],
    ]);
    expect(await prisma.aiBudget.count()).toBe(0);
  });

  it('takes a local model without weights out of a database that was seeded while it still worked', async () => {
    const wan = await prisma.aiModel.update({ where: { key: WAN_5B_KEY }, data: { isEnabled: true } });
    const old = await prisma.aiConfiguration.create({
      data: {
        taskType: 'VIDEO_GENERATION',
        scope: 'PLATFORM',
        defaultModelId: wan.id,
        routingMode: 'PINNED',
        fallbackEnabled: false,
      },
    });
    await seedAiRegistry(prisma, { comfyuiUrl: 'http://127.0.0.1:8188', devMock: false });
    expect((await prisma.aiModel.findUniqueOrThrow({ where: { id: wan.id } })).isEnabled).toBe(false);
    // Kept for the record, but no longer the default: PINNED routing would hide every other video model.
    expect((await prisma.aiConfiguration.findUniqueOrThrow({ where: { id: old.id } })).isActive).toBe(false);
    expect(
      await prisma.aiConfiguration.count({ where: { taskType: 'IMAGE_GENERATION', isActive: true } }),
    ).toBe(1);
  });

  it('is safe to repeat and keeps what the owner changed', async () => {
    const before = {
      providers: await prisma.aiProvider.count(),
      models: await prisma.aiModel.count(),
      prices: await prisma.aiModelPrice.count(),
      routing: await prisma.aiConfiguration.count(),
    };
    await prisma.aiModel.update({ where: { key: KLEIN_KEY }, data: { isEnabled: false } });
    const paid = await prisma.aiModel.findFirstOrThrow({ where: { provider: { key: 'kling' } } });
    await prisma.aiModel.update({ where: { id: paid.id }, data: { isEnabled: true } });

    const result = await seedAiRegistry(prisma, { comfyuiUrl: 'http://127.0.0.1:8188', devMock: false });
    expect(result.pricesInserted).toBe(0);
    expect({
      providers: await prisma.aiProvider.count(),
      models: await prisma.aiModel.count(),
      prices: await prisma.aiModelPrice.count(),
      routing: await prisma.aiConfiguration.count(),
    }).toEqual(before);
    expect((await prisma.aiModel.findUniqueOrThrow({ where: { key: KLEIN_KEY } })).isEnabled).toBe(false);
    // A paid model is switched off again: only the owner's grant may start one (D-032).
    expect((await prisma.aiModel.findUniqueOrThrow({ where: { id: paid.id } })).isEnabled).toBe(false);
    expect((await prisma.aiProvider.findUniqueOrThrow({ where: { key: 'local-oss' } })).status).toBe(
      'ACTIVE',
    );
  });

  it('adds the dev-mock provider only when asked and never in production', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await seedAiRegistry(prisma, { comfyuiUrl: null, devMock: true });
    } finally {
      process.env.NODE_ENV = env;
    }
    expect(await prisma.aiProvider.count({ where: { key: 'dev-mock' } })).toBe(0);

    await seedAiRegistry(prisma, { comfyuiUrl: null, devMock: true });
    const mock = await prisma.aiModel.findUniqueOrThrow({
      where: { key: DEV_MOCK_VIDEO_KEY },
      include: { provider: true, prices: true },
    });
    expect(mock.provider).toMatchObject({ isMock: true, adapterKey: 'dev-mock', status: 'ACTIVE' });
    expect(mock.prices.map(({ amountMicrosUsd }) => amountMicrosUsd)).toEqual([0n]);
  });
});
