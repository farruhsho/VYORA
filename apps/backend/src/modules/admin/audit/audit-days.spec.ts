import { nextDay, startOfDay } from './audit-log.service';

describe('audit log date filter days', () => {
  it('reads a day without a zone as a UTC day', () => {
    expect(startOfDay('2026-12-21').toISOString()).toBe('2026-12-21T00:00:00.000Z');
    expect(startOfDay('2026-12-21', 'UTC').toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('starts a day of Bishkek six hours before UTC midnight', () => {
    expect(startOfDay('2026-12-21', 'Asia/Bishkek').toISOString()).toBe('2026-12-20T18:00:00.000Z');
  });

  it('follows summer time in a zone that changes its clock', () => {
    expect(startOfDay('2026-01-15', 'America/New_York').toISOString()).toBe('2026-01-15T05:00:00.000Z');
    expect(startOfDay('2026-07-15', 'America/New_York').toISOString()).toBe('2026-07-15T04:00:00.000Z');
    // The clock goes forward at 02:00 on 2026-03-08: midnight is still on winter time.
    expect(startOfDay('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(startOfDay('2026-03-09', 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
  });

  it('counts the next day across months and years', () => {
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
});
