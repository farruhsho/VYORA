import type { FeedItem, FeedPage } from '@platform/contracts';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accessState, card, id, ref, TITLES } from '../../../e2e/stub-catalog.mts';
import { json, stubApi } from '../../../test/network';
import { setOnline } from '../../../test/offline';
import { person, renderAs } from '@/features/account/testing';
import { FeedScreen } from './FeedScreen';

const tracked = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/track', async (original) => ({
  ...(await original<typeof import('@/lib/analytics/track')>()),
  track: tracked,
}));
// The captions and actions of the strip are the subject here, not the video: no grant, so the poster stays.
vi.mock('@/lib/player/usePlayback', () => ({
  usePlayback: () => ({
    grant: null,
    error: null,
    report: () => {},
    retry: () => {},
    renew: () => {},
    stopOtherStreams: async () => {},
  }),
}));

const SERIES = TITLES[0]!;
const item = (number: number, change: Partial<FeedItem> = {}): FeedItem => ({
  kind: 'VIDEO',
  series: card(SERIES, 'en-US'),
  episode: { ...ref(SERIES, number), isTrailer: false },
  caption: null,
  access: accessState(SERIES, number),
  resumePositionMs: null,
  nextEpisodeNumber: number + 1,
  likeCount: 3,
  isLiked: false,
  isFavorite: false,
  isFollowing: false,
  freeEpisodeCount: SERIES.free,
  ...change,
});
const page = (items: FeedItem[]) =>
  json({
    items,
    nextCursor: null,
    mode: 'FOR_YOU',
    feedSessionId: id(800),
    weightsVersion: 1,
    isPersonalized: true,
  } satisfies FeedPage);
const active = () =>
  screen.getAllByTestId('app-player').find((player) => player.dataset.active !== undefined)!;

beforeEach(() => {
  window.history.replaceState(null, '', '/en/feed');
  return () => window.history.replaceState(null, '', '/en');
});

describe('FeedScreen', () => {
  it('starts with the episode the person left, says where, and opens it at that second', async () => {
    stubApi(({ route }) =>
      route.includes('/feed')
        ? page([item(5, { kind: 'CONTINUE', resumePositionMs: 42_000 }), item(1)])
        : undefined,
    );
    renderAs(person(), <FeedScreen />);
    const link = await screen.findByTestId('app-feed-continue');
    expect(link).toHaveTextContent('Continue: episode 5 · 0:42');
    expect(link).toHaveAttribute('href', `/en/series/${SERIES.slug}/ep/5`);
    // jsdom cannot follow a link.
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(tracked).toHaveBeenCalledWith('continue_card_click', {
      seriesId: card(SERIES).id,
      episodeId: ref(SERIES, 5).id,
    });
    // An ordinary item has no such line.
    expect(screen.getAllByTestId('app-feed-continue')).toHaveLength(1);
  });

  it('keeps every switch still without a network and says so in the picture', async () => {
    const calls = stubApi(({ route }) => (route.includes('/feed') ? page([item(1), item(2)]) : undefined));
    renderAs(person(), <FeedScreen />);
    await screen.findAllByTestId('app-player');
    setOnline(false);
    const player = active();
    expect(within(player).getByTestId('app-offline')).toHaveTextContent("You're offline");
    for (const button of screen.getAllByTestId('app-like')) expect(button).toBeDisabled();
    for (const button of screen.getAllByTestId('app-save')) expect(button).toBeDisabled();
    expect(within(player).getByRole('button', { name: 'Follow' })).toBeDisabled();
    // "More" is the menu of the player now: speed, audio and subtitles work offline, so it stays open to a tap. Only
    // what needs the server ("Not interested") leaves it.
    const more = within(player).getByRole('button', { name: 'More' });
    expect(more).toBeEnabled();
    fireEvent.click(more);
    expect(await screen.findByTestId('app-menu-speed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Not interested' })).toBeNull();
    fireEvent.click(screen.getAllByTestId('app-like')[0]!);
    expect(calls.filter(({ route }) => route.includes('/like'))).toEqual([]);
  });
});
