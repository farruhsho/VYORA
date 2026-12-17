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
const assign = vi.fn();
const wide = (matches: boolean) =>
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
function start(register: () => Response, config: object = CONFIG): Call[] {
  const calls = stubApi(({ route }) =>
    route.endsWith('/auth/config')
      ? json(config)
      : route.endsWith('/auth/register')
        ? register()
        : route === 'GET /api/v1/me'
          ? json(person())
          : json({ offer: null }),
  );
  renderApp(<RegisterForm next="/en/discover" />);
  return calls;
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (testId: string, option: string) => {
  fireEvent.click(screen.getByTestId(testId));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const boxes = () => screen.getAllByRole('checkbox');
async function fill({ year = '1990', accept = true } = {}) {
  await screen.findByLabelText('Email');
  type('Email', ' aida@example.com ');
  type('Password', 'three words here');
  choose('app-birth-month', 'March');
  choose('app-birth-year', year);
  if (!accept) return;
  fireEvent.click(boxes()[0]!);
  fireEvent.click(boxes()[1]!);
}
const sent = (calls: Call[]) => calls.filter(({ route }) => route.endsWith('/auth/register'));

beforeEach(() => {
  localStorage.clear();
  assign.mockReset();
  wide(true);
  vi.stubGlobal('location', { ...window.location, pathname: '/en/register', search: '', assign });
  return () => vi.unstubAllGlobals();
});

describe('RegisterForm', () => {
  it('sends only what was chosen: no box is ticked in advance, no advertising without a yes', async () => {
    const calls = start(() => json({ status: 'CHECK_EMAIL' }));
    await fill({ accept: false });
    for (const box of boxes()) expect(box).not.toBeChecked();
    press('Create account');
    expect(screen.getByRole('alert')).toHaveTextContent('Tick both boxes to continue.');
    expect(sent(calls)).toHaveLength(0);
    fireEvent.click(boxes()[0]!);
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
  it('goes step by step on a phone and stops at the first thing that is missing', async () => {
    wide(false);
    const calls = start(() => json({ status: 'CHECK_EMAIL' }));
    await screen.findByLabelText('Email');
    press('Next');
    expect(screen.getByLabelText('Email')).toBeInvalid();
    // Nobody has seen the later steps yet, so nothing there is called wrong.
    expect(screen.getByTestId('app-birth-month')).toBeValid();
    type('Email', 'aida@example.com');
    type('Password', 'three words here');
    press('Next');
    expect(screen.getByRole('heading', { name: 'When were you born?' })).toHaveFocus();
    press('Next');
    expect(screen.getByTestId('app-birth-year')).toBeInvalid();
    expect(sent(calls)).toHaveLength(0);
  });
  it('refuses without naming the age, and stays closed on this device for a day', async () => {
    const calls = start(() => apiError('REGISTRATION_REFUSED', 403));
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
  it('leads back to the password when the API does not take it', async () => {
    start(() => apiError('PASSWORD_REJECTED', 422, { details: { reason: 'TOO_COMMON' } }));
    await fill();
    press('Create account');
    await waitFor(() => expect(screen.getByLabelText('Password')).toBeInvalid());
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/stolen passwords/);
    type('Password', 'three other words');
    await waitFor(() => expect(screen.getByLabelText('Password')).toBeValid());
  });
  it('on a phone, a refused password brings the focus to the field and not to the heading of the step', async () => {
    wide(false);
    start(() => apiError('PASSWORD_REJECTED', 422, { details: { reason: 'CONTAINS_EMAIL' } }));
    await screen.findByLabelText('Email');
    type('Email', 'aida@example.com');
    type('Password', 'aida@example.com1');
    press('Next');
    choose('app-birth-month', 'March');
    choose('app-birth-year', '1990');
    press('Next');
    fireEvent.click(boxes()[0]!);
    fireEvent.click(boxes()[1]!);
    const heading = screen.getByRole('heading', { name: 'Email and password' });
    const focused: Element[] = [];
    const log = (event: FocusEvent) => focused.push(event.target as Element);
    document.addEventListener('focusin', log);
    press('Create account');
    const password = screen.getByLabelText('Password');
    await waitFor(() => expect(password).toHaveFocus());
    // A frame later the focus is still there, and the heading never had it: a screen reader names only the field.
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
    document.removeEventListener('focusin', log);
    expect(password).toHaveFocus();
    expect(focused).not.toContain(heading);
    expect(password).toHaveAccessibleDescription(/your email/i);
  });
  it('says so when no new accounts are accepted', async () => {
    start(() => json({}), { ...CONFIG, registrationOpen: false });
    expect(await screen.findByRole('heading', { name: 'New accounts are paused' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/en/login?next=%2Fen%2Fdiscover',
    );
  });
  it('signs in at once when the API allows it, and goes on with the button', async () => {
    start(() => json({ status: 'AUTHENTICATED', session: {} }));
    await fill();
    press('Create account');
    await screen.findByRole('heading', { name: 'Your account is ready' });
    await act(async () => press('Continue'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/en/discover'));
  });
});
