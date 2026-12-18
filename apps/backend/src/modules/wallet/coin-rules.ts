import type { CoinBucket } from '@platform/contracts';
import type { LotRow } from './book';

/** One part of a movement: so many coins of one lot. */
export interface Slice {
  lot: LotRow;
  amount: number;
}

const BUCKET_ORDER: Record<CoinBucket, number> = { TEST: 0, BONUS: 1, PURCHASED: 2 };
const time = (date: Date | null): number => date?.getTime() ?? Number.POSITIVE_INFINITY;

/** BR-322: a lot can be spent while `expires_at > now`, strictly. */
export const isSpendable = (lot: Pick<LotRow, 'remaining' | 'expiresAt'>, now: Date): boolean =>
  lot.remaining > 0 && (lot.expiresAt === null || lot.expiresAt.getTime() > now.getTime());

/** BR-310: TEST by age, then BONUS by expiry and age, then PURCHASED first in, first out. */
export function bySpendOrder(a: LotRow, b: LotRow): number {
  return (
    BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] ||
    time(a.expiresAt) - time(b.expiresAt) ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** BR-212 and BR-310. The shortfall when the spendable lots do not cover the price, never a partial debit. */
export function spend(
  lots: readonly LotRow[],
  price: number,
  now: Date,
): { slices: Slice[]; shortfall: 0 } | { slices: null; shortfall: number } {
  const usable = lots.filter((lot) => isSpendable(lot, now)).sort(bySpendOrder);
  const spendable = usable.reduce((sum, lot) => sum + lot.remaining, 0);
  if (spendable < price) return { slices: null, shortfall: price - spendable };
  return { slices: take(usable, price).slices, shortfall: 0 };
}

/**
 * BR-701: the lots of the refunded payment first, then BONUS by expiry, then PURCHASED first in, first out. TEST coins
 * pay only for a test purchase, and then only TEST coins. What no lot covers becomes coin debt (BR-710).
 */
export function clawback(
  lots: readonly LotRow[],
  paymentId: string,
  coins: number,
  now: Date,
  isTest: boolean,
): { slices: Slice[]; debt: number } {
  const usable = lots.filter((lot) => isSpendable(lot, now) && (lot.bucket === 'TEST') === isTest);
  const own = usable.filter((lot) => lot.paymentId === paymentId).sort(byAge);
  const bonus = usable
    .filter((lot) => lot.paymentId !== paymentId && lot.bucket === 'BONUS')
    .sort(bySpendOrder);
  const rest = usable
    .filter((lot) => lot.paymentId !== paymentId && lot.bucket !== 'BONUS')
    .sort(bySpendOrder);
  const { slices, left } = take([...own, ...bonus, ...rest], coins);
  return { slices, debt: left };
}

/** BR-710: each new real lot repays what is left of the debt, in the order of the lots. TEST coins never repay. */
export function repayments(lots: readonly { bucket: CoinBucket; amount: number }[], debt: number): number[] {
  let left = debt;
  return lots.map(({ bucket, amount }) => {
    if (bucket === 'TEST' || left === 0) return 0;
    const repay = Math.min(amount, left);
    left -= repay;
    return repay;
  });
}

const byAge = (a: LotRow, b: LotRow): number =>
  a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function take(ordered: readonly LotRow[], coins: number): { slices: Slice[]; left: number } {
  const slices: Slice[] = [];
  let left = coins;
  for (const lot of ordered) {
    if (left === 0) break;
    const amount = Math.min(lot.remaining, left);
    if (amount === 0) continue;
    slices.push({ lot, amount });
    left -= amount;
  }
  return { slices, left };
}
