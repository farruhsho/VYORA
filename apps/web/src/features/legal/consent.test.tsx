import type { ConsentState } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '../account/testing';
import { REFUSAL_KEY } from '../auth/refusal';
import { PrivacySettings } from '../settings/PrivacySettings';
import { AcceptDocuments } from './AcceptDocuments';
import { ConsentPrompt } from './ConsentPrompt';
import { allows } from './useConsents';

const address = vi.hoisted(() => ({ path: '/en/discover' }));
vi.mock('next/navigation', () => ({ usePathname: () => address.path }));

type Purpose = ConsentState['consents'][number]['purpose'];
type Answers = Partial<Record<Purpose, boolean>>;
const state = (cmpRequired: boolean, answers: Answers = {}): ConsentState => ({
  cmpRequired,
  personalizedAds: answers.PERSONALIZED_ADS ? 'ALLOWED' : 'NO_CONSENT',
  consents: (Object.entries(answers) as [Purpose, boolean][]).map(([purpose, granted]) => ({
    purpose,
    granted,
    updatedAt: '2026-12-17T08:00:00.000Z',
  })),
});
/** Remembers the answers like the API does. */
function server(cmpRequired: boolean, answers: Answers = {}): Call[] {
  const known = { ...answers };
  return stubApi(({ route, body }) => {
    if (!route.includes('/me/consents')) return json({ items: [] });
    const sent = body as { consents: { purpose: Purpose; granted: boolean }[] } | undefined;
    for (const { purpose, granted } of sent?.consents ?? []) known[purpose] = granted;
    return json(state(cmpRequired, known));
  });
}
const writes = (calls: Call[]) =>
  calls.filter(({ route }) => !route.startsWith('GET')).map(({ body }) => body);

beforeEach(() => {
  address.path = '/en/discover';
  return () => Reflect.deleteProperty(navigator, 'globalPrivacyControl');
});

describe('allows', () => {
  it('takes silence for a no where the law asks first, and for a yes elsewhere', () => {
    expect(allows(undefined, 'ANALYTICS')).toBe(false);
    expect(allows(state(true), 'ANALYTICS')).toBe(false);
    expect(allows(state(false), 'ANALYTICS')).toBe(true);
    expect(allows(state(false, { ANALYTICS: false }), 'ANALYTICS')).toBe(false);
  });
});

describe('ConsentPrompt', () => {
  it('asks where it has to, and a refusal is one tap like a yes', async () => {
    const calls = server(true);
    renderAs(null, <ConsentPrompt />);
    await screen.findByRole('region', { name: 'May we learn from how you watch?' });
    const refuse = screen.getByRole('button', { name: 'Refuse' });
    expect(refuse.className).toBe(screen.getByRole('button', { name: 'Allow' }).className);
    fireEvent.click(refuse);
    await waitFor(() => expect(screen.queryByTestId('app-consent')).toBeNull());
    expect(writes(calls)).toEqual([
      {
        source: 'SETTINGS',
        consents: [
          { purpose: 'ANALYTICS', granted: false },
          { purpose: 'PERSONALIZED_ADS', granted: false },
        ],
      },
    ]);
  });
  it.each([
    ['the law asks for no answer', '/en/discover', false, {}],
    ['there is an answer', '/en/discover', true, { ANALYTICS: true }],
    ['the policy is open', '/en/legal/privacy', true, {}],
  ])('stays away when %s', async (_, path, cmpRequired, answers) => {
    address.path = path;
    const calls = server(cmpRequired, answers);
    renderAs(null, <ConsentPrompt />);
    await waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByTestId('app-consent')).toBeNull();
  });
  it('writes down the privacy signal of the browser once, without a question', async () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    const calls = server(false);
    renderAs(null, <ConsentPrompt />);
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        { source: 'GPC_SIGNAL', consents: [{ purpose: 'DO_NOT_SELL_SHARE', granted: true }] },
      ]),
    );
  });
});

describe('PrivacySettings', () => {
  it('switches optional data off and shows the answer of the API', async () => {
    const calls = server(false);
    renderAs(person(), <PrivacySettings />);
    const usage = await screen.findByRole('switch', { name: 'Share how I use the app' });
    expect(usage).toBeChecked();
    fireEvent.click(usage);
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: false }] },
      ]),
    );
    expect(usage).not.toBeChecked();
  });
  it('a later yes to personal ads also takes back the general refusal', async () => {
    const calls = server(false, { DO_NOT_SELL_SHARE: true });
    renderAs(person(), <PrivacySettings />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Ads that match my interests' }));
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]).toMatchObject({
      consents: [
        { purpose: 'PERSONALIZED_ADS', granted: true },
        { purpose: 'DO_NOT_SELL_SHARE', granted: false },
      ],
    });
  });
  it('clears what a guest left on this device, but not the closed age gate (BR-1401)', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const until = String(Date.now() + 86_400_000);
    localStorage.setItem(REFUSAL_KEY, until);
    localStorage.setItem('app_feed_position', '4');
    sessionStorage.setItem('app_last_series', 'x');
    localStorage.setItem('other_site_key', 'kept');
    const calls = stubApi(({ route }) => (route.startsWith('DELETE') ? json(null, 204) : json(state(false))));
    try {
      renderAs(null, <PrivacySettings />);
      fireEvent.click(await screen.findByRole('button', { name: 'Clear data on this device' }));
      const dialog = await screen.findByRole('dialog', { name: 'Clear the data on this device?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Clear data on this device' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith('/en'));
      expect(calls.map(({ route }) => route)).toContain('DELETE /api/v1/guest-sessions/current');
      expect(localStorage.getItem('app_feed_position')).toBeNull();
      expect(sessionStorage.getItem('app_last_series')).toBeNull();
      expect(localStorage.getItem(REFUSAL_KEY)).toBe(until);
      expect(localStorage.getItem('other_site_key')).toBe('kept');
    } finally {
      localStorage.clear();
      sessionStorage.clear();
      vi.unstubAllGlobals();
    }
  });
});

describe('AcceptDocuments', () => {
  it('says in words what is missing, sends nothing until the box is ticked, then the exact versions', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = stubApi(() => json({}));
    const documents = [{ docType: 'TERMS' as const, version: '2.0', blocking: true }];
    renderAs(
      person({ pendingDocuments: documents }),
      <AcceptDocuments documents={documents} next="/en/my-list" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }));
    const box = screen.getByRole('checkbox', { name: /^I accept the Terms of Service/ });
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick the box to continue.');
    await waitFor(() => expect(box).toHaveFocus());
    expect(writes(calls)).toEqual([]);
    fireEvent.click(box);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([{ documents: [{ docType: 'TERMS', version: '2.0' }], locale: 'en-US' }]),
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/en/my-list'));
  });
  it('takes no tick over to a version that arrived while the page was open', () => {
    function Page() {
      const [version, setVersion] = useState('2.0');
      return (
        <>
          <button onClick={() => setVersion('3.0')}>newer</button>
          <AcceptDocuments documents={[{ docType: 'TERMS', version, blocking: true }]} next="/en/my-list" />
        </>
      );
    }
    renderAs(person(), <Page />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('checkbox')).toBeChecked();
    fireEvent.click(screen.getByText('newer'));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });
});
