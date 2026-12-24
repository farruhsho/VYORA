import {
  UNBOUND_ROUTE_IDS,
  routeList,
  routes,
  type AiJobItem,
  type AiRun,
  type RouteDef,
} from '@platform/contracts';
import { Injectable, Module } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  DEV_MOCK_IMAGE_KEY,
  DEV_MOCK_VIDEO_KEY,
  WAN_5B_KEY,
  seedAiRegistry,
} from '../../prisma/seed/ai-registry';
import { AppConfig } from '../../src/config/app-config.service';
import type { DomainEvents } from '../../src/kernel/events/domain-events';
import { OnDomainEvent } from '../../src/kernel/events/outbox.service';
import { RouteRegistry } from '../../src/kernel/http/route.registry';
import { SettingsService } from '../../src/kernel/settings/settings.service';
import type { DevMockAdapter } from '../../src/modules/ai/adapters/dev-mock/dev-mock.adapter';
import { AiAdapterRegistry } from '../../src/modules/ai/ai-adapter.registry';
import { AiModule } from '../../src/modules/ai/ai.module';
import { AiDispatchHandler } from '../../src/modules/ai/handlers/dispatch.handler';
import { PromptSafetyService } from '../../src/modules/ai/prompt-safety.service';
import { FILM_PROMPT, TestApp, filmInput, type SignedIn } from '../harness';

const { ai } = routes;
const AI_QUEUES = ['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle'] as const;

@Injectable()
class FinishedEvents {
  readonly seen: DomainEvents['ai.job.finished'][] = [];

  @OnDomainEvent('ai.job.finished', { id: 'test.ai-finished' })
  async onFinished(event: DomainEvents['ai.job.finished']): Promise<void> {
    this.seen.push(event);
  }
}

@Module({ providers: [FinishedEvents] })
class FinishedEventsModule {}

