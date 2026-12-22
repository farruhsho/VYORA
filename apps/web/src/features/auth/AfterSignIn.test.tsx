import type { Me } from '@platform/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { person } from '../account/testing';
import { AfterSignIn } from './AfterSignIn';

const GUEST = '0192f0c1-0000-7000-8000-00000000000a';
const OFFER = {
  guestSessionId: GUEST,
  counts: { episodesInProgress: 1, historyItems: 3, favorites: 2, likes: 0 },
};
const assign = vi.fn();
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function start({
  offer = null,
  me = person(),
  merge = () => json({ status: 'MERGED', merged: OFFER.counts }),
}: {
  offer?: typeof OFFER | null;
  me?: Me;
  merge?: () => Response;
} = {}): Call[] {
  const calls = stubApi(({ route }) =>
    route === 'GET /api/v1/me' ? json(me) : route.startsWith('GET') ? json({ offer }) : merge(),
  );
  renderApp(<AfterSignIn next="/ru/wallet" />);
  return calls;
}
const posts = (calls: Call[]) => calls.filter(({ route }) => route.startsWith('POST'));
const goesTo = (address: string) => waitFor(() => expect(assign).toHaveBeenCalledWith(address));

beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal('location', { ...window.location, pathname: '/en/login', search: '', assign });
  return () => vi.unstubAllGlobals();
});

describe('AfterSignIn', () => {
  it('names what this device has and adds it to the account only after a yes', async () => {
    const calls = start({ offer: OFFER });
    const dialog = await screen.findByRole('dialog', { name: 'Bring along what you watched?' });
    expect(dialog).toHaveTextContent('1 episode in progress and 2 saved series');
    expect(assign).not.toHaveBeenCalled();
    press('Add to my account');
    await goesTo('/ru/wallet');
    expect(posts(calls)[0]!.body).toEqual({ guestSessionId: GUEST, accept: true });
  });
  it('takes a no for an answer', async () => {
    const calls = start({ offer: OFFER, merge: () => json({ status: 'DECLINED', merged: OFFER.counts }) });
    await screen.findByRole('dialog');
    press("Don't add");
    await goesTo('/ru/wallet');
    expect(posts(calls)[0]!.body).toEqual({ guestSessionId: GUEST, accept: false });
  });
  it('never holds the person back: a failed merge can be skipped', async () => {
    start({ offer: OFFER, merge: () => apiError('INTERNAL_ERROR', 500) });
    await screen.findByRole('dialog');
    press('Add to my account');
    await screen.findByRole('alert');
    press('Continue without it');
    await goesTo('/ru/wallet');
  });
  it('asks nothing when there is nothing to bring', async () => {
    start();
    await goesTo('/ru/wallet');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('leads an account that cannot be used to the page that says why', async () => {
    start({ me: person({ status: 'SUSPENDED', suspension: { until: null, reason: 'Spam' } }) });
    await goesTo('/en/account-suspended');
  });
  it('asks for new terms first when they are binding', async () => {
    start({ me: person({ pendingDocuments: [{ docType: 'TERMS', version: '2.0', blocking: true }] }) });
    await goesTo('/en/legal/accept?next=%2Fru%2Fwallet');
  });
  it('does not stop for a small change of the terms', async () => {
    start({ me: person({ pendingDocuments: [{ docType: 'TERMS', version: '1.1', blocking: false }] }) });
    await goesTo('/ru/wallet');
  });
  it('after a new password: one main button at a time, and the focus goes on to it', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/me'
        ? json(person())
        : route.startsWith('GET')
          ? json({ offer: OFFER })
          : json({ status: 'MERGED', merged: OFFER.counts }),
    );
    renderApp(<AfterSignIn next="/ru/wallet" summary={{ title: 'Ready', body: 'Mail sent' }} />);
    await screen.findByRole('dialog');
    // Also not behind the dialog, where the page is hidden from the screen reader but not from the eye.
    expect(screen.queryByRole('button', { name: 'Continue', hidden: true })).toBeNull();
    press('Add to my account');
    const proceed = await screen.findByRole('button', { name: 'Continue' });
    await waitFor(() => expect(proceed).toHaveFocus());
    expect(assign).not.toHaveBeenCalled();
    press('Continue');
    await goesTo('/ru/wallet');
  });
  it('after a new password: a Continue pressed before the question arrives waits for it and asks it first', async () => {
    let answer: (response: Response) => void = () => undefined;
    const late = new Promise<Response>((resolve) => (answer = resolve));
    const calls = stubApi(({ route }) =>
      route === 'GET /api/v1/me'
        ? json(person())
        : route.startsWith('GET')
          ? late
          : json({ status: 'MERGED', merged: OFFER.counts }),
    );
    renderApp(<AfterSignIn next="/ru/wallet" summary={{ title: 'Ready', body: 'Mail sent' }} />);
    press('Continue');
    answer(json({ offer: OFFER }));
    await screen.findByRole('dialog', { name: 'Bring along what you watched?' });
    // The page stays: neither the account nor the next page was asked for before the answer.
    expect(calls.some(({ route }) => route === 'GET /api/v1/me')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    press('Add to my account');
    await screen.findByRole('button', { name: 'Continue' });
    expect(posts(calls)[0]!.body).toEqual({ guestSessionId: GUEST, accept: true });
    press('Continue');
    await goesTo('/ru/wallet');
  });
  it('after a new password: a Continue pressed before an empty answer goes on once it arrives', async () => {
    let answer: (response: Response) => void = () => undefined;
    const late = new Promise<Response>((resolve) => (answer = resolve));
    stubApi(({ route }) => (route === 'GET /api/v1/me' ? json(person()) : late));
    renderApp(<AfterSignIn next="/ru/wallet" summary={{ title: 'Ready', body: 'Mail sent' }} />);
    press('Continue');
    expect(assign).not.toHaveBeenCalled();
    answer(json({ offer: null }));
    await goesTo('/ru/wallet');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
