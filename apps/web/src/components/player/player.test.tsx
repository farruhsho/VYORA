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
      setMaxHeight: vi.fn(),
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
  // A picture is there: jsdom has none and says HAVE_NOTHING.
  let readyState: number = HTMLMediaElement.HAVE_ENOUGH_DATA;
  Object.defineProperty(video, 'readyState', { configurable: true, get: () => readyState });
  const playFrom = (from: number, to: number) => {
    for (let at = from; at <= to; at += 0.25) {
      video.currentTime = at;
      fireEvent.timeUpdate(video);
    }
  };
  /** A new source (a renewed token on Safari's own HLS): the time goes to 0, then the engine seeks back to `at`. */
  const reload = (at: number, whileLoading: () => void) => {
    readyState = HTMLMediaElement.HAVE_NOTHING;
    video.currentTime = 0;
    fireEvent.timeUpdate(video);
    whileLoading();
    readyState = HTMLMediaElement.HAVE_METADATA;
    video.currentTime = at;
    fireEvent.timeUpdate(video);
    readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  };
  return Object.assign(playFrom, { reload });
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

describe('VerticalVideoPlayer gestures', () => {
  const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const press = (surface: Element, at = { clientX: 100, clientY: 200 }) =>
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'touch', button: 0, ...at });
  const lift = (surface: Element, at = { clientX: 100, clientY: 200 }) =>
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'touch', button: 0, ...at });
  const tap = (surface: Element) => {
    press(surface);
    lift(surface);
  };
  async function playing(overrides: Partial<VerticalVideoPlayerProps> = {}) {
    const result = await setup({
      caption: <p>Caption</p>,
      rail: <button type="button">Rail</button>,
      ...overrides,
    });
    result.update({ grant: grant() });
    await settle();
    expect(result.player).toHaveAttribute('data-status', 'playing');
    return { ...result, surface: screen.getByTestId('app-player-surface') };
  }

  it('pauses on a tap only after the time for a second tap, and plays again with a short sign', async () => {
    const onLike = vi.fn();
    const { player, surface } = await playing({ onLike });
    tap(surface);
    // A double tap may still come: nothing happens yet.
    expect(player).toHaveAttribute('data-status', 'playing');
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'paused');
    tap(surface);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(screen.getByTestId('app-player-tap-sign')).toBeInTheDocument();
    expect(onLike).not.toHaveBeenCalled();
  });

  it('likes on a double tap with a heart where the finger was, and never pauses for it', async () => {
    const onLike = vi.fn();
    const { player, surface } = await playing({ onLike });
    tap(surface);
    tap(surface);
    expect(onLike).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('app-player-heart')).toHaveLength(1);
    // A third quick tap is one more heart, not a pause.
    tap(surface);
    expect(screen.getAllByTestId('app-player-heart')).toHaveLength(2);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    await wait(700);
    expect(screen.queryByTestId('app-player-heart')).toBeNull();
  });

  it('pauses while a finger holds the picture, clears it, and goes on when the finger leaves', async () => {
    const onLike = vi.fn();
    const { player, surface, video } = await playing({ onLike });
    press(surface);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'paused');
    expect(surface).toHaveAttribute('data-held', 'true');
    expect(screen.getByTestId('app-player-caption')).toHaveClass('opacity-0');
    expect(screen.getByTestId('app-player-rail')).toHaveClass('opacity-0');
    vi.mocked(video.play).mockClear();
    lift(surface);
    expect(video.play).toHaveBeenCalledTimes(1);
    await settle();
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(screen.getByTestId('app-player-caption')).not.toHaveClass('opacity-0');
    // The hold was no tap: nothing pauses afterwards, and nothing is liked.
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(onLike).not.toHaveBeenCalled();
  });

  it('leaves a swipe to the strip: no tap and no hold', async () => {
    const { player, surface } = await playing({ onLike: vi.fn() });
    press(surface);
    fireEvent.pointerMove(surface, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 120 });
    await wait(300);
    fireEvent.pointerCancel(surface, { pointerId: 1, pointerType: 'touch' });
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(surface).not.toHaveAttribute('data-held');
  });

  it('opens the player in full on a tap when it is a part of a page', async () => {
    const onExpand = vi.fn();
    const { player, surface } = await playing({ onExpand, onLike: vi.fn() });
    tap(surface);
    expect(onExpand).toHaveBeenCalledTimes(1);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
  });

  it('hides everything over the film after 2.5 s of playing; a tap brings it back and does not pause', async () => {
    const { player, surface } = await playing({ onLike: vi.fn() });
    await wait(2600);
    expect(player).toHaveAttribute('data-bare', 'true');
    expect(document.documentElement.dataset.chrome).toBe('hidden');
    expect(screen.getByTestId('app-player-caption')).toHaveClass('opacity-0');
    expect(screen.getByTestId('app-player-rail')).toHaveClass('opacity-0');
    tap(surface);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(player).not.toHaveAttribute('data-bare');
    expect(document.documentElement.dataset.chrome).toBeUndefined();
    // The next tap, while everything shows, pauses as before.
    tap(surface);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'paused');
  });

  it('stays bare on the next film after a swipe, until a tap; a new screen starts with the bars', async () => {
    const strip = (current: 0 | 1) => (
      <>
        {[0, 1].map((item) => (
          <VerticalVideoPlayer
            key={item}
            title={`Film ${item}`}
            poster={null}
            grant={{ ...grant(), playbackSessionId: `p-${item}` }}
            active={item === current}
            preload={item !== current}
            muted
            onMutedChange={vi.fn()}
            onProgress={vi.fn()}
          />
        ))}
      </>
    );
    const view = renderApp(strip(0));
    const films = [0, 1].map((item) => screen.getByRole('region', { name: `Film ${item}` }));
    for (const film of films) controlVideo(film.querySelector('video')!);
    await settle();
    expect(films[0]).toHaveAttribute('data-status', 'playing');
    await wait(2600);
    // The neighbour is bare too: nothing flashes up while the strip moves.
    for (const film of films) expect(film).toHaveAttribute('data-bare', 'true');
    view.rerender(strip(1));
    await settle();
    expect(films[1]).toHaveAttribute('data-status', 'playing');
    expect(films[1]).toHaveAttribute('data-bare', 'true');
    expect(document.documentElement.dataset.chrome).toBe('hidden');
    tap(films[1]!.querySelector('[data-testid="app-player-surface"]')!);
    await wait(50);
    expect(films[1]).not.toHaveAttribute('data-bare');
    expect(films[1]).toHaveAttribute('data-status', 'playing');
    view.unmount();
    const { player } = await setup({ grant: grant() });
    expect(player).not.toHaveAttribute('data-bare');
  });

  it('shows the age mark at the legal size for the first 5 s, then not at all, and again on a start from 0 (B-08)', async () => {
    const { player, playFrom, surface } = await playing({ rating: 'AGE_16', onLike: vi.fn() });
    const mark = screen.getByTestId('app-rating-mark');
    expect(mark).toHaveAttribute('data-shown', 'true');
    expect(mark).toHaveClass('h-[16.5cqh]', 'w-[30.5cqw]', 'opacity-65');
    expect(mark).toHaveAccessibleName('Age rating 16+');
    playFrom(0, 4.75);
    expect(mark).toHaveAttribute('data-shown', 'true');
    playFrom(5, 8);
    expect(mark).not.toHaveAttribute('data-shown');
    expect(mark).toHaveClass('opacity-0');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    // Not on a pause, not with the controls after a tap.
    fireEvent.keyDown(player, { key: ' ' });
    expect(player).toHaveAttribute('data-status', 'paused');
    expect(mark).not.toHaveAttribute('data-shown');
    tap(surface);
    await wait(300);
    expect(player).toHaveAttribute('data-status', 'playing');
    expect(mark).not.toHaveAttribute('data-shown');
    // The episode starts over: 3 s more.
    playFrom(0, 2.75);
    expect(mark).toHaveAttribute('data-shown', 'true');
    playFrom(3, 4);
    expect(mark).not.toHaveAttribute('data-shown');
    // A seek back that is not a start over brings nothing.
    playFrom(2, 2);
    expect(mark).not.toHaveAttribute('data-shown');
  });

  it('does not bring the age mark back when the source reloads or the same episode gets a new session (B-08)', async () => {
    const { playFrom, update } = await playing({ rating: 'AGE_16', markKey: 'e-1' });
    const mark = screen.getByTestId('app-rating-mark');
    playFrom(5, 11);
    expect(mark).not.toHaveAttribute('data-shown');
    // A renewed token on Safari's own HLS sets the source again: the time is 0 for a moment.
    playFrom.reload(11, () => expect(mark).not.toHaveAttribute('data-shown'));
    playFrom(11, 12);
    expect(mark).not.toHaveAttribute('data-shown');
    // A new playback session of the same episode (a swipe back after STREAM_LIMIT) keeps it away.
    update({ grant: { ...grant('two'), playbackSessionId: 'p-2' } });
    await settle();
    playFrom(12, 13);
    expect(mark).not.toHaveAttribute('data-shown');
    // Another episode starts with its own mark.
    update({ markKey: 'e-2', grant: { ...grant('three'), playbackSessionId: 'p-3' } });
    await settle();
    expect(mark).toHaveAttribute('data-shown', 'true');
  });

  it('keeps our faint watermark on the picture when everything else leaves, and not under an overlay', async () => {
    const { player, update } = await playing({ onLike: vi.fn() });
    const mark = screen.getByTestId('app-player-watermark');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveClass('pointer-events-none', 'opacity-24');
    expect(player).toContainElement(mark);
    await wait(2600);
    expect(player).toHaveAttribute('data-bare', 'true');
    expect(screen.getByTestId('app-player-caption')).toHaveClass('opacity-0');
    expect(screen.getByTestId('app-player-watermark')).toBeInTheDocument();
    expect(screen.getByTestId('app-player-watermark').closest('.opacity-0')).toBeNull();
    update({ overlay: <p>Locked</p> });
    expect(screen.queryByTestId('app-player-watermark')).toBeNull();
  });

  describe('2x at the edges', () => {
    /** jsdom has no layout: the frame is 400 px wide, the outer 100 px at each side are the edges. */
    const frame = (player: HTMLElement) =>
      vi
        .spyOn(player, 'getBoundingClientRect')
        .mockReturnValue(DOMRect.fromRect({ width: 400, height: 800 }));
    const edge = { clientX: 20, clientY: 400 };
    /** jsdom drops the coordinates of a pointer event: a mouse event with the fields of a pointer keeps them. */
    const pointer = (surface: Element, type: string, at: { clientX: number; clientY: number }) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...at });
      Object.assign(event, { pointerId: 1, pointerType: 'touch' });
      fireEvent(surface, event);
    };
    const press = (surface: Element, at: { clientX: number; clientY: number }) =>
      pointer(surface, 'pointerdown', at);
    const lift = (surface: Element, at: { clientX: number; clientY: number }) =>
      pointer(surface, 'pointerup', at);
    const move = (surface: Element, clientY: number) =>
      pointer(surface, 'pointermove', { clientX: 20, clientY });

    it('plays at 2x while a finger holds an edge, and at the chosen speed after it', async () => {
      const { player, surface, video } = await playing({ onLike: vi.fn(), playbackRate: 1.25 });
      frame(player);
      expect(video.playbackRate).toBe(1.25);
      press(surface, edge);
      await wait(300);
      expect(player).toHaveAttribute('data-status', 'playing');
      expect(surface).toHaveAttribute('data-fast', 'held');
      expect(video.playbackRate).toBe(2);
      expect(screen.getByTestId('app-player-fast')).toHaveTextContent('2× speed');
      lift(surface, edge);
      await wait(10);
      expect(video.playbackRate).toBe(1.25);
      expect(screen.queryByTestId('app-player-fast')).toBeNull();
      // The hold was no tap.
      await wait(300);
      expect(player).toHaveAttribute('data-status', 'playing');
    });

    it('locks 2x on a drag up or down, keeps the strip still, and unlocks the same way', async () => {
      const onRateLockChange = vi.fn();
      const { player, surface, video, update } = await playing({ onLike: vi.fn(), onRateLockChange });
      frame(player);
      press(surface, edge);
      await wait(300);
      // The browser must not scroll the strip with this finger.
      const scroll = new Event('touchmove', { cancelable: true, bubbles: true });
      surface.dispatchEvent(scroll);
      expect(scroll.defaultPrevented).toBe(true);
      move(surface, 450);
      expect(onRateLockChange).toHaveBeenCalledWith(true);
      expect(screen.getByTestId('app-player-fast')).toHaveTextContent('2× locked');
      update({ rateLocked: true });
      lift(surface, { clientX: 20, clientY: 450 });
      await wait(10);
      expect(video.playbackRate).toBe(2);
      await wait(300);
      expect(player).toHaveAttribute('data-status', 'playing');

      // The same gesture ends it.
      onRateLockChange.mockClear();
      press(surface, edge);
      await wait(300);
      move(surface, 340);
      expect(onRateLockChange).toHaveBeenCalledWith(false);
      expect(screen.getByTestId('app-player-fast')).toHaveTextContent('Normal speed');
      update({ rateLocked: false });
      lift(surface, { clientX: 20, clientY: 340 });
      await wait(10);
      expect(video.playbackRate).toBe(1);
    });

    it('lets a swipe without a hold scroll the strip, and still pauses on a hold in the middle', async () => {
      const { player, surface } = await playing({ onLike: vi.fn() });
      frame(player);
      press(surface, edge);
      const scroll = new Event('touchmove', { cancelable: true, bubbles: true });
      surface.dispatchEvent(scroll);
      expect(scroll.defaultPrevented).toBe(false);
      fireEvent.pointerCancel(surface, { pointerId: 1, pointerType: 'touch' });
      press(surface, { clientX: 200, clientY: 400 });
      await wait(300);
      expect(player).toHaveAttribute('data-status', 'paused');
      expect(surface).toHaveAttribute('data-held', 'true');
      expect(surface).not.toHaveAttribute('data-fast');
      lift(surface, { clientX: 200, clientY: 400 });
    });
  });

  it('shows the time above the hairline while it is dragged', async () => {
    await playing();
    const slider = screen.getByRole('slider', { name: 'Position' });
    fireEvent.pointerDown(slider, { pointerId: 2 });
    fireEvent.change(slider, { target: { value: '30000' } });
    expect(screen.getByTestId('app-player-scrub-time')).toHaveTextContent('0:30 / 1:00');
    expect(screen.getByTestId('app-player-caption')).toHaveClass('opacity-0');
    fireEvent.pointerUp(slider, { pointerId: 2 });
    expect(screen.queryByTestId('app-player-scrub-time')).toBeNull();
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
