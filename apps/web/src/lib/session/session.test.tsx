import type { Me } from '@platform/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { person as accountOf, renderAs } from '@/features/account/testing';
import { announceSessionEnd } from './events';
import { PermissionGate, StaffGate } from './gates';
import { SessionProvider, useSession, type SessionProviderProps } from './provider';
import { SessionRecovery } from './SessionRecovery';
import * as server from './server';

vi.mock('next/headers', () => ({
  cookies: async () => new Map([['app_locale', { value: 'en' }]]),
  headers: async () => new Headers({ 'x-app-path': '/admin/audit' }),
}));
vi.mock('./server', async (original) => ({
  ...(await original<typeof server>()),
  readSession: vi.fn(),
  currentPath: async () => '/admin/audit',
}));

const person = (permissions: string[], mfa = { required: true, enabled: true, verifiedThisSession: true }) =>
  ({ id: 'u', permissions, mfa }) as unknown as Me;

function Probe() {
  const { status, ready, can } = useSession();
  return <p data-testid="probe">{`${status} ${ready} ${can('audit.read')}`}</p>;
}
const start = (props: Partial<SessionProviderProps>) =>
  renderApp(
    <SessionProvider hasSession={false} hasGuest={false} allowGuest {...props}>
      <Probe />
    </SessionProvider>,
  );
const probe = (text: string) => waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent(text));

describe('SessionProvider', () => {
  it('opens one guest session in the language of the page', async () => {
    const calls = stubApi(() => json({}));
    start({});
    await probe('guest true false');
    expect(calls.map(({ route }) => route)).toEqual(['POST /api/v1/guest-sessions']);
    expect(calls[0]!.body).toMatchObject({ uiLocale: 'en-US' });
  });
  it('never opens a guest session in the staff areas', async () => {
    const calls = stubApi(() => undefined);
    start({ allowGuest: false });
    await probe('guest true false');
    expect(calls).toHaveLength(0);
  });
  it('is not ready while the API is down: nobody is taken for a guest', async () => {
    stubApi(() => apiError('SERVICE_UNAVAILABLE', 503));
    start({ hasSession: true });
    await probe('error false false');
  });
  it('knows the permissions, and forgets them when the session ends', async () => {
    const calls = stubApi(({ route }) => (route.endsWith('/guest-sessions') ? json({}) : undefined));
    start({ initialMe: person(['audit.read']), hasSession: true });
    await probe('user true true');
    expect(calls).toHaveLength(0);
    act(() => announceSessionEnd(new Error('ended')));
    await probe('guest true false');
    // Without a guest session every next call would be refused, and the video with it.
    expect(calls.map(({ route }) => route)).toEqual(['POST /api/v1/guest-sessions']);
    expect(screen.getByTestId('app-toast')).toBeVisible();
  });
  it('leaves no draft in the tab when the person signs out', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    localStorage.setItem('video-studio.draft.u.p1', '{"values":{"prompt":"A secret plot."}}');
    sessionStorage.setItem('another', 'stays');
    stubApi(({ route }) => (route.endsWith('/logout') ? new Response(null, { status: 204 }) : undefined));
    function Leave() {
      const { signOut } = useSession();
      return <button onClick={() => void signOut()}>Leave</button>;
    }
    renderApp(
      <SessionProvider hasSession hasGuest={false} allowGuest={false} initialMe={person([])}>
        <Leave />
      </SessionProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(Object.keys(sessionStorage)).toEqual(['another']);
    expect(localStorage.getItem('video-studio.draft.u.p1')).toBeNull();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });
});

describe('SessionRecovery', () => {
  it.each([
    ['the API is down', () => apiError('SERVICE_UNAVAILABLE', 503)],
    ['there is no network', () => undefined],
    ['the session is over', () => apiError('REFRESH_TOKEN_INVALID', 401)],
  ])('offers another try when %s', async (_, answer) => {
    stubApi(answer);
    renderApp(<SessionRecovery />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

describe('staff gates', () => {
  const as = (session: server.ServerSession) => vi.mocked(server.readSession).mockResolvedValue(session);
  const staff = () => StaffGate({ children: 'the screen' });
  beforeEach(() => vi.mocked(server.readSession).mockReset());

  it('sends a visitor to the sign-in page and back', async () => {
    as({ status: 'anonymous' });
    await expect(staff()).rejects.toThrow('NEXT_REDIRECT /en/login?next=%2Fadmin%2Faudit');
  });
  it('hides the area from a viewer', async () => {
    as({ status: 'user', me: person([], { required: false, enabled: false, verifiedThisSession: false }) });
    await expect(staff()).rejects.toThrow('NEXT_NOT_FOUND');
  });
  it('wants the second factor of this session', async () => {
    as({
      status: 'user',
      me: person(['audit.read'], { required: true, enabled: true, verifiedThisSession: false }),
    });
    expect(await staff()).not.toBe('the screen');
    as({ status: 'user', me: person(['audit.read']) });
    expect(await staff()).toBe('the screen');
  });
  it('sets up the codes right here for staff without them, then opens the area', async () => {
    const me = accountOf({
      permissions: [],
      mfa: { required: true, enabled: false, verifiedThisSession: false },
    });
    as({ status: 'user', me });
    const calls = stubApi(({ route }) =>
      route.endsWith('/enroll')
        ? json({
            secret: 'JBSWY3DPEHPK3PXP',
            otpauthUri: 'otpauth://totp/DASTOVIA:a?secret=JBSWY3DPEHPK3PXP',
          })
        : json({ recoveryCodes: ['AAAAA-11111'] }),
    );
    renderAs(me, <>{await staff()}</>);
    // Signing out and in again would lead back here without end.
    expect(screen.queryByRole('button', { name: /Sign (in|out)/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Set up sign-in with a code' }));
    const app = await screen.findByRole('link', { name: 'Open the app with codes', hidden: true });
    expect(app).toHaveAttribute('href', expect.stringMatching(/^otpauth:/));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    expect(await screen.findByText('AAAAA-11111')).toBeVisible();
    expect(calls.map(({ route }) => route.split('/').at(-1))).toEqual(['enroll', 'verify']);
  });
  it('names the missing permission instead of the page', async () => {
    const page = () => PermissionGate({ permission: 'audit.read', children: 'the log' });
    as({ status: 'user', me: person(['content.preview']) });
    render(<>{await page()}</>);
    expect(screen.getByText(/Missing permission: audit\.read/)).toBeVisible();
    as({ status: 'user', me: person(['audit.read']) });
    expect(await page()).toBe('the log');
  });
});
