import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { person } from '../account/testing';
import { RegisterForm } from './RegisterForm';

const CONFIG = {
  registrationOpen: true,
  password: { minLength: 10, maxLength: 128 },
  providers: [],
  requiredDocuments: [
    { docType: 'TERMS', version: '2.0' },
    { docType: 'PRIVACY', version: '1.1' },
  ],
};
/** Where the sheet of a closed episode sends a guest from, and back to. */
const EPISODE = '/en/series/the-letter/ep/9?sheet=unlock';
const OFFER = {
  guestSessionId: '0192f0c1-0000-7000-8000-00000000000a',
  counts: { episodesInProgress: 1, historyItems: 3, favorites: 2, likes: 0 },
};
const assign = vi.fn();

interface Answers {
  register?: () => Response;
  config?: () => object;
  offer?: object | null;
  next?: string;
}
function start({
  register = () => json({ status: 'CHECK_EMAIL' }),
  config = () => CONFIG,
  offer = null,
  next = '/en/discover',
}: Answers = {}): Call[] {
  const calls = stubApi(({ route }) =>
    route.endsWith('/auth/config')
      ? json(config())
      : route.endsWith('/auth/register')
        ? register()
        : route === 'GET /api/v1/me'
          ? json(person())
          : route.startsWith('GET')
            ? json({ offer })
            : json({ status: 'MERGED', merged: OFFER.counts }),
  );
  renderApp(<RegisterForm next={next} />);
  return calls;
}
const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const boxes = () => screen.getAllByRole('checkbox');
async function fill({ year = '1990', accept = true } = {}) {
  await screen.findByLabelText('Email');
  type('Email', ' aida@example.com ');
  type('Password', 'three words here');
  type('Birth month', '03');
  type('Birth year', year);
  if (!accept) return;
  fireEvent.click(boxes()[0]!);
  fireEvent.click(boxes()[1]!);
}
const sent = (calls: Call[]) => calls.filter(({ route }) => route.endsWith('/auth/register'));

beforeEach(() => {
  localStorage.clear();
  assign.mockReset();
  vi.stubGlobal('location', { ...window.location, pathname: '/en/register', search: '', assign });
  return () => vi.unstubAllGlobals();
});

