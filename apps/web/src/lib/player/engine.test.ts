import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine, withToken, type EngineOptions } from './engine';

// An iPhone without Media Source Extensions: the system plays the address itself, and nobody can change its requests.
vi.mock('hls.js', () => ({ default: { isSupported: () => false } }));

const MANIFEST = '/media/v1/first/e1/master.m3u8';

async function setup(overrides: Partial<EngineOptions> = {}) {
  const video = document.createElement('video');
  let paused = false;
  let position = 0;
  let failure: MediaError | null = null;
  Object.defineProperties(video, {
    canPlayType: { value: () => 'maybe' },
    duration: { value: 1500 },
    paused: { get: () => paused },
    currentTime: {
      get: () => position,
      set: (value: number) => {
        position = value;
      },
    },
    error: { get: () => failure },
  });
  const play = vi.fn(async () => {});
  video.play = play;
  let token = 'first';
  const onError = vi.fn();
  const engine = await createEngine({
    video,
    manifestUrl: MANIFEST,
    startPositionMs: 12_000,
    token: () => token,
    active: true,
    onError,
    ...overrides,
  });
  /** A new address starts at zero until the player of the system has read it. */
  const loaded = () => {
    position = 0;
    video.dispatchEvent(new Event('loadedmetadata'));
  };
  loaded();
  return {
    engine,
    video,
    play,
    onError,
    loaded,
    setToken: (next: string) => (token = next),
    pause: () => (paused = true),
    seek: (seconds: number) => (position = seconds),
    position: () => position,
    fail: (code: number) => {
      failure = { code } as MediaError;
      video.dispatchEvent(new Event('error'));
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('MediaError', { MEDIA_ERR_NETWORK: 2, MEDIA_ERR_DECODE: 3 });
});

describe('player of the system (iPhone without Media Source Extensions)', () => {
  it('starts at the saved position', async () => {
    const { video, position } = await setup();
    expect(video.src).toContain(MANIFEST);
    expect(position()).toBe(12);
  });
  it('takes the new token of a long film and stays at the position', async () => {
    const { engine, video, play, loaded, setToken, seek, position, onError } = await setup();
    seek(540);
    setToken('second');
    engine.renew();
    expect(video.src).toContain('/media/v1/second/');
    loaded();
    expect(position()).toBe(540);
    expect(play).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });
  it('stays paused when the person has paused', async () => {
    const { engine, play, setToken, pause, seek } = await setup();
    seek(540);
    pause();
    setToken('second');
    engine.renew();
    expect(play).not.toHaveBeenCalled();
  });
  it('does not load again for the last seconds', async () => {
    const { engine, video, setToken, seek } = await setup();
    seek(1480);
    setToken('second');
    engine.renew();
    expect(video.src).toContain('/media/v1/first/');
  });
  it('tries a newer token before it reports anything', async () => {
    const { video, play, setToken, fail, onError } = await setup();
    setToken('second');
    fail(2);
    expect(video.src).toContain('/media/v1/second/');
    expect(play).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    fail(2);
    expect(onError).toHaveBeenCalledExactlyOnceWith('TOKEN');
  });
  it('reports a video that cannot be decoded', async () => {
    const { fail, onError } = await setup();
    fail(3);
    expect(onError).toHaveBeenCalledExactlyOnceWith('DECODE');
  });
  it('says so when the browser has no player for our format', async () => {
    const onError = vi.fn();
    const video = document.createElement('video');
    Object.defineProperty(video, 'canPlayType', { value: () => '' });
    await createEngine({
      video,
      manifestUrl: MANIFEST,
      startPositionMs: 0,
      token: () => 't',
      active: true,
      onError,
    });
    expect(onError).toHaveBeenCalledExactlyOnceWith('UNSUPPORTED');
  });
});

it('puts the token only into addresses of our media server', () => {
  expect(withToken('https://m.test/media/v1/old/a/b.m4s?x=1', 'new')).toBe(
    'https://m.test/media/v1/new/a/b.m4s?x=1',
  );
  expect(withToken('https://cdn.test/poster.webp', 'new')).toBe('https://cdn.test/poster.webp');
});
