import type { DataExport, Preferences } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '../account/testing';
import { AccountSettings } from './AccountSettings';
import { DataExport as ExportSection } from './DataExport';
import { DeleteAccount } from './DeleteAccount';
import { LanguageSettings } from './LanguageSettings';
import { PlaybackSettings } from './PlaybackSettings';
import { SettingsIndex } from './SettingsIndex';

vi.mock('next/navigation', () => ({ usePathname: () => '/en/settings' }));

const PREFERENCES: Preferences = {
  uiLocale: 'en-US',
  contentLanguages: ['ru', 'en-US'],
  subtitlesEnabled: true,
  subtitleLanguage: null,
  autoplayEnabled: true,
  dataSaverEnabled: false,
  autoUnlockEnabled: false,
  personalizedFeed: true,
  reduceMotion: false,
  timeZone: 'Asia/Bishkek',
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const bodies = (calls: Call[], path: string) =>
  calls.filter(({ route }) => !route.startsWith('GET') && route.endsWith(path)).map(({ body }) => body);

describe('playback and language', () => {
  it('shows a change at once and takes it back when the API refuses', async () => {
    let refuse = () => {};
    let answer: () => Response | Promise<Response> = () =>
      new Promise((done) => (refuse = () => done(apiError('INTERNAL_ERROR', 500))));
    const calls = stubApi(({ route }) => (route.startsWith('GET') ? json(PREFERENCES) : answer()));
    renderAs(null, <PlaybackSettings />);
    const saver = await screen.findByRole('switch', { name: 'Data saver' });
    fireEvent.click(saver);
    await waitFor(() => expect(saver).toBeChecked());
    await waitFor(() => expect(calls).toHaveLength(2));
    refuse();
    await waitFor(() => expect(saver).not.toBeChecked());
    answer = () => json({ ...PREFERENCES, dataSaverEnabled: true });
    fireEvent.click(saver);
    await waitFor(() => expect(saver).toBeChecked());
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls.at(-1)!.body).toEqual({ dataSaverEnabled: true });
    expect(saver).toBeChecked();
  });
  it('does not offer to spend coins automatically while there is no wallet', async () => {
    stubApi(() => json(PREFERENCES));
    renderAs(person(), <PlaybackSettings />);
    await screen.findByRole('switch', { name: 'Data saver' });
    expect(screen.queryByText(/coin/i)).toBeNull();
  });
  it('orders the languages with buttons and says aloud what moved', async () => {
    const calls = stubApi(({ route, body }) =>
      json(route.startsWith('GET') ? PREFERENCES : { ...PREFERENCES, ...(body as object) }),
    );
    renderAs(null, <LanguageSettings />);
    expect(await screen.findByRole('button', { name: 'Move Русский up' })).toBeDisabled();
    press('Move Русский down');
    await waitFor(() =>
      expect(bodies(calls, '/me/preferences')).toEqual([{ contentLanguages: ['en-US', 'ru'] }]),
    );
    expect(screen.getByText('Русский is now number 2')).toBeInTheDocument();
    press('Remove Русский');
    await waitFor(() => expect(bodies(calls, '/me/preferences')).toHaveLength(2));
    expect(bodies(calls, '/me/preferences')[1]).toEqual({ contentLanguages: ['en-US'] });
  });
});

describe('SettingsIndex', () => {
  it('shows a guest only what works without an account', async () => {
    stubApi(() => undefined);
    const { unmount } = renderAs(person(), <SettingsIndex />);
    expect(screen.getAllByRole('link')).toHaveLength(5);
    unmount();
    renderAs(null, <SettingsIndex />);
    await screen.findByRole('link', { name: /^Playback/ });
    expect(screen.queryByRole('link', { name: /^Account/ })).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });
});

