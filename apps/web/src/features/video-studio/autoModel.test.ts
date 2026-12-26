import { describe, expect, it } from 'vitest';
import { autoModel, modelOf } from './autoModel';
import { modelView, type AiModelOption } from './logic';
import {
  ALIBABA_ID,
  FAL_ID,
  PRIME_ID,
  SEEDANCE_ID,
  WAN_ID,
  alibabaOption,
  falOption,
  falPricing,
  option,
  paidOption,
  primeOption,
} from './testing';

const READY = { eligible: true, exclusionReasons: [] };
const NO_KEY = { eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED' as const] };
const DELETED = {
  eligible: false,
  isRecommended: false,
  exclusionReasons: ['MODEL_DISABLED' as const],
};
const OWNER_ONLY = { eligible: false, exclusionReasons: ['BUDGET_NOT_RESERVABLE' as const] };
const mock = () => option({ modelId: 'mock', key: 'dev-mock.testsrc@video', providerName: 'Dev mock' });

const viewsOf = (options: AiModelOption[]) => options.map((entry) => modelView(entry));
const auto = (options: AiModelOption[], last: string | null = null) =>
  autoModel(viewsOf(options), last)?.modelId ?? null;

describe('the automatic model', () => {
  it('takes the one used last on this computer while it still works', () => {
    const all = [option(), falOption(), alibabaOption(READY)];
    expect(auto(all, ALIBABA_ID)).toBe(ALIBABA_ID);
    expect(auto(all, WAN_ID)).toBe(WAN_ID);
    // Its key is gone, or the registry has another version by now.
    expect(auto([option(DELETED), falOption(), alibabaOption(NO_KEY)], ALIBABA_ID)).toBe(FAL_ID);
    expect(auto(all, 'retired-long-ago')).toBe(FAL_ID);
  });

  it('takes the only ready one, free or paid', () => {
    expect(auto([option(), falOption(NO_KEY), alibabaOption(NO_KEY)])).toBe(WAN_ID);
    expect(auto([option(DELETED), falOption(NO_KEY), alibabaOption(READY)])).toBe(ALIBABA_ID);
  });

  it('takes the cheapest ready HappyWan when several models are ready', () => {
    // The API lists Alibaba first, fal.ai asks for half of its price.
    expect(auto([primeOption(READY), alibabaOption(READY), falOption(), option()])).toBe(FAL_ID);
    // One second costs the same, so the usual order of the sellers decides, Prime last.
    const same = { ...READY, pricing: falPricing };
    expect(auto([primeOption(same), alibabaOption(same)])).toBe(ALIBABA_ID);
    // A seller without a known price is no bargain.
    expect(auto([falOption({ pricing: null }), alibabaOption(READY)])).toBe(ALIBABA_ID);
  });

  it('prefers ready free models to a HappyWan without a key, in the order of the routing', () => {
    const second = option({ modelId: 'second', isRecommended: true });
    expect(auto([option({ isRecommended: false }), second, falOption(NO_KEY)])).toBe('second');
  });

  it('without anything ready it is the cheapest HappyWan, so the form can say what to connect', () => {
    expect(auto([option(DELETED), alibabaOption(), primeOption(), falOption(NO_KEY)])).toBe(FAL_ID);
    expect(auto([alibabaOption(), primeOption()])).toBe(ALIBABA_ID);
  });

  it('leaves a HappyWan of the owner to the owner while a free model only waits for ComfyUI', () => {
    const waiting = option({ ...NO_KEY, isRecommended: false });
    expect(auto([falOption(OWNER_ONLY), waiting])).toBe(WAN_ID);
    // Nothing else is there: the form says who may start it.
    expect(auto([falOption(OWNER_ONLY)])).toBe(FAL_ID);
    expect(auto([falOption(OWNER_ONLY), alibabaOption(NO_KEY)])).toBe(ALIBABA_ID);
  });

  it('is never the test card or another paid model', () => {
    expect(auto([mock(), paidOption()])).toBeNull();
    // Its price is not known to the browser, so only a hand may choose it.
    expect(auto([paidOption(READY), option(DELETED)])).toBeNull();
    expect(auto([paidOption(READY), option(DELETED)], SEEDANCE_ID)).toBe(SEEDANCE_ID);
    expect(auto([mock()], 'mock')).toBeNull();
    expect(auto([])).toBeNull();
  });
});

describe('the model of the form', () => {
  const pick = (options: AiModelOption[], chosen: string | null) =>
    modelOf(viewsOf(options), chosen, null)?.modelId ?? null;

  it('is the chosen one, also while its key or ComfyUI is missing', () => {
    expect(pick([option(), falOption(), primeOption()], PRIME_ID)).toBe(PRIME_ID);
    expect(pick([option(NO_KEY), falOption()], WAN_ID)).toBe(WAN_ID);
  });

  it('is the automatic one when nothing was chosen or the files of the chosen one are gone', () => {
    expect(pick([option(), falOption()], null)).toBe(FAL_ID);
    expect(pick([option(DELETED), falOption()], WAN_ID)).toBe(FAL_ID);
    expect(pick([falOption()], 'unknown')).toBe(FAL_ID);
  });
});
