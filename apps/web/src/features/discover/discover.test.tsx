import type { CatalogLanding, HomeRail } from '@platform/contracts';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { card, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { SessionProvider } from '@/lib/session/provider';
import { Discover } from './Discover';
import { visibleRails } from './HomeRails';

const rail = (items = TITLES.map((title) => card(title))): HomeRail => ({
  id: 'trending',
  kind: 'TRENDING',
  title: 'Trending now',
  subtitle: null,
  path: '/discover/trending',
  items,
});
const landing: CatalogLanding = {
  hero: { series: card(TITLES[0]!), tagline: null, trailer: null },
  rails: [rail()],
  languages: [],
  freeEpisodeCount: 10,
};
const visit = (published: CatalogLanding | null) =>
  renderApp(
    <SessionProvider hasSession={false} hasGuest={false} allowGuest>
      <Discover published={published} />
    </SessionProvider>,
  );

describe('Discover', () => {
  it('says why when no guest session can be opened, and loads after the next try', async () => {
    let up = false;
    stubApi(({ route }) => {
      if (!up) return apiError('RATE_LIMITED', 429);
      if (route.startsWith('POST') && route.includes('/guest-sessions'))
        return json({ id: crypto.randomUUID(), token: null }, 201);
      if (route.includes('/home')) return json({ heroes: [landing.hero], rails: [rail()] });
      return json({ items: [], nextCursor: null });
    });
    visit(null);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('Trending now')).toBeNull();
    up = true;
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Trending now' })).toBeVisible();
  });

  it('keeps the published titles when the personal part fails', async () => {
    stubApi(() => apiError('SERVICE_UNAVAILABLE', 503));
    visit(landing);
    // Before any answer, as in the HTML of the server.
    expect(screen.getAllByRole('link', { name: /Letters to Osh/ })[0]).toHaveAttribute(
      'href',
      '/en/series/letters-to-osh-stub0002',
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.getAllByText('Letters to Osh').length).toBeGreaterThan(0);
  });

  it('shows coloured categories only for what has titles, and a ranked top', async () => {
    const top: HomeRail = { ...rail(), id: 'top_10', kind: 'TOP_10', title: 'Top this week' };
    const genre = (slug: string, name: string, seriesCount: number) => ({
      id: crypto.randomUUID(),
      slug,
      name,
      seriesCount,
      cover: null,
    });
    stubApi(({ route }) => {
      if (route.includes('/genres'))
        return json({ items: [genre('fantasy', 'Fantasy', 3), genre('anime', 'Anime', 0)] });
      if (route.includes('/home')) return json({ heroes: [landing.hero], rails: [top] });
      return json({ id: crypto.randomUUID(), token: null }, 201);
    });
    visit({ ...landing, rails: [top] });
    const strip = await screen.findByRole('navigation', { name: 'Categories' });
    const fantasy = await screen.findByRole('link', { name: /Fantasy/ });
    expect(fantasy).toHaveAttribute('href', '/en/discover/genre/fantasy');
    expect(fantasy).toHaveAttribute('data-category', 'fantasy');
    expect(screen.getByRole('link', { name: 'Top' })).toHaveAttribute('href', '/en/discover/trending');
    // The whole catalog with its filters is the first tile, always in view.
    const all = screen.getByRole('link', { name: 'All titles' });
    expect(all).toHaveAttribute('href', '/en/discover/explore');
    expect(strip.querySelector('li:first-child [data-category="all"]')).toBe(all);
    // A genre without a title is not a category yet.
    expect(strip.querySelector('[data-category="anime"]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'New' })).toBeNull();
    expect(screen.getAllByText(/^Number 1,/).length).toBeGreaterThan(0);
  });

  it('tells an empty catalog from a broken one', async () => {
    stubApi(({ route }) =>
      route.includes('/home')
        ? json({ heroes: [], rails: [] })
        : json({ id: crypto.randomUUID(), token: null }, 201),
    );
    visit({ ...landing, hero: null, rails: [] });
    expect(await screen.findByRole('heading', { name: /on its way/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('visibleRails', () => {
  const titles = TITLES.map((title) => card(title));
  const of = (
    id: string,
    kind: HomeRail['kind'],
    items: HomeRail['items'],
    path: string | null = null,
  ): HomeRail => ({
    id,
    kind,
    title: id,
    subtitle: null,
    path,
    items,
  });

  it('drops language rails that repeat what is above them, never an editorial one', () => {
    const rails = [
      of('top_10', 'TOP_10', titles, '/discover/trending'),
      of('new_releases', 'NEW_RELEASES', [...titles].reverse(), '/discover/explore?sort=-publishedAt'),
      of('films', 'FILMS', titles.slice(0, 3), '/discover/explore?contentType=FILM'),
      of('audio_language', 'AUDIO_LANGUAGE', titles.slice(1), '/discover/language/ru'),
      of('subtitle_language', 'SUBTITLE_LANGUAGE', titles, '/discover/language/ru'),
    ];
    expect(visibleRails(rails).map(({ id }) => id)).toEqual(['top_10', 'new_releases', 'films']);
  });

  it('keeps a language rail with titles of its own, and drops its subtitles twin', () => {
    const [first, ...rest] = titles;
    const rails = [
      of('top_10', 'TOP_10', [first!], '/discover/trending'),
      of('audio:ky', 'AUDIO_LANGUAGE', rest, '/discover/explore?audio=ky'),
      of('subtitles:ky', 'SUBTITLE_LANGUAGE', titles, '/discover/explore?subtitles=ky'),
      of('empty', 'COLLECTION', []),
    ];
    expect(visibleRails(rails).map(({ id }) => id)).toEqual(['top_10', 'audio:ky']);
    // What the person goes on with counts as seen.
    expect(
      visibleRails(
        rails.slice(1, 2),
        rest.map(({ id }) => id),
      ),
    ).toEqual([]);
  });
});
