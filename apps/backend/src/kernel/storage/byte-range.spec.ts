import { byteRange } from './byte-range';

describe('byteRange', () => {
  it('understands one range of bytes', () => {
    expect(byteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(byteRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 });
    expect(byteRange('bytes=1000-', 1000)).toBe('UNSATISFIABLE');
    for (const header of [undefined, 'bytes=0-1,5-6', 'lines=1-2', 'bytes=-']) {
      expect(byteRange(header, 1000)).toBeNull();
    }
  });
});
