import type { AccessDecision, AccessResult } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { episodeId, episodePage, id, listItem, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderAs } from '@/features/account/testing';
import { WatchScreen } from './WatchScreen';

const SERIES = TITLES[0]!;
const open = (number: number) => {
  window.history.replaceState(null, '', `/en/series/${SERIES.slug}/ep/${number}`);
  return renderAs(null, <WatchScreen page={episodePage(SERIES, number, 'en-US')} />);
};

function server(decision: AccessDecision, list: 'answers' | 'fails' = 'answers'): Call[] {
  return stubApi(({ route }) => {
    if (route.includes('/access')) {
      return json({
        episodeId: episodeId(SERIES, 11),
        seriesId: id(100),
        number: 11,
        decision,
        spendableCoins: null,
        isWalletFrozen: false,
      } satisfies AccessResult);
    }
    if (route.includes('/episodes?') || route.endsWith('/episodes')) {
      if (list === 'fails') return apiError('SERVICE_UNAVAILABLE', 503);
      return json({
        items: Array.from({ length: 12 }, (_, n) => listItem(SERIES, n + 1, 'en-US', undefined)),
        nextCursor: null,
        totalCount: 12,
        freeEpisodeCount: 10,
      });
    }
    return apiError('NOT_FOUND', 404);
  });
}
const tokens = (calls: Call[]) => calls.filter(({ route }) => route.includes('/playback-token'));

beforeEach(() => () => window.history.replaceState(null, '', '/en'));

describe('WatchScreen', () => {
  it('asks why a closed episode is closed and never asks for a token', async () => {
    const calls = server({ status: 'LOCKED', requiresAccount: false, offers: [] });
    open(11);
    const sheet = await screen.findByTestId('app-locked-sheet');
    expect(sheet).toHaveTextContent("This episode can't be opened yet. Episodes 1–10: free to watch.");
    expect(screen.queryAllByTestId(/^app-unlock-/)).toEqual([]);
    expect(tokens(calls)).toEqual([]);
  });

  it('knows the reason from the resolver when the list of episodes does not load', async () => {
    const calls = server({ status: 'DENY', reason: 'GEO_BLOCKED' }, 'fails');
    open(11);
    const sheet = await screen.findByTestId('app-locked-sheet');
    await waitFor(() => expect(sheet).toHaveTextContent('Not available in your current region.'));
    expect(within(sheet).getByRole('button', { name: 'Close' })).toBeVisible();
    expect(tokens(calls)).toEqual([]);
  });

  it('asks for the token of a free episode at once', async () => {
    const calls = server({ status: 'ALLOW', source: 'FREE', until: null });
    open(1);
    await waitFor(() => expect(tokens(calls).length).toBeGreaterThan(0));
    expect(tokens(calls)[0]!.route).toContain(episodeId(SERIES, 1));
    expect(screen.queryByTestId('app-locked-sheet')).toBeNull();
  });

  it('names the tab after the episode on screen, also back at the first one', async () => {
    server({ status: 'ALLOW', source: 'FREE', until: null });
    open(1);
    const panel = await screen.findByRole('complementary', { name: 'Episodes' });
    await waitFor(() => expect(document.title).toBe('The Last Platform, episode 1 · DASTOVIA'));
    fireEvent.click(within(panel).getByTestId('app-episode-2'));
    await waitFor(() => expect(document.title).toBe('The Last Platform, episode 2 · DASTOVIA'));
    expect(window.location.pathname).toMatch(/\/ep\/2$/);
    fireEvent.click(within(panel).getByTestId('app-episode-1'));
    await waitFor(() => expect(document.title).toBe('The Last Platform, episode 1 · DASTOVIA'));
    expect(window.location.pathname).toMatch(/\/ep\/1$/);
  });

  it('does not claim a like it does not know, and shows the answer of the server', async () => {
    const likes: string[] = [];
    stubApi(({ route }) => {
      if (route.includes('/like')) {
        likes.push(route);
        return json({ isLiked: true, likeCount: 421 });
      }
      return apiError('NOT_FOUND', 404);
    });
    open(1);
    const like = screen.getAllByTestId('app-like')[0]!;
    expect(like).not.toHaveAttribute('aria-pressed');
    fireEvent.click(like);
    await waitFor(() => expect(like).toHaveAttribute('aria-pressed', 'true'));
    expect(likes).toHaveLength(1);
    expect(likes[0]).toMatch(new RegExp(`^PUT .*/episodes/${episodeId(SERIES, 1)}/like$`));
  });

  describe('like state and count from the list of episodes (K-015)', () => {
    function likes(isLiked: boolean): Call[] {
      return stubApi(({ route }) => {
        if (route.includes('/like')) {
          // The answer of a toggle: the server's own state after it.
          const on = route.startsWith('PUT');
          return json({ isLiked: on, likeCount: on ? 421 : 420 });
        }
        if (route.includes('/episodes?') || route.endsWith('/episodes')) {
          return json({
            items: Array.from({ length: 12 }, (_, n) => listItem(SERIES, n + 1, 'en-US', undefined, isLiked)),
            nextCursor: null,
            totalCount: 12,
            freeEpisodeCount: 10,
          });
        }
        return apiError('NOT_FOUND', 404);
      });
    }

    it('starts on with the listed count and counts the person out after an unlike', async () => {
      const calls = likes(true);
      open(1);
      // The rail is drawn again once the list is in: look the button up each time.
      const like = () => screen.getAllByTestId('app-like')[0]!;
      await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'true'));
      expect(like()).toHaveAccessibleName('Like, 421 likes');
      fireEvent.click(like());
      await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'false'));
      expect(like()).toHaveAccessibleName('Like, 420 likes');
      expect(
        calls.filter(({ route }) => route.includes('/like')).map(({ route }) => route.split(' ')[0]),
      ).toEqual(['DELETE']);
    });

    it('starts off with the listed count and counts the person in after a like', async () => {
      likes(false);
      open(1);
      // The rail is drawn again once the list is in: look the button up each time.
      const like = () => screen.getAllByTestId('app-like')[0]!;
      await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'false'));
      expect(like()).toHaveAccessibleName('Like, 420 likes');
      fireEvent.click(like());
      await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'true'));
      expect(like()).toHaveAccessibleName('Like, 421 likes');
    });
  });
});
