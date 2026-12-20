import { lintPrompt } from '@platform/contracts/dist/video-studio';
import type { GenerationJobStatus } from '@platform/contracts';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_VALUES,
  cardStateOf,
  clock,
  composerErrors,
  defaultModel,
  etaOf,
  etaParts,
  generateBlockers,
  gpuStateOf,
  isUnfinished,
  modelView,
  queuePositions,
  referencesOf,
  settingsOf,
  valuesFromJobInput,
} from './logic';
import { estimate, job, option, paidOption, registryModel } from './testing';

describe('model views', () => {
  it('a working local model is free, available and recommended', () => {
    const view = modelView(option());
    expect(view).toMatchObject({
      local: true,
      paid: false,
      available: true,
      group: 'recommended',
      reasons: [],
    });
    expect(view.status.key).toBe('model.status.localWorking');
  });

  it('a paid model is grouped as paid, never available, with the owner-grant reason', () => {
    const view = modelView(paidOption());
    expect(view).toMatchObject({ paid: true, available: false, group: 'paid' });
    expect(view.reasons).toContain('model.reason.paid');
  });

  it('a local model the runtime cannot serve means ComfyUI is down', () => {
    const view = modelView(
      option({ eligible: false, isRecommended: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] }),
    );
    expect(view).toMatchObject({ runtimeDown: true, group: 'local', available: false });
    expect(view.reasons).toEqual(['model.reason.comfyDown']);
  });

  it('a disabled local model has no files', () => {
    const view = modelView(
      option({ eligible: false, isRecommended: false, exclusionReasons: ['MODEL_DISABLED'] }),
    );
    expect(view.group).toBe('notInstalled');
    expect(view.status.key).toBe('model.status.noFiles');
  });

  it('registry-only rows: list price makes it paid, no price and no adapter makes it «Нет адаптера»', () => {
    const paid = modelView(
      null,
      registryModel({
        providerName: 'Kling',
        capabilities: {},
        isEnabled: false,
        currentPrices: [
          {
            priceVersion: 1,
            unit: 'PER_OUTPUT_SECOND',
            amountMicrosUsd: 50_000,
            conditions: {},
            effectiveFrom: '2026-12-01T00:00:00.000Z',
            effectiveTo: null,
            sourceUrl: null,
            verifiedAt: null,
          },
        ],
      }),
    );
    expect(paid).toMatchObject({
      paid: true,
      group: 'paid',
      price: { amountMicrosUsd: 50_000, unit: 'PER_OUTPUT_SECOND' },
    });
    const bare = modelView(
      null,
      registryModel({ providerName: 'Lightricks', capabilities: {}, isEnabled: false }),
    );
    expect(bare.group).toBe('noAdapter');
  });

  it('the default model is the routing choice, else the first usable one', () => {
    const views = [
      modelView(paidOption()),
      modelView(option({ isRecommended: false })),
      modelView(option({ modelId: 'x', isRecommended: true })),
    ];
    expect(defaultModel(views)?.modelId).toBe('x');
    expect(defaultModel([modelView(paidOption())])?.paid).toBe(true);
  });
});

