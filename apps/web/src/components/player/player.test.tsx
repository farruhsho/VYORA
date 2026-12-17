import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineOptions } from '@/lib/player/engine';
import { setOnline } from '../../../test/offline';
import { renderApp } from '../../../test/render';
import { PlayerPager } from './PlayerPager';
import { VerticalVideoPlayer, type PlayerGrant, type VerticalVideoPlayerProps } from './VerticalVideoPlayer';

const engines: {
  options: EngineOptions;
  resume: () => void;
  renew: () => void;
  destroy: () => void;
  setActive: () => void;
}[] = [];
vi.mock('@/lib/player/engine', async (original) => ({
  ...(await original<typeof import('@/lib/player/engine')>()),
  createEngine: vi.fn(async (options: EngineOptions) => {
    const engine = {
      options,
      setActive: vi.fn(),
      setAudio: vi.fn(),
      resume: vi.fn(),
      renew: vi.fn(),
      destroy: vi.fn(),
    };
    engines.push(engine);
    return engine;
  }),
}));

const grant = (token = 'one'): PlayerGrant => ({
  playbackSessionId: 'p-1',
  token,
  manifestUrl: `/media/v1/${token}/master.m3u8`,
  startPositionMs: 5000,
  durationMs: 60_000,
  audioTracks: [],
  subtitleTracks: [],
});

/** jsdom does not play. This keeps the state a browser would have. */
function controlVideo(video: HTMLVideoElement) {
  let paused = true;
  Object.defineProperty(video, 'paused', { configurable: true, get: () => paused });
  video.play = vi.fn(async () => {
    paused = false;
    fireEvent.playing(video);
  });
  video.pause = vi.fn(() => {
    if (paused) return;
    paused = true;
    fireEvent.pause(video);
  });
  return (from: number, to: number) => {
    for (let at = from; at <= to; at += 0.25) {
      video.currentTime = at;
      fireEvent.timeUpdate(video);
    }
  };
}

