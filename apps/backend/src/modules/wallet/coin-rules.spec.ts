import type { CoinBucket } from '@platform/contracts';
import { DAY, addMs } from '../../kernel/util/time';
import type { LotRow } from './book';
import { clawback, repayments, spend } from './coin-rules';

const NOW = new Date('2026-12-18T12:00:00.000Z');
let next = 0;

function lot(bucket: CoinBucket, remaining: number, over: Partial<LotRow> = {}): LotRow {
  next += 1;
  return {
    id: `00000000-0000-0000-0000-${String(next).padStart(12, '0')}`,
    bucket,
    source: bucket === 'PURCHASED' ? 'PURCHASE' : bucket === 'BONUS' ? 'DAILY' : 'TEST',
    originalAmount: remaining,
    remaining,
    unitValueMicros: 0n,
    unitCurrency: null,
    usdUnitValueMicros: 0n,
    expiresAt: bucket === 'BONUS' ? addMs(NOW, DAY) : null,
    isTest: bucket === 'TEST',
    paymentId: null,
    originLotId: null,
    createdAt: NOW,
    ...over,
  };
}

const taken = (slices: { lot: LotRow; amount: number }[] | null) =>
  slices?.map(({ lot: { id }, amount }) => [id, amount]) ?? null;

describe('spend order (BR-310)', () => {
  it('takes bonus by expiry, then purchases first in, first out (TV-04)', () => {
    const p1 = lot('PURCHASED', 100, { createdAt: addMs(NOW, -5 * DAY) });
    const b1 = lot('BONUS', 20, { expiresAt: addMs(NOW, 2 * DAY) });
    const b2 = lot('BONUS', 30, { expiresAt: addMs(NOW, 10 * DAY) });
    const p2 = lot('PURCHASED', 50, { createdAt: addMs(NOW, -DAY) });

    const { slices, shortfall } = spend([p2, b2, p1, b1], 60, NOW);

    expect(shortfall).toBe(0);
    expect(taken(slices)).toEqual([
      [b1.id, 20],
      [b2.id, 30],
      [p1.id, 10],
    ]);
  });

  it('spends test coins before every other coin', () => {
    const test = lot('TEST', 5);
    const bonus = lot('BONUS', 5);
    expect(taken(spend([bonus, test], 7, NOW).slices)).toEqual([
      [test.id, 5],
      [bonus.id, 2],
    ]);
  });

  it('never counts a lot from the moment it expires, and never debits in part (TV-05, BR-212)', () => {
    const expiring = lot('BONUS', 40, { expiresAt: NOW });
    const purchased = lot('PURCHASED', 15);
    expect(spend([expiring], 40, addMs(NOW, -1)).shortfall).toBe(0);
    expect(spend([expiring, purchased], 40, NOW)).toEqual({ slices: null, shortfall: 25 });
  });
});

describe('clawback order (BR-701)', () => {
  it('takes the refunded lot, then bonus, then purchases, and leaves test coins alone', () => {
    const refunded = lot('PURCHASED', 100, { paymentId: 'pay-1', createdAt: addMs(NOW, -5 * DAY) });
    const bonus = lot('BONUS', 30);
    const other = lot('PURCHASED', 1150, { paymentId: 'pay-2' });
    const test = lot('TEST', 500);

    const result = clawback([other, test, bonus, refunded], 'pay-1', 550, NOW, false);

    expect(result.debt).toBe(0);
    expect(taken(result.slices)).toEqual([
      [refunded.id, 100],
      [bonus.id, 30],
      [other.id, 420],
    ]);
  });

  it('turns what is missing into debt (TV-15)', () => {
    const refunded = lot('PURCHASED', 100, { paymentId: 'pay-1' });
    const result = clawback([refunded, lot('BONUS', 30)], 'pay-1', 550, NOW, false);
    expect(result.debt).toBe(420);
    expect(result.slices.reduce((sum, { amount }) => sum + amount, 0)).toBe(130);
  });

  it('takes a test refund only from test coins', () => {
    const test = lot('TEST', 40, { paymentId: 'sandbox' });
    const result = clawback([lot('PURCHASED', 100), test], 'sandbox', 50, NOW, true);
    expect(taken(result.slices)).toEqual([[test.id, 40]]);
    expect(result.debt).toBe(10);
  });
});

describe('debt repayment (BR-710)', () => {
  it('repays from each new real lot in turn, never from test coins', () => {
    expect(
      repayments(
        [
          { bucket: 'TEST', amount: 50 },
          { bucket: 'BONUS', amount: 10 },
          { bucket: 'PURCHASED', amount: 100 },
          { bucket: 'PURCHASED', amount: 100 },
        ],
        60,
      ),
    ).toEqual([0, 10, 50, 0]);
    expect(repayments([{ bucket: 'PURCHASED', amount: 5 }], 0)).toEqual([0]);
  });
});
