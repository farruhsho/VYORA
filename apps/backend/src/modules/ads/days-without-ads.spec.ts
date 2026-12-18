import { isDayWithoutAds, zonesOfCountry } from './days-without-ads';

describe('a day without ads (BR-513)', () => {
  const mourning = [{ date: '2026-12-20', countryCode: 'KG' }];

  it('knows the zones of a country', () => {
    expect(zonesOfCountry('KG')).toEqual(['Asia/Bishkek']);
    expect(zonesOfCountry('RU')).toEqual(expect.arrayContaining(['Europe/Moscow', 'Asia/Vladivostok']));
    expect(zonesOfCountry('ZZ')).toEqual([]);
  });

  it('follows the calendar day of Bishkek, six hours ahead of UTC, not the reset zone', () => {
    expect(isDayWithoutAds(mourning, 'KG', new Date('2026-12-19T17:59:59Z'), 'UTC')).toBe(false);
    expect(isDayWithoutAds(mourning, 'KG', new Date('2026-12-19T18:00:00Z'), 'UTC')).toBe(true);
    expect(isDayWithoutAds(mourning, 'KG', new Date('2026-12-20T17:59:59Z'), 'UTC')).toBe(true);
    expect(isDayWithoutAds(mourning, 'KG', new Date('2026-12-20T18:00:00Z'), 'UTC')).toBe(false);
  });

  it('concerns only the country of the entry, or every country by its own day', () => {
    expect(isDayWithoutAds(mourning, 'KZ', new Date('2026-12-20T10:00:00Z'), 'UTC')).toBe(false);
    const everywhere = [{ date: '2026-12-20', countryCode: null }];
    // 23:00 UTC on the 19th is already the 20th in Bishkek, still the 19th in Lisbon.
    expect(isDayWithoutAds(everywhere, 'KG', new Date('2026-12-19T23:00:00Z'), 'UTC')).toBe(true);
    expect(isDayWithoutAds(everywhere, 'PT', new Date('2026-12-19T23:00:00Z'), 'UTC')).toBe(false);
  });

  it('keeps a country with several zones free of ads while the day lasts in any of them', () => {
    const russia = [{ date: '2026-12-20', countryCode: 'RU' }];
    // Kamchatka (UTC+12) starts the 20th at 12:00Z on the 19th; Kaliningrad (UTC+2) ends it at 22:00Z on the 20th.
    expect(isDayWithoutAds(russia, 'RU', new Date('2026-12-19T11:59:59Z'), 'UTC')).toBe(false);
    expect(isDayWithoutAds(russia, 'RU', new Date('2026-12-19T12:00:00Z'), 'UTC')).toBe(true);
    expect(isDayWithoutAds(russia, 'RU', new Date('2026-12-20T21:59:59Z'), 'UTC')).toBe(true);
    expect(isDayWithoutAds(russia, 'RU', new Date('2026-12-20T22:00:00Z'), 'UTC')).toBe(false);
  });

  it('uses the fallback zone when the country of the request is unknown', () => {
    const everywhere = [{ date: '2026-12-20', countryCode: null }];
    expect(isDayWithoutAds(everywhere, null, new Date('2026-12-19T19:00:00Z'), 'UTC')).toBe(false);
    expect(isDayWithoutAds(everywhere, null, new Date('2026-12-19T19:00:00Z'), 'Asia/Bishkek')).toBe(true);
    expect(isDayWithoutAds([], 'KG', new Date('2026-12-20T10:00:00Z'), 'UTC')).toBe(false);
  });
});
