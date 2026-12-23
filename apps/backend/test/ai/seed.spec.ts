import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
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

/** The paid models the owner allowed (D-045): on, but without a key and a limit they cannot start. */
const GRANTED = [
  'alibaba.happywan@2026-12-07',
  'alibaba.happywan@prime-2026-12-07',
  'fal-ai.happywan@2026-12-07',
];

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
      expect({ key: model.key, isEnabled: model.isEnabled }).toEqual({
        key: model.key,
        isEnabled: GRANTED.includes(model.key),
      });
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
    expect(enabled).toEqual([...GRANTED, KLEIN_KEY]);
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

  it('gives the HappyWan rows of both sellers their prices by region, with a start and an end', async () => {
    const rows = await prisma.aiModel.findMany({
      where: { key: { in: GRANTED } },
      include: { provider: true, prices: { orderBy: [{ conditionsKey: 'asc' }, { priceVersion: 'asc' }] } },
      orderBy: { key: 'asc' },
    });
    const [ali, prime, fal] = rows;
    expect(rows.map(({ provider }) => provider.adapterKey)).toEqual(['alibaba', 'alibaba', 'fal-ai']);
    for (const row of rows) {
      expect(row).toMatchObject({ commercialUseAllowed: true, wallTimeoutSec: 86_400, maxConcurrency: 2 });
      expect(row.capabilities).toMatchObject({
        billing: { grant: 'D-045', seller: expect.any(String) },
        // What a job of our API can carry, not the 50 that the model could take.
        references: { imagesMax: HAPPYWAN.maxReferenceImages },
      });
      expect(row.prices.every(({ sourceUrl }) => sourceUrl?.startsWith('https://'))).toBe(true);
    }
    expect([ali!.prices.length, prime!.prices.length, fal!.prices.length]).toEqual([9, 9, 6]);
    const sale = new Date('2027-01-14T00:00:00Z');
    expect(
      fal!.prices
        .filter(({ conditionsKey }) => conditionsKey === 'region=global;resolution=480p')
        .map((price) => [price.priceVersion, price.amountMicrosUsd, price.effectiveTo, price.effectiveFrom]),
    ).toEqual([
      [1, 25_000n, sale, new Date('2026-12-22T00:00:00Z')],
      [2, 50_000n, null, sale],
    ]);
    expect(fal!.capabilities).toMatchObject({ billing: { order: 1, tax: null } });
    expect(ali!.capabilities).toMatchObject({ billing: { order: 2, tax: { percent: 12 } } });
  });

  it('ends the old list prices of a database that was seeded before the sellers were connected', async () => {
    const model = await prisma.aiModel.findUniqueOrThrow({ where: { key: GRANTED[0]! } });
    const { billing: _billing, ...old } = model.capabilities as Record<string, unknown>;
    await prisma.aiModel.update({
      where: { id: model.id },
      data: { isEnabled: false, capabilities: old as never },
    });
    const listed = await prisma.aiModelPrice.create({
      data: {
        modelId: model.id,
        priceVersion: 1,
        unit: 'PER_OUTPUT_SECOND',
        amountMicrosUsd: 50_000n,
        conditions: { tier: '480P' },
        conditionsKey: 'tier=480P',
        effectiveFrom: new Date('2026-12-17T00:00:00Z'),
        sourceUrl: 'https://example.test/old',
      },
    });
    const result = await seedAiRegistry(prisma, { comfyuiUrl: null, devMock: false });
    expect(result.pricesInserted).toBe(0);
    const ended = await prisma.aiModelPrice.findUniqueOrThrow({ where: { id: listed.id } });
    expect(ended.effectiveTo).not.toBeNull();
    // The grant is new for this database, so the row is switched on once.
    expect((await prisma.aiModel.findUniqueOrThrow({ where: { id: model.id } })).isEnabled).toBe(true);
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
    await prisma.aiModel.update({ where: { key: GRANTED[2]! }, data: { isEnabled: false } });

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
    // The owner switched a seller off: it stays off.
    expect((await prisma.aiModel.findUniqueOrThrow({ where: { key: GRANTED[2]! } })).isEnabled).toBe(false);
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
