import type { Money } from '@platform/contracts';
import { digitsTag } from './icu';

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  key: string,
  create: () => T,
): T {
  let found = cache.get(key) as T | undefined;
  if (!found) cache.set(key, (found = create()));
  return found;
}

const DATE_PRESETS = {
  /** 20 Dec 2026 */
  date: { day: 'numeric', month: 'short', year: 'numeric' },
  /** 20 Dec */
  day: { day: 'numeric', month: 'short' },
  /** 20 December. For the end of a sentence: a short month ends with a full stop in Russian. */
  dayLong: { day: 'numeric', month: 'long' },
  /** 20 Dec 2026, 14:05 */
  dateTime: { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
  time: { hour: '2-digit', minute: '2-digit' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;
export type DatePreset = keyof typeof DATE_PRESETS;

const RELATIVE_STEPS: readonly [limitSeconds: number, divisor: number, unit: Intl.RelativeTimeFormatUnit][] =
  [
    [60, 1, 'second'],
    [3600, 60, 'minute'],
    [86_400, 3600, 'hour'],
    [86_400 * 30, 86_400, 'day'],
    [86_400 * 365, 86_400 * 30, 'month'],
    [Number.POSITIVE_INFINITY, 86_400 * 365, 'year'],
  ];

export interface Formatter {
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** 12.4K */
  compact(value: number): string;
  percent(ratio: number, digits?: number): string;
  /** Amounts from our own API. Store prices arrive as strings and are shown as they are (BR-411). */
  money(value: Money): string;
  /** AI and infrastructure cost, integer micro-dollars. */
  usdMicros(value: number): string;
  /** The same for a price a person decides about: `0,125 $`. Fractions of a cent stay visible. */
  usd(value: number): string;
  /** The same for a limit and what is spent of it: `14,57 $`. What is left is rounded down, never up. */
  usdCents(value: number, round?: (cents: number) => number): string;
  date(iso: string, preset?: DatePreset, timeZone?: string): string;
  relative(iso: string, now?: number): string;
  /** 1:05 or 1:02:05 */
  duration(milliseconds: number): string;
}

/** The som sign (U+20C0) is missing in most fonts of today, so KGS keeps its letters. */
const symbolOf = (currency: string) => (currency === 'KGS' ? 'symbol' : 'narrowSymbol');

export function createFormatter(locale: string): Formatter {
  const tag = digitsTag(locale);
  const number = (value: number, options: Intl.NumberFormatOptions = {}) =>
    cached(`n|${tag}|${JSON.stringify(options)}`, () => new Intl.NumberFormat(tag, options)).format(value);

  return {
    number,
    compact: (value) => number(value, { notation: 'compact', maximumFractionDigits: 1 }),
    percent: (ratio, digits = 0) => number(ratio, { style: 'percent', maximumFractionDigits: digits }),
    money({ amountMinor, currency }) {
      const format = cached(
        `m|${tag}|${currency}`,
        () =>
          new Intl.NumberFormat(tag, { style: 'currency', currency, currencyDisplay: symbolOf(currency) }),
      );
      return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
    },
    usdMicros: (value) =>
      number(value / 1_000_000, { style: 'currency', currency: 'USD', currencyDisplay: 'code' }),
    usd: (value) =>
      number(value / 1_000_000, {
        style: 'currency',
        currency: 'USD',
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      }),
    usdCents: (value, round = Math.round) =>
      number(round(value / 10_000) / 100, {
        style: 'currency',
        currency: 'USD',
        currencyDisplay: 'narrowSymbol',
      }),
    date: (iso, preset = 'date', timeZone) =>
      cached(
        `d|${tag}|${preset}|${timeZone ?? ''}`,
        () => new Intl.DateTimeFormat(tag, { ...DATE_PRESETS[preset], timeZone }),
      ).format(new Date(iso)),
    relative(iso, now = Date.now()) {
      const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
      const [, divisor, unit] = RELATIVE_STEPS.find(([limit]) => Math.abs(seconds) < limit)!;
      return cached(`r|${tag}`, () => new Intl.RelativeTimeFormat(tag, { numeric: 'auto' })).format(
        Math.trunc(seconds / divisor),
        unit,
      );
    },
    duration(milliseconds) {
      const total = Math.max(0, Math.floor(milliseconds / 1000));
      const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
      const two = (value: number) => String(value).padStart(2, '0');
      return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
    },
  };
}
