import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { setOnline } from '../../../test/offline';
import { renderApp } from '../../../test/render';
import { SessionProvider } from '@/lib/session/provider';
import { person, renderAs } from '@/features/account/testing';
import { StaffFrame } from './StaffFrame';
import { ViewerFrame } from './ViewerFrame';

const visit = (offline = false) =>
  renderApp(
    <SessionProvider hasSession={false} hasGuest={false} allowGuest>
      <ViewerFrame offline={offline}>
        <h1>Catalog</h1>
      </ViewerFrame>
    </SessionProvider>,
  );

describe('StaffFrame', () => {
  const menu = (roles: string[], permissions: NonNullable<Parameters<typeof person>[0]>['permissions']) => {
    stubApi(() => undefined);
    renderAs(
      person({ roles: roles as never, permissions }),
      <StaffFrame app="admin" environment="DEV">
        <h1>Page</h1>
      </StaffFrame>,
      'ru',
    );
    return screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  };

  it('gives the owner the video studio near the top of the admin menu', () => {
    const links = menu(['owner'], ['studio.generate', 'platform.settings.edit', 'ai.budget.edit']);
    expect(links).toContain('/studio/generate');
    expect(links.indexOf('/studio/generate')).toBeLessThan(links.indexOf('/admin/ai/settings'));
    expect(screen.getByRole('link', { name: 'Видеостудия' })).toBeVisible();
  });

  it('does not offer it to somebody who may not generate', () => {
    expect(menu(['finance'], ['ai.budget.edit'])).not.toContain('/studio/generate');
  });
});

describe('ViewerFrame', () => {
  it('says that the service is not open in this country, without a useless second try', async () => {
    stubApi(() => apiError('REGION_NOT_SERVED', 403));
    visit();
    expect(await screen.findByRole('heading', { name: /isn't in your country yet/ })).toBeVisible();
    expect(screen.queryByText('Catalog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // An account from another country still opens.
    expect(
      screen
        .getAllByRole('link', { name: 'Sign in' })
        .some((link) => link.getAttribute('href') === '/en/login'),
    ).toBe(true);
  });

  it('keeps the page through every other failure', async () => {
    stubApi(() => apiError('SERVICE_UNAVAILABLE', 503));
    visit();
    expect(screen.getByRole('heading', { name: 'Catalog' })).toBeVisible();
  });

  it('asks about statistics where the law wants an answer first', async () => {
    stubApi(({ route }) =>
      route.includes('/guest-sessions')
        ? json({ id: crypto.randomUUID(), token: null }, 201)
        : json({ cmpRequired: true, personalizedAds: 'NO_CONSENT', consents: [] }),
    );
    visit();
    expect(await screen.findByTestId('app-consent')).toBeVisible();
  });

  it('says that the network is gone, keeps the page, and takes the note back with the network', () => {
    stubApi(() => new Promise<Response>(() => {}));
    window.history.replaceState(null, '', '/en/series/the-last-platform-stub0001');
    visit(true);
    const region = screen.getByTestId('app-offline');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    setOnline(false);
    expect(region).toHaveTextContent("You're offline");
    expect(region).toHaveTextContent('Saving, following and opening episodes work again');
    expect(screen.getByRole('heading', { name: 'Catalog' })).toBeVisible();
    setOnline(true);
    expect(region).toBeEmptyDOMElement();
    window.history.replaceState(null, '', '/en');
  });

  it('leaves the note to the player, where a banner above would push the picture away', () => {
    stubApi(() => new Promise<Response>(() => {}));
    window.history.replaceState(null, '', '/en/series/the-last-platform-stub0001/ep/1');
    setOnline(false);
    visit(true);
    expect(screen.queryByTestId('app-offline')).toBeNull();
    window.history.replaceState(null, '', '/en');
  });
});
