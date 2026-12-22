import type { SeriesBadge, SeriesCard } from '@platform/contracts';

/** Only the loud badges may go: FREE and PREMIUM tell a guest what a title costs, so they always show. */
const NOISE: readonly SeriesBadge[] = ['NEW', 'HOT'];
/** Below this a list is too short to call a badge common: one premium poster in a search still says premium. */
const MIN_ITEMS = 4;

/**
 * The noise badges that more than half of a list carries. «New» on every poster says nothing when the whole catalog is
 * new, and the card is one line taller for it. FREE and PREMIUM are never hidden.
 */
export function commonBadges(items: readonly Pick<SeriesCard, 'badges'>[]): ReadonlySet<SeriesBadge> {
  if (items.length < MIN_ITEMS) return new Set();
  return new Set(
    NOISE.filter((badge) => items.filter(({ badges }) => badges.includes(badge)).length * 2 > items.length),
  );
}
