import { routes, type AiJobItem } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { seedAiRegistry } from '../../prisma/seed/ai-registry';
import { SafeHttpClient } from '../../src/kernel/http-client/safe-http.client';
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
import { AiModule } from '../../src/modules/ai/ai.module';
import { Clips } from '../../src/modules/media/clips.fixture-spec';
import { TestApp, type SignedIn } from '../harness';

const { ai, admin } = routes;
const AI_QUEUES = ['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle'] as const;
const DAY = 24 * 60 * 60_000;
const USD = 1_000_000;
/** 5 seconds at 480p with the sale price: 0.025 USD a second. */
const TAKE = 125_000;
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
  const falWorks = (seconds = 5, address = RESULT): SellerAnswering => {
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
        : { json: { video: { url: address }, duration: seconds } };
    };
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
    // The sale of the test ends three days from now, whatever the real date is.
    await saleEnds(new Date(app.clock.now().getTime() + 3 * DAY));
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
    expect(sellers.requests).toEqual([]);
  });

  it('takes the key on the integration page, checks it without a generation and never shows it', async () => {
    const save = (integrationKey: string, values: Record<string, string>) =>
      boss.client.call(admin.configureIntegration, { params: { integrationKey }, body: { values } });
    const test = (integrationKey: string) =>
      boss.client.call(admin.testIntegration, { params: { integrationKey } });

    const saved = await save('fal-ai', { apiKey: FAKE_FAL_KEY });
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
    expect(priced).toMatchObject({ totalMicrosUsd: 280_000, reserveMicrosUsd: 280_000 });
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
    expect(priced).toMatchObject({ totalMicrosUsd: TAKE, reserveMicrosUsd: TAKE });
    const body = { items, estimateToken: priced.estimateToken! };
    const key = randomUUID();
    const run = await boss.client.call(ai.createJobs, { body, idempotencyKey: key });
    const again = await boss.client.call(ai.createJobs, { body, idempotencyKey: key });
    if (run.outcome !== 'STARTED' || again.outcome !== 'STARTED') throw new Error('expected a start');
    const jobId = run.jobs[0]!.id;
    expect(again.jobs.map(({ id }) => id)).toEqual([jobId]);
    // Held before anything leaves.
    expect(sellers.requests).toEqual([]);
    expect((await limitOf('PLATFORM_DAILY')).reservedMicrosUsd).toBe(before.reservedMicrosUsd + TAKE);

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
    expect(job.results[0]!.asset).toMatchObject({ kind: 'VIDEO', status: 'READY', isTest: false });
    // Neither the signed address nor the key is stored anywhere in the job.
    const stored = await app.prisma.generationAttempt.findMany({ where: { jobId } });
    expect(JSON.stringify(stored, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(
      /signature=|fake-fal-key/,
    );
    const started = await app.prisma.auditLog.findMany({
      where: { action: 'ai.paid_job.start', entityId: jobId },
    });
    expect(started).toHaveLength(1);
    expect(started[0]!.after).toMatchObject({ seller: 'fal.ai', seconds: 5, reservedMicrosUsd: TAKE });
  });

  it('makes a take at Alibaba with the VAT in the reservation and in the bill', async () => {
    const task = randomUUID();
    sellers.answer = ({ method, host }) => {
      if (host.startsWith('dashscope-result')) return { body: video };
      if (method === 'POST') return { json: { output: { task_id: task, task_status: 'PENDING' } } };
      return {
        json: {
          output: {
            task_id: task,
            task_status: 'SUCCEEDED',
            video_url: 'https://dashscope-result-sgp.oss-ap-southeast-1.aliyuncs.com/a.mp4?Expires=1',
          },
          usage: { duration: 5, output_video_duration: 5 },
        },
      };
    };
    const jobId = await start([item('At the other seller', { modelId: models[ALIBABA_HAPPYWAN_KEY]! })]);
    expect((await money(jobId)).reserved).toBe(280_000);
    expect(await settle()).toEqual([]);
    expect(await money(jobId)).toMatchObject({ status: 'SUCCEEDED', platform: spent(280_000) });
    expect(sellers.submissions()).toHaveLength(1);
  });

  it('stops at the limit', async () => {
    const { spentMicrosUsd, reservedMicrosUsd } = await limitOf('PLATFORM_DAILY');
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + TAKE - 1);
    const over = await estimate([item('One micro-dollar too much')]);
    expect(over.estimateToken).toBeNull();
    expect(over.blockers.map(({ code }) => code)).toEqual(['BUDGET_EXCEEDED']);
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + TAKE);
    expect((await estimate([item('It fits exactly')])).estimateToken).not.toBeNull();
  });

  it('starts one of two simultaneous requests when the limit has room for one', async () => {
    sellers.answer = falWorks();
    const { spentMicrosUsd, reservedMicrosUsd } = await limitOf('PLATFORM_DAILY');
    await setLimit('PLATFORM_DAILY', spentMicrosUsd + reservedMicrosUsd + TAKE);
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
    expect(after.spentMicrosUsd + after.reservedMicrosUsd).toBe(after.limitMicrosUsd);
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
    expect(await money(jobId)).toMatchObject({ status: 'UNKNOWN_NEEDS_RECONCILE', reserved: TAKE });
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

  it('does not download a result from a foreign host', async () => {
    sellers.answer = falWorks(5, 'https://evil.example/take.mp4');
    const jobId = await start([item('The file is somewhere else')]);
    expect(await settle()).toEqual([]);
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
