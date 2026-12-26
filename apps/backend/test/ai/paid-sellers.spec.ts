import { routes, type AiJobItem } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { seedAiRegistry } from '../../prisma/seed/ai-registry';
import { SafeHttpClient } from '../../src/kernel/http-client/safe-http.client';
import { JobsService } from '../../src/kernel/jobs/jobs.service';
import { StorageService } from '../../src/kernel/storage/storage.service';
import {
  ALIBABA_HAPPYWAN_KEY,
  ALIBABA_HAPPYWAN_PRIME_KEY,
} from '../../src/modules/ai/adapters/happywan/alibaba.adapter';
import {
  FAKE_ALIBABA_KEY,
  FAKE_FAL_KEY,
  FakeSellers,
  type SellerAnswering,
  type SellerReply,
} from '../../src/modules/ai/adapters/happywan/fake-sellers.fixture-spec';
import { FAL_HAPPYWAN_KEY } from '../../src/modules/ai/adapters/happywan/fal.adapter';
import { AiGatewayService } from '../../src/modules/ai/ai-gateway.service';
import { AiModule } from '../../src/modules/ai/ai.module';
import { AiDispatchHandler } from '../../src/modules/ai/handlers/dispatch.handler';
import { Clips } from '../../src/modules/media/clips.fixture-spec';
import { MediaToolError, MediaTools } from '../../src/modules/media/ffmpeg/media-tools';
import { pictureObject } from '../../src/modules/media/upload/intake.service';
import { TestApp, filmInput, type SignedIn } from '../harness';

const { ai, admin } = routes;
const AI_QUEUES = ['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle'] as const;
const DAY = 24 * 60 * 60_000;
const USD = 1_000_000;
/** 5 seconds at 480p with the sale price: 0.025 USD a second. */
const TAKE = 125_000;
/** What the limits hold for it: one second more, because the seller bills the seconds of the finished video. */
const HOLD = 150_000;
const RESULT = 'https://v3b.fal.media/files/b/take.mp4?signature=1';

