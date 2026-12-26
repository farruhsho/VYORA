import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { OAuthButtons } from './OAuthButtons';

const config = (providers: object[]) =>
  json({ registrationOpen: true, password: { minLength: 10, maxLength: 128 }, providers, requiredDocuments: [] });

describe('OAuthButtons', () => {
  it('shows only the providers that the owner has set up', async () => {
    stubApi(({ route }) =>
      route.endsWith('/auth/config')
        ? config([
            { provider: 'google', status: 'AVAILABLE', clientId: 'web.apps.googleusercontent.com' },
            { provider: 'apple', status: 'AWAITING_CONFIGURATION', clientId: null },
          ])
        : undefined,
    );
    renderApp(<OAuthButtons next="/en/discover" />);
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
  });

  it('shows no dead button when nothing is set up', async () => {
    const calls = stubApi(({ route }) =>
      route.endsWith('/auth/config')
        ? config([
            { provider: 'google', status: 'AWAITING_CONFIGURATION', clientId: null },
            { provider: 'apple', status: 'AWAITING_CONFIGURATION', clientId: null },
          ])
        : undefined,
    );
    renderApp(<OAuthButtons next="/en/discover" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByTestId('oauth-buttons')).toBeNull();
  });
});
