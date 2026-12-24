import type { AiJobSummary } from '@platform/contracts';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_DEFAULTS,
  cloudBlockers,
  cloudFailureOf,
  cloudLabelOf,
  cloudProblems,
  cloudReferencesOf,
  cloudSettingsOf,
  cloudValuesOf,
  fileWaitOf,
  hasCyrillic,
  listPriceOf,
  moneyOf,
  serverTextOf,
  perSecondAt,
  ratesOf,
  sellerOf,
  type CloudBlockerInput,
  withActorLines,
  withSource,
} from './cloud';
import { EMPTY_VALUES, defaultModel, groupModels, modelView, valuesFromJobInput } from './logic';
import {
  SALE_ENDS,
  alibabaOption,
  alibabaPricing,
  falOption,
  falPricing,
  job,
  option,
  paidEstimate,
  primeOption,
} from './testing';

const frame = (assetId: string) => ({ assetId, thumbnailUrl: null, name: null });
const values = { ...EMPTY_VALUES, prompt: 'A woman turns.', takes: 1 };
const problemsOf = (own: typeof values, prompt = own.prompt) =>
  cloudProblems(
    { prompt, settings: cloudSettingsOf(own), references: cloudReferencesOf(own) },
    own.negativePrompt,
  );

describe('HappyWan in the model list', () => {
  it('lists fal.ai first, then Alibaba, then Prime, each with its own name, seller and price', () => {
    // The API sorts by key, so Alibaba comes first there.
    const views = [primeOption(), alibabaOption(), falOption(), option()].map((entry) => modelView(entry));
    const cloud = groupModels(views).find(({ group }) => group === 'cloud')!;
    expect(cloud.items.map(({ name, seller }) => [name, seller])).toEqual([
      ['HappyWan', 'fal.ai'],
      ['HappyWan', 'Alibaba Model Studio'],
      ['HappyWan Prime', 'Alibaba Model Studio'],
    ]);
    expect(cloud.items.map(({ available }) => available)).toEqual([true, false, false]);
    expect(cloud.items[1]!.reasons).toEqual(['model.reason.noKey']);
    expect(cloud.items[1]!.status.key).toBe('model.status.noKey');
  });

  it('tells the owner rule from a missing price', () => {
    const blocked = { eligible: false, exclusionReasons: ['BUDGET_NOT_RESERVABLE' as const] };
    expect(modelView(falOption(blocked)).reasons).toEqual(['model.reason.ownerOnly']);
    expect(modelView(falOption({ ...blocked, pricing: null })).reasons).toEqual(['model.reason.noPrice']);
  });

  it('keeps a switched-off row out of the choice', () => {
    const view = modelView(falOption({ eligible: false, exclusionReasons: ['MODEL_DISABLED'] }));
    expect(view).toMatchObject({ cloud: false, available: false });
  });

  it('is never the default, not even when nothing else works', () => {
    const off = option({ eligible: false, isRecommended: false, exclusionReasons: ['MODEL_DISABLED'] });
    expect(defaultModel([falOption(), off].map((entry) => modelView(entry)))).toBeNull();
    expect(defaultModel([modelView(falOption())])).toBeNull();
  });
});

