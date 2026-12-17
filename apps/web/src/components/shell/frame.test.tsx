import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { SessionProvider } from '@/lib/session/provider';
import { ViewerFrame } from './ViewerFrame';

const visit = () =>
  renderApp(
    <SessionProvider hasSession={false} hasGuest={false} allowGuest>
      <ViewerFrame>
        <h1>Catalog</h1>
      </ViewerFrame>
    </SessionProvider>,
  );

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
});
