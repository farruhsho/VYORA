import { dateInZone } from '../../kernel/util/time';

/** One entry of `ads.days_without_ads` (BR-513). */
export interface DayWithoutAds {
  date: string;
  /** Null: every country. */
  countryCode: string | null;
}

type RegionLocale = Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };

/** The IANA zones of a country from the ICU data of Node: one for KG, many for RU, none for an unknown code. */
export function zonesOfCountry(countryCode: string): readonly string[] {
  try {
    const region = new Intl.Locale('und', { region: countryCode }) as RegionLocale;
    // `getTimeZones` since Node 23; Node 22 has the older getter.
    return region.getTimeZones?.() ?? region.timeZones ?? [];
  } catch {
    return [];
  }
}

/**
 * BR-513: the local calendar day of the country of the request counts. In a country with several zones there are no ads
 * from the start of that day in its first zone to its end in the last one, the cautious reading of a day of mourning.
 * Without a known country the day of `fallbackZone` counts.
 */
export function isDayWithoutAds(
  days: readonly DayWithoutAds[],
  countryCode: string | null,
  at: Date,
  fallbackZone: string,
): boolean {
  if (days.length === 0) return false;
  const zones = countryCode === null ? [] : zonesOfCountry(countryCode);
  const local = new Set((zones.length > 0 ? zones : [fallbackZone]).map((zone) => dateInZone(at, zone)));
  return days.some((day) => (day.countryCode === null || day.countryCode === countryCode) && local.has(day.date));
}
