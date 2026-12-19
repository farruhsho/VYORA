import type { AccessDecision, AccessResult, PlaybackGrant } from '@platform/contracts';
import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { episodeId, episodePage, id, listItem, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderAs } from '@/features/account/testing';
import { WatchScreen } from './WatchScreen';

// jsdom plays nothing: the engine of the player stands still, so a grant can reach the stage.
vi.mock('@/lib/player/engine', async (original) => ({
  ...(await original<typeof import('@/lib/player/engine')>()),
  createEngine: vi.fn(async () => ({
    setActive: vi.fn(),
    setAudio: vi.fn(),
    resume: vi.fn(),
    renew: vi.fn(),
    destroy: vi.fn(),
  })),
}));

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
const grantOf = (episode: string): PlaybackGrant => ({
  playbackSessionId: id(700),
  episodeId: episode,
  seriesId: id(100),
  accessSource: 'COIN_UNLOCK',
  manifestUrl: `https://media.example.com/media/v1/t1/master.m3u8`,
  token: 't1',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  maxHeight: 720,
  qualities: [{ height: 720, requiresPremium: false }],
  audioTracks: [],
  subtitleTracks: [],
  selectedAudioTrackId: null,
  selectedSubtitleTrackId: null,
  missingAudioLanguage: null,
  startPositionMs: 0,
  durationMs: 24_000,
  creditsStartMs: null,
  poster: null,
  thumbnailsUrl: null,
});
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

  it('asks for the grant again once an unlock turns a refusal into ALLOW, and forgets the refusal', async () => {
    let unlocked = false;
    const calls = stubApi(({ route }) => {
      const episode = episodeId(SERIES, 1);
      if (route.includes('/access')) {
        return json({
          episodeId: episode,
          seriesId: id(100),
          number: 1,
          decision: unlocked
            ? { status: 'ALLOW', source: 'COIN_UNLOCK', until: null }
            : { status: 'LOCKED', requiresAccount: false, offers: [] },
          spendableCoins: null,
          isWalletFrozen: false,
        } satisfies AccessResult);
      }
      if (route.includes('/playback-token')) {
        return unlocked ? json(grantOf(episode)) : apiError('ENTITLEMENT_REQUIRED', 403);
      }
      if (route.includes('/episodes?') || route.endsWith('/episodes')) {
        return json({
          items: Array.from({ length: 12 }, (_, n) => listItem(SERIES, n + 1, 'en-US', undefined)),
          nextCursor: null,
          totalCount: 12,
          freeEpisodeCount: 10,
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    const first = (route: string) => route.includes(episodeId(SERIES, 1));
    const accessCalls = () => calls.filter(({ route }) => first(route) && route.includes('/access')).length;
    const grants = () => tokens(calls).filter(({ route }) => first(route));
    open(1);
    // The list allows episode 1, the server refuses its grant: the stage asks the resolver and shows the lock.
    await screen.findByTestId('app-locked-sheet');
    expect(grants()).toHaveLength(1);

    // An unlock elsewhere: the next answer of the resolver is ALLOW, and the stage asks for a grant once more.
    unlocked = true;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(grants()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId('app-locked-sheet')).toBeNull());
    expect(screen.queryByText("This didn't load")).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    // The refusal is forgotten: the list allows the episode, so the resolver is not asked again.
    const asked = accessCalls();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(accessCalls()).toBe(asked);
    expect(grants()).toHaveLength(2);
    act(() => focusManager.setFocused(undefined));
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
});
