import { isPublicAddress } from '../http-client/address';
import { canonicalJson, contentHash } from './canonical-json';
import { decodeCursor, decodeDateCursor, encodeCursor, keysetWhere, toPage } from './pagination';
import { isConsentRequired } from './regions';
import { addWorkingDays, dateInZone } from './time';

const ID = '3f0c2d7e-5a4b-4c1d-9e8f-0123456789ab';

describe('canonical JSON', () => {
  it('gives equal content the same text', () => {
    expect(canonicalJson({ b: 1, a: [{ d: null, c: 'ў' }] })).toBe('{"a":[{"c":"ў","d":null}],"b":1}');
    expect(contentHash({ a: 1, b: undefined })).toBe(contentHash({ a: 1 }));
    expect(contentHash({ a: 1n })).not.toBe(contentHash({ a: 2n }));
    expect(contentHash([1, 2])).not.toBe(contentHash([2, 1]));
    expect(canonicalJson({ at: new Date(0) })).toBe('{"at":"1970-01-01T00:00:00.000Z"}');
  });
  it('refuses a number that JSON would lose', () => {
    expect(() => canonicalJson({ price: NaN })).toThrow(TypeError);
  });
});

describe('cursors', () => {
  it('survive the way to the client and back', () => {
    expect(decodeCursor(encodeCursor(['2026-12-17T00:00:00.000Z', ID]))).toEqual([
      '2026-12-17T00:00:00.000Z',
      ID,
    ]);
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeDateCursor(encodeCursor(['2026-12-17T00:00:00.000Z', ID]))?.at.getUTCFullYear()).toBe(2026);
  });
  it.each(['x', encodeCursor(['a', 'no-id']), Buffer.from('{"a":1}').toString('base64url')])(
    'refuses %s',
    (cursor) => {
      expect(() => decodeCursor(cursor)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    },
  );
  it('refuses a date that is none', () => {
    expect(() => decodeDateCursor(encodeCursor(['tomorrow', ID]))).toThrow();
  });
  it('continue after the last row, also between equal dates', () => {
    const at = new Date(0);
    expect(keysetWhere('createdAt', { at, id: ID }, 'desc')).toEqual({
      OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: ID } }],
    });
  });
  it('exist only when there is a next page', () => {
    const page = (rows: string[]) =>
      toPage(
        rows,
        2,
        (id) => [null, id],
        (id) => id,
      );
    expect(page(['a', 'b'])).toEqual({ items: ['a', 'b'], nextCursor: null });
    expect(page(['a', 'b', 'c'])).toEqual({ items: ['a', 'b'], nextCursor: encodeCursor([null, 'b']) });
    expect(page([])).toEqual({ items: [], nextCursor: null });
  });
});

describe('time zones and regions', () => {
  it('start the day of Bishkek six hours before UTC', () => {
    expect(dateInZone(new Date('2026-12-17T17:59:59Z'), 'Asia/Bishkek')).toBe('2026-12-17');
    expect(dateInZone(new Date('2026-12-17T18:00:00Z'), 'Asia/Bishkek')).toBe('2026-12-18');
    expect(dateInZone(new Date('2026-12-17T18:00:00Z'), 'UTC')).toBe('2026-12-17');
  });
  it('count working days without Saturday and Sunday', () => {
    const due = (from: string, days: number) => addWorkingDays(new Date(from), days).toISOString();
    // 2026-12-17 is a Thursday.
    expect(due('2026-12-17T09:30:00.000Z', 7)).toBe('2026-12-28T09:30:00.000Z');
    expect(due('2026-12-17T09:30:00.000Z', 1)).toBe('2026-12-18T09:30:00.000Z');
    expect(due('2026-12-19T09:30:00.000Z', 1)).toBe('2026-12-21T09:30:00.000Z');
    expect(due('2026-12-17T09:30:00.000Z', 0)).toBe('2026-12-17T09:30:00.000Z');
  });
  it('ask for consent in Europe and when the country is unknown', () => {
    expect([isConsentRequired('DE'), isConsentRequired('GB'), isConsentRequired(null)]).toEqual([
      true,
      true,
      true,
    ]);
    expect([isConsentRequired('KG'), isConsentRequired('US')]).toEqual([false, false]);
  });
});

describe('addresses a server may call', () => {
  it.each([
    '127.0.0.1', '10.0.0.8', '172.16.3.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1',
    '2002:7f00:1::', '2001:db8::1', 'example.com', '',
  ])('are not %s', (address) => expect(isPublicAddress(address)).toBe(false)); // prettier-ignore
  it.each(['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111'])('are %s', (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
});
