import { detectType, isDeclaredType } from './sniff';

const mp4 = (brand: string) =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`, 'latin1')]);

describe('type of a file', () => {
  it.each([
    ['video/mp4', mp4('isom')],
    ['video/quicktime', mp4('qt  ')],
    ['audio/mp4', mp4('M4A ')],
    ['image/avif', mp4('avif')],
    ['audio/wav', Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1')],
    ['image/webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')],
    ['audio/mpeg', Buffer.from([0xff, 0xfb, 0x90, 0x64])],
    ['audio/aac', Buffer.from([0xff, 0xf1, 0x50, 0x80])],
    ['application/zip', Buffer.from('PK\u0003\u0004', 'latin1')],
    ['application/pdf', Buffer.from('%PDF-1.7')],
    ['image/svg+xml', Buffer.from('<?xml version="1.0"?><!-- x --><svg xmlns="…">')],
    ['text/plain', Buffer.from('WEBVTT\n\n')],
    ['unknown', Buffer.from([0, 1, 2, 3])],
    ['unknown', Buffer.alloc(0)],
  ])('is %s', (type, head) => {
    expect(detectType(head)).toBe(type);
  });

  it('does not believe the declared type', () => {
    expect(isDeclaredType('video/mp4', 'application/zip')).toBe(false);
    expect(isDeclaredType('image/png', 'image/svg+xml')).toBe(false);
    expect(isDeclaredType('video/mp4', 'video/quicktime')).toBe(true);
  });
});
