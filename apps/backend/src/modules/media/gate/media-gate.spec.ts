import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { byteRange, openGate, publicObject } from './media-gate';
import { signPlaybackToken, type PlaybackClaims } from './playback-token';

const SECRET = 'a-secret-of-this-test-with-enough-characters';
const NOW = new Date('2026-12-17T10:00:00Z');
const ep = randomUUID();
const va = randomUUID();
const track = randomUUID();
const claims = (patch: Partial<PlaybackClaims> = {}): PlaybackClaims => ({
  jti: randomUUID(),
  sid: randomUUID(),
  sub: `g:${randomUUID()}`,
  ep,
  va,
  h: 720,
  iat: NOW.getTime() / 1000,
  exp: NOW.getTime() / 1000 + 600,
  ...patch,
});
const open = async (file: string, patch: Partial<PlaybackClaims> = {}, now = NOW) =>
  openGate(`${await signPlaybackToken(claims(patch), SECRET)}/${file}`, [SECRET], now);

describe('media gate', () => {
  it('reads nothing but the path, so it cannot ask a database', () => {
    const imports = ['media-gate.ts', 'playback-token.ts'].flatMap((name) =>
      [...readFileSync(path.join(__dirname, name), 'utf8').matchAll(/from '([^']+)'/g)].map(
        (match) => match[1],
      ),
    );
    expect(new Set(imports)).toEqual(new Set(['./playback-token']));
  });

  it.each([
    `v/${va}/720/index.m3u8`,
    `v/${va}/360/init.mp4`,
    `v/${va}/540/seg_00012.m4s`,
    `a/${track}/seg_00000.m4s`,
    `s/${track}/subtitles.vtt`,
    `t/${va}/thumbs.vtt`,
    `t/${va}/sprite_001.jpg`,
  ])('opens %s below the folder of the episode', async (file) => {
    await expect(open(file)).resolves.toMatchObject({ kind: 'OBJECT', key: `e/${ep}/${file}` });
  });

  it('leaves the master playlist to the caller', async () => {
    await expect(open('master.m3u8')).resolves.toMatchObject({ kind: 'MASTER', claims: { ep, va, h: 720 } });
  });

  it.each([
    ['a quality above the token', `v/${va}/1080/index.m3u8`, 403],
    ['another video', `v/${randomUUID()}/360/index.m3u8`, 403],
    ['pictures of another video', `t/${randomUUID()}/thumbs.vtt`, 403],
    ['an encoded slash', `..%2f..%2f${randomUUID()}/v/${va}/360/index.m3u8`, 404],
    ['a way up', `../${randomUUID()}/v/${va}/360/index.m3u8`, 404],
    ['an encoded way up', `v/${va}/360/%2e%2e/index.m3u8`, 404],
    ['a name the packager never writes', `v/${va}/360/source.mp4`, 404],
    ['a line break after a valid name', `v/${va}/360/index.m3u8\n`, 404],
    ['nothing', '', 404],
  ])('refuses %s', async (_, file, status) => {
    await expect(open(file)).resolves.toMatchObject({ kind: 'REFUSED', status });
  });

  it('refuses a token that is over, at the second it ends', async () => {
    const end = new Date(NOW.getTime() + 600_000);
    await expect(open('master.m3u8', {}, new Date(end.getTime() - 1))).resolves.toMatchObject({
      kind: 'MASTER',
    });
    await expect(open('master.m3u8', {}, end)).resolves.toMatchObject({ status: 401, reason: 'EXPIRED' });
  });

  it('refuses a token that lives longer than any real one', async () => {
    await expect(open('master.m3u8', { exp: claims().iat + 601 })).resolves.toMatchObject({ status: 401 });
  });

  it('refuses a changed signature, changed claims and another algorithm', async () => {
    const token = await signPlaybackToken(claims(), SECRET);
    const [header, payload, signature] = token.split('.') as [string, string, string];
    const other = signature.startsWith('A') ? `B${signature.slice(1)}` : `A${signature.slice(1)}`;
    const higher = Buffer.from(JSON.stringify(claims({ h: 1080 }))).toString('base64url');
    const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const forged = [
      `${header}.${payload}.${other}`,
      `${header}.${higher}.${signature}`,
      `${none}.${payload}.${signature}`,
      `${none}.${payload}.`,
      'not-a-token',
    ];
    for (const item of forged) {
      await expect(openGate(`${item}/master.m3u8`, [SECRET], NOW)).resolves.toMatchObject({
        kind: 'REFUSED',
        status: 401,
      });
    }
  });

  it('accepts the previous key while keys are changed', async () => {
    const token = await signPlaybackToken(claims(), SECRET);
    const next = 'the-next-secret-of-this-test-also-long-enough';
    await expect(openGate(`${token}/master.m3u8`, [next, SECRET], NOW)).resolves.toMatchObject({
      kind: 'MASTER',
    });
    await expect(openGate(`${token}/master.m3u8`, [next], NOW)).resolves.toMatchObject({
      reason: 'SIGNATURE',
    });
  });

  it('serves public pictures by their exact name only', () => {
    const id = randomUUID();
    expect(publicObject(`i/${id}/720.webp`)).toEqual({ key: `i/${id}/720.webp`, contentType: 'image/webp' });
    for (const path of [`i/${id}/../x.webp`, `i/${id}/720.png`, `i/${id}%2f720.webp`, 'i/x/720.webp']) {
      expect(publicObject(path)).toBeNull();
    }
  });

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
