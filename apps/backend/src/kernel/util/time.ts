export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const addMs = (date: Date, ms: number): Date => new Date(date.getTime() + ms);
export const iso = (date: Date): string => date.toISOString();
export const isoOrNull = (date: Date | null | undefined): string | null => date?.toISOString() ?? null;

/**
 * The same time of day, `count` working days later. Saturday and Sunday (UTC) do not count. Public holidays do count, so a
 * deadline is sometimes too early and never too late.
 */
export function addWorkingDays(date: Date, count: number): Date {
  let at = date;
  for (let left = count; left > 0;) {
    at = addMs(at, DAY);
    if (at.getUTCDay() % 6 !== 0) left -= 1;
  }
  return at;
}

/** Calendar date `YYYY-MM-DD` of an instant in an IANA zone. */
export function dateInZone(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