describe('AI gateway (dev-mock, embedded Postgres)', () => {
  let app: TestApp;
  let creator: SignedIn;
  let projectId: string;
  let videoModelId: string;
  let imageModelId: string;
  let mock: DevMockAdapter;

  const item = (prompt: string, extra: Partial<AiJobItem> = {}, count = 1): AiJobItem => ({
    taskType: 'VIDEO_GENERATION',
    target: { projectId },
    input: { prompt, settings: { count, resolution: '480x832', durationSec: 1, fps: 24 } },
    modelId: videoModelId,
    ...extra,
  });

  /** Runs the AI queues until nothing is left, moving the clock past the poll delays. */
  const settle = async () => {
    const failed: { queue: string; message: string }[] = [];
    for (let round = 0; round < 5; round++) {
      failed.push(...(await app.jobs.drain([...AI_QUEUES])).failed);
      // Past the slot wait (15 s) and the first poll (1 s); small steps keep the session token alive.
      app.clock.advance(16_000);
    }
    return failed;
  };

  const estimate = async (items: AiJobItem[]) => {
    const run = await creator.client.call(ai.createJobs, { body: { items } });
    if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    return run.estimate;
  };

  const start = async (items: AiJobItem[], key = randomUUID()) => {
    const { estimateToken } = await estimate(items);
    expect(estimateToken).not.toBeNull();
    const run = await creator.client.call(ai.createJobs, {
      body: { items, estimateToken: estimateToken! },
      idempotencyKey: key,
    });
    return { run: run as Extract<AiRun, { outcome: 'STARTED' }>, key, token: estimateToken! };
  };

  beforeAll(async () => {
    jest.spyOn(AppConfig.prototype, 'devMocksEnabled', 'get').mockReturnValue(true);
    app = await TestApp.start({ imports: [AiModule, FinishedEventsModule] });
    await seedAiRegistry(app.prisma, { devMock: true, comfyuiUrl: null });
    // A pinned local default for video. The seed makes none since the weights of Wan 2.2 5B were deleted (D-038).
    const local = await app.prisma.aiModel.update({ where: { key: WAN_5B_KEY }, data: { isEnabled: true } });
    await app.prisma.aiConfiguration.create({
      data: {
        taskType: 'VIDEO_GENERATION',
        scope: 'PLATFORM',
        defaultModelId: local.id,
        routingMode: 'PINNED',
        fallbackEnabled: false,
      },
    });
    videoModelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: DEV_MOCK_VIDEO_KEY } })).id;
    imageModelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: DEV_MOCK_IMAGE_KEY } })).id;
    creator = await app.make.staff('creator');
    projectId = (
      await app.prisma.productionProject.create({
        data: { title: 'Ранг: пепел', originalLanguageCode: 'en-US', ownerId: creator.user.id },
      })
    ).id;
    mock = app.get(AiAdapterRegistry).get('dev-mock') as DevMockAdapter;
    expect(mock).toBeTruthy();
  }, 120_000);

  afterAll(async () => {
    await mock?.dispose();
    await app?.close();
    jest.restoreAllMocks();
  });

  it('binds the AI routes of the contract once, and none of the unbound list', () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id)
      .filter((id) => id.startsWith('ai.'));
    const contract = new Set((routeList as readonly RouteDef[]).map(({ id }) => id));
    expect(new Set(bound).size).toBe(bound.length);
    expect(bound.filter((id) => !contract.has(id))).toEqual([]);
    expect(bound.filter((id) => UNBOUND_ROUTE_IDS.has(id))).toEqual([]);
    expect(bound.sort()).toEqual(
      [
        'ai.listModelOptions',
        'ai.createEstimate',
        'ai.createJobs',
        'ai.listJobs',
        'ai.getJob',
        'ai.cancelJob',
        'ai.retryJob',
        'ai.listBudgets',
        'ai.setBudget',
        'ai.listAdapters',
        'ai.listProviders',
        'ai.getProvider',
        'ai.testProvider',
        'ai.listModels',
        'ai.getModel',
        'ai.listModelPrices',
        'ai.listRouting',
        'ai.getQueue',
      ].sort(),
    );
  });

  it('prices a $0 job, starts one QUEUED job per take, and runs dispatch, poll and import to the end', async () => {
    const items = [item('A detective under neon rain, close-up', {}, 2)];
    const priced = await estimate(items);
    expect(priced).toMatchObject({ totalMicrosUsd: 0, reserveMicrosUsd: 0, blockers: [] });
    expect(priced.items[0]).toMatchObject({ modelId: videoModelId, estimateMicrosUsd: 0 });

    const { run, key } = await start(items);
    expect(run.outcome).toBe('STARTED');
    expect(run.jobs).toHaveLength(2);
    expect(run.jobs.map((job) => job.status)).toEqual(['QUEUED', 'QUEUED']);
    const rows = await app.prisma.generationJob.findMany({
      where: { id: { in: run.jobs.map(({ id }) => id) } },
      orderBy: { idempotencyKey: 'asc' },
    });
    expect(rows.map((row) => row.idempotencyKey)).toEqual([`${key}:0`, `${key}:1`]);
    const seeds = rows.map((row) => (row.input as { settings: { seed: number } }).settings.seed);
    expect(seeds[1]).toBe(seeds[0]! + 1);
    expect(rows.every((row) => row.estimateMicrosUsd === 0n && row.isTest)).toBe(true);
    const budgets = await app.prisma.aiBudget.findMany({
      where: { OR: [{ userId: creator.user.id }, { projectId }] },
    });
    expect(budgets.map((row) => row.scope).sort()).toEqual(['PROJECT', 'USER_DAILY']);
    expect(budgets.every((row) => row.limitMicrosUsd === 0n && row.jobCount >= 2)).toBe(true);
    expect(budgets.find((row) => row.scope === 'USER_DAILY')?.maxJobs).toBe(200);

    expect(await settle()).toEqual([]);
    for (const { id } of run.jobs) {
      const job = await creator.client.call(ai.getJob, { params: { jobId: id } });
      expect(job.status).toBe('SUCCEEDED');
      expect(job.isTest).toBe(true);
      expect(job.attempts).toHaveLength(1);
      expect(job.attempts[0]).toMatchObject({ attemptNo: 1, status: 'SUCCEEDED', providerKey: 'dev-mock' });
      expect(job.attempts[0]!.submittedAt).not.toBeNull();
      expect(job.attempts[0]!.completedAt).not.toBeNull();
      expect(job.results).toHaveLength(1);
      expect(job.results[0]!.asset).toMatchObject({ kind: 'VIDEO', status: 'READY', isTest: true });
      expect(job.costLines).toEqual([expect.objectContaining({ actualMicrosUsd: 0, source: 'METERED' })]);
    }
    expect(
      app.get(FinishedEvents).seen.filter((event) => run.jobs.some(({ id }) => id === event.generationJobId)),
    ).toEqual(
      run.jobs.map(({ id }) => expect.objectContaining({ generationJobId: id, status: 'SUCCEEDED' })),
    );
    for (const { id } of run.jobs) expect(mock.submissions(id)).toBe(1);

    const list = await creator.client.call(ai.listJobs, { query: { projectId } });
    expect(list.items.map(({ id }) => id)).toEqual(expect.arrayContaining(run.jobs.map(({ id }) => id)));
  }, 120_000);

  it('answers a repeated key with the same jobs and refuses the key for another body', async () => {
    const items = [item('Rain on a tin roof, wide shot')];
    const { run, key, token } = await start(items);
    const again = await creator.client.call(ai.createJobs, {
      body: { items, estimateToken: token },
      idempotencyKey: key,
    });
    expect(again.outcome).toBe('STARTED');
    expect((again as typeof run).jobs.map(({ id }) => id)).toEqual(run.jobs.map(({ id }) => id));

    const other = [item('Another prompt entirely')];
    const otherToken = (await estimate(other)).estimateToken!;
    const refused = await creator.client.fail(ai.createJobs, {
      body: { items: other, estimateToken: otherToken },
      idempotencyKey: key,
    });
    expect(refused.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('refuses a token of another body', async () => {
    const { estimateToken } = await estimate([item('A priced prompt')]);
    const refused = await creator.client.fail(ai.createJobs, {
      body: { items: [item('A different, unpriced prompt')], estimateToken: estimateToken! },
    });
    expect(refused.code).toBe('VALIDATION_FAILED');
    expect(
      await app.prisma.generationJob.count({
        where: { input: { path: ['prompt'], equals: 'A different, unpriced prompt' } },
      }),
    ).toBe(0);
  });

  it('never starts a paid model: it is excluded with its reasons and has no token', async () => {
    const paid = await app.prisma.aiModel.findFirstOrThrow({
      where: { taskTypes: { has: 'VIDEO_GENERATION' }, provider: { key: 'kling' } },
    });
    const options = await creator.client.call(ai.listModelOptions, {
      query: { taskType: 'VIDEO_GENERATION', projectId },
    });
    const option = options.items.find(({ modelId }) => modelId === paid.id);
    expect(option).toMatchObject({ eligible: false });
    expect(option!.exclusionReasons[0]).toBe('MODEL_DISABLED');
    // The pinned default (ComfyUI) is not running: nothing is recommended, least of all the test pattern.
    expect(options.items.find(({ modelId }) => modelId === videoModelId)).toMatchObject({
      eligible: true,
      isRecommended: false,
    });
    expect(options.items.filter(({ isRecommended }) => isRecommended)).toEqual([]);

    const priced = await estimate([item('Paid please', { modelId: paid.id })]);
    expect(priced.estimateToken).toBeNull();
    expect(priced.blockers[0]).toMatchObject({ code: 'MODEL_NOT_ELIGIBLE' });
    expect(priced.blockers[0]!.message).toContain('модель выключена');

    // Even switched on, a model with a price above zero needs the owner's grant (D-032).
    await app.prisma.aiModel.update({ where: { id: paid.id }, data: { isEnabled: true } });
    const still = await estimate([item('Paid please', { modelId: paid.id })]);
    expect(still.estimateToken).toBeNull();
    await app.prisma.aiModel.update({ where: { id: paid.id }, data: { isEnabled: false } });
    expect(await app.prisma.generationJob.count({ where: { selectedModelId: paid.id } })).toBe(0);
  });

  it('cancels: a waiting job at once, and the database refuses an attempt after a cancel request', async () => {
    const { run } = await start([item('Cancel me while I wait')]);
    const jobId = run.jobs[0]!.id;
    const cancelled = await creator.client.call(ai.cancelJob, {
      params: { jobId },
      body: { reason: 'wrong take' },
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.allowedActions).toEqual([]);
    expect(await app.prisma.auditLog.count({ where: { action: 'ai.job.cancel', entityId: jobId } })).toBe(1);
    await expect(creator.client.fail(ai.cancelJob, { params: { jobId }, body: {} })).resolves.toMatchObject({
      code: 'INVALID_STATE',
    });

    // A cancel request that lands between the claim and the attempt: the trigger refuses the insert.
    const { run: second } = await start([item('Cancel me in the race')]);
    const raced = second.jobs[0]!.id;
    await app.prisma
      .$executeRaw`UPDATE generation_jobs SET cancel_requested_at = now() WHERE id = ${raced}::uuid`;
    expect(await settle()).toEqual([]);
    const job = await app.prisma.generationJob.findUniqueOrThrow({
      where: { id: raced },
      include: { attempts: true },
    });
    expect(job.status).toBe('CANCELLED');
    expect(job.attempts).toHaveLength(0);
    expect(mock.submissions(raced)).toBe(0);
  });

  it('reconciles a lost answer without sending the job again', async () => {
    const { run } = await start([item('A shot whose answer is lost')]);
    const jobId = run.jobs[0]!.id;
    // The process stops after ComfyUI accepted the prompt and before the answer is stored.
    const record = jest
      .spyOn(AiDispatchHandler.prototype, 'recordSubmitted')
      .mockRejectedValueOnce(new Error('process killed'));
    const first = await app.jobs.drain(['ai.dispatch']);
    record.mockRestore();
    expect(first.failed.map(({ message }) => message)).toContain('process killed');
    let job = await app.prisma.generationJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe('UNKNOWN_NEEDS_RECONCILE');
    const view = await creator.client.call(ai.getJob, { params: { jobId } });
    expect(view.errorMessage).toContain('повторно не отправляем');
    expect(view.allowedActions).not.toContain('RETRY');

    app.clock.advance(31_000);
    expect(await settle()).toEqual([]);
    job = await app.prisma.generationJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe('SUCCEEDED');
    expect(mock.submissions(jobId)).toBe(1);
    expect(await app.prisma.generationAttempt.count({ where: { jobId } })).toBe(1);
  }, 120_000);

  it('makes a still with the image model', async () => {
    const { run } = await start([
      {
        taskType: 'IMAGE_GENERATION',
        target: { projectId },
        input: { prompt: 'Portrait of an adult woman, cinematic light', settings: { resolution: '544x960' } },
        modelId: imageModelId,
      },
    ]);
    expect(await settle()).toEqual([]);
    const job = await creator.client.call(ai.getJob, { params: { jobId: run.jobs[0]!.id } });
    expect(job.status).toBe('SUCCEEDED');
    expect(job.results[0]!.asset).toMatchObject({ kind: 'IMAGE', width: 544, height: 960 });
  }, 60_000);

  it('blocks a prompt about minors before pricing', async () => {
    const priced = await estimate([item('two kids on a swing')]);
    expect(priced.estimateToken).toBeNull();
    expect(priced.blockers).toEqual([expect.objectContaining({ code: 'PROMPT_BLOCKED' })]);
  });

  describe('one prompt that became the shots of one clip', () => {
    const film = filmInput();
    const { onePrompt } = film.settings;
    const FAST = { resolution: '480x832', durationSec: 1, fps: 24 } as const;
    const filmItem = (over: Partial<typeof onePrompt> = {}, prompt = film.prompt): AiJobItem =>
      item(prompt, { input: { prompt, settings: { ...FAST, onePrompt: { ...onePrompt, ...over } } } });
    const CHILD = `${FILM_PROMPT} A boy waves from the pavement.`;
    const blocked = [expect.objectContaining({ code: 'PROMPT_BLOCKED', message: 'Prompt blocked: MINORS' })];

    it('comes back with the job, goes to no adapter and stands in no list and no log', async () => {
      const submit = jest.spyOn(mock, 'submit');
      const { run } = await start([filmItem()]);
      const jobId = run.jobs[0]!.id;
      expect(await settle()).toEqual([]);
      const job = await creator.client.call(ai.getJob, { params: { jobId } });
      expect(job.status).toBe('SUCCEEDED');
      expect(job.input).toMatchObject({ prompt: film.prompt, settings: { onePrompt } });

      const sent = submit.mock.calls.map(([input]) => input).filter(({ prompt }) => prompt === film.prompt);
      submit.mockRestore();
      expect(sent).toHaveLength(1);
      const textOf = (value: unknown) =>
        JSON.stringify(value, (_key, part: unknown) => (typeof part === 'bigint' ? String(part) : part));
      const list = await creator.client.call(ai.listJobs, { query: { projectId } });
      expect(list.items.map(({ id }) => id)).toContain(jobId);
      const attempts = await app.prisma.generationAttempt.findMany({ where: { jobId } });
      expect(attempts).toHaveLength(1);
      const kept = [sent, list, run, attempts, await app.prisma.auditLog.findMany()];
      // His name for the driver is only in his own text: the clip has another one.
      for (const value of kept) expect(textOf(value)).not.toMatch(/onePrompt|Alex Morgan/);
    }, 60_000);

    it('is started with a price he has seen, for exactly these cards', async () => {
      const items = [filmItem()];
      const { estimateToken } = await estimate(items);
      const [first, ...others] = onePrompt.plan.shots;
      const plan = { ...onePrompt.plan, shots: [{ ...first!, edited: !first!.edited }, ...others] };
      const jobsBefore = await app.prisma.generationJob.count();
      const refused = await creator.client.fail(ai.createJobs, {
        body: { items: [filmItem({ plan })], estimateToken: estimateToken! },
      });
      expect(refused.code).toBe('VALIDATION_FAILED');
      expect(await app.prisma.generationJob.count()).toBe(jobsBefore);

      // The order of the keys says nothing, so a plan read from the disk is the same body.
      const { text, how, plan: same } = onePrompt;
      const settings = { onePrompt: { plan: same, how, text }, ...FAST };
      const run = await creator.client.call(ai.createJobs, {
        body: {
          items: [item(film.prompt, { input: { settings, prompt: film.prompt } })],
          estimateToken: estimateToken!,
        },
      });
      expect(run.outcome).toBe('STARTED');
      expect(await settle()).toEqual([]);
    }, 60_000);

    it('gets no price for a child that is only in his text, also as one of several', async () => {
      const withChild = filmItem({ text: CHILD });
      for (const items of [[withChild], [filmItem(), withChild]]) {
        const priced = await estimate(items);
        expect(priced.estimateToken).toBeNull();
        expect(priced.blockers).toEqual(blocked);
      }
      const asked = await creator.client.call(ai.createEstimate, { body: { items: [withChild] } });
      expect(asked.blockers).toEqual(blocked);
    });

    it('does not start with a child in his text, whatever was priced', async () => {
      const items = [filmItem({ text: CHILD })];
      const check = jest
        .spyOn(PromptSafetyService.prototype, 'checkInput')
        .mockResolvedValueOnce({ ok: true });
      const { estimateToken, blockers } = await estimate(items);
      check.mockRestore();
      expect(blockers).toEqual([]);
      const jobsBefore = await app.prisma.generationJob.count();
      const refused = await creator.client.fail(ai.createJobs, {
        body: { items, estimateToken: estimateToken! },
      });
      expect(refused).toMatchObject({ status: 422, code: 'PROMPT_BLOCKED', details: { rule: 'MINORS' } });
      expect(await app.prisma.generationJob.count()).toBe(jobsBefore);
    });

    it('hides no child in what is sent, and lets a likeness pass that was replaced', async () => {
      const hidden = await estimate([filmItem({}, `${film.prompt} A boy waves from the pavement.`)]);
      expect(hidden.blockers).toEqual(blocked);
      const replaced = await estimate([filmItem({ text: FILM_PROMPT.replace('Alex Morgan', 'Elon Musk') })]);
      expect(replaced.blockers).toEqual([]);
      const sent = await estimate([filmItem({}, film.prompt.replaceAll('Alex', 'Elon Musk'))]);
      expect(sent.blockers).toEqual([
        expect.objectContaining({
          code: 'PROMPT_BLOCKED',
          message: 'Prompt blocked: REAL_PERSON',
          found: { rule: 'REAL_PERSON', word: 'Elon Musk' },
        }),
      ]);
    });

    it('is looked at again when a failed job is repeated', async () => {
      const { run } = await start([filmItem()]);
      const jobId = run.jobs[0]!.id;
      // A job from the time before this rule.
      await app.prisma.$executeRaw`
        UPDATE generation_jobs SET status = 'FAILED_NEEDS_REVIEW', finished_at = now(), error_class = 'TRANSIENT',
          input = jsonb_set(input, '{settings,onePrompt,text}', to_jsonb(${CHILD}::text))
        WHERE id = ${jobId}::uuid`;
      await app.prisma.aiBudgetReservation.updateMany({ where: { jobId }, data: { status: 'RELEASED' } });
      const priced = await creator.client.call(ai.retryJob, { params: { jobId }, body: {} });
      if (priced.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
      expect(priced.estimate.estimateToken).toBeNull();
      expect(priced.estimate.blockers).toEqual(blocked);
    });
  });

  it('stops at the daily job quota', async () => {
    const items = [item('One more take')];
    const { estimateToken } = await estimate(items);
    await app.prisma.$executeRaw`
      UPDATE ai_budgets SET max_jobs = job_count WHERE scope = 'USER_DAILY' AND user_id = ${creator.user.id}::uuid`;
    const priced = await estimate(items);
    expect(priced.estimateToken).toBeNull();
    expect(priced.blockers).toEqual([expect.objectContaining({ code: 'GENERATION_LIMIT_REACHED' })]);
    const refused = await creator.client.fail(ai.createJobs, {
      body: { items, estimateToken: estimateToken! },
    });
    expect(refused.code).toBe('GENERATION_LIMIT_REACHED');
    await app.prisma.$executeRaw`
      UPDATE ai_budgets SET max_jobs = 200 WHERE scope = 'USER_DAILY' AND user_id = ${creator.user.id}::uuid`;
  });

  it('stops everything when the ai_generation kill switch is off', async () => {
    const items = [item('Kill switch')];
    const { estimateToken } = await estimate(items);
    await app.prisma.featureFlag.update({ where: { key: 'ai_generation' }, data: { enabled: false } });
    await app.get(SettingsService).forgetFlags();
    try {
      expect((await creator.client.fail(ai.createEstimate, { body: { items } })).code).toBe(
        'FEATURE_DISABLED',
      );
      const refused = await creator.client.fail(ai.createJobs, {
        body: { items, estimateToken: estimateToken! },
      });
      expect(refused.code).toBe('FEATURE_DISABLED');
    } finally {
      await app.prisma.featureFlag.update({ where: { key: 'ai_generation' }, data: { enabled: true } });
      await app.get(SettingsService).forgetFlags();
    }
  });

  it('shows the registry, the queue and the budgets to staff', async () => {
    const tech = await app.make.staff('tech_admin');
    const adapters = await tech.client.call(ai.listAdapters);
    expect(adapters.items.map(({ key }) => key).sort()).toEqual(['alibaba', 'comfyui', 'dev-mock', 'fal-ai']);
    const providers = await tech.client.call(ai.listProviders, { query: { limit: 50 } });
    const local = providers.items.find(({ key }) => key === 'local-oss');
    expect(local).toMatchObject({ adapterKey: 'comfyui', status: 'AWAITING_CONFIGURATION' });
    const provider = await tech.client.call(ai.getProvider, { params: { providerId: local!.id } });
    expect(provider.key).toBe('local-oss');
    const mockProvider = providers.items.find(({ key }) => key === 'dev-mock')!;
    const tested = await tech.client.call(ai.testProvider, {
      params: { providerId: mockProvider.id },
      body: {},
    });
    expect(tested.ok).toBe(true);

    const models = await tech.client.call(ai.listModels, {
      query: { taskType: 'VIDEO_GENERATION', limit: 100 },
    });
    expect(models.items.length).toBeGreaterThan(3);
    const model = await tech.client.call(ai.getModel, { params: { modelId: videoModelId } });
    expect(model.currentPrices).toEqual([expect.objectContaining({ amountMicrosUsd: 0, unit: 'PER_VIDEO' })]);
    const prices = await tech.client.call(ai.listModelPrices, { params: { modelId: videoModelId } });
    expect(prices.items).toHaveLength(1);
    const routing = await tech.client.call(ai.listRouting, { query: {} });
    expect(routing.items.map(({ taskType }) => taskType).sort()).toEqual([
      'IMAGE_GENERATION',
      'VIDEO_GENERATION',
    ]);
    const queue = await tech.client.call(ai.getQueue);
    expect(queue.counts.find(({ status }) => status === 'SUCCEEDED')?.count).toBeGreaterThan(0);

    const budgets = await creator.client.call(ai.listBudgets, { query: {} });
    expect(budgets.items.map(({ scope }) => scope).sort()).toEqual(['PROJECT', 'USER_DAILY']);
    // A creator does not see the registry.
    expect((await creator.client.fail(ai.listProviders, { query: {} })).status).toBe(403);
  });

  it('retries a failed job only after a new price, and never one rejected for content', async () => {
    const { run } = await start([item('Fails once')]);
    const jobId = run.jobs[0]!.id;
    await app.prisma.$executeRaw`
      UPDATE generation_jobs SET status = 'FAILED_NEEDS_REVIEW', finished_at = now(), error_class = 'TRANSIENT'
      WHERE id = ${jobId}::uuid`;
    await app.prisma.aiBudgetReservation.updateMany({ where: { jobId }, data: { status: 'RELEASED' } });
    const priced = await creator.client.call(ai.retryJob, { params: { jobId }, body: {} });
    expect(priced.outcome).toBe('ESTIMATE');
    const token = (priced as Extract<AiRun, { outcome: 'ESTIMATE' }>).estimate.estimateToken!;
    const started = await creator.client.call(ai.retryJob, {
      params: { jobId },
      body: { estimateToken: token },
    });
    expect(started.outcome).toBe('STARTED');
    expect(await settle()).toEqual([]);
    const job = await creator.client.call(ai.getJob, { params: { jobId } });
    expect(job).toMatchObject({ status: 'SUCCEEDED', manualRetryCount: 1 });

    const { run: rejected } = await start([item('Rejected for content')]);
    const rejectedId = rejected.jobs[0]!.id;
    await app.prisma.$executeRaw`
      UPDATE generation_jobs SET status = 'FAILED_NEEDS_REVIEW', finished_at = now(), error_class = 'CONTENT_REJECTED'
      WHERE id = ${rejectedId}::uuid`;
    expect((await creator.client.fail(ai.retryJob, { params: { jobId: rejectedId }, body: {} })).code).toBe(
      'INVALID_STATE',
    );
  }, 120_000);

  it('never shows another user his jobs or budgets, on any page', async () => {
    const other = await app.make.staff('creator');
    const otherProject = (
      await app.prisma.productionProject.create({
        data: { title: 'Чужой проект', originalLanguageCode: 'en-US', ownerId: other.user.id },
      })
    ).id;
    const otherItems: AiJobItem[] = [
      {
        taskType: 'VIDEO_GENERATION',
        target: { projectId: otherProject },
        input: {
          prompt: 'Another creator, two takes',
          settings: { count: 2, resolution: '480x832', durationSec: 1, fps: 24 },
        },
        modelId: videoModelId,
      },
    ];
    const priced = await other.client.call(ai.createJobs, { body: { items: otherItems } });
    if (priced.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    const started = await other.client.call(ai.createJobs, {
      body: { items: otherItems, estimateToken: priced.estimate.estimateToken! },
      idempotencyKey: randomUUID(),
    });
    expect(started.outcome).toBe('STARTED');

    const ownJobs = new Set(
      (
        await app.prisma.generationJob.findMany({
          where: { requestedById: other.user.id },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    expect(ownJobs.size).toBe(2);
    const seenJobs: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const list: { items: { id: string }[]; nextCursor: string | null } = await other.client.call(
        ai.listJobs,
        {
          query: { limit: 1, ...(cursor ? { cursor } : {}) },
        },
      );
      seenJobs.push(...list.items.map(({ id }) => id));
      if (!list.nextCursor) break;
      cursor = list.nextCursor;
    }
    expect(seenJobs.sort()).toEqual([...ownJobs].sort());

    const ownBudgets = new Set(
      (
        await app.prisma.aiBudget.findMany({
          where: { OR: [{ userId: other.user.id }, { projectId: otherProject }] },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    expect(ownBudgets.size).toBe(2);
    const seenBudgets: string[] = [];
    cursor = undefined;
    for (let page = 0; page < 20; page++) {
      const list: { items: { id: string }[]; nextCursor: string | null } = await other.client.call(
        ai.listBudgets,
        {
          query: { limit: 1, ...(cursor ? { cursor } : {}) },
        },
      );
      seenBudgets.push(...list.items.map(({ id }) => id));
      if (!list.nextCursor) break;
      cursor = list.nextCursor;
    }
    expect(seenBudgets.sort()).toEqual([...ownBudgets].sort());

    // A job of the first creator does not exist for the other one.
    const foreign = await app.prisma.generationJob.findFirstOrThrow({
      where: { requestedById: creator.user.id },
    });
    expect((await other.client.fail(ai.getJob, { params: { jobId: foreign.id } })).status).toBe(404);
    expect((await other.client.fail(ai.cancelJob, { params: { jobId: foreign.id }, body: {} })).status).toBe(
      404,
    );
    expect((await other.client.fail(ai.retryJob, { params: { jobId: foreign.id }, body: {} })).status).toBe(
      404,
    );
  }, 60_000);

  it('does not swap a missing default model for the test pattern', async () => {
    const { modelId: _model, ...withoutModel } = item('No model chosen, the default is not running');
    const priced = await estimate([withoutModel]);
    expect(priced.estimateToken).toBeNull();
    expect(priced.items[0]!.modelId).toBeNull();
    expect(priced.blockers).toEqual([
      expect.objectContaining({ code: 'INTEGRATION_AWAITING_CONFIGURATION', itemIndex: 0 }),
    ]);
    expect(priced.blockers[0]!.message).toContain('провайдер ожидает настройки');
    expect(
      await app.prisma.generationJob.count({
        where: { input: { path: ['prompt'], equals: 'No model chosen, the default is not running' } },
      }),
    ).toBe(0);
  });

  it('never starts a model whose price it cannot count', async () => {
    const base = await app.prisma.aiModel.findUniqueOrThrow({ where: { id: videoModelId } });
    const tokenPriced = await app.prisma.aiModel.create({
      data: {
        key: `dev-mock.tokens@${randomUUID().slice(0, 8)}`,
        providerId: base.providerId,
        modelFamily: 'testsrc',
        providerModelId: 'ffmpeg-testsrc-tokens',
        version: '1',
        modality: 'VIDEO',
        taskTypes: ['VIDEO_GENERATION'],
        lifecycle: 'GA',
        costClass: 'CHEAP',
        capabilities: base.capabilities as object,
        commercialUseAllowed: true,
        maxConcurrency: 1,
        wallTimeoutSec: 120,
        isEnabled: true,
        prices: {
          create: {
            priceVersion: 1,
            unit: 'PER_1M_INPUT_TOKENS',
            amountMicrosUsd: 0n,
            effectiveFrom: new Date(0),
            verifiedAt: new Date(0),
          },
        },
      },
    });
    try {
      const items = [item('A token-priced take', { modelId: tokenPriced.id })];
      const priced = await estimate(items);
      expect(priced.totalMicrosUsd).toBeNull();
      expect(priced.estimateToken).toBeNull();
      expect(priced.blockers).toEqual([
        expect.objectContaining({ code: 'MODEL_NOT_ELIGIBLE', itemIndex: 0 }),
      ]);
      expect(priced.blockers[0]!.message).toContain('нет цены');
      expect(await app.prisma.generationJob.count({ where: { selectedModelId: tokenPriced.id } })).toBe(0);
    } finally {
      await app.prisma.aiModelPrice.deleteMany({ where: { modelId: tokenPriced.id } });
      await app.prisma.aiModel.delete({ where: { id: tokenPriced.id } });
    }
  });

  it('lets a person retry a job the provider confirmed it does not have, and marks that attempt manual', async () => {
    expect(await settle()).toEqual([]); // nothing of the earlier tests is left in the queue
    const { run } = await start([item('A shot the provider lost')]);
    const jobId = run.jobs[0]!.id;
    const record = jest
      .spyOn(AiDispatchHandler.prototype, 'recordSubmitted')
      .mockRejectedValueOnce(new Error('process killed'));
    await app.jobs.drain(['ai.dispatch']);
    record.mockRestore();
    const find = jest.spyOn(mock, 'findByJob').mockResolvedValue(null);
    try {
      app.clock.advance(31_000);
      expect(await settle()).toEqual([]);
    } finally {
      find.mockRestore();
    }
    const failed = await creator.client.call(ai.getJob, { params: { jobId } });
    expect(failed).toMatchObject({ status: 'FAILED_NEEDS_REVIEW', errorMessage: 'Не найдено в ComfyUI' });
    expect(failed.allowedActions).toContain('RETRY');
    expect(mock.submissions(jobId)).toBe(1);

    const priced = await creator.client.call(ai.retryJob, { params: { jobId }, body: {} });
    const token = (priced as Extract<AiRun, { outcome: 'ESTIMATE' }>).estimate.estimateToken!;
    expect(token).toBeTruthy();
    await creator.client.call(ai.retryJob, { params: { jobId }, body: { estimateToken: token } });
    expect(await settle()).toEqual([]);
    const job = await creator.client.call(ai.getJob, { params: { jobId } });
    expect(job.status).toBe('SUCCEEDED');
    expect(job.attempts.map(({ attemptNo, isManualRetry }) => [attemptNo, isManualRetry])).toEqual([
      [1, false],
      [2, true],
    ]);
  }, 120_000);
});
