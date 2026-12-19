import type { FeedItem, FeedPage } from '@platform/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { accessState, card, id, ref, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { FeedScreen } from './FeedScreen';

const item = (title: (typeof TITLES)[number], number: number): FeedItem => ({
  kind: number <= title.free ? 'VIDEO' : 'LOCKED',
  series: card(title, 'en-US'),
  episode: { ...ref(title, number), isTrailer: false },
  caption: null,
  access: accessState(title, number),
  resumePositionMs: null,
  nextEpisodeNumber: number + 1,
  likeCount: 3,
  isLiked: false,
  isFavorite: false,
  isFollowing: false,
  freeEpisodeCount: title.free,
});
const page = (items: FeedItem[]): Response =>
  json({
    items,
    nextCursor: null,
    mode: 'FOR_YOU',
    feedSessionId: id(800),
    weightsVersion: 1,
    isPersonalized: false,
  } satisfies FeedPage);
const at = (query = '') => window.history.replaceState(null, '', `/en/feed${query}`);

beforeEach(() => {
  at();
  return () => window.history.replaceState(null, '', '/en');
});

describe('FeedScreen', () => {
  it('asks a guest to make an account for what they follow, and calls nothing', async () => {
    const calls = stubApi(() => page([]));
    at('?mode=following');
    renderAs(null, <FeedScreen />);
    const action = await screen.findByRole('link', { name: 'Create a free account' });
    expect(action.getAttribute('href')).toContain('/en/register');
    expect(calls.filter(({ route }) => route.includes('/feed'))).toEqual([]);
  });

  it('offers other languages when there is nothing in the chosen ones', async () => {
    const calls = stubApi(({ route }) => (route.includes('/feed') ? page([]) : undefined));
    renderAs(person(), <FeedScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show all languages' }));
    await waitFor(() => expect(calls.some(({ route }) => route.includes('allLanguages=true'))).toBe(true));
  });

  it('shows the reason of a failure with another try', async () => {
    let up = false;
    stubApi(({ route }) =>
      route.includes('/feed')
        ? up
          ? page([item(TITLES[0]!, 1)])
          : apiError('SERVICE_UNAVAILABLE', 503)
        : undefined,
    );
    renderAs(person(), <FeedScreen />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    up = true;
    fireEvent.click(retry);
    expect(await screen.findByTestId('app-player')).toBeVisible();
  });

  it('explains a closed item instead of asking for its video', async () => {
    const calls = stubApi(({ route }) =>
      route.includes('/feed') ? page([item(TITLES[0]!, 11)]) : undefined,
    );
    renderAs(person(), <FeedScreen />);
    expect(await screen.findByTestId('app-locked-sheet')).toBeVisible();
    expect(calls.filter(({ route }) => route.includes('/playback-token'))).toEqual([]);
  });
});
