import { exponentOf } from './freedompay.protocol';

/**
 * BR-701: coins a refund or dispute takes back. `refunded` counts every live refund and dispute of the payment together
 * with the new one, `alreadyTaken` what earlier rows took (reversals count negative). So partial refunds take parts, the
 * last one takes the rest, and a dispute after a refund takes nothing twice. Never below 0.
 */
export function coinsToTake(cmd: { credited: number; gross: number; refunded: number; alreadyTaken: number }): number {
  if (cmd.gross <= 0 || cmd.credited <= 0) return 0;
  const share = BigInt(cmd.credited) * BigInt(Math.min(cmd.refunded, cmd.gross));
  return Math.max(0, Number(share / BigInt(cmd.gross)) - cmd.alreadyTaken);
}

/** Value of one coin in micros of the purchase currency (BR-304), rounded down. */
export function unitMicros(grossMinor: number, currency: string, coins: number): bigint {
  if (coins <= 0) return 0n;
  return (BigInt(grossMinor) * 10n ** BigInt(6 - exponentOf(currency))) / BigInt(coins);
}

/** Fee of the contract, used until the settlement report names the real one. */
export function estimatedFee(grossMinor: number, feeBps: number | null, feeFixedMinor: number | null): number {
  const fee = Math.round((grossMinor * (feeBps ?? 0)) / 10_000) + (feeFixedMinor ?? 0);
  return Math.min(grossMinor, fee);
}

/**
 * BR-627: a person who ends a web plan at once gets back the whole unused days of the price really paid for this period,
 * in its currency. Only where `payments.refund.leaving_plan_countries` names the country.
 */
export function leavingPlanRefund(cmd: { paidMinor: number; unusedDays: number; periodDays: number }): number {
  if (cmd.paidMinor <= 0 || cmd.periodDays <= 0) return 0;
  const days = Math.min(Math.max(0, Math.floor(cmd.unusedDays)), cmd.periodDays);
  return Number((BigInt(cmd.paidMinor) * BigInt(days)) / BigInt(cmd.periodDays));
}

/**
 * BR-727: per web purchase, the price of its purchased coins that are left. Only where
 * `payments.refund.leaving_coins_countries` names the country.
 */
export function leavingCoinsRefund(cmd: { grossMinor: number; remaining: number; originalAmount: number }): number {
  if (cmd.grossMinor <= 0 || cmd.originalAmount <= 0) return 0;
  const left = Math.min(Math.max(0, cmd.remaining), cmd.originalAmount);
  return Number((BigInt(cmd.grossMinor) * BigInt(left)) / BigInt(cmd.originalAmount));
}

/** A country list of the settings: ONLY these countries, or ALL_EXCEPT these. No country is never listed. */
export function countryListed(rule: { mode: 'ONLY' | 'ALL_EXCEPT'; countries: readonly string[] }, countryCode: string | null): boolean {
  if (!countryCode) return false;
  return rule.countries.includes(countryCode) === (rule.mode === 'ONLY');
}
