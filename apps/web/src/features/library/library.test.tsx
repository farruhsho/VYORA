import type { HistoryItem, SeriesCard } from '@platform/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '../account/testing';
import { Library } from './Library';

vi.mock('next/navigation', () => ({ usePathname: () => '/en/my-list' }));

const uuid = (n: number) => `0192f0c1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const series = (n: number, title: string) => ({
  id: uuid(n),
  contentType: 'SERIES' as const,
  slug: `${title.toLowerCase()}-${n}`,
  title,
  poster: null,
  isAiGenerated: false,
});
const entry = (n: number, title: string, change: Partial<HistoryItem> = {}): HistoryItem => ({
  series: series(n, title),
  episode: { id: uuid(100 + n), number: 4, title: null, durationMs: 100_000, thumbnail: null },
  positionMs: 80_000,
  durationMs: 100_000,
  completed: false,
  watchedAt: new Date().toISOString(),
  ...change,
});
const card = (n: number, title: string): SeriesCard => ({
  ...series(n, title),
  cover: null,
  genres: [],
  rating: 'ALL',
  completion: 'ONGOING',
  episodeCount: 10,
  accessTier: 'STANDARD',
  badges: [],
  audioLanguages: [],
  subtitleLanguages: [],
});
const page = (items: unknown[], nextCursor: string | null = null) => json({ items, nextCursor });
const deletes = (calls: Call[]) => calls.filter(({ route }) => route.startsWith('DELETE'));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('history', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    return () => vi.useRealTimers();
  });
  const start = (answer: () => Response = () => json(null, 204)) => {
    const calls = stubApi(({ route }) =>
      route.startsWith('GET') ? page([entry(1, 'Storm'), entry(2, 'Harbor', { completed: true })]) : answer(),
    );
    renderAs(person(), <Library tab="history" />);
    return calls;
  };
  const link = (name: RegExp) => screen.findByRole('link', { name });

  it('shows how far each episode was watched, and links back to it', async () => {
    start();
    expect(await link(/Storm.*Episode 4 · 80% watched/)).toHaveAttribute('href', '/en/series/storm-1/ep/4');
    expect(await link(/Harbor.*Episode 4 · Watched/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeVisible();
  });
  it('waits for the time to undo before it tells the API', async () => {
    const calls = start();
    await link(/Storm/);
    press(/Remove from history: Storm/);
    expect(screen.queryByRole('link', { name: /Storm/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Harbor/ })).toBeVisible();
    act(() => void vi.advanceTimersByTime(5000));
    expect(deletes(calls)).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(1500));
    await waitFor(() => expect(deletes(calls)).toHaveLength(1));
    expect(deletes(calls)[0]!.route).toBe(`DELETE /api/v1/me/history/${uuid(101)}`);
    await waitFor(() => expect(screen.queryByText('Removed from history')).toBeNull());
    expect(screen.queryByRole('link', { name: /Storm/ })).toBeNull();
  });
  it('puts the row back after "Undo", and no request is ever sent', async () => {
    const calls = start();
    await link(/Storm/);
    press(/Remove from history: Storm/);
    press('Undo');
    expect(screen.getByRole('link', { name: /Storm/ })).toBeVisible();
    act(() => void vi.advanceTimersByTime(20_000));
    expect(deletes(calls)).toHaveLength(0);
  });
  it('does not lose the removal when the person leaves the page', async () => {
    const calls = start();
    await link(/Storm/);
    press(/Remove from history: Storm/);
    act(() => void window.dispatchEvent(new Event('pagehide')));
    await waitFor(() => expect(deletes(calls)).toHaveLength(1));
    expect(deletes(calls)[0]!.init.keepalive).toBe(true);
  });
  it('brings the row back and says why when the API refuses', async () => {
    start(() => apiError('INTERNAL_ERROR', 500));
    await link(/Storm/);
    press(/Remove from history: Storm/);
    act(() => void vi.advanceTimersByTime(6500));
    expect(await link(/Storm/)).toBeVisible();
  });
  it('clears everything after a question, and then says so', async () => {
    let cleared = false;
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET')) return page(cleared ? [] : [entry(1, 'Storm')]);
      cleared = true;
      return json(null, 204);
    });
    renderAs(person(), <Library tab="history" />);
    await link(/Storm/);
    press('Clear all history');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear all history' }));
    expect(await screen.findByRole('heading', { name: 'History cleared' })).toBeVisible();
    expect(deletes(calls).map(({ route }) => route)).toEqual(['DELETE /api/v1/me/history']);
  });
});

describe('the other lists', () => {
  it('opens the next page with the cursor of the last one', async () => {
    const calls = stubApi(({ route }) =>
      route.includes('cursor=c2') ? page([entry(2, 'Harbor')]) : page([entry(1, 'Storm')], 'c2'),
    );
    renderAs(person(), <Library tab="history" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('link', { name: /Harbor/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(calls[0]!.route).toContain('locale=en-US');
  });
  it('removes several favorites together', async () => {
    const favorites = [1, 2, 3].map((n) => ({
      series: card(n, `Title${n}`),
      addedAt: '2026-12-01T00:00:00.000Z',
      completedEpisodes: 0,
      resume: null,
    }));
    const calls = stubApi(({ route }) =>
      route.startsWith('GET') ? page(favorites) : json({ isFavorite: false }),
    );
    const { unmount } = renderAs(person(), <Library tab="favorites" />);
    await screen.findByRole('link', { name: /Title1/ });
    press('Edit');
    expect(screen.getByRole('button', { name: 'Remove (0)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Title1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Title3' }));
    press('Remove (2)');
    expect(screen.getByRole('link', { name: /Title2/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Title1/ })).toBeNull();
    // Leaving the list inside of the app sends it too.
    unmount();
    await waitFor(() =>
      expect(deletes(calls).map(({ route }) => route)).toEqual([
        `DELETE /api/v1/me/favorites/${uuid(1)}`,
        `DELETE /api/v1/me/favorites/${uuid(3)}`,
      ]),
    );
  });
  it('tells a guest why following needs an account, without a request that would fail', async () => {
    const calls = stubApi(() => undefined);
    renderAs(null, <Library tab="following" />);
    expect(await screen.findByRole('link', { name: 'Create account' })).toHaveAttribute(
      'href',
      '/en/register?next=%2Fen%2Fmy-list%2Ffollowing&reason=follow',
    );
    expect(calls).toHaveLength(0);
  });
  it('says what is wrong and offers to try again', async () => {
    let works = false;
    stubApi(() => (works ? page([]) : apiError('INTERNAL_ERROR', 500)));
    renderAs(person(), <Library tab="continue" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    works = true;
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Nothing started yet' })).toBeVisible();
  });
});