describe('AccountSettings', () => {
  const start = (answer: (call: Call) => Response | undefined) => {
    const calls = stubApi(
      (call) =>
        answer(call) ??
        (call.route.includes('/me/consents')
          ? json({ cmpRequired: false, personalizedAds: 'ALLOWED', consents: [] })
          : json(null, 204)),
    );
    renderAs(person(), <AccountSettings />);
    return calls;
  };

  it('changes the address only after the link in the new mailbox, and says so', async () => {
    const calls = start(() => undefined);
    press('Change email');
    type('New email', 'AIDA@example.com');
    press('Send the link');
    expect(screen.getByLabelText('New email')).toHaveAccessibleDescription(/the address you use now/);
    type('New email', 'new@example.com');
    press('Send the link');
    expect(await screen.findByText(/Open the link that we sent to new@example.com/)).toBeVisible();
    expect(screen.getByText('aida@example.com')).toBeVisible();
    expect(bodies(calls, '/me/email')).toEqual([{ newEmail: 'new@example.com' }]);
  });
  it('confirms the identity before a new password and keeps what was typed', async () => {
    let confirmed = false;
    const calls = start(({ route }) => {
      if (route.endsWith('/auth/reauth')) {
        confirmed = true;
        return json({ validUntil: '2026-12-17T10:00:00.000Z' });
      }
      return route.endsWith('/me/password') && !confirmed ? apiError('REAUTH_REQUIRED', 403) : undefined;
    });
    press('Change password');
    type('New password', 'three words here');
    type('Repeat the new password', 'three words here');
    press('Save the new password');
    const dialog = await screen.findByRole('dialog', { name: "Confirm it's you" });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'the old one' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Password changed. Your other devices are signed out.')).toBeVisible();
    expect(bodies(calls, '/me/password')).toEqual([
      { newPassword: 'three words here' },
      { newPassword: 'three words here' },
    ]);
  });
  it('never takes silence for a yes to advertising mail', async () => {
    start(() => undefined);
    expect(await screen.findByRole('switch', { name: 'News about new series' })).not.toBeChecked();
  });
  it('leaves no draft of the studio in this tab after signing out everywhere', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    localStorage.setItem('video-studio.draft.u.p1', '{"values":{"prompt":"A secret plot."}}');
    const calls = start(() => undefined);
    press('Sign out everywhere');
    const dialog = await screen.findByRole('dialog', { name: 'Sign out on all devices?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(bodies(calls, '/auth/logout-all')).toEqual([{ keepCurrent: false }]);
    expect(localStorage.getItem('video-studio.draft.u.p1')).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('DeleteAccount', () => {
  it('asks for a tick first, then shows until when it can be undone', async () => {
    const calls = stubApi(() => json({ deletionScheduledFor: '2027-01-16T08:00:00.000Z' }));
    renderAs(person(), <DeleteAccount />);
    press('Delete my account');
    expect(screen.getByRole('checkbox')).toBeInvalid();
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('checkbox'));
    press('Delete my account');
    expect(await screen.findByRole('heading', { name: 'This account will be deleted' })).toHaveFocus();
    expect(screen.getByText(/Jan 16, 2027/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Keep my account' })).toBeVisible();
    expect(bodies(calls, '/me/deletion')).toEqual([{ acknowledgeConsequences: true }]);
  });
});

describe('DataExport', () => {
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const item = (change: Partial<DataExport> = {}): DataExport => ({
    id: '0192f0c1-0000-7000-8000-0000000000e1',
    status: 'COMPLETED',
    requestedAt: iso(-1),
    completedAt: iso(-1),
    downloadExpiresAt: iso(6),
    ...change,
  });
  const assign = vi.fn();
  beforeEach(() => {
    assign.mockReset();
    vi.stubGlobal('location', { ...window.location, pathname: '/en/settings/privacy', assign });
    return () => vi.unstubAllGlobals();
  });

  it('downloads a finished file and names the day of the next request', async () => {
    stubApi(({ route }) =>
      route.endsWith('/download')
        ? json({ url: 'https://files.example/x.zip', expiresAt: iso(1) })
        : json({ items: [item()] }),
    );
    renderAs(person(), <ExportSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.example/x.zip'));
    expect(screen.queryByRole('button', { name: 'Prepare the file' })).toBeNull();
    expect(screen.getByText(/You can ask for the next copy on/)).toBeVisible();
  });
  it('can ask again when the last file is older than a week', async () => {
    const calls = stubApi(({ route }) =>
      route.startsWith('GET')
        ? json({ items: [item({ requestedAt: iso(-9), downloadExpiresAt: iso(-2) })] })
        : json(item({ status: 'PENDING', completedAt: null, downloadExpiresAt: null })),
    );
    renderAs(person(), <ExportSection />);
    expect(await screen.findByText('Expired')).toBeVisible();
    press('Prepare the file');
    await waitFor(() => expect(bodies(calls, '/me/exports')).toHaveLength(1));
  });
});