describe('job cards', () => {
  const statuses: GenerationJobStatus[] = [
    'QUEUED',
    'SUBMITTING',
    'RUNNING',
    'SUCCEEDED',
    'FAILED_NEEDS_REVIEW',
    'UNKNOWN_NEEDS_RECONCILE',
    'PENDING_APPROVAL',
    'BLOCKED_BUDGET',
    'REJECTED_SAFETY',
    'CANCELLED',
  ];

  it('maps every status of spec 3.3, and never offers a retry while the state is unknown', () => {
    const states = Object.fromEntries(statuses.map((status) => [status, cardStateOf(job({ status }))]));
    expect(states.QUEUED).toMatchObject({ key: 'job.queued', canCancel: true, canRetry: false });
    expect(states.RUNNING).toMatchObject({ key: 'job.generating', tone: 'running' });
    expect(states.SUBMITTING).toMatchObject({ key: 'job.submitting' });
    expect(states.SUCCEEDED).toMatchObject({ key: 'job.succeeded', canRetry: false });
    expect(states.FAILED_NEEDS_REVIEW).toMatchObject({ tone: 'danger', canRetry: true });
    expect(states.UNKNOWN_NEEDS_RECONCILE).toMatchObject({
      key: 'job.reconcile',
      canRetry: false,
      canCancel: false,
    });
    expect(states.PENDING_APPROVAL).toMatchObject({ key: 'job.needsBudget' });
    expect(states.BLOCKED_BUDGET).toMatchObject({ key: 'job.needsBudget' });
    expect(states.REJECTED_SAFETY).toMatchObject({ key: 'job.rejectedSafety', canRetry: false });
    expect(states.CANCELLED).toMatchObject({ key: 'job.cancelled', tone: 'muted' });
  });

  it('says why a job failed: out of memory, graph error, ComfyUI unavailable', () => {
    expect(cardStateOf(job({ status: 'FAILED_NEEDS_REVIEW', errorClass: 'PROVIDER_CAPACITY' })).key).toBe(
      'job.failed.oom',
    );
    expect(
      cardStateOf(
        job({ status: 'FAILED_NEEDS_REVIEW', errorClass: 'INVALID_INPUT', errorMessage: 'node 12' }),
      ),
    ).toMatchObject({ key: 'job.failed.graph', values: { message: 'node 12' } });
    expect(cardStateOf(job({ status: 'FAILED_NEEDS_REVIEW', errorClass: 'TRANSIENT' })).key).toBe(
      'job.failed.unavailable',
    );
  });

  it('a running job waiting for the GPU lock says «Ждёт GPU», with elapsed seconds', () => {
    const state = cardStateOf(
      job({ status: 'RUNNING', errorClass: 'PROVIDER_CAPACITY', startedAt: '2026-12-20T10:00:00.000Z' }),
      { now: Date.parse('2026-12-20T10:01:12.000Z') },
    );
    expect(state).toMatchObject({ key: 'job.waitingGpu', elapsedSec: 72 });
  });

  it('positions count what runs first, then the queue in order', () => {
    const running = job({ status: 'RUNNING' });
    const first = job({ status: 'QUEUED', queuedAt: '2026-12-20T08:00:00.000Z' });
    const second = job({ status: 'QUEUED', queuedAt: '2026-12-20T08:05:00.000Z' });
    const positions = queuePositions([second, running, first]);
    expect(positions.get(first.id)).toBe(2);
    expect(positions.get(second.id)).toBe(3);
  });

  it('polls only unfinished jobs', () => {
    expect(isUnfinished('RUNNING')).toBe(true);
    expect(isUnfinished('UNKNOWN_NEEDS_RECONCILE')).toBe(true);
    expect(isUnfinished('SUCCEEDED')).toBe(false);
    expect(isUnfinished('PENDING_APPROVAL')).toBe(false);
  });
});

describe('time', () => {
  it('formats clocks and ETAs', () => {
    expect(clock(100)).toBe('1:40');
    expect(etaParts(null)).toEqual({ unit: 'unknown', value: 0 });
    expect(etaParts(35)).toEqual({ unit: 'sec', value: 35 });
    expect(etaParts(207)).toEqual({ unit: 'min', value: 4 });
    expect(etaOf(estimate({ etaSec: 200 }))).toBe(200);
    expect(etaOf(estimate({ etaSec: null }))).toBeNull();
  });
});