async function setup(overrides: Partial<VerticalVideoPlayerProps> = {}) {
  const props: VerticalVideoPlayerProps = {
    title: 'Ash, Episode 1',
    poster: null,
    grant: null,
    active: true,
    muted: true,
    onMutedChange: vi.fn(),
    onProgress: vi.fn(),
    ...overrides,
  };
  const view = renderApp(<VerticalVideoPlayer {...props} />);
  const player = screen.getByRole('region', { name: 'Ash, Episode 1' });
  const video = player.querySelector('video')!;
  const playFrom = controlVideo(video);
  const update = (next: Partial<VerticalVideoPlayerProps>) =>
    view.rerender(<VerticalVideoPlayer {...Object.assign(props, next)} />);
  return { view, player, video, playFrom, update, props };
}
/** Lets the engine load and the video start. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  engines.length = 0;
});

describe('VerticalVideoPlayer', () => {
  it('requests no media without a grant, and plays by itself when it arrives', async () => {
    const { player, video, update } = await setup();
    expect(player).toHaveAttribute('data-status', 'poster');
    expect(engines).toHaveLength(0);
    update({ grant: grant() });
    await settle();
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(engines[0]!.options).toMatchObject({ startPositionMs: 5000, active: true });
  });
  it('loads the next item in silence and starts it when it becomes current', async () => {
    const { video, update, player } = await setup({ active: false, preload: true });
    update({ grant: grant() });
    await settle();
    expect(video.play).not.toHaveBeenCalled();
    update({ active: true, preload: false });
    await settle();
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(engines).toHaveLength(1);
  });
  it('reports progress every 10 s and at a pause, and works by keyboard', async () => {
    const { player, video, playFrom, update, props } = await setup();
    update({ grant: grant() });
    await settle();
    expect(video.play).toHaveBeenCalled();
    playFrom(5, 16);
    expect(props.onProgress).toHaveBeenCalledExactlyOnceWith({
      positionMs: 15_000,
      watchedMs: 10_000,
      final: false,
    });
    fireEvent.keyDown(player, { key: ' ' });
    expect(player).toHaveAttribute('data-status', 'paused');
    expect(props.onProgress).toHaveBeenLastCalledWith({ positionMs: 16_000, watchedMs: 1000, final: true });
    fireEvent.keyDown(player, { key: 'ArrowRight' });
    expect(video.currentTime).toBe(21);
    fireEvent.keyDown(player, { key: 'm' });
    expect(props.onMutedChange).toHaveBeenCalledWith(false);
    const slider = screen.getByRole('slider', { name: 'Position' });
    expect(slider).toHaveAttribute('aria-valuetext', '0:21 of 1:00');
    fireEvent.change(slider, { target: { value: '30000' } });
    expect(video.currentTime).toBe(30);
  });
  it('goes on with the new token after a renewal, and asks for one when the old one is refused', async () => {
    const onTokenRefreshNeeded = vi.fn();
    const onError = vi.fn();
    const { update } = await setup({ onTokenRefreshNeeded, onError });
    update({ grant: grant() });
    await settle();
    const [engine] = engines;
    act(() => engine!.options.onError('TOKEN'));
    expect(onTokenRefreshNeeded).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    update({ grant: grant('two') });
    expect(engine!.options.token()).toBe('two');
    expect(engine!.resume).toHaveBeenCalledTimes(1);
    expect(engine!.renew).not.toHaveBeenCalled();
    expect(engines).toHaveLength(1);
    // The new token is refused too: now the person hears about it.
    act(() => engine!.options.onError('TOKEN'));
    expect(onError).toHaveBeenCalledWith('TOKEN');
    expect(screen.getByText('Your viewing session expired.')).toBeVisible();
  });
  it('hands a renewed token to the running player without a pause', async () => {
    const { video, player, update } = await setup();
    update({ grant: grant() });
    await settle();
    update({ grant: grant('two') });
    expect(engines[0]!.renew).toHaveBeenCalledTimes(1);
    expect(engines[0]!.resume).not.toHaveBeenCalled();
    expect(video.pause).not.toHaveBeenCalled();
    expect(player).toHaveAttribute('data-status', 'playing');
  });
  it('starts again where it stopped after an error', async () => {
    const { video, playFrom, update } = await setup();
    update({ grant: grant() });
    await settle();
    expect(video.play).toHaveBeenCalled();
    playFrom(5, 12);
    act(() => engines[0]!.options.onError('NETWORK'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(engines).toHaveLength(2);
    expect(engines[0]!.destroy).toHaveBeenCalled();
    expect(engines[1]!.options.startPositionMs).toBe(12_000);
  });
  it('falls back to silence when the browser forbids sound, and offers the sound in words', async () => {
    const { video, update, props } = await setup({ muted: false });
    const play = video.play;
    video.play = vi.fn(() =>
      video.muted ? play() : Promise.reject(new DOMException('', 'NotAllowedError')),
    );
    update({ grant: grant() });
    await settle();
    expect(props.onMutedChange).toHaveBeenCalledWith(true, 'browser');
    update({ muted: true });
    fireEvent.click(screen.getByRole('button', { name: 'Tap for sound' }));
    expect(props.onMutedChange).toHaveBeenLastCalledWith(false);
  });
  it('without a network stops at the end of what is loaded, says why, and goes on when it is back', async () => {
    const { player, video, playFrom, update } = await setup();
    update({ grant: grant() });
    await settle();
    playFrom(5, 9);
    setOnline(false);
    expect(screen.getByTestId('app-offline')).toHaveTextContent("You're offline");
    // The buffer is used up: a pause, not a spinner that never ends.
    fireEvent.waiting(video);
    expect(video.pause).toHaveBeenCalledTimes(1);
    expect(player).toHaveAttribute('data-status', 'paused');
    vi.mocked(video.play).mockClear();
    setOnline(true);
    expect(screen.getByTestId('app-offline')).toBeEmptyDOMElement();
    expect(engines[0]!.resume).toHaveBeenCalledTimes(1);
    expect(video.play).toHaveBeenCalledTimes(1);
    await settle();
    expect(player).toHaveAttribute('data-status', 'playing');
  });
  it('tries again by itself when the network that it lost comes back', async () => {
    const { update } = await setup();
    update({ grant: grant() });
    await settle();
    setOnline(false);
    act(() => engines[0]!.options.onError('NETWORK'));
    expect(screen.getByText("You're offline")).toBeVisible();
    setOnline(true);
    await settle();
    expect(engines).toHaveLength(2);
  });
  it('says nothing about the network in a neighbour that is not on screen', async () => {
    await setup({ active: false, preload: true });
    setOnline(false);
    expect(screen.queryByTestId('app-offline')).toBeNull();
  });
  it('stops under an overlay and has no controls there', async () => {
    const { video, update } = await setup();
    update({ grant: grant() });
    await settle();
    expect(video.play).toHaveBeenCalled();
    update({ overlay: <p>Locked</p> });
    expect(video.pause).toHaveBeenCalled();
    expect(screen.getByText('Locked')).toBeVisible();
    expect(screen.queryByRole('slider')).toBeNull();
  });
});

describe('PlayerPager', () => {
  it('renders the current item and its neighbours only, and moves by arrow keys and buttons', () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
    const onNearEnd = vi.fn();
    const items = Array.from({ length: 9 }, (_, n) => `item-${n}`);
    const pager = (index: number) => (
      <PlayerPager
        label="Feed"
        items={items}
        itemKey={(item) => item}
        index={index}
        onIndexChange={() => {}}
        onNearEnd={onNearEnd}
        renderItem={(item, slot) => `${item}${slot.active ? ' active' : slot.preload ? ' preload' : ''}`}
      />
    );
    const view = renderApp(pager(4));
    const texts = () => screen.getAllByRole('listitem', { hidden: true }).map((item) => item.textContent);
    expect(texts().filter(Boolean)).toEqual(['item-3', 'item-4 active', 'item-5 preload']);
    expect(onNearEnd).not.toHaveBeenCalled();
    scrollTo.mockClear();
    fireEvent.keyDown(screen.getByRole('list', { name: 'Feed' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('button', { name: 'Previous episode' }));
    expect(scrollTo).toHaveBeenCalledTimes(2);
    view.rerender(pager(6));
    expect(onNearEnd).toHaveBeenCalled();
  });

  it('leaves the arrow keys to a choice in an open sheet of the current item', () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
    renderApp(
      <PlayerPager
        label="Feed"
        items={['a', 'b', 'c']}
        itemKey={(item) => item}
        index={1}
        onIndexChange={() => {}}
        renderItem={(item, slot) =>
          slot.active && (
            <dialog open>
              <input type="radio" name="subtitles" aria-label={`${item} off`} defaultChecked />
              <input type="radio" name="subtitles" aria-label={`${item} English`} />
            </dialog>
          )
        }
      />,
    );
    scrollTo.mockClear();
    const radio = screen.getByRole('radio', { name: 'b off' });
    expect(fireEvent.keyDown(radio, { key: 'ArrowDown' })).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('list', { name: 'Feed' }), { key: 'ArrowDown' });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
