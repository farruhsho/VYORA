/** Countries where a person must answer a consent dialog first: EEA, United Kingdom, Switzerland (BR-1404). */
const CONSENT_COUNTRIES: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
]); // prettier-ignore

/** An unknown country counts as one of them: asking once too often is the safe mistake. */
export const isConsentRequired = (countryCode: string | null): boolean =>
  countryCode === null || CONSENT_COUNTRIES.has(countryCode);