describe('what a take sends', () => {
  it('always names quality, format, whole seconds and sound', () => {
    expect(cloudSettingsOf(values)).toEqual({
      aspectRatio: '9:16',
      resolution: '480p',
      durationSec: 5,
      fps: 24,
      nativeAudio: true,
      count: 1,
    });
    expect(cloudSettingsOf({ ...values, sound: false, ratio: '16:9' })).toMatchObject({
      nativeAudio: false,
      aspectRatio: '16:9',
    });
  });

  it('sends frames or pictures, never both, and drops a leftover format when a frame decides', () => {
    const both = {
      ...values,
      ratio: '16:9' as const,
      firstFrame: frame('a'),
      lastFrame: frame('b'),
      pictures: [{ ...frame('c'), kind: 'STYLE' as const }],
    };
    expect(cloudReferencesOf(both)).toEqual([
      { assetId: 'a', kind: 'FIRST_FRAME' },
      { assetId: 'b', kind: 'LAST_FRAME' },
    ]);
    expect(cloudSettingsOf(both).aspectRatio).toBe('9:16');
    expect(problemsOf(both)).toEqual([]);
    const pictures = { ...both, source: 'pictures' as const };
    expect(cloudReferencesOf(pictures)).toEqual([{ assetId: 'c', kind: 'STYLE' }]);
    expect(cloudSettingsOf(pictures).aspectRatio).toBe('16:9');
  });

  it('finds a tail for another generator in the words that are sent, and a leftover negative prompt', () => {
    const rules = (found: ReturnType<typeof problemsOf>) => found.map(({ ruleId }) => ruleId);
    expect(rules(problemsOf(values, 'She turns. Negative prompt: blur'))).toEqual(['cloud-negative-words']);
    expect(rules(problemsOf({ ...values, negativePrompt: 'blur' }))).toEqual(['cloud-negative']);
    expect(rules(problemsOf({ ...values, lastFrame: frame('b') } as typeof values))).toEqual([
      'cloud-last-frame-alone',
    ]);
  });

  it('reads the settings of a stored shot or job back, and leaves those of a local take alone', () => {
    expect(
      cloudValuesOf({ resolution: '720p', durationSec: 12, aspectRatio: '1:1', nativeAudio: false }),
    ).toEqual({ resolution: '720p', seconds: 12, ratio: '1:1', sound: false });
    expect(cloudValuesOf({ resolution: '720p', durationSec: 3.04 })).not.toHaveProperty('seconds');
    expect(cloudValuesOf({ resolution: '704x1280', durationSec: 3.04 })).toBeNull();
    expect(CLOUD_DEFAULTS).toMatchObject({ seconds: 5, resolution: '480p', ratio: '9:16', sound: true });
  });

  it('brings a refused take back with its pictures, as one take', () => {
    const again = valuesFromJobInput(
      {
        prompt: 'Image 1 walks.',
        settings: { resolution: '1080p', durationSec: 8, nativeAudio: true, count: 3, seed: 7 },
        references: [{ assetId: 'c', kind: 'FACE_FRONT' }],
      },
      'VIDEO_GENERATION',
      'model',
    );
    expect(again).toMatchObject({
      mode: 'VIDEO',
      modelId: 'model',
      prompt: 'Image 1 walks.',
      resolution: '1080p',
      seconds: 8,
      takes: 1,
      source: 'pictures',
      pictures: [{ assetId: 'c', kind: 'FACE_FRONT' }],
      firstFrame: null,
    });
  });
});

describe('the actors of a take', () => {
  const lena = {
    id: 'lena',
    name: 'Лена',
    mainReferences: [
      { kind: 'FACE_FRONT' as const, asset: { id: 'face', thumbnailUrl: null } },
      { kind: 'FULL_BODY' as const, asset: { id: 'body', thumbnailUrl: null } },
    ],
  };
  const street = { ...frame('street'), kind: 'STYLE' as const };
  const chosen = { ...values, source: 'pictures' as const, pictures: [street], actors: [lena] };

  it('stand in front of the text and behind the own pictures, and are counted with them', () => {
    const prompt = withActorLines(values.prompt, chosen);
    expect(prompt).toMatch(/^Image 2 is Лена, face\. Image 3 is Лена, full body and costume\. Same people/);
    expect(prompt).toMatch(/\n\nA woman turns\.$/);
    expect(cloudReferencesOf(chosen)).toEqual([
      { assetId: 'street', kind: 'STYLE' },
      { assetId: 'face', kind: 'FACE_FRONT' },
      { assetId: 'body', kind: 'FULL_BODY' },
    ]);
    expect(problemsOf(chosen, prompt).filter(({ severity }) => severity === 'error')).toEqual([]);
    // Together with a first frame the model refuses them.
    expect(withActorLines(values.prompt, { ...chosen, source: 'frames' })).toBe('A woman turns.');
    expect(cloudReferencesOf({ ...chosen, source: 'frames' })).toEqual([]);
  });

  it('come back with a repeated take, apart from the words and the own pictures', () => {
    expect(
      valuesFromJobInput(
        {
          prompt: withActorLines(values.prompt, chosen),
          settings: { resolution: '480p', durationSec: 5, nativeAudio: true },
          references: cloudReferencesOf(chosen),
        },
        'VIDEO_GENERATION',
        'model',
      ),
    ).toMatchObject({
      prompt: 'A woman turns.',
      source: 'pictures',
      pictures: [{ assetId: 'street', kind: 'STYLE' }],
      actors: [{ ...lena, id: null }],
    });
  });
});