/** The whole way of a paid take (D-045) with a server on this machine in place of the two sellers. */
describe('Paid HappyWan takes (fake sellers, embedded Postgres)', () => {
  let app: TestApp;
  let sellers: FakeSellers;
  let clips: Clips;
  let video: Buffer;
  let boss: SignedIn;
  let projectId: string;
  const models: Record<string, string> = {};

  const reason = { reasonCode: 'OTHER', reasonText: 'A limit for this test' } as const;

  const item = (prompt: string, extra: Partial<AiJobItem> = {}, settings: object = {}): AiJobItem => ({
    taskType: 'VIDEO_GENERATION',
    target: { projectId },
    input: {
      prompt,
      settings: { resolution: '480p', durationSec: 5, aspectRatio: '9:16', nativeAudio: true, ...settings },
    },
    modelId: models[FAL_HAPPYWAN_KEY]!,
    ...extra,
  });

  const estimate = async (items: AiJobItem[], who = boss) => {
    const run = await who.client.call(ai.createJobs, { body: { items } });
    if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    return run.estimate;
  };
  const start = async (items: AiJobItem[]): Promise<string> => {
    const { estimateToken, blockers } = await estimate(items);
    expect(blockers).toEqual([]);
    const run = await boss.client.call(ai.createJobs, { body: { items, estimateToken: estimateToken! } });
    if (run.outcome !== 'STARTED') throw new Error(`expected a start, got ${run.outcome}`);
    return run.jobs[0]!.id;
  };
  /** Runs what waits; every round moves the clock past the next status check. */
  const settle = async (rounds = 5) => {
    const failed: string[] = [];
    for (let round = 0; round < rounds; round++) {
      failed.push(...(await app.jobs.drain([...AI_QUEUES])).failed.map(({ message }) => message));
      app.clock.advance(31_000);
    }
    return failed;
  };
  const limitOf = async (scope: 'PLATFORM_DAILY' | 'PLATFORM_MONTHLY') =>
    (await boss.client.call(ai.listBudgets, { query: { scope: [scope] } })).items[0]!;
  const setLimit = async (scope: 'PLATFORM_DAILY' | 'PLATFORM_MONTHLY', limitMicrosUsd: number) => {
    const { version } = await limitOf(scope);
    return boss.client.call(ai.setBudget, { body: { scope, limitMicrosUsd, version, ...reason } });
  };
  /** What the job says, and what the budgets of the owner hold for it. */
  const money = async (jobId: string) => {
    const job = await app.prisma.generationJob.findUniqueOrThrow({
      where: { id: jobId },
      include: { attempts: true },
    });
    const reservations = await app.prisma.aiBudgetReservation.findMany({
      where: { jobId },
      include: { budget: { select: { scope: true } } },
    });
    const costs = await app.prisma.generationCostLine.findMany({ where: { jobId } });
    return {
      status: job.status,
      code: job.errorCode,
      text: job.errorMessage ?? '',
      attempts: job.attempts.length,
      actual: Number(job.actualCostMicrosUsd),
      reserved: Number(job.reservedMicrosUsd),
      platform: reservations
        .filter(({ budget }) => budget.scope.startsWith('PLATFORM'))
        .map((row) => [row.budget.scope, row.status, Number(row.settledMicrosUsd ?? 0)])
        .sort(),
      costs: costs.map((row) => [Number(row.actualMicrosUsd), row.source]),
    };
  };
  const spent = (micros: number) => [
    ['PLATFORM_DAILY', 'SETTLED', micros],
    ['PLATFORM_MONTHLY', 'SETTLED', micros],
  ];
  const givenBack = [
    ['PLATFORM_DAILY', 'RELEASED', 0],
    ['PLATFORM_MONTHLY', 'RELEASED', 0],
  ];

  /** fal.ai that makes every take: `seconds` is what it says the video has. */
  const falWorks = (seconds = 5, address: () => string = () => RESULT): SellerAnswering => {
    const known = new Set<string>();
    return ({ method, host, path }): SellerReply => {
      if (host === 'v3b.fal.media') return { body: video };
      if (method === 'POST') {
        const id = randomUUID();
        known.add(id);
        return { json: { request_id: id, status: 'IN_QUEUE' } };
      }
      const id = /requests\/([^/]+)/.exec(path)![1]!;
      if (!known.has(id)) return { status: 404, json: { detail: 'Request not found' } };
      return path.endsWith('/status')
        ? { json: { status: 'COMPLETED' } }
        : { json: { video: { url: address() }, duration: seconds } };
    };
  };

  const alibabaWorks = (seconds = 5): SellerAnswering => {
    const task = randomUUID();
    return ({ method, host }) => {
      if (host.startsWith('dashscope-result')) return { body: video };
      if (method === 'POST') return { json: { output: { task_id: task, task_status: 'PENDING' } } };
      return {
        json: {
          output: {
            task_id: task,
            task_status: 'SUCCEEDED',
            video_url: 'https://dashscope-result-sgp.oss-ap-southeast-1.aliyuncs.com/a.mp4?Expires=1',
          },
          usage: { duration: seconds, output_video_duration: seconds },
        },
      };
    };
  };

  /** What the strip of the model pages says about the key of a seller. */
  const keyOf = async (key: string) => {
    const { items } = await boss.client.call(ai.listProviders, { query: {} });
    const { activeKeyCount, status } = items.find((provider) => provider.key === key)!;
    return [activeKeyCount, status];
  };

  /** A take that waits in the queue while `act` happens between its claim and its request. */
  const whilePreparing = async (prompt: string, act: (jobId: string) => Promise<unknown>) => {
    const jobId = await start([item(prompt)]);
    const gateway = app.get(AiGatewayService);
    const read = gateway.adapterInput.bind(gateway);
    const spy = jest.spyOn(gateway, 'adapterInput').mockImplementationOnce(async (...args) => {
      const input = await read(...args);
      expect((await money(jobId)).status).toBe('SUBMITTING');
      await act(jobId);
      return input;
    });
    try {
      expect(await settle(2)).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    return money(jobId);
  };

  beforeAll(async () => {
    sellers = await FakeSellers.open();
    clips = await Clips.open();
    video = await clips.video({ seconds: 2, width: 480, height: 854, rate: 24, kbps: 400 });
    app = await TestApp.start({
      imports: [AiModule],
      override: (builder) => builder.overrideProvider(SafeHttpClient).useValue(sellers),
    });
    // The morning of a day, so no test runs over midnight by accident.
    app.clock.set(new Date(Math.ceil(app.clock.now().getTime() / DAY) * DAY + DAY / 3));
    await seedAiRegistry(app.prisma, { devMock: false, comfyuiUrl: null });
    for (const key of [FAL_HAPPYWAN_KEY, ALIBABA_HAPPYWAN_KEY, ALIBABA_HAPPYWAN_PRIME_KEY]) {
      models[key] = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key } })).id;
    }
    // The sale of the test ends some days from now, whatever the real date is. Two tests move the clock by a day.
    await saleEnds(new Date(app.clock.now().getTime() + 6 * DAY));
    boss = await app.make.staff('owner');
    projectId = (
      await app.prisma.productionProject.create({
        data: { title: 'Ранг: пепел', originalLanguageCode: 'en-US', ownerId: boss.user.id },
      })
    ).id;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await sellers?.close();
    await clips?.close();
  });

  beforeEach(async () => {
    sellers.reset();
    // The clock moves in every test, and a session lives for minutes.
    boss = await app.make.signIn(boss.user, {}, true);
  });

  async function saleEnds(at: Date): Promise<void> {
    const modelId = models[FAL_HAPPYWAN_KEY]!;
    await app.prisma.$transaction([
      app.prisma.aiModelPrice.updateMany({
        where: { modelId, priceVersion: 1 },
        data: { effectiveFrom: new Date(at.getTime() - 30 * DAY), effectiveTo: at },
      }),
      app.prisma.aiModelPrice.updateMany({
        where: { modelId, priceVersion: 2 },
        data: { effectiveFrom: at },
      }),
    ]);
  }

  it('waits for the keys: no price is confirmed and nobody is called', async () => {
    const waiting = await estimate([item('Before the key')]);
    expect(waiting.estimateToken).toBeNull();
    expect(waiting.blockers.map(({ code }) => code)).toContain('INTEGRATION_AWAITING_CONFIGURATION');
    expect(await keyOf('fal-ai')).toEqual([0, 'AWAITING_CONFIGURATION']);
    expect(sellers.requests).toEqual([]);
  });

  it('takes the key on the integration page, checks it without a generation and never shows it', async () => {
    const save = (integrationKey: string, values: Record<string, string>) =>
      boss.client.call(admin.configureIntegration, { params: { integrationKey }, body: { values } });
    const test = (integrationKey: string) =>
      boss.client.call(admin.testIntegration, { params: { integrationKey } });

    const saved = await save('fal-ai', { apiKey: FAKE_FAL_KEY });
    // The model pages know the key of the integration, and only of the seller that has one.
    expect(await keyOf('fal-ai')).toEqual([1, 'ACTIVE']);
    expect(await keyOf('alibaba')).toEqual([0, 'AWAITING_CONFIGURATION']);
    sellers.answer = () => ({ status: 401, json: { detail: `Invalid key ${FAKE_FAL_KEY}` } });
    const wrong = await test('fal-ai');
    expect(wrong.ok).toBe(false);
    sellers.answer = () => ({ status: 404, json: { detail: 'Request not found' } });
    expect((await test('fal-ai')).ok).toBe(true);

    const refused = await boss.client.fail(admin.configureIntegration, {
      params: { integrationKey: 'alibaba-model-studio' },
      body: { values: { region: 'cn-beijing', workspaceId: 'ws.evil.example', apiKey: FAKE_ALIBABA_KEY } },
    });
    expect(refused.code).toBe('VALIDATION_FAILED');
    await save('alibaba-model-studio', {
      region: 'ap-southeast-1',
      workspaceId: 'llm-example12',
      apiKey: FAKE_ALIBABA_KEY,
    });
    sellers.answer = () => ({ json: { output: { task_status: 'UNKNOWN' } } });
    expect((await test('alibaba-model-studio')).ok).toBe(true);
    expect(await keyOf('alibaba')).toEqual([1, 'ACTIVE']);
    expect(sellers.submissions()).toEqual([]);

    const listed = await boss.client.call(admin.listIntegrations);
    expect(listed.items.find(({ key }) => key === 'fal-ai')).toMatchObject({ status: 'ACTIVE' });
    const logs = await app.prisma.auditLog.findMany();
    const shown = JSON.stringify([saved, wrong, refused, listed, logs], (_key, value: unknown) =>
      typeof value === 'bigint' ? String(value) : value,
    );
    expect(shown).not.toContain(FAKE_FAL_KEY);
    expect(shown).not.toContain(FAKE_ALIBABA_KEY);
  });

  it('starts nothing while the limits are 0', async () => {
    expect(await limitOf('PLATFORM_DAILY')).toMatchObject({ limitMicrosUsd: 0, version: 0 });
    const priced = await estimate([item('With a limit of 0')]);
    expect(priced).toMatchObject({ totalMicrosUsd: TAKE, estimateToken: null });
    expect(priced.blockers.map(({ code }) => code)).toEqual(['BUDGET_NOT_SET', 'BUDGET_NOT_SET']);
    // The day alone is not enough.
    await setLimit('PLATFORM_DAILY', 5 * USD);
    expect((await estimate([item('Without a month')])).blockers.map(({ code }) => code)).toEqual([
      'BUDGET_NOT_SET',
    ]);
    expect(await app.prisma.generationJob.count()).toBe(0);
    expect(sellers.requests).toEqual([]);
  });

  it('lets only the owner set a limit, writes it down and carries it into the next day', async () => {
    const { version, limitMicrosUsd } = await limitOf('PLATFORM_MONTHLY');
    expect(limitMicrosUsd).toBe(0);
    const body = { scope: 'PLATFORM_MONTHLY', limitMicrosUsd: 50 * USD, version, ...reason } as const;
    for (const role of ['creator', 'tech_admin'] as const) {
      const other = await app.make.staff(role);
      expect((await other.client.fail(ai.setBudget, { body })).code).toBe('FORBIDDEN');
    }
    const key = randomUUID();
    const set = await boss.client.call(ai.setBudget, { body, idempotencyKey: key });
    expect(set).toMatchObject({ limitMicrosUsd: 50 * USD, version: version + 1 });
    expect(await boss.client.call(ai.setBudget, { body, idempotencyKey: key })).toEqual(set);
    expect((await boss.client.fail(ai.setBudget, { body })).code).toBe('VERSION_CONFLICT');
    const other = { ...body, scope: 'NONPROD_MONTHLY', version: 0 } as const;
    expect((await boss.client.fail(ai.setBudget, { body: other })).code).toBe('VALIDATION_FAILED');

    const logs = await app.prisma.auditLog.findMany({ where: { action: 'ai.budget.set', entityId: set.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actorUserId: boss.user.id,
      before: { scope: 'PLATFORM_MONTHLY', limitMicrosUsd: 0 },
      after: { scope: 'PLATFORM_MONTHLY', limitMicrosUsd: 50 * USD },
    });

    app.clock.advance(DAY);
    boss = await app.make.signIn(boss.user, {}, true);
    expect(await limitOf('PLATFORM_DAILY')).toMatchObject({
      limitMicrosUsd: 5 * USD,
      spentMicrosUsd: 0,
      version: 0,
    });
  });

  it('lists fal.ai first and shows the price of today at both sellers, tax included', async () => {
    const list = await boss.client.call(ai.listModelOptions, {
      query: { taskType: 'VIDEO_GENERATION', projectId },
    });
    const paid = list.items.filter(({ pricing }) => pricing);
    expect(paid.map(({ key }) => key)).toEqual([
      FAL_HAPPYWAN_KEY,
      ALIBABA_HAPPYWAN_KEY,
      ALIBABA_HAPPYWAN_PRIME_KEY,
    ]);
    expect(paid.every(({ eligible, isRecommended }) => eligible && !isRecommended)).toBe(true);
    const rates = (index: number) =>
      paid[index]!.pricing!.rates.map(({ resolution, perSecondMicrosUsd }) => [
        resolution,
        perSecondMicrosUsd,
      ]);
    expect(paid[0]!.pricing).toMatchObject({ seller: 'fal.ai', region: 'global', tax: null });
    expect(rates(0)).toEqual([
      ['480p', 25_000],
      ['720p', 50_000],
      ['1080p', 100_000],
    ]);
    expect(paid[0]!.pricing!.rates[0]).toMatchObject({ nextPerSecondMicrosUsd: 50_000 });
    expect(paid[0]!.pricing!.rates[0]!.validUntil).not.toBeNull();
    expect(paid[1]!.pricing).toMatchObject({ region: 'ap-southeast-1', tax: { percent: 12 } });
    expect(rates(1)).toEqual([
      ['480p', 56_000],
      ['720p', 112_000],
      ['1080p', 224_000],
    ]);

    const priced = await estimate([item('x', { modelId: models[ALIBABA_HAPPYWAN_KEY]! })]);
    // Five seconds are the price, six are held, both with the VAT.
    expect(priced).toMatchObject({ totalMicrosUsd: 280_000, reserveMicrosUsd: 336_000 });
    expect(priced.items[0]!.pricing).toMatchObject({
      netMicrosUsd: 250_000,
      taxMicrosUsd: 30_000,
      tax: { percent: 12, note: expect.stringContaining('НДС') },
      seconds: 5,
    });
  });

  it('is for the owner only, and only when he picks the model', async () => {
    const creator = await app.make.staff('creator');
    const own = (
      await app.prisma.productionProject.create({
        data: { title: 'Own', originalLanguageCode: 'en-US', ownerId: creator.user.id },
      })
    ).id;
    const asked = await estimate([item('By a creator', { target: { projectId: own } })], creator);
    expect(asked.estimateToken).toBeNull();
    expect(asked.blockers.map(({ code }) => code)).toEqual(['MODEL_NOT_ELIGIBLE']);
    // Without a chosen model nothing falls back to a paid one.
    const { modelId: _chosen, ...unchosen } = item('Nobody chose a model');
    const open = await estimate([unchosen]);
    expect(open.estimateToken).toBeNull();
    expect(sellers.requests).toEqual([]);
  });

  it('refuses settings without a price instead of guessing one', async () => {
    for (const settings of [{ resolution: '704x1280' }, { durationSec: 3.04 }, { durationSec: 46 }]) {
      const priced = await estimate([item('Not for this model', {}, settings)]);
      expect([settings, priced.estimateToken]).toEqual([settings, null]);
      expect(priced.blockers.map(({ code }) => code)).toEqual(['MODEL_NOT_ELIGIBLE']);
    }
    const modelId = models[ALIBABA_HAPPYWAN_KEY]!;
    const where = { modelId, conditionsKey: 'region=ap-southeast-1;resolution=720p' };
    const past = new Date(app.clock.now().getTime() - 1000);
    await app.prisma.aiModelPrice.updateMany({ where, data: { effectiveTo: past } });
    const unknown = await estimate([item('No price', { modelId }, { resolution: '720p' })]);
    expect(unknown).toMatchObject({ estimateToken: null, totalMicrosUsd: null });
    await app.prisma.aiModelPrice.updateMany({ where, data: { effectiveTo: null } });
  });

  it('reserves the full price, sends once, imports the take and settles the real seconds', async () => {
    sellers.answer = falWorks(4);
    const before = await limitOf('PLATFORM_DAILY');
    const items = [item('A detective under neon rain')];
    const priced = await estimate(items);
    expect(priced).toMatchObject({ totalMicrosUsd: TAKE, reserveMicrosUsd: HOLD });
    for (const { remainingMicrosUsd, remainingAfterMicrosUsd } of priced.budgets) {
      expect(remainingAfterMicrosUsd).toBe(remainingMicrosUsd - HOLD);
    }
    const body = { items, estimateToken: priced.estimateToken! };
    const key = randomUUID();
    const run = await boss.client.call(ai.createJobs, { body, idempotencyKey: key });
    const again = await boss.client.call(ai.createJobs, { body, idempotencyKey: key });
    if (run.outcome !== 'STARTED' || again.outcome !== 'STARTED') throw new Error('expected a start');
    const jobId = run.jobs[0]!.id;
    expect(again.jobs.map(({ id }) => id)).toEqual([jobId]);
    // Held before anything leaves.
    expect(sellers.requests).toEqual([]);
    expect((await limitOf('PLATFORM_DAILY')).reservedMicrosUsd).toBe(before.reservedMicrosUsd + HOLD);

    expect(await settle()).toEqual([]);
    expect(sellers.submissions()).toHaveLength(1);
    expect(await money(jobId)).toMatchObject({
      status: 'SUCCEEDED',
      attempts: 1,
      actual: 100_000,
      reserved: 0,
      platform: spent(100_000),
      costs: [[100_000, 'METERED']],
    });
    const after = await limitOf('PLATFORM_DAILY');
    expect(after.reservedMicrosUsd).toBe(before.reservedMicrosUsd);
    expect(after.spentMicrosUsd).toBe(before.spentMicrosUsd + 100_000);
    const job = await boss.client.call(ai.getJob, { params: { jobId } });
    const { asset } = job.results[0]!;
    expect(asset).toMatchObject({ kind: 'VIDEO', status: 'READY', isTest: false });
    // The grid of takes shows a picture of the video, which the import has stored beside it.
    expect(asset!.thumbnailUrl).toEqual(expect.stringMatching(/^http/));
    expect(await app.get(StorageService).head(pictureObject('private', asset!.id, 360))).not.toBeNull();
    // Neither the signed address nor the key is stored anywhere in the job.
    const stored = await app.prisma.generationAttempt.findMany({ where: { jobId } });
    expect(JSON.stringify(stored, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(
      /signature=|fake-fal-key/,
    );
    const started = await app.prisma.auditLog.findMany({
      where: { action: 'ai.paid_job.start', entityId: jobId },
    });
    expect(started).toHaveLength(1);
    expect(started[0]!.after).toMatchObject({
      seller: 'fal.ai',
      seconds: 5,
      priceMicrosUsd: TAKE,
      reservedMicrosUsd: HOLD,
    });
  });

  it('makes a take at Alibaba with the VAT in the reservation and in the bill', async () => {
    sellers.answer = alibabaWorks();
    const jobId = await start([item('At the other seller', { modelId: models[ALIBABA_HAPPYWAN_KEY]! })]);
    expect((await money(jobId)).reserved).toBe(336_000);
    expect(await settle()).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(280_000) });
    expect(sellers.submissions()).toHaveLength(1);
  });

  it('[D-047] sends both sellers the clip of one prompt, and neither his own text nor the cards', async () => {
    const { prompt, settings } = filmInput();
    for (const [key, answer] of [
      [FAL_HAPPYWAN_KEY, falWorks(settings.durationSec)],
      [ALIBABA_HAPPYWAN_KEY, alibabaWorks(settings.durationSec)],
    ] as const) {
      sellers.reset();
      sellers.answer = answer;
      const jobId = await start([item(prompt, { modelId: models[key]! }, settings)]);
      expect(await settle()).toEqual([]);
      expect((await money(jobId)).status).toBe('SUCCEEDED');
      const [sent, ...more] = sellers.submissions();
      expect(more).toEqual([]);
      const words = JSON.stringify(sent!.json);
      expect(words).toContain(JSON.stringify(prompt));
      expect(words).not.toMatch(/onePrompt|Alex Morgan|madeBy/);
      const job = await boss.client.call(ai.getJob, { params: { jobId } });
      expect(job.input).toMatchObject({ settings: { onePrompt: settings.onePrompt } });
    }
  });

  it('stops at the limit', async () => {
    const { spentMicrosUsd, reservedMicrosUsd } = await limitOf('PLATFORM_DAILY');
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + HOLD - 1);
    const over = await estimate([item('One micro-dollar too much')]);
    expect(over.estimateToken).toBeNull();
    expect(over.blockers.map(({ code }) => code)).toEqual(['BUDGET_EXCEEDED']);
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + HOLD);
    expect((await estimate([item('It fits exactly')])).estimateToken).not.toBeNull();
  });

  it('never passes the limit when the video is a fraction longer than asked', async () => {
    sellers.answer = falWorks(5.04);
    const { spentMicrosUsd, reservedMicrosUsd } = await limitOf('PLATFORM_DAILY');
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + HOLD);
    const jobId = await start([item('Five seconds and one frame')]);
    expect(await settle()).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(126_000) });
    const after = await limitOf('PLATFORM_DAILY');
    expect(after.spentMicrosUsd).toBe(spentMicrosUsd + 126_000);
    expect(after.spentMicrosUsd + after.reservedMicrosUsd).toBeLessThanOrEqual(after.limitMicrosUsd);
  });

  it('does not start above the cost cap of the action', async () => {
    await setLimit('PLATFORM_DAILY', 20 * USD);
    const items = [item('At most this much')];
    const ask = async (costCapMicrosUsd: number) => {
      const run = await boss.client.call(ai.createJobs, { body: { items, costCapMicrosUsd } });
      if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
      return run.estimate;
    };
    const over = await ask(TAKE - 1);
    expect(over).toMatchObject({ totalMicrosUsd: TAKE, estimateToken: null });
    expect(over.blockers).toEqual([
      { code: 'MODEL_NOT_ELIGIBLE', message: expect.stringContaining('0,125 $'), itemIndex: null },
    ]);
    const fits = await ask(TAKE);
    expect(fits.blockers).toEqual([]);
    // The cap belongs to the confirmation: it cannot be changed or left out afterwards.
    const body = { items, estimateToken: fits.estimateToken! };
    expect((await boss.client.fail(ai.createJobs, { body })).code).toBe('VALIDATION_FAILED');
    expect(sellers.requests).toEqual([]);
  });

  it('starts one paid action per confirmation, also under another key', async () => {
    sellers.answer = falWorks();
    const items = [item('Confirmed once')];
    const first = await estimate(items);
    const second = await estimate(items);
    // The same take asked for twice at the same moment is two confirmations.
    expect(first.estimateToken).not.toBe(second.estimateToken);
    const body = { items, estimateToken: first.estimateToken! };
    const before = await app.prisma.generationJob.count();
    await boss.client.call(ai.createJobs, { body });
    expect((await boss.client.fail(ai.createJobs, { body })).code).toBe('GONE');
    const raced = { items, estimateToken: second.estimateToken! };
    const answers = await Promise.all([1, 2].map(() => boss.client.send(ai.createJobs, { body: raced })));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
    expect(await app.prisma.generationJob.count()).toBe(before + 2);
    expect(await settle(7)).toEqual([]);
    expect(sellers.submissions()).toHaveLength(2);
  });

  it('starts one of two simultaneous requests when the limit has room for one', async () => {
    sellers.answer = falWorks();
    const { spentMicrosUsd, reservedMicrosUsd } = await limitOf('PLATFORM_DAILY');
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + HOLD);
    const requests = await Promise.all(
      ['Left', 'Right'].map(async (prompt) => {
        const items = [item(prompt)];
        return { items, estimateToken: (await estimate(items)).estimateToken! };
      }),
    );
    expect(requests.every(({ estimateToken }) => estimateToken !== null)).toBe(true);
    const answers = await Promise.all(requests.map((body) => boss.client.send(ai.createJobs, { body })));
    const errors = answers.flatMap(({ body }) => {
      const { error } = body as { error?: { code: string } };
      return error ? [error.code] : [];
    });
    expect(errors).toEqual(['BUDGET_EXCEEDED']);
    expect(await settle()).toEqual([]);
    expect(sellers.submissions()).toHaveLength(1);
    const after = await limitOf('PLATFORM_DAILY');
    // The margin came back with the bill.
    expect(after.spentMicrosUsd + after.reservedMicrosUsd).toBe(after.limitMicrosUsd - (HOLD - TAKE));
    await setLimit('PLATFORM_DAILY', 20 * USD);
  });

  it('gives the money back when the seller refuses the key, and does not try again', async () => {
    sellers.answer = () => ({ status: 401, json: { detail: 'Invalid key' } });
    const jobId = await start([item('With a wrong key')]);
    expect(await settle()).toEqual([]);
    expect(sellers.submissions()).toHaveLength(1);
    expect(await money(jobId)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      actual: 0,
      platform: givenBack,
      costs: [],
      text: expect.stringContaining('Деньги не списаны'),
    });
  });

  it('counts a refused content at fal.ai at its full price, and does not try again', async () => {
    sellers.answer = () => ({
      status: 422,
      json: { detail: [{ type: 'content_policy_violation', msg: 'Not allowed' }] },
    });
    const jobId = await start([item('Something the seller refuses')]);
    expect(await settle()).toEqual([]);
    expect(sellers.submissions()).toHaveLength(1);
    expect(await money(jobId)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      code: 'CONTENT_REJECTED',
      actual: TAKE,
      platform: spent(TAKE),
      costs: [[TAKE, 'ESTIMATE_FALLBACK']],
      text: expect.stringContaining('полная цена'),
    });
    expect((await boss.client.fail(ai.retryJob, { params: { jobId }, body: {} })).code).toBe('INVALID_STATE');
  });

  it('never sends a take again when the answer was lost, and counts it as paid', async () => {
    sellers.patienceMs = 200;
    sellers.answer = () => 'HANG';
    const jobId = await start([item('The answer is lost')]);
    expect((await app.jobs.drain(['ai.dispatch'])).failed).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'UNKNOWN_NEEDS_RECONCILE', reserved: HOLD });
    sellers.answer = falWorks();
    expect(await settle()).toEqual([]);
    expect(sellers.submissions()).toHaveLength(1);
    expect(await money(jobId)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      code: 'ANSWER_LOST',
      attempts: 1,
      actual: TAKE,
      platform: spent(TAKE),
    });
  });

  it('sends a take later when the seller is full, and gives the money back when it cannot be reached', async () => {
    const works = falWorks();
    let busy = 1;
    sellers.answer = (request) =>
      request.method === 'POST' && busy-- > 0
        ? { status: 429, json: { detail: 'Too many requests' } }
        : works(request);
    const later = await start([item('The queue is full')]);
    expect(await settle(7)).toEqual([]);
    expect(await money(later)).toMatchObject({ status: 'SUCCEEDED', attempts: 1, platform: spent(TAKE) });

    sellers.isDown = true;
    const unreachable = await start([item('Nobody answers the phone')]);
    expect(await settle()).toEqual([]);
    expect(await money(unreachable)).toMatchObject({ status: 'FAILED_NEEDS_REVIEW', platform: givenBack });
  });

  it('counts a task the seller no longer knows at its full price', async () => {
    sellers.answer = ({ method }) =>
      method === 'POST'
        ? { json: { request_id: randomUUID() } }
        : { status: 404, json: { detail: 'Request not found' } };
    const jobId = await start([item('The task expires')]);
    await settle(2);
    // A moment after the start a seller may not know its new task yet.
    expect((await money(jobId)).status).toBe('RUNNING');
    app.clock.advance(16 * 60_000);
    expect(await settle(2)).toEqual([]);
    expect(await money(jobId)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      code: 'TASK_EXPIRED',
      platform: spent(TAKE),
    });
    expect(sellers.submissions()).toHaveLength(1);
  });

  it('does not download a result from a foreign host, and brings it once the host is known', async () => {
    let address = 'https://evil.example/take.mp4';
    sellers.answer = falWorks(5, () => address);
    const jobId = await start([item('The file is somewhere else')]);
    expect(await settle(3)).toEqual([]);
    // Paid for, so it is not given up: the screen names the host while the seller still keeps the file.
    expect(await money(jobId)).toMatchObject({
      status: 'RUNNING',
      code: 'FOREIGN_HOST',
      reserved: HOLD,
      text: expect.stringContaining('evil.example'),
    });
    expect(sellers.requests.every(({ host }) => host === 'queue.fal.run')).toBe(true);
    address = RESULT;
    app.clock.advance(6 * 60_000);
    expect(await settle(2)).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', code: null, platform: spent(TAKE) });
    expect(sellers.submissions()).toHaveLength(1);
  });

  it('gives a result on a foreign host up when the seller no longer keeps it', async () => {
    sellers.answer = falWorks(5, () => 'https://evil.example/take.mp4');
    const jobId = await start([item('The host stays unknown')]);
    expect(await settle(3)).toEqual([]);
    expect((await money(jobId)).status).toBe('RUNNING');
    app.clock.advance(23 * 60 * 60_000);
    expect(await settle(2)).toEqual([]);
    expect(await money(jobId)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      code: 'FOREIGN_HOST',
      platform: spent(TAKE),
      text: expect.stringContaining('evil.example'),
    });
    expect(sellers.requests.every(({ host }) => host === 'queue.fal.run')).toBe(true);
  });

  it('fetches a paid result again when the line breaks', async () => {
    const works = falWorks();
    let broken = true;
    sellers.answer = (request) =>
      broken && request.host === 'v3b.fal.media' ? { status: 503, body: 'x' } : works(request);
    const jobId = await start([item('The line breaks')]);
    await settle(2);
    expect((await money(jobId)).status).toBe('RUNNING');
    broken = false;
    app.clock.advance(6 * 60_000);
    await settle(2);
    expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(TAKE) });
    expect(sellers.submissions()).toHaveLength(1);
  });

  describe('does not lose a take that this computer cannot take in at the moment', () => {
    const downloads = () => sellers.requests.filter(({ host }) => host === 'v3b.fal.media').length;
    const files = () =>
      app.prisma.mediaAsset.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } });
    const system = (code: string) => Object.assign(new Error(code), { code });
    const troubles = {
      memory: () =>
        jest
          .spyOn(app.get(MediaTools), 'ffmpeg')
          .mockRejectedValue(new MediaToolError('ffmpeg ended with -12', 'Cannot allocate memory')),
      disk: () => jest.spyOn(app.get(StorageService), 'put').mockRejectedValue(system('ENOSPC')),
      storage: () => jest.spyOn(app.get(StorageService), 'put').mockRejectedValue(system('EPERM')),
    };

    it.each([
      // With the file in our storage the seller is not asked for it again.
      ['memory', 'NO_MEMORY', 'Видео готово. Не хватает памяти, пробую ещё раз', 1],
      ['disk', 'NO_DISK_SPACE', 'Видео готово. Не хватает места на диске, пробую ещё раз', 5],
      ['storage', 'NOT_STORED', 'Видео готово. Файл пока не сохранился, пробую ещё раз', 5],
    ] as const)(
      '%s: says what it waits for, and brings the take as soon as it can',
      async (kind, code, text, fetched) => {
        sellers.answer = falWorks();
        const before = (await files()).length;
        const jobId = await start([item(`This computer has no ${kind}`)]);
        const trouble = troubles[kind]();
        try {
          expect(await settle(2)).toEqual([]);
          expect(await money(jobId)).toMatchObject({
            status: 'RUNNING',
            code,
            text,
            reserved: HOLD,
            costs: [],
          });
          // The pauses grow: about four tries in the first five minutes.
          expect(await settle(10)).toEqual([]);
          expect(trouble).toHaveBeenCalledTimes(4);
          expect(await money(jobId)).toMatchObject({ status: 'RUNNING', text });
        } finally {
          trouble.mockRestore();
        }
        app.clock.advance(5 * 60_000);
        expect(await settle(2)).toEqual([]);
        const done = await money(jobId);
        expect(done).toMatchObject({ status: 'SUCCEEDED', code: null, text: '', attempts: 1 });
        expect(done).toMatchObject({ platform: spent(TAKE), costs: [[TAKE, 'METERED']] });
        expect(sellers.submissions()).toHaveLength(1);
        expect(downloads()).toBe(fetched);
        // One file, and none that nobody uses.
        expect((await files()).slice(before).map(({ status }) => status)).toEqual(['READY']);
        expect(await app.jobs.waiting('ai.import')).toEqual([]);
      },
    );

    it('is not taken for lost by the sweep while it waits', async () => {
      sellers.answer = falWorks();
      const jobId = await start([item('Waits for memory for an hour')]);
      const trouble = troubles.memory();
      try {
        for (let minutes = 0; minutes < 60; minutes += 5) {
          expect(await settle(2)).toEqual([]);
          app.clock.advance(4 * 60_000);
          await app.jobs.runCron('ai.sweep');
          expect(await app.jobs.waiting('ai.reconcile')).toEqual([]);
        }
        expect(await app.jobs.waiting('ai.import')).toHaveLength(1);
        expect(await money(jobId)).toMatchObject({ status: 'RUNNING', reserved: HOLD, costs: [] });
      } finally {
        trouble.mockRestore();
      }
      app.clock.advance(5 * 60_000);
      expect(await settle(2)).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(TAKE) });
    });

    it('gives it up when the seller keeps the file no longer, and books it once', async () => {
      sellers.answer = falWorks();
      const before = (await files()).length;
      const jobId = await start([item('No memory for a whole day')]);
      const trouble = troubles.memory();
      try {
        expect(await settle(2)).toEqual([]);
        app.clock.advance(23 * 60 * 60_000);
        expect(await settle(3)).toEqual([]);
      } finally {
        trouble.mockRestore();
      }
      expect(await money(jobId)).toMatchObject({
        status: 'FAILED_NEEDS_REVIEW',
        text: expect.stringContaining('оплачено'),
        platform: spent(TAKE),
        costs: [[TAKE, 'METERED']],
      });
      const [file, ...others] = (await files()).slice(before);
      expect(others).toEqual([]);
      expect(file!.status).toBe('REJECTED');
      const { objectKey } = file!;
      expect(await app.get(StorageService).head({ bucket: 'quarantine', key: objectKey })).toBeNull();
    });

    it('refuses a file that is really broken at once', async () => {
      const works = falWorks();
      sellers.answer = (request) =>
        request.host === 'v3b.fal.media' ? { body: video.subarray(0, video.length / 2) } : works(request);
      const jobId = await start([item('Half a file')]);
      expect(await settle(2)).toEqual([]);
      expect(await money(jobId)).toMatchObject({
        status: 'FAILED_NEEDS_REVIEW',
        code: 'UPLOAD_REJECTED',
        platform: spent(TAKE),
        costs: [[TAKE, 'METERED']],
      });
      expect(downloads()).toBe(1);
      expect(sellers.submissions()).toHaveLength(1);
    });
  });

  it('gives the place of a finished take without its file to the next one, and never runs more than two', async () => {
    const prompts = new Map<string, string>();
    let isForeign = true;
    let isBusy = true;
    sellers.answer = ({ method, host, path, json }) => {
      if (host === 'v3b.fal.media') return { body: video };
      if (method === 'POST') {
        const id = randomUUID();
        prompts.set(id, String(json!.prompt));
        return { json: { request_id: id, status: 'IN_QUEUE' } };
      }
      const isDone = prompts.get(/requests\/([^/]+)/.exec(path)![1]!)!.startsWith('Finished');
      if (path.endsWith('/status'))
        return { json: { status: isDone || !isBusy ? 'COMPLETED' : 'IN_PROGRESS' } };
      const url = isDone && isForeign ? 'https://evil.example/take.mp4' : RESULT;
      return { json: { video: { url }, duration: 5 } };
    };
    const startAll = async (names: string[]) => {
      const ids: string[] = [];
      for (const name of names) ids.push(await start([item(name)]));
      return ids;
    };
    const statuses = async (ids: string[]) =>
      (await Promise.all(ids.map(money))).map(({ status }) => status).sort();

    const finished = await startAll(['Finished, file one', 'Finished, file two']);
    expect(await settle(3)).toEqual([]);
    for (const jobId of finished) {
      expect(await money(jobId)).toMatchObject({ status: 'RUNNING', code: 'FOREIGN_HOST', reserved: HOLD });
    }

    const next = await startAll(['Next one', 'Next two', 'Next three']);
    expect(await settle(3)).toEqual([]);
    // Both places are free for the next takes, and the third one waits: two is what the seller runs at once.
    expect(sellers.submissions()).toHaveLength(4);
    expect(await statuses(next)).toEqual(['QUEUED', 'RUNNING', 'RUNNING']);
    // The money of the two without a file stays held.
    for (const jobId of finished) expect((await money(jobId)).reserved).toBe(HOLD);

    isForeign = false;
    isBusy = false;
    app.clock.advance(6 * 60_000);
    expect(await settle(6)).toEqual([]);
    for (const jobId of [...finished, ...next]) {
      expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', attempts: 1, platform: spent(TAKE) });
    }
    expect(sellers.submissions()).toHaveLength(5);
  });

  it('gives the money back for a cancellation in time, and brings the take when it was too late', async () => {
    const works = falWorks();
    const withCancel =
      (status: number): SellerAnswering =>
      (request) => {
        if (request.method === 'PUT') return { status, json: { status: 'x' } };
        return works(request);
      };
    sellers.answer = withCancel(200);
    const inTime = await start([item('Stopped in time')]);
    await app.jobs.drain(['ai.dispatch']);
    await boss.client.call(ai.cancelJob, { params: { jobId: inTime }, body: { reason: 'wrong take' } });
    expect(await settle()).toEqual([]);
    expect(await money(inTime)).toMatchObject({ status: 'CANCELLED', platform: givenBack, costs: [] });

    sellers.answer = withCancel(400);
    const tooLate = await start([item('Stopped too late')]);
    await app.jobs.drain(['ai.dispatch']);
    await boss.client.call(ai.cancelJob, { params: { jobId: tooLate }, body: {} });
    expect(await settle()).toEqual([]);
    expect(await money(tooLate)).toMatchObject({ status: 'SUCCEEDED', platform: spent(TAKE) });
  });

  describe('a cancellation reaches the seller at once, not at the next check', () => {
    /** fal.ai that runs a take until `works.done`, and answers a cancellation with `works.cancel`. */
    const slowFal = () => {
      const works = { done: false, cancel: 200 };
      const finished = falWorks();
      sellers.answer = (request) => {
        if (request.method === 'PUT') return { status: works.cancel, json: { status: 'x' } };
        if (!works.done && request.path.endsWith('/status')) return { json: { status: 'IN_PROGRESS' } };
        return finished(request);
      };
      return works;
    };
    const asked = () => sellers.requests.filter(({ method }) => method === 'PUT').length;
    const cancel = (jobId: string) => boss.client.call(ai.cancelJob, { params: { jobId }, body: {} });
    /** Only what may run at this moment: the clock stands still. */
    const now = async () => (await app.jobs.drain([...AI_QUEUES])).failed;
    /** The checks that are planned for this take. */
    const planned = async (jobId: string) => {
      const attempts = await app.prisma.generationAttempt.findMany({
        where: { jobId },
        select: { id: true },
      });
      const waiting = (await app.jobs.waiting('ai.poll')) as { attemptId: string }[];
      return waiting.filter(({ attemptId }) => attempts.some(({ id }) => id === attemptId)).length;
    };

    it('in time: the money is free again, and the planned check does nothing', async () => {
      slowFal();
      const jobId = await start([item('Cancelled a second after it was sent')]);
      expect(await now()).toEqual([]);
      await cancel(jobId);
      expect(await now()).toEqual([]);
      expect(await money(jobId)).toMatchObject({
        status: 'CANCELLED',
        code: null,
        platform: givenBack,
        costs: [],
      });
      expect(asked()).toBe(1);
      const calls = sellers.requests.length;
      expect(await settle(2)).toEqual([]);
      expect(sellers.requests).toHaveLength(calls);
    });

    it('too late: says so while the take still runs, asks once and keeps one line of checks', async () => {
      const works = slowFal();
      works.cancel = 400;
      const jobId = await start([item('Cancelled after the seller began')]);
      expect(await now()).toEqual([]);
      await cancel(jobId);
      expect(await now()).toEqual([]);
      const running = {
        status: 'RUNNING',
        code: 'CANCEL_TOO_LATE',
        reserved: HOLD,
        text: expect.stringContaining('Отмена пришла поздно'),
      };
      expect(await money(jobId)).toMatchObject(running);
      expect(await planned(jobId)).toBe(1);
      expect(await settle(3)).toEqual([]);
      expect(await money(jobId)).toMatchObject(running);
      expect(await planned(jobId)).toBe(1);
      expect(asked()).toBe(1);

      works.done = true;
      expect(await settle(2)).toEqual([]);
      const done = await money(jobId);
      expect(done).toMatchObject({ status: 'SUCCEEDED', code: null, platform: spent(TAKE) });
      expect(done.costs).toHaveLength(1);
      expect(asked()).toBe(1);
      const summary = await boss.client.call(ai.getJob, { params: { jobId } });
      expect(summary.cancelRequestedAt).not.toBeNull();
    });

    // 404: the seller does not know a task that was sent a moment ago.
    it.each([500, 404])('no answer (%i): the next planned check asks again', async (status) => {
      const works = slowFal();
      works.cancel = status;
      const jobId = await start([item('The seller does not answer the cancellation')]);
      expect(await now()).toEqual([]);
      await cancel(jobId);
      expect(await now()).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'RUNNING', code: null, reserved: HOLD });
      expect(await planned(jobId)).toBe(1);
      works.cancel = 200;
      expect(await settle(1)).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'RUNNING' });
      expect(await settle(1)).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'CANCELLED', platform: givenBack, costs: [] });
    });

    it('too late, and the server was off for a while: the card still says so after the reconcile', async () => {
      const works = slowFal();
      works.cancel = 202;
      const jobId = await start([item('Cancelled too late before a break')]);
      expect(await now()).toEqual([]);
      await cancel(jobId);
      expect(await now()).toEqual([]);
      const attempt = await app.prisma.generationAttempt.findFirstOrThrow({ where: { jobId } });
      await app
        .get(JobsService)
        .enqueue('ai.reconcile', { attemptId: attempt.id }, { singletonKey: attempt.id });
      expect(await now()).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'RUNNING', code: 'CANCEL_TOO_LATE' });
      expect(asked()).toBe(1);
      works.done = true;
      expect(await settle(2)).toEqual([]);
      expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(TAKE) });
    });

    it('while the request is on its way: asks as soon as the take has an id', async () => {
      slowFal();
      const record = AiDispatchHandler.prototype.recordSubmitted;
      const spy = jest
        .spyOn(AiDispatchHandler.prototype, 'recordSubmitted')
        .mockImplementationOnce(async function (this: AiDispatchHandler, ...args) {
          await cancel(args[0]);
          return record.apply(this, args);
        });
      try {
        const jobId = await start([item('Cancelled while it is sent')]);
        expect(await now()).toEqual([]);
        expect(sellers.submissions()).toHaveLength(1);
        expect(asked()).toBe(1);
        expect(await money(jobId)).toMatchObject({ status: 'CANCELLED', platform: givenBack, costs: [] });
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('needs a new confirmation for another try of a failed take', async () => {
    sellers.answer = () => ({ status: 500, json: { detail: 'Internal error' } });
    const jobId = await start([item('Fails once')]);
    expect(await settle()).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'FAILED_NEEDS_REVIEW', platform: givenBack });
    expect(sellers.submissions()).toHaveLength(1);

    sellers.answer = falWorks();
    const priced = await boss.client.call(ai.retryJob, { params: { jobId }, body: {} });
    if (priced.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    expect(priced.estimate.totalMicrosUsd).toBe(TAKE);
    await boss.client.call(ai.retryJob, {
      params: { jobId },
      body: { estimateToken: priced.estimate.estimateToken! },
    });
    expect(await settle()).toEqual([]);
    const done = await money(jobId);
    expect(done).toMatchObject({ status: 'SUCCEEDED', attempts: 2, actual: TAKE });
    expect(done.platform).toEqual([...givenBack, ...spent(TAKE)].sort());
  });

  it('answers a repeated retry with the job, also when the repeated take has failed again', async () => {
    sellers.answer = () => ({ status: 500, json: { detail: 'Internal error' } });
    const jobId = await start([item('Refused at the second try')]);
    expect(await settle(2)).toEqual([]);
    const priceOf = async (cap?: number) => {
      const body = cap === undefined ? {} : { costCapMicrosUsd: cap };
      const run = await boss.client.call(ai.retryJob, { params: { jobId }, body });
      if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
      return run.estimate;
    };
    expect((await priceOf(TAKE - 1)).estimateToken).toBeNull();
    const { estimateToken } = await priceOf();
    // This refusal may be billed and may be tried again by hand.
    sellers.answer = () => ({ status: 422, json: { detail: [{ type: 'value_error', msg: 'x' }] } });
    const request = { params: { jobId }, body: { estimateToken: estimateToken! } };
    const idempotencyKey = randomUUID();
    await boss.client.call(ai.retryJob, { ...request, idempotencyKey });
    expect(await settle(2)).toEqual([]);
    const refused = await money(jobId);
    expect(refused).toMatchObject({ status: 'FAILED_NEEDS_REVIEW', code: 'INVALID_INPUT', actual: TAKE });

    // The answer of the first call was lost, and the browser sends the same request once more.
    const again = await boss.client.call(ai.retryJob, { ...request, idempotencyKey });
    expect(again).toMatchObject({
      outcome: 'STARTED',
      jobs: [{ id: jobId, status: 'FAILED_NEEDS_REVIEW' }],
    });
    // A new key does not help a confirmation that was used.
    expect((await boss.client.fail(ai.retryJob, request)).code).toBe('GONE');
    expect(await settle(2)).toEqual([]);
    expect(await money(jobId)).toEqual(refused);
    expect(sellers.submissions()).toHaveLength(2);
  });

  it('looks once more before it sends: a cancellation or the switch stops a take that is being prepared', async () => {
    sellers.answer = falWorks();
    const cancelled = await whilePreparing('Cancelled while its pictures are read', (jobId) =>
      boss.client.call(ai.cancelJob, { params: { jobId }, body: {} }),
    );
    expect(cancelled).toMatchObject({ status: 'CANCELLED', actual: 0, platform: givenBack, costs: [] });

    const flag = (enabled: boolean) =>
      app.prisma.featureFlag.update({ where: { key: 'ai_generation' }, data: { enabled } });
    try {
      const stopped = await whilePreparing('Switched off while its pictures are read', () => flag(false));
      expect(stopped).toMatchObject({
        status: 'FAILED_NEEDS_REVIEW',
        code: 'SWITCHED_OFF',
        actual: 0,
        platform: givenBack,
        costs: [],
      });
    } finally {
      await flag(true);
    }
    expect(sellers.requests).toEqual([]);
  });

  it('does not send what waits when the owner lowers a limit', async () => {
    sellers.answer = falWorks();
    const waiting = await start([item('Confirmed, then the limit went to 0')]);
    await setLimit('PLATFORM_DAILY', 0);
    expect(await settle(2)).toEqual([]);
    expect(await money(waiting)).toMatchObject({
      status: 'FAILED_NEEDS_REVIEW',
      code: 'LIMIT_LOWERED',
      actual: 0,
      platform: givenBack,
      text: expect.stringContaining('деньги не списаны'),
    });
    await setLimit('PLATFORM_DAILY', 20 * USD);

    // Confirmed before midnight and stopped after it: the owner can only change the limit of the new day.
    const midnight = Math.ceil(app.clock.now().getTime() / DAY) * DAY;
    app.clock.set(new Date(midnight - 60_000));
    boss = await app.make.signIn(boss.user, {}, true);
    const overnight = await start([item('Confirmed before midnight')]);
    app.clock.set(new Date(midnight + 60_000));
    boss = await app.make.signIn(boss.user, {}, true);
    await setLimit('PLATFORM_DAILY', 0);
    expect(await settle(2)).toEqual([]);
    expect(await money(overnight)).toMatchObject({ code: 'LIMIT_LOWERED', platform: givenBack });
    expect(sellers.requests).toEqual([]);
    await setLimit('PLATFORM_DAILY', 20 * USD);
  });

  it('refuses a confirmation of the old price once the sale has ended', async () => {
    sellers.answer = falWorks();
    await saleEnds(new Date(app.clock.now().getTime() + 60_000));
    const waiting = await start([item('Confirmed before the change, sent after it')]);
    const items = [item('Confirmed too late')];
    const { estimateToken, expiresAt, totalMicrosUsd } = await estimate(items);
    expect(totalMicrosUsd).toBe(TAKE);
    expect(new Date(expiresAt).getTime() - app.clock.now().getTime()).toBe(60_000);

    app.clock.advance(60_000);
    const refused = await boss.client.fail(ai.createJobs, { body: { items, estimateToken: estimateToken! } });
    expect(refused.code).toBe('GONE');
    expect((await estimate(items)).totalMicrosUsd).toBe(2 * TAKE);
    expect(await settle()).toEqual([]);
    expect(await money(waiting)).toMatchObject({ code: 'PRICE_CHANGED', platform: givenBack });
    expect(sellers.submissions()).toEqual([]);
  });
});
