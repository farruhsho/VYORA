import { PROMPT_SUFFIX, lintPrompt, rejectNoteToInstruction } from '@platform/contracts/dist/video-studio';
import type { GenerationJobStatus } from '@platform/contracts';
import { describe, expect, it } from 'vitest';
import { lateCancelOf } from './cloud';
import {
  EMPTY_VALUES,
  cancelToastOf,
  cardStateOf,
  clock,
  composerErrors,
  defaultModel,
  etaOf,
  etaParts,
  generateBlockers,
  gpuStateOf,
  isUnfinished,
  modelName,
  modelView,
  offersCloud,
  queuePositions,
  recipePromptOf,
  referencesOf,
  settingsOf,
  valuesFromJobInput,
  withoutFilmWords,
} from './logic';
import { estimate, falOption, job, option, paidOption, registryModel } from './testing';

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

  it('tells the versions of one family apart, without the date of the release', () => {
    expect(modelName('wan', '2.2-i2v-flash-listed-2026-12-17')).toBe('Wan 2.2-i2v-flash');
    expect(modelName('kling', '4.0-omni')).toBe('Kling 4.0-omni');
    expect(modelName('qwen3.8', '27b-bf16')).toBe('Qwen3.8 27b-bf16');
    expect(modelName('Wan 2.2 TI2V-5B', '2.2-5b')).toBe('Wan 2.2 TI2V-5B');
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

  it('registry-only rows: list price makes it paid, no price and no adapter makes it «Не подключена»', () => {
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
  });

  it('opens on nothing when only a paid model or the test card is left, and on a local model that waits for ComfyUI', () => {
    const mock = option({ modelId: 'm', key: 'dev-mock.testsrc@video', providerName: 'Dev mock' });
    const deleted = option({
      modelId: 'w',
      eligible: false,
      isRecommended: false,
      exclusionReasons: ['MODEL_DISABLED'],
    });
    // Its price is not known to the browser, so it does not even look paid.
    const allowedPaid = paidOption({ eligible: true, isRecommended: true, exclusionReasons: [] });
    // What the laptop has now: the weights of the local video model are deleted, the first row by key is a paid one.
    const now = [paidOption(), allowedPaid, mock, deleted, falOption({ isRecommended: true })];
    expect(defaultModel(now.map((entry) => modelView(entry)))).toBeNull();
    const waiting = option({
      modelId: 'k',
      eligible: false,
      isRecommended: false,
      exclusionReasons: ['PROVIDER_NOT_CONFIGURED'],
    });
    expect(defaultModel([...now, waiting].map((entry) => modelView(entry)))?.modelId).toBe('k');
  });

  it('offers HappyWan to the person who may start it, also before the key and the limits are set', () => {
    const missing = falOption({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] });
    expect(offersCloud([modelView(paidOption()), modelView(missing)])).toBe(true);
    expect(offersCloud([modelView(paidOption())])).toBe(false);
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

  it('a take that was asked to stop says so and cannot be cancelled twice', () => {
    const at = '2026-12-20T10:00:00.000Z';
    for (const status of ['SUBMITTING', 'RUNNING'] as const) {
      expect(cardStateOf(job({ status, cancelRequestedAt: at }))).toMatchObject({
        key: 'job.cancelling',
        canCancel: false,
      });
    }
    const paid = { modelKey: 'fal-ai.happywan@2026-12-07' };
    expect(cancelToastOf(job({ status: 'CANCELLED', ...paid }))).toBe('job.cancelledToast');
    expect(cancelToastOf(job({ status: 'RUNNING', ...paid }))).toBe('job.cloud.cancelAsked');
    expect(cancelToastOf(job({ status: 'RUNNING' }))).toBe('job.cancelAsked');
  });

  it('a paid take that was cancelled too late says so while it runs and when it is there', () => {
    const late = {
      modelKey: 'fal-ai.happywan@2026-12-07',
      cancelRequestedAt: '2026-12-20T10:00:00.000Z',
    };
    const running = job({ ...late, status: 'RUNNING', errorCode: 'CANCEL_TOO_LATE' });
    expect(cardStateOf(running)).toMatchObject({ key: 'job.cloud.tooLate', canCancel: false });
    expect(lateCancelOf(running)).toBe('job.cloud.lateRunning');
    expect(lateCancelOf(job({ ...late, status: 'SUCCEEDED' }))).toBe('job.cloud.lateDone');
    // Not answered yet, stopped in time, never cancelled, or made on our own GPU.
    expect(lateCancelOf(job({ ...late, status: 'RUNNING' }))).toBeNull();
    expect(lateCancelOf(job({ ...late, status: 'CANCELLED' }))).toBeNull();
    expect(lateCancelOf(job({ ...late, status: 'SUCCEEDED', cancelRequestedAt: null }))).toBeNull();
    expect(lateCancelOf(job({ status: 'SUCCEEDED', cancelRequestedAt: late.cancelRequestedAt }))).toBeNull();
  });

  it('a paid video whose file is still being fetched is neither «generating» nor failed', () => {
    const paid = { status: 'RUNNING' as const, errorCode: 'FOREIGN_HOST' };
    expect(cardStateOf(job({ ...paid, modelKey: 'fal-ai.happywan@2026-12-07' }))).toMatchObject({
      key: 'job.cloud.fileWaiting',
      canCancel: false,
      canRetry: false,
    });
    expect(cardStateOf(job(paid)).key).toBe('job.generating');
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

  it('frames are FIRST_FRAME/LAST_FRAME refs in video mode and image refs in picture mode', () => {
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
      filmWords: false,
      frames: 97,
      takes: 3,
      sizeId: 'draft',
      seed: '9',
      rejects: [],
      rejectNote: '',
      clip: null,
    });
  });

  it('a repeat of a corrected take has its wish in the form again, not in his text', () => {
    const wish = 'Марк должен стоять у окна';
    const sent = `She turns. ${rejectNoteToInstruction(wish)}`;
    expect(valuesFromJobInput({ prompt: sent }, 'VIDEO_GENERATION', null)).toMatchObject({
      prompt: 'She turns.',
      rejects: [],
      rejectNote: wish,
    });
  });

  it('adds the film words for the free model once, and hides them in the form', () => {
    const full = `She turns. ${PROMPT_SUFFIX}`;
    const form = (prompt: string, filmWords: boolean) => ({ ...EMPTY_VALUES, prompt, filmWords });
    expect(recipePromptOf(form(' She turns. ', true))).toBe(full);
    // Pasted in or kept from an earlier form.
    expect(recipePromptOf(form(full, true))).toBe(full);
    expect(recipePromptOf(form('She turns.', false))).toBe('She turns.');
    expect(withoutFilmWords(full)).toBe('She turns.');
    expect(withoutFilmWords(PROMPT_SUFFIX)).toBe('');
    expect(withoutFilmWords('She turns. ')).toBe('She turns. ');
    // The same take again.
    expect(valuesFromJobInput({ prompt: full }, 'VIDEO_GENERATION', null)).toMatchObject({
      prompt: 'She turns.',
      filmWords: true,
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
      gpu: 'down',
      unlockedCast: ['Lena'],
      serverCodes: ['FEATURE_DISABLED', 'GENERATION_LIMIT_REACHED'],
    });
    expect(blockers.map(({ key }) => key)).toEqual([
      'generate.blocked.comfyDown',
      'generate.blocked.identity',
      'generate.blocked.killSwitch',
      'generate.blocked.limit',
    ]);
    expect(blockers[1]?.values).toEqual({ name: 'Lena' });
  });

  it('names ComfyUI only for a model that runs in it, and says first that there is no model', () => {
    const of = (change: Partial<Parameters<typeof generateBlockers>[0]>) =>
      generateBlockers({ ...base, gpu: 'unconfigured', ...change }).map(({ key }) => key);
    expect(of({ model: modelView(paidOption()) })).toEqual(['generate.blocked.paid']);
    expect(of({ model: null, promptEmpty: true })).toEqual([
      'generate.blocked.noModel',
      'generate.blocked.prompt',
    ]);
    expect(of({ model: null, modelsLoading: true })).toEqual([]);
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