describe('the use of the photo', () => {
  const photo = { assetId: 'a', thumbnailUrl: null, name: 'girl.png' };
  const other = { assetId: 'b', thumbnailUrl: null, name: 'street.png' };

  it('takes a single photo along', () => {
    expect(withSource({ ...values, firstFrame: photo }, 'pictures')).toEqual({
      source: 'pictures',
      firstFrame: null,
      pictures: [{ ...photo, kind: 'STYLE' }],
    });
    const shown = {
      ...values,
      source: 'pictures' as const,
      pictures: [{ ...photo, kind: 'STYLE' as const }],
    };
    expect(withSource(shown, 'frames')).toEqual({
      source: 'frames',
      firstFrame: photo,
      pictures: [],
      actors: [],
    });
  });

  it('moves nothing that would be lost, and changes nothing without a change', () => {
    const both = { ...values, firstFrame: photo, lastFrame: other };
    expect(withSource(both, 'pictures')).toEqual({ source: 'pictures' });
    expect(withSource(both, 'frames')).toEqual({});
    const pictures = [photo, other].map((entry) => ({ ...entry, kind: 'STYLE' as const }));
    // Except the actors: their photos cannot go along with a first frame.
    expect(withSource({ ...values, source: 'pictures', pictures }, 'frames')).toEqual({
      source: 'frames',
      actors: [],
    });
    expect(withSource({ ...values, firstFrame: photo, pictures }, 'pictures')).toEqual({
      source: 'pictures',
    });
  });
});

describe('prices', () => {
  it('shows Singapore while no account is connected, cheapest quality first', () => {
    expect(ratesOf(alibabaPricing).map((rate) => [rate.region, rate.resolution])).toEqual([
      ['ap-southeast-1', '480p'],
      ['ap-southeast-1', '720p'],
      ['ap-southeast-1', '1080p'],
    ]);
    expect(ratesOf({ ...alibabaPricing, region: 'ap-northeast-1' })[0]!.netPerSecondMicrosUsd).toBe(41_256);
  });

  it('multiplies seconds and takes, with the tax inside', () => {
    expect(listPriceOf(falPricing, { resolution: '720p', seconds: 10, takes: 1 })).toBe(500_000);
    expect(listPriceOf(alibabaPricing, { resolution: '720p', seconds: 10, takes: 2 })).toBe(2_240_000);
    expect(listPriceOf(null, { resolution: '720p', seconds: 10, takes: 1 })).toBeNull();
  });

  it('changes to the list price by itself when the sale ends', () => {
    const rate = ratesOf(falPricing)[0]!;
    const end = Date.parse(SALE_ENDS);
    expect(perSecondAt(rate, end - 1)).toBe(25_000);
    expect(perSecondAt(rate, end)).toBe(50_000);
    expect(listPriceOf(falPricing, { resolution: '480p', seconds: 4, takes: 1 }, end)).toBe(200_000);
  });
});

