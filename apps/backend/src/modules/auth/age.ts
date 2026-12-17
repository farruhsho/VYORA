import type { AgeBand } from '@platform/contracts';

/** Last day of a `YYYY-MM` month, so nobody is taken for older than they are (J-04 step 2). */
export function assumedBirthDate(birthMonth: string): Date {
  const [year, month] = birthMonth.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0));
}

/** Completed years. Calendar days in UTC. */
export function ageInYears(birthDate: Date, at: Date): number {
  const years = at.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    at.getUTCMonth() < birthDate.getUTCMonth() ||
    (at.getUTCMonth() === birthDate.getUTCMonth() && at.getUTCDate() < birthDate.getUTCDate());
  return beforeBirthday ? years - 1 : years;
}

export function ageBandOf(years: number | null): AgeBand {
  if (years === null) return 'UNKNOWN';
  if (years >= 18) return 'ADULT';
  return years >= 16 ? 'AGE_16_17' : 'AGE_13_15';
}
