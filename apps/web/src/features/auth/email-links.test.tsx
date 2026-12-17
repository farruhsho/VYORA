import { fireEvent, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '../account/testing';
import { ResetPassword } from './ResetPassword';
import { VerifyEmail } from './VerifyEmail';

const posts = (calls: Call[]) =>
  calls
    .filter(({ route }) => route.startsWith('POST'))
    .map(({ route, body }) => [route.replace('POST /api/v1', ''), body]);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => window.history.replaceState(null, '', '/en/verify-email?token=secret'));

describe('VerifyEmail', () => {
  it('uses the link once, even when React runs the effect twice, and hides the token', async () => {
    const calls = stubApi(({ route }) => (route.startsWith('POST') ? json(null, 204) : json(person())));
    renderAs(
      person(),
      <StrictMode>
        <VerifyEmail token="first-token" purpose="verify" />
      </StrictMode>,
    );
    expect(await screen.findByRole('heading', { name: 'Address confirmed' })).toHaveFocus();
    expect(posts(calls)).toEqual([['/auth/verify-email', { token: 'first-token' }]]);
    expect(window.location.search).toBe('');
  });
  it('confirms a new address through the other route', async () => {
    const calls = stubApi(() => json(null, 204));
    renderAs(null, <VerifyEmail token="change-token" purpose="email-change" />);
    await screen.findByText('From now on you sign in with this address.');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/en/login');
    expect(posts(calls)).toEqual([['/me/email/confirm', { token: 'change-token' }]]);
  });
  it('offers a new link when the old one ended', async () => {
    const calls = stubApi(({ route }) =>
      route.endsWith('/verify-email') ? apiError('LINK_INVALID', 410) : json(null, 204),
    );
    renderAs(person({ emailVerified: false }), <VerifyEmail token="old-token" purpose="verify" />);
    await screen.findByRole('heading', { name: "This link doesn't work any more" });
    press('Send a new link');
    expect(await screen.findByText(/Sent to aida@example.com/)).toBeVisible();
    expect(calls).toHaveLength(2);
  });
  it('can be tried again when the connection broke: the link is not used up by that', async () => {
    let online = false;
    stubApi(() => (online ? json(null, 204) : undefined));
    renderAs(null, <VerifyEmail token="slow-token" purpose="verify" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    online = true;
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Address confirmed' })).toBeVisible();
  });
});

describe('ResetPassword', () => {
  const fill = (password: string, repeat: string) => {
    type('New password', password);
    type('Repeat the new password', repeat);
    press('Save the new password');
  };
  it('compares the two passwords before it uses the link', async () => {
    const calls = stubApi(() => apiError('LINK_INVALID', 410));
    renderAs(null, <ResetPassword token="reset-token" next="/en/discover" />);
    fill('three words here', 'three words');
    expect(screen.getByLabelText('Repeat the new password')).toBeInvalid();
    expect(calls).toHaveLength(0);
    fill('three words here', 'three words here');
    expect(await screen.findByRole('link', { name: 'Get a new link' })).toHaveAttribute(
      'href',
      '/en/forgot-password',
    );
    expect(posts(calls)[0]![1]).toEqual({ token: 'reset-token', newPassword: 'three words here' });
  });
  it('asks for the second factor here too, and then says that it is done', async () => {
    stubApi(({ route }) =>
      route.endsWith('/auth/password/reset')
        ? json({ status: 'MFA_REQUIRED', ticket: 't', expiresAt: '2026-12-17T10:00:00.000Z' })
        : route.endsWith('/mfa/challenge')
          ? json({ status: 'AUTHENTICATED', session: {} })
          : json({ offer: null }),
    );
    renderAs(null, <ResetPassword token="reset-token" next="/en/discover" />);
    fill('three words here', 'three words here');
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } });
    expect(await screen.findByRole('heading', { name: 'Password changed' })).toBeVisible();
  });
});