describe('cloudBlockers', () => {
  const ask = (change: Partial<CloudBlockerInput> = {}) =>
    cloudBlockers({
      seller: 'fal.ai',
      reasons: [],
      unlockedCast: [],
      promptEmpty: false,
      problems: [],
      server: [],
      budgets: [],
      usd: (micros) => `$${micros / 1_000_000}`,
      ...change,
    });
  const server = (code: string, message: string | null = null) => [{ code, message }];

  it('names what is missing and links to the screen that solves it', () => {
    expect(ask()).toEqual([]);
    expect(ask({ reasons: ['model.reason.noKey'] })).toEqual([
      {
        key: 'generate.blocked.noKey',
        values: { seller: 'fal.ai' },
        fix: { href: '/admin/settings?tab=integrations', key: 'cloud.fix.connect' },
      },
    ]);
    expect(ask({ server: server('BUDGET_NOT_SET') })).toEqual([
      { key: 'generate.blocked.limitZero', fix: { href: '/admin/ai/settings', key: 'cloud.fix.limits' } },
    ]);
  });

  it('says which limit is too small and how much is left', () => {
    const [day, month] = paidEstimate().budgets;
    const short = { ...month!, remainingMicrosUsd: 40_000, remainingAfterMicrosUsd: -85_000 };
    expect(ask({ server: server('BUDGET_EXCEEDED'), budgets: [day!, short] })[0]).toMatchObject({
      key: 'generate.blocked.limitMonth',
      // What this take needs is the price and the second to spare, so the sum explains the refusal.
      values: { need: '$0.125', left: '$0.04' },
    });
    expect(ask({ server: server('BUDGET_EXCEEDED') })[0]!.key).toBe('generate.blocked.limitFull');
  });

  it("uses the server's words for a rule that the form does not know", () => {
    expect(ask({ server: server('MODEL_NOT_ELIGIBLE', 'Картинка меньше 240 точек') })).toEqual([
      { key: 'generate.blocked.server', values: { message: 'Картинка меньше 240 точек' } },
    ]);
    expect(ask({ promptEmpty: true, server: server('MODEL_NOT_ELIGIBLE', 'x') })).toEqual([
      { key: 'generate.blocked.prompt' },
    ]);
  });
});

