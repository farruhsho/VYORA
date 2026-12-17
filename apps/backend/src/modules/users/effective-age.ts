import type { AgeBand, ContentRating } from '@platform/contracts';
import type { User } from '@prisma/client';
import { ageBandOf, ageInYears } from '../auth/age';

const ORDER: Record<AgeBand, number> = { UNKNOWN: 3, ADULT: 2, AGE_16_17: 1, AGE_13_15: 0 };

/**
 * Age that rules use. A self-declared birth date grows with the calendar. A signal of a store or parent is a band; when
 * both exist the lower one counts (BR-1405).
 */
export function effectiveAge(
  user: Pick<User, 'birthDate' | 'ageBand' | 'ageSignalSource'>,
  at: Date,
): { years: number | null; band: AgeBand } {
  const years = user.birthDate ? ageInYears(user.birthDate, at) : null;
  const declared = ageBandOf(years);
  const signal = user.ageSignalSource === 'SELF_DECLARED' && years !== null ? 'UNKNOWN' : user.ageBand;
  return { years, band: ORDER[signal] < ORDER[declared] ? signal : declared };
}

/** BR-1402. An unknown age is treated like a guest. */
export function ratingLimit(band: AgeBand, guestLimit: ContentRating): ContentRating {
  switch (band) {
    case 'ADULT':
      return 'AGE_18';
    case 'AGE_16_17':
      return 'AGE_16';
    case 'AGE_13_15':
      return 'AGE_13';
    case 'UNKNOWN':
      return guestLimit;
  }
}
