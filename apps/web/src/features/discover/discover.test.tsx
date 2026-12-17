import type { CatalogLanding, HomeRail } from '@platform/contracts';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { card, TITLES } from '../../../e2e/stub-catalog.mts';
import { apiError, json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { SessionProvider } from '@/lib/session/provider';
import { Discover } from './Discover';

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