describe('a paid take after the start', () => {
  it('knows the sellers by the key of the model', () => {
    expect([
      sellerOf('fal-ai.happywan@2026-12-07'),
      sellerOf('alibaba.happywan'),
      sellerOf('wan22.ti2v5b'),
    ]).toEqual(['fal', 'alibaba', null]);
    expect(hasCyrillic('A woman turns. Она молчит.')).toBe(true);
    expect(hasCyrillic('一个女人转身')).toBe(false);
  });

  it('names Prime by the version at the end of its key', () => {
    expect(cloudLabelOf('fal-ai.happywan@2026-12-07')).toBe('HappyWan · fal.ai');
    expect(cloudLabelOf('alibaba.happywan@prime-2026-12-07')).toBe('HappyWan Prime · Alibaba Model Studio');
    expect(cloudLabelOf('comfyui.wan22@prime')).toBeNull();
  });

  it('offers a repeat only where it makes sense, and a way out where it does not', () => {
    const of = (errorClass: Parameters<typeof cloudFailureOf>[0]['errorClass']) =>
      cloudFailureOf({ errorClass, errorCode: null });
    expect(of('CONTENT_REJECTED')).toMatchObject({ canRetry: false, fix: 'edit' });
    expect(of('INVALID_INPUT')).toMatchObject({ canRetry: false, fix: 'edit' });
    expect(of('AUTH_OR_QUOTA')).toMatchObject({ canRetry: true, fix: 'keys' });
    expect(of('BUDGET')).toMatchObject({ canRetry: true, fix: 'limits' });
    // A lost answer is never sent again.
    expect(of('UNKNOWN_STATE').canRetry).toBe(false);
    expect(of('TRANSIENT').canRetry).toBe(true);
  });

  it('names what the server itself stopped or lost by its code, not by the class it shares with the seller', () => {
    const of = (errorCode: string, errorClass: Parameters<typeof cloudFailureOf>[0]['errorClass']) =>
      cloudFailureOf({ errorClass, errorCode });
    for (const code of ['PRICE_CHANGED', 'CONFIRMATION_OLD']) {
      expect(of(code, 'INVALID_INPUT')).toEqual({ key: 'job.cloud.priceChanged', canRetry: true });
    }
    expect(of('SWITCHED_OFF', 'AUTH_OR_QUOTA')).toEqual({ key: 'job.cloud.switchedOff', canRetry: true });
    for (const code of ['NOT_RESERVED', 'LIMIT_LOWERED']) {
      expect(of(code, 'BUDGET')).toEqual({ key: 'job.cloud.limitLowered', canRetry: true, fix: 'limits' });
    }
    expect(of('NOT_SENT', 'TRANSIENT')).toEqual({ key: 'job.cloud.notSent', canRetry: true });
    // The video was made and paid for: neither «change the picture» nor a second payment.
    for (const code of ['FOREIGN_HOST', 'IMPORT_FAILED', 'UPLOAD_REJECTED']) {
      expect(of(code, 'INVALID_INPUT')).toEqual({ key: 'job.cloud.noFile', canRetry: false });
    }
    // A code of the seller still goes by its class.
    expect(of('422', 'INVALID_INPUT').fix).toBe('edit');
  });

  it('shows the Russian text of the server only in Russian and only for a paid take that needs it', () => {
    const paid = { modelKey: 'fal-ai.happywan@2026-12-07', errorMessage: 'Почему' };
    expect(serverTextOf(job({ ...paid, status: 'FAILED_NEEDS_REVIEW' }), 'ru')).toBe('Почему');
    expect(serverTextOf(job({ ...paid, status: 'RUNNING', errorCode: 'FOREIGN_HOST' }), 'ru')).toBe('Почему');
    // The screen has its own words for these.
    expect(serverTextOf(job({ ...paid, status: 'RUNNING', errorCode: 'NO_MEMORY' }), 'ru')).toBeNull();
    expect(serverTextOf(job({ ...paid, status: 'RUNNING' }), 'ru')).toBeNull();
    expect(serverTextOf(job({ ...paid, status: 'FAILED_NEEDS_REVIEW' }), 'en')).toBeNull();
    expect(serverTextOf(job({ status: 'FAILED_NEEDS_REVIEW', errorMessage: 'x' }), 'ru')).toBeNull();
  });

  it('says in every language why the file of a finished take is not here yet', () => {
    const waits = (patch: Partial<AiJobSummary>) =>
      fileWaitOf(job({ modelKey: 'fal-ai.happywan@2026-12-07', status: 'RUNNING', ...patch }));
    for (const [errorCode, key] of [
      ['FOREIGN_HOST', 'host'],
      ['IMPORT_FAILED', 'download'],
      ['NO_MEMORY', 'memory'],
      ['NO_DISK_SPACE', 'disk'],
      ['NOT_STORED', 'storage'],
    ] as const)
      expect(waits({ errorCode })).toBe(`job.cloud.wait.${key}`);
    expect(waits({ errorCode: null })).toBeNull();
    expect(waits({ errorCode: 'NO_MEMORY', status: 'FAILED_NEEDS_REVIEW' })).toBeNull();
    // A free take of our own model has no file at a seller.
    expect(waits({ errorCode: 'NO_MEMORY', modelKey: 'wan@1' })).toBeNull();
  });

  it('says what happened to the money', () => {
    const paid = { modelKey: 'fal-ai.happywan@2026-12-07', estimateMicrosUsd: 125_000 };
    // The limit holds back a second more, but the person agreed to this price.
    expect(moneyOf(job({ ...paid, status: 'RUNNING', reservedMicrosUsd: 150_000 }))).toEqual({
      key: 'job.cloud.price',
      micros: 125_000,
    });
    expect(moneyOf(job({ ...paid, status: 'SUCCEEDED', actualCostMicrosUsd: 100_000 }))).toEqual({
      key: 'job.cloud.spent',
      micros: 100_000,
    });
    // 5.04 seconds were billed for a take of 5: a part of a cent is no news.
    expect(moneyOf(job({ ...paid, status: 'SUCCEEDED', actualCostMicrosUsd: 126_000 }))).toEqual({
      key: 'job.cloud.spent',
      micros: 126_000,
    });
    expect(moneyOf(job({ ...paid, status: 'SUCCEEDED', actualCostMicrosUsd: 150_000 }))).toEqual({
      key: 'job.cloud.spentOver',
      micros: 150_000,
      confirmed: 125_000,
    });
    expect(moneyOf(job({ ...paid, status: 'FAILED_NEEDS_REVIEW' }))?.key).toBe('job.cloud.notCharged');
    expect(
      moneyOf(
        job({
          ...paid,
          status: 'FAILED_NEEDS_REVIEW',
          errorClass: 'CONTENT_REJECTED',
          actualCostMicrosUsd: 125_000,
        }),
      )?.key,
    ).toBe('job.cloud.countedInFull');
  });
});
