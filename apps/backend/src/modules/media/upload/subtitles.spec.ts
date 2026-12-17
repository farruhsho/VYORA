import { decodeSubtitles, firstOverlap, parseSubtitles, toWebVtt } from './subtitles';

describe('subtitles', () => {
  it('reads SubRip and writes clean WebVTT that starts with the picture', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:02,500',
      '<font color="#fff">Кто</font> <i>это?</i>',
      '',
      '2',
      '00:00:03,000 --> 00:00:04,000',
      '{\\an8}It is me.',
      'From before.',
    ].join('\r\n');
    const text = toWebVtt(parseSubtitles(srt));
    expect(text).toBe(
      'WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n' +
        '00:00:01.000 --> 00:00:02.500\nКто <i>это?</i>\n\n' +
        '00:00:03.000 --> 00:00:04.000\nIt is me.\nFrom before.\n',
    );
    expect(parseSubtitles(text)).toHaveLength(2);
  });

  it('keeps the position of a cue and drops styles, comments and unknown settings', () => {
    const vtt = [
      'WEBVTT',
      '',
      'STYLE',
      '::cue { background: url(https://example.test/x) }',
      '',
      'NOTE a comment',
      '',
      'intro',
      '01:00.000 --> 01:02.000 line:10% region:fred align:start',
      'Hello',
    ].join('\n');
    expect(parseSubtitles(vtt)).toEqual([
      { startMs: 60_000, endMs: 62_000, settings: 'line:10% align:start', text: 'Hello' },
    ]);
  });

  it.each([
    ['no cues', 'WEBVTT\n\nhello', 'The file contains no subtitles'],
    ['a broken time', '00:00:01 --> 00:00:02\nx', 'Line 1: The time of this subtitle cannot be read'],
    ['a cue that ends first', '00:02.000 --> 00:01.000\nx', 'Line 1: This subtitle ends before it starts'],
  ])('explains %s', (_, text, message) => {
    expect(() => parseSubtitles(text)).toThrow(message);
  });

  it('finds the first overlap', () => {
    const cue = (startMs: number, endMs: number) => ({ startMs, endMs, settings: '', text: 'x' });
    expect(firstOverlap([cue(0, 1000), cue(1000, 2000)])).toBeNull();
    expect(firstOverlap([cue(0, 1000), cue(900, 2000)])).toEqual({ atMs: 900, byMs: 100 });
  });

  it('reads UTF-16 with a mark and refuses other encodings', () => {
    const text = 'Привет';
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    expect(decodeSubtitles(utf16)).toBe(text);
    expect(() => decodeSubtitles(Buffer.from([0xcf, 0xf0, 0xe8]))).toThrow('not saved as UTF-8');
  });
});
