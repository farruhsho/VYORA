import type { SeriesResume, SeriesViewerState } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { card, details, episodeId, FILM, listItem, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { setOnline } from '../../../test/offline';
import { renderAs } from '@/features/account/testing';
import { EpisodesScreen } from './EpisodesScreen';
import { SeriesScreen } from './SeriesScreen';

const SERIES = TITLES[0]!;
const start: SeriesResume = {
  episodeId: episodeId(SERIES, 1),
  number: 1,
  positionMs: 0,
  durationMs: 24_000,
  reason: 'START',
};
const QUOTA = {
  dailyLimit: 12,
  usedToday: 0,
  remainingToday: 12,
  resetsAt: '2026-12-21T00:00:00.000Z',
  remainingThisWeek: null,
};
/** What the server answers while guest unlocks are off (BR-757): 200 NOT_OFFERED with the quota, never an error. */
const notOffered = () =>
  json({ isEligible: false, reason: 'NOT_OFFERED', retryAt: null, rewardCoins: 0, quota: QUOTA });
function server(resume: Partial<SeriesResume> = {}, failure?: () => Response, ads = notOffered): Call[] {
  let isFavorite = false;
  return stubApi(({ route }) => {
    if (route.includes('/ads/rewarded/eligibility')) return ads();
    if (route.includes('/viewer-state')) {
      return json({
        isFavorite,
        isFollowing: false,
        notifyNewEpisodes: false,
        isHidden: false,
        resume: { ...start, ...resume },
      } satisfies SeriesViewerState);
    }
    if (route.includes('/episodes')) {
      if (failure) return failure();
      return json({
        items: Array.from({ length: 12 }, (_, n) => listItem(SERIES, n + 1, 'en-US', undefined)),
        nextCursor: null,
        totalCount: 12,
        freeEpisodeCount: 10,
      });
    }
    if (route.includes('/me/favorites/')) {
      isFavorite = route.startsWith('PUT');
      return json({ isFavorite, favoriteCount: 1 });
    }
    return undefined;
  });
}
const open = (title = SERIES) =>
  renderAs(null, <SeriesScreen series={details(title, 'en-US')} related={[card(TITLES[1]!)]} />);

/** A series of `episodes` episodes, the first 8 free, nothing watched. */
function longSeries(episodes: number) {
  const title = { ...TITLES[3]!, episodes };
  const calls = stubApi(({ route }) => {
    if (route.includes('/viewer-state')) return new Promise<Response>(() => {});
    if (route.includes('/episodes')) {
      return json({
        items: Array.from({ length: episodes }, (_, n) => listItem(title, n + 1, 'en-US', undefined)),
        nextCursor: null,
        totalCount: episodes,
        freeEpisodeCount: title.free,
      });
    }
    return undefined;
  });
  return { title, calls };
}

describe('SeriesScreen', () => {
  it('has every episode as a link before the list of this person is there', () => {
    stubApi(() => new Promise(() => {}));
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'The Last Platform' })).toBeVisible();
    expect(screen.getByTestId('app-series-watch')).toHaveAttribute('href', `/en/series/${SERIES.slug}/ep/1`);
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href')?.endsWith('/ep/12'))).toBe(
      true,
    );
  });

  it('goes on where the person stopped, and hides what is watched behind one button', async () => {
    server({ number: 6, episodeId: episodeId(SERIES, 6), positionMs: 9000, reason: 'CONTINUE' });
    open();
    await waitFor(() =>
      expect(screen.getByTestId('app-series-watch')).toHaveAttribute(
        'href',
        `/en/series/${SERIES.slug}/ep/6`,
      ),
    );
    const grid = await screen.findByTestId('app-episode-grid');
    expect(within(grid).queryByTestId('app-episode-1')).toBeNull();
    fireEvent.click(screen.getByTestId('app-show-watched'));
    expect(within(grid).getByTestId('app-episode-1')).toBeVisible();
  });

  it('names the closed episodes once, with a way to the reason', async () => {
    server();
    open();
    const grid = await screen.findByTestId('app-episode-grid');
    expect(within(grid).getByText(/Episodes 11–12/)).toBeVisible();
    expect(within(grid).getByRole('link', { name: /How to open/i })).toHaveAttribute(
      'href',
      `/en/series/${SERIES.slug}/ep/11`,
    );
    expect(screen.getByTestId('app-series-free')).toHaveTextContent('10');
  });

  it('names the free way by ads under the price, with the limit of the server', async () => {
    const calls = server({}, undefined, () =>
      json({ isEligible: true, reason: null, retryAt: null, rewardCoins: 0, quota: QUOTA }),
    );
    open();
    expect(await screen.findByTestId('app-series-free-by-ad')).toHaveTextContent(
      'Or free: one ad opens one episode, up to 12 a day',
    );
    // The question is about the first closed episode, the one the sheet would open.
    const asked = calls.find(({ route }) => route.includes('/ads/rewarded/eligibility'))!.route;
    expect(asked).toContain('purpose=CONTENT_UNLOCK');
    expect(asked).toContain(`episodeId=${episodeId(SERIES, 11)}`);
  });

  it('promises no free way once today\'s ads are used', async () => {
    const calls = server({}, undefined, () =>
      json({
        isEligible: false,
        reason: 'LIMIT_DAILY',
        retryAt: null,
        rewardCoins: 0,
        quota: { ...QUOTA, usedToday: 12, remainingToday: 0 },
      }),
    );
    open();
    await screen.findByText(/Episodes 11–12/);
    await waitFor(() =>
      expect(calls.some(({ route }) => route.includes('/ads/rewarded/eligibility'))).toBe(true),
    );
    expect(screen.queryByTestId('app-series-free-by-ad')).toBeNull();
  });

  it('says nothing about ads while guest unlocks are off', async () => {
    const calls = server();
    open();
    await screen.findByText(/Episodes 11–12/);
    await waitFor(() =>
      expect(calls.some(({ route }) => route.includes('/ads/rewarded/eligibility'))).toBe(true),
    );
    expect(screen.queryByTestId('app-series-free-by-ad')).toBeNull();
  });

  it('asks a guest to sign in to follow in a sheet, and keeps them on the page', async () => {
    const calls = server();
    open();
    fireEvent.click(screen.getByTestId('app-series-follow'));
    const sheet = await screen.findByRole('dialog', { name: 'Sign in to follow this series' });
    expect(within(sheet).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `/en/login?next=${encodeURIComponent(`/en/series/${SERIES.slug}`)}&reason=follow`,
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(({ route }) => route.includes('/follow'))).toBe(false);
  });

  it('says that the region is refused, and does not offer to watch', async () => {
    server({}, () => apiError('GEO_BLOCKED', 403));
    open();
    expect(await screen.findByTestId('app-series-denied')).toBeVisible();
    expect(screen.queryByTestId('app-series-watch')).toBeNull();
  });

  it('saves at once, and takes it back when the API refuses', async () => {
    let fail = false;
    const calls: string[] = [];
    stubApi(({ route }) => {
      if (route.includes('/viewer-state')) {
        return json({
          isFavorite: false,
          isFollowing: false,
          notifyNewEpisodes: false,
          isHidden: false,
          resume: start,
        });
      }
      if (!route.includes('/me/favorites/')) return apiError('NOT_FOUND', 404);
      calls.push(route);
      return fail ? apiError('SERVICE_UNAVAILABLE', 503) : json({ isFavorite: true, favoriteCount: 1 });
    });
    open();
    const save = screen.getByTestId('app-series-save');
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'true'));
    expect(calls[0]).toMatch(/^PUT /);
    fail = true;
    fireEvent.click(save);
    await waitFor(() => expect(calls).toHaveLength(2));
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'true'));
  });

  it('shows a film without episodes', () => {
    stubApi(() => new Promise(() => {}));
    open(FILM);
    expect(screen.queryByRole('tab', { name: 'Episodes' })).toBeNull();
    expect(screen.getByTestId('app-series-watch')).toHaveAttribute(
      'href',
      expect.stringContaining(FILM.slug),
    );
  });

  it('shows a series of more than 30 episodes as numbers in ranges, without loading a still for each', async () => {
    const { title } = longSeries(40);
    open(title);
    const grid = await screen.findByTestId('app-episode-grid');
    expect(within(grid).getByRole('tab', { name: '1 to 30', selected: true })).toBeVisible();
    expect(within(grid).getByTestId('app-episode-30')).toBeVisible();
    expect(within(grid).queryByTestId('app-episode-31')).toBeNull();
    expect(grid.querySelectorAll('img')).toHaveLength(0);
    fireEvent.click(within(grid).getByRole('tab', { name: '31 to 40' }));
    expect(within(grid).getByTestId('app-episode-40')).toHaveAttribute(
      'href',
      `/en/series/${title.slug}/ep/40`,
    );
  });

  it('jumps to an episode beyond the first range, and only to one that exists', async () => {
    const { title } = longSeries(90);
    renderAs(null, <EpisodesScreen series={details(title, 'en-US')} />);
    const field = screen.getByLabelText('Go to episode');
    const go = screen.getByRole('button', { name: 'Go' });
    fireEvent.change(field, { target: { value: '85' } });
    // The list decides what exists: until it is here the button waits.
    expect(go).toBeDisabled();
    await screen.findByTestId('app-episode-grid');
    fireEvent.click(go);
    const tile = await screen.findByTestId('app-episode-85');
    await waitFor(() => expect(tile).toHaveFocus());
    expect(screen.queryByText('There is no episode with this number.')).toBeNull();
    fireEvent.change(field, { target: { value: '91' } });
    fireEvent.click(go);
    expect(await screen.findByText('There is no episode with this number.')).toBeVisible();
  });

  it('says "saved" only after the server saved it', async () => {
    let answer: (response: Response) => void = () => {};
    stubApi(({ route }) => {
      if (route.includes('/viewer-state')) {
        return json({
          isFavorite: false,
          isFollowing: false,
          notifyNewEpisodes: false,
          isHidden: false,
          resume: start,
        });
      }
      if (route.includes('/me/favorites/')) return new Promise<Response>((done) => (answer = done));
      return apiError('NOT_FOUND', 404);
    });
    open();
    const save = screen.getByTestId('app-series-save');
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText('Saved to your list')).toBeNull();
    answer(json({ isFavorite: true, favoriteCount: 1 }));
    expect(await screen.findByText('Saved to your list')).toBeVisible();
  });

  it('keeps save and follow still without a network, and says why', async () => {
    const calls = server();
    open();
    const save = screen.getByTestId('app-series-save');
    await waitFor(() => expect(save).toHaveAttribute('aria-pressed', 'false'));
    setOnline(false);
    expect(save).toBeDisabled();
    expect(screen.getByTestId('app-series-follow')).toBeDisabled();
    fireEvent.click(save);
    expect(save).toHaveAttribute('aria-pressed', 'false');
    expect(calls.filter(({ route }) => route.includes('/me/favorites/'))).toEqual([]);
    setOnline(true);
    expect(save).toBeEnabled();
  });
});
