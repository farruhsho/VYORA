import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { LoginForm } from './LoginForm';

const EXPIRES = '2026-12-17T10:00:00.000Z';
const assign = vi.fn();
const session = (id: string, deviceName: string) => ({
  id,
  deviceName,
  platform: 'WEB',
  isCurrent: false,
  createdAt: EXPIRES,
  lastSeenAt: new Date().toISOString(),
});
const signedIn = () => json({ status: 'AUTHENTICATED', session: {} });

/**
 * One answer per route, the next one after each call. The list holds the POSTs only: the provider buttons read the
 * sign-in configuration, which has no answer here, so they stay hidden.
 */
function answers(table: Record<string, (() => Response)[]>): Call[] {
  const all = stubApi(({ route }) => table[route.replace('POST /api/v1/auth/', '')]?.shift()?.());
  const posts = () => all.filter(({ route }) => route.startsWith('POST '));
  return new Proxy([] as Call[], { get: (_target, key) => Reflect.get(posts(), key) });
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
function signIn() {
  renderApp(<LoginForm next="/ru/wallet" />);
  type('Email', ' viewer@example.com ');
  type('Password', 'a test password');
  press('Sign in');
}

beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal('location', { ...window.location, pathname: '/en/login', search: '', assign });
  return () => vi.unstubAllGlobals();
});

describe('LoginForm', () => {
  it('checks the fields first, names them in the error and moves the focus there', async () => {
    const calls = answers({});
    renderApp(<LoginForm next="/" />);
    press('Sign in');
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAccessibleDescription('Email: enter an address like name@example.com.');
    expect(screen.getByLabelText('Password')).toBeInvalid();
    await waitFor(() => expect(email).toHaveFocus());
    expect(calls).toHaveLength(0);
  });
  it('signs in and loads the wanted page anew', async () => {
    const calls = answers({ login: [signedIn] });
    signIn();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/ru/wallet'));
    expect(calls[0]!.body).toEqual({ email: 'viewer@example.com', password: 'a test password' });
  });
  it('shows our words for a wrong password and keeps the address', async () => {
    answers({ login: [() => apiError('INVALID_CREDENTIALS', 401)] });
    signIn();
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('developer text');
    expect(alert).not.toBeEmptyDOMElement();
    expect(screen.getByLabelText('Email')).toHaveValue('viewer@example.com');
  });
  it('sends the code by itself after the sixth digit, and starts again when the ticket ended', async () => {
    const calls = answers({
      login: [() => json({ status: 'MFA_REQUIRED', ticket: 't-1', expiresAt: EXPIRES })],
      'mfa/challenge': [
        () => apiError('MFA_CODE_INVALID', 401),
        () => apiError('SIGN_IN_TICKET_INVALID', 401),
      ],
    });
    signIn();
    expect(await screen.findByLabelText('Code')).toHaveAttribute('autocomplete', 'one-time-code');
    type('Code', '123456');
    await screen.findByRole('alert');
    expect(calls[1]!.body).toEqual({ ticket: 't-1', factor: { type: 'TOTP', code: '123456' } });
    expect(screen.getByLabelText('Code')).toHaveValue('');
    press('Use a recovery code');
    type('Recovery code', 'abcd-efgh');
    press('Verify');
    expect(await screen.findByLabelText('Password')).toBeVisible();
    expect(calls[2]!.body).toEqual({ ticket: 't-1', factor: { type: 'RECOVERY_CODE', code: 'abcd-efgh' } });
  });
  it('lets a person with too many devices choose one to sign out', async () => {
    const calls = answers({
      login: [
        () =>
          json({
            status: 'DEVICE_LIMIT',
            ticket: 't-2',
            expiresAt: EXPIRES,
            sessions: [session('s-1', 'Pixel 9'), session('s-2', 'Chrome')],
            suggestedSessionId: 's-1',
          }),
      ],
      'device-limit': [signedIn],
    });
    signIn();
    expect(await screen.findByRole('radio', { name: 'Pixel 9 (Web)' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Chrome (Web)' }));
    press('Sign out that device and continue');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/ru/wallet'));
    expect(calls[1]!.body).toEqual({ ticket: 't-2', sessionId: 's-2' });
  });
});