describe('RegisterForm', () => {
  it('sends only what was chosen: no box is ticked in advance, no advertising without a yes', async () => {
    const calls = start();
    await fill({ accept: false });
    // One box per document and one for the news.
    expect(boxes()).toHaveLength(3);
    for (const box of boxes()) expect(box).not.toBeChecked();
    press('Create account');
    expect(screen.getByRole('alert')).toHaveTextContent('Tick both boxes to continue.');
    await waitFor(() => expect(boxes()[0]).toHaveFocus());
    expect(sent(calls)).toHaveLength(0);
    // One of the two is not enough.
    fireEvent.click(boxes()[0]!);
    press('Create account');
    expect(boxes()[1]).toBeInvalid();
    expect(sent(calls)).toHaveLength(0);
    fireEvent.click(boxes()[1]!);
    press('Create account');
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toHaveFocus();
    expect(sent(calls)[0]!.body).toEqual({
      email: 'aida@example.com',
      password: 'three words here',
      birthMonth: '1990-03',
      acceptedDocuments: CONFIG.requiredDocuments,
      marketingEmailOptIn: false,
      uiLocale: 'en-US',
    });
  });
  it('sends the news choice only when that box was ticked', async () => {
    const calls = start();
    await fill();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Send me news about new series' }));
    press('Create account');
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(sent(calls)[0]!.body).toMatchObject({ marketingEmailOptIn: true });
  });
  it('is one screen with a single button, and asks for no name', async () => {
    start();
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(screen.queryByLabelText('Your name')).toBeNull();
    expect(screen.queryByText(/Step 1/)).toBeNull();
    for (const label of ['Email', 'Password', 'Birth month', 'Birth year'])
      expect(field(label)).toBeVisible();
  });
  it('says at every field what is wrong with it, and only after the button', async () => {
    const calls = start();
    await screen.findByLabelText('Email');
    type('Birth year', '90');
    expect(field('Birth year')).toBeValid();
    press('Create account');
    expect(field('Email')).toHaveAccessibleDescription(/enter an address like/);
    expect(field('Password')).toHaveAccessibleDescription(/use at least 10 characters/);
    expect(field('Birth month')).toHaveAccessibleDescription('Month: choose one.');
    expect(field('Birth year')).toHaveAccessibleDescription('Year: enter 4 digits.');
    await waitFor(() => expect(field('Email')).toHaveFocus());
    expect(sent(calls)).toHaveLength(0);
    // The error goes as soon as the field is right.
    type('Email', 'aida@example.com');
    expect(field('Email')).toBeValid();
  });
  it('takes no year that has not come yet, and no letters', async () => {
    const calls = start();
    await fill({ year: String(new Date().getFullYear() + 1) });
    press('Create account');
    expect(field('Birth year')).toBeInvalid();
    expect(sent(calls)).toHaveLength(0);
    type('Birth year', '19a9');
    expect(field('Birth year')).toHaveValue('199');
  });
  it('can be filled in by a password manager and with the keyboard of a phone', async () => {
    start();
    await screen.findByLabelText('Email');
    expect(field('Email')).toHaveAttribute('type', 'email');
    expect(field('Email')).toHaveAttribute('autocomplete', 'username');
    expect(field('Password')).toHaveAttribute('type', 'password');
    expect(field('Password')).toHaveAttribute('autocomplete', 'new-password');
    expect(field('Birth month')).toHaveAttribute('autocomplete', 'bday-month');
    expect(field('Birth year')).toHaveAttribute('autocomplete', 'bday-year');
    expect(field('Birth year')).toHaveAttribute('inputmode', 'numeric');
  });
  it('goes to the next field with Enter while something is missing, instead of complaining', async () => {
    const calls = start();
    await screen.findByLabelText('Email');
    type('Email', 'aida@example.com');
    field('Email').focus();
    // `false`: the browser does not send the form.
    expect(fireEvent.keyDown(field('Email'), { key: 'Enter' })).toBe(false);
    expect(field('Password')).toHaveFocus();
    expect(field('Password')).toBeValid();
    fireEvent.keyDown(field('Password'), { key: 'Enter' });
    expect(field('Birth month')).toHaveFocus();
    await fill();
    expect(fireEvent.keyDown(field('Birth year'), { key: 'Enter' })).toBe(true);
    expect(sent(calls)).toHaveLength(0);
  });
  it('refuses without naming the age, and stays closed on this device for a day', async () => {
    const calls = start({ register: () => apiError('REGISTRATION_REFUSED', 403) });
    await fill({ year: '2020' });
    press('Create account');
    await screen.findByRole('heading', { name: "We can't create an account for you" });
    expect(document.body).not.toHaveTextContent(/\bage\b|\bold|year|young/i);
    expect(JSON.stringify(localStorage)).not.toContain('2020');
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(sent(calls)).toHaveLength(1);

    // The same page again: no form, and not even a question to the API.
    const before = calls.length;
    renderApp(<RegisterForm next="/" />);
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(calls).toHaveLength(before);
  });
  it('brings the focus to the password when the API does not take it', async () => {
    start({
      register: () => apiError('PASSWORD_REJECTED', 422, { details: { reason: 'TOO_COMMON' } }),
    });
    await fill();
    press('Create account');
    await waitFor(() => expect(field('Password')).toHaveFocus());
    expect(field('Password')).toBeInvalid();
    expect(field('Password')).toHaveAccessibleDescription(/stolen passwords/);
    type('Password', 'three other words');
    await waitFor(() => expect(field('Password')).toBeValid());
  });
  it('shows an error of the server next to the button and keeps what was typed', async () => {
    start({ register: () => apiError('INTERNAL_ERROR', 500) });
    await fill();
    press('Create account');
    const alert = await screen.findByRole('alert');
    const button = screen.getByRole('button', { name: 'Create account' });
    expect(boxes().at(-1)!.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(alert.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(field('Password')).toHaveValue('three words here');
  });
  it('asks again when new terms were published while the form was open', async () => {
    const fresh = [{ docType: 'TERMS', version: '3.0' }, CONFIG.requiredDocuments[1]!];
    let isOld = true;
    const calls = start({
      config: () => (isOld ? CONFIG : { ...CONFIG, requiredDocuments: fresh }),
      register: () => {
        if (!isOld) return json({ status: 'CHECK_EMAIL' });
        isOld = false;
        return apiError('VALIDATION_FAILED', 422, {
          details: [
            { path: 'body.acceptedDocuments', code: 'custom', message: 'Accept the current version' },
          ],
        });
      },
    });
    await fill();
    press('Create account');
    expect(await screen.findByRole('alert')).toHaveTextContent('The terms have changed.');
    expect(boxes()[0]).not.toBeChecked();
    expect(field('Email')).toHaveValue('aida@example.com');
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/auth/config'))).toHaveLength(2));
    fireEvent.click(boxes()[0]!);
    fireEvent.click(boxes()[1]!);
    press('Create account');
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(sent(calls)[1]!.body).toMatchObject({ acceptedDocuments: fresh });
  });
  it('takes no tick over to a version that arrived while the form was open', async () => {
    const fresh = [{ docType: 'TERMS', version: '3.0' }, CONFIG.requiredDocuments[1]!];
    let documents = CONFIG.requiredDocuments;
    const calls = start({ config: () => ({ ...CONFIG, requiredDocuments: documents }) });
    await fill();
    documents = fresh;
    // The person was in another app for longer than the answer stays fresh.
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The terms have changed.');
    now.mockRestore();
    expect(boxes()[0]).not.toBeChecked();
    expect(boxes()[0]).toBeInvalid();
    // The other document is the same as before, and so is the answer to it.
    expect(boxes()[1]).toBeChecked();
    press('Create account');
    expect(sent(calls)).toHaveLength(0);

    fireEvent.click(boxes()[0]!);
    expect(screen.queryByRole('alert')).toBeNull();
    press('Create account');
    await screen.findByRole('heading', { name: 'Check your email' });
    const { acceptedDocuments } = sent(calls)[0]!.body as { acceptedDocuments: typeof fresh };
    expect(acceptedDocuments).toEqual(fresh);
  });
  it('asks once more when the boxes were ticked before the new terms had arrived', async () => {
    const fresh = [{ docType: 'TERMS', version: '3.0' }, CONFIG.requiredDocuments[1]!];
    let answer: (() => void) | undefined;
    const arrived = new Promise<void>((resolve) => (answer = resolve));
    let asked = 0;
    const calls = stubApi(async ({ route }) => {
      if (route.endsWith('/auth/register'))
        return apiError('VALIDATION_FAILED', 422, {
          details: [
            { path: 'body.acceptedDocuments', code: 'custom', message: 'Accept the current version' },
          ],
        });
      if (asked++ === 0) return json(CONFIG);
      await arrived;
      return json({ ...CONFIG, requiredDocuments: fresh });
    });
    renderApp(<RegisterForm next="/en/discover" />);
    await fill();
    press('Create account');
    await waitFor(() => expect(boxes()[0]).not.toBeChecked());
    fireEvent.click(boxes()[0]!);
    fireEvent.click(boxes()[1]!);
    expect(boxes()[0]).toBeChecked();
    answer!();
    await waitFor(() => expect(boxes()[0]).not.toBeChecked());
    expect(screen.getByRole('alert')).toHaveTextContent('The terms have changed.');
    press('Create account');
    expect(sent(calls)).toHaveLength(1);
  });
  it('says so when no new accounts are accepted', async () => {
    start({ config: () => ({ ...CONFIG, registrationOpen: false }) });
    expect(await screen.findByRole('heading', { name: 'New accounts are paused' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/en/login?next=%2Fen%2Fdiscover',
    );
  });
  it('goes straight back to the episode, with nothing to press in between', async () => {
    const calls = start({ next: EPISODE, register: () => json({ status: 'AUTHENTICATED', session: {} }) });
    await fill();
    press('Create account');
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(EPISODE));
    // The button waits with the next page and sends nothing twice.
    press('Create account');
    expect(sent(calls)).toHaveLength(1);
  });
  it('asks first whether to keep what this device collected, then goes back to the episode', async () => {
    const calls = start({
      next: EPISODE,
      offer: OFFER,
      register: () => json({ status: 'AUTHENTICATED', session: {} }),
    });
    await fill();
    press('Create account');
    const question = await screen.findByRole('dialog', { name: 'Bring along what you watched?' });
    expect(question).toHaveTextContent('1 episode in progress and 2 saved series');
    expect(assign).not.toHaveBeenCalled();
    await act(async () => press('Add to my account'));
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(EPISODE));
    expect(calls.find(({ route }) => route === 'POST /api/v1/me/guest-merge')!.body).toEqual({
      guestSessionId: OFFER.guestSessionId,
      accept: true,
    });
  });
});
