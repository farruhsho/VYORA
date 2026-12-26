import type { AiModelPrice } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  amountOf,
  billingOf,
  chargeOf,
  conditionsKeyOf,
  isGranted,
  priceOfInput,
  rowFor,
  sellerPricing,
  snapshotOf,
} from '../ai-prices';

interface Offer {
  order: number;
  seller: string;
  tax: { percent: number; source: string } | null;
  prices: {
    region: string;
    resolution: string;
    usd: number;
    from: string;
    to: string | null;
    source: string;
  }[];
}
const registry = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../../../production/models/registry.json'), 'utf8'),
) as { models: { key: string; studio?: Offer }[] };
const offerOf = (key: string) => registry.models.find((model) => model.key === key)!.studio!;

const row = (extra: Partial<AiModelPrice> & { region?: string; resolution?: string }): AiModelPrice => {
  const { region = 'global', resolution = '480p', ...rest } = extra;
  return {
    id: `${region}-${resolution}-${rest.priceVersion ?? 1}`,
    modelId: 'model',
    priceVersion: 1,
    unit: 'PER_OUTPUT_SECOND',
    amountMicrosUsd: 25_000n,
    conditions: { region, resolution },
    conditionsKey: conditionsKeyOf({ region, resolution }),
    effectiveFrom: new Date('2026-12-23T00:00:00Z'),
    effectiveTo: null,
    sourceUrl: 'https://example.test/price',
    ...rest,
  } as AiModelPrice;
};
const SALE_END = new Date('2027-01-14T00:00:00Z');

describe('prices of the paid models (D-045)', () => {
  it('counts whole micro-dollars and rounds up once, with the tax inside', () => {
    expect(amountOf(25_000n, 5_000)).toBe(125_000n);
    // 0.05 USD x 5 s + 12 percent.
    expect(amountOf(50_000n, 5_000, 12)).toBe(280_000n);
    // 0.082513 x 7 = 0.577591, with 12 percent 0.64690192: never less than the seller takes.
    expect(amountOf(82_513n, 7_000, 12)).toBe(646_902n);
    expect(amountOf(1n, 1)).toBe(1n);
  });

  it('knows a price only when exactly one row matches the region and the resolution', () => {
    const rows = [row({}), row({ resolution: '720p', amountMicrosUsd: 50_000n })];
    expect(rowFor(rows, 'global', '720p')?.amountMicrosUsd).toBe(50_000n);
    expect(rowFor(rows, 'global', '1080p')).toBeNull();
    expect(rowFor(rows, 'eu-central-1', '480p')).toBeNull();
    expect(rowFor(rows, null, '480p')).toBeNull();
    expect(rowFor([...rows, row({ priceVersion: 2 })], 'global', '480p')).toBeNull();
    expect(rowFor([row({ amountMicrosUsd: 0n })], 'global', '480p')).toBeNull();
  });

  it('keeps the confirmed price in the job and settles real seconds with it', () => {
    const billing = billingOf({ billing: { seller: 'S', order: 2, tax: { percent: 12, note: 'VAT' } } })!;
    const price = snapshotOf(row({ amountMicrosUsd: 50_000n }), billing, {
      region: 'global',
      resolution: '480p',
      seconds: 5,
    });
    expect(price).toMatchObject({ totalMicrosUsd: 280_000, taxPercent: 12, seconds: 5 });
    expect(chargeOf(price, 4_000)).toBe(224_000n);
    expect(priceOfInput({ price })).toEqual(price);
    expect(priceOfInput({ prompt: 'x' })).toBeNull();
    expect(priceOfInput(null)).toBeNull();
  });

  it('shows the sale, its end and the price that follows by itself', () => {
    const rows = [
      row({ effectiveTo: SALE_END }),
      row({ priceVersion: 2, amountMicrosUsd: 50_000n, effectiveFrom: SALE_END }),
    ];
    const billing = billingOf({ billing: { seller: 'fal.ai', order: 1 } })!;
    const before = sellerPricing(rows, billing, 'global', new Date('2027-01-13T23:59:59Z'));
    expect(before.rates).toEqual([
      {
        region: 'global',
        resolution: '480p',
        netPerSecondMicrosUsd: 25_000,
        perSecondMicrosUsd: 25_000,
        validUntil: SALE_END.toISOString(),
        nextPerSecondMicrosUsd: 50_000,
      },
    ]);
    const after = sellerPricing(rows, billing, 'global', SALE_END);
    expect(after.rates).toMatchObject([{ perSecondMicrosUsd: 50_000, validUntil: null }]);
  });

  it('allows the two sellers of HappyWan and nothing else', () => {
    const model = (adapterKey: string, modelFamily: string) => ({ modelFamily, provider: { adapterKey } });
    expect(isGranted(model('fal-ai', 'happywan'))).toBe(true);
    expect(isGranted(model('alibaba', 'happywan'))).toBe(true);
    expect(isGranted(model('alibaba', 'wan'))).toBe(false);
    expect(isGranted(model('kling', 'kling'))).toBe(false);
  });

  it('has the prices that were read on the pages of the sellers on 2026-12-23', () => {
    const fal = offerOf('fal-ai.happywan@2026-12-07');
    const ali = offerOf('alibaba.happywan@2026-12-07');
    const prime = offerOf('alibaba.happywan@prime-2026-12-07');
    const usd = (offer: Offer, region: string, to?: string | null) =>
      offer.prices.filter((p) => p.region === region && (to === undefined || p.to === to)).map((p) => p.usd);
    expect(usd(fal, 'global', SALE_END.toISOString())).toEqual([0.025, 0.05, 0.1]);
    expect(usd(fal, 'global', null)).toEqual([0.05, 0.1, 0.2]);
    expect(
      fal.prices.filter(({ to }) => to === null).every(({ from }) => from === SALE_END.toISOString()),
    ).toBe(true);
    expect(usd(ali, 'ap-southeast-1')).toEqual([0.05, 0.1, 0.2]);
    expect(usd(ali, 'ap-northeast-1')).toEqual([0.041256, 0.082513, 0.165025]);
    expect(usd(ali, 'eu-central-1')).toEqual(usd(ali, 'ap-northeast-1'));
    expect(usd(prime, 'ap-southeast-1')).toEqual([0.068, 0.14, 0.28]);
    expect([fal.tax, ali.tax?.percent, prime.tax?.percent]).toEqual([null, 12, 12]);
    expect([fal.order, ali.order, prime.order]).toEqual([1, 2, 3]);
    for (const { prices } of [fal, ali, prime]) {
      expect(prices.every(({ source }) => source.startsWith('https://'))).toBe(true);
    }
  });
});