describe('composer requests', () => {
  it('sends the measured recipe: 704×1280, 3.04 s at 24 fps, count = takes', () => {
    expect(settingsOf(EMPTY_VALUES)).toEqual({
      aspectRatio: '9:16',
      resolution: '704x1280',
      count: 2,
      durationSec: 3.04,
      fps: 24,
    });
    expect(settingsOf({ ...EMPTY_VALUES, frames: 97, sizeId: 'draft', seed: '7' })).toMatchObject({
      resolution: '480x832',
      durationSec: 4.04,
      seed: 7,
    });
    expect(settingsOf({ ...EMPTY_VALUES, mode: 'IMAGE', takes: 3 })).toEqual({
      aspectRatio: '9:16',
      resolution: '1088x1920',
      count: 3,
    });
  });

  it('frames are FIRST_FRAME/LAST_FRAME refs in video mode and image refs in Кадр mode', () => {
    const frame = { assetId: 'a1', thumbnailUrl: null, name: null };
    expect(referencesOf({ ...EMPTY_VALUES, firstFrame: frame })).toEqual([
      { assetId: 'a1', kind: 'FIRST_FRAME' },
    ]);
    expect(referencesOf({ ...EMPTY_VALUES, mode: 'IMAGE', firstFrame: frame, refs: [frame] })).toEqual([
      { assetId: 'a1', kind: 'STYLE' },
    ]);
    expect(
      composerErrors({ ...EMPTY_VALUES, mode: 'IMAGE', refs: [frame, frame, frame, frame] })[0]?.ruleId,
    ).toBe('refs-max');
  });

  it('«Повторить настройки» reads the input of an earlier job', () => {
    expect(
      valuesFromJobInput(
        { prompt: 'p', settings: { resolution: '480x832', durationSec: 4.04, fps: 24, count: 3, seed: 9 } },
        'VIDEO_GENERATION',
        'm1',
      ),
    ).toEqual({
      mode: 'VIDEO',
      modelId: 'm1',
      prompt: 'p',
      negativePrompt: '',
      frames: 97,
      takes: 3,
      sizeId: 'draft',
      seed: '9',
    });
  });
});

describe('generate blockers', () => {
  const base = {
    model: modelView(option()),
    gpu: 'ready' as const,
    unlockedCast: [],
    serverCodes: [],
    promptEmpty: false,
    recipeErrors: [],
    modelsLoading: false,
  };

  it('a free local model with a prompt may start', () => {
    expect(generateBlockers(base)).toEqual([]);
  });

  it('lists every reason in the order of spec 3.1(9)', () => {
    const blockers = generateBlockers({
      ...base,
      model: modelView(paidOption()),
      gpu: 'down',
      unlockedCast: ['Lena'],
      serverCodes: ['FEATURE_DISABLED', 'GENERATION_LIMIT_REACHED'],
    });
    expect(blockers.map(({ key }) => key)).toEqual([
      'generate.blocked.comfyDown',
      'generate.blocked.paid',
      'generate.blocked.identity',
      'generate.blocked.killSwitch',
      'generate.blocked.limit',
    ]);
    expect(blockers[2]?.values).toEqual({ name: 'Lena' });
  });

  it('missing files of other models (a global provider test) never block an installed local model', () => {
    expect(generateBlockers({ ...base, gpu: 'missingFiles' })).toEqual([]);
  });

  it('a local model without its own files is blocked with «нет файлов»', () => {
    const missing = modelView(
      option({ eligible: false, isRecommended: false, exclusionReasons: ['MODEL_DISABLED'] }),
    );
    expect(missing.group).toBe('notInstalled');
    expect(generateBlockers({ ...base, model: missing }).map(({ key }) => key)).toEqual([
      'generate.blocked.noFiles',
    ]);
  });

  it('lint findings are warnings and never block', () => {
    const lint = lintPrompt({ prompt: 'Tears roll down her cheeks', mode: 'VIDEO', hasFirstFrame: true });
    expect(lint.length).toBeGreaterThan(0);
    expect(generateBlockers(base)).toEqual([]);
  });
});

describe('GPU state', () => {
  it('reads the connection test', () => {
    const at = '2026-12-20T10:00:00.000Z';
    expect(gpuStateOf(null)).toBe('unknown');
    expect(gpuStateOf({ ok: true, checkedAt: at, latencyMs: 12, errorClass: null, message: null })).toBe(
      'ready',
    );
    expect(
      gpuStateOf({
        ok: false,
        checkedAt: at,
        latencyMs: null,
        errorClass: 'TRANSIENT',
        message: 'set COMFYUI_URL',
      }),
    ).toBe('unconfigured');
    expect(
      gpuStateOf({
        ok: false,
        checkedAt: at,
        latencyMs: null,
        errorClass: 'TRANSIENT',
        message: 'ComfyUI not running at http://127.0.0.1:8188',
      }),
    ).toBe('down');
    expect(
      gpuStateOf({
        ok: false,
        checkedAt: at,
        latencyMs: 9,
        errorClass: 'TRANSIENT',
        message: 'missing model files: wan.safetensors',
      }),
    ).toBe('missingFiles');
  });
});
