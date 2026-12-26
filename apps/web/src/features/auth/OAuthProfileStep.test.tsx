import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { renderApp } from '../../../test/render';
import { OAuthProfileStep } from './OAuthProfileStep';

const DOCUMENTS = [
  { docType: 'TERMS', version: '2.0' },
  { docType: 'PRIVACY', version: '1.1' },
];
const TICKET = 'ticket-of-the-first-google-sign-in';
const config = (requiredDocuments: object[]) =>
  json({
    registrationOpen: true,
    password: { minLength: 10, maxLength: 128 },
    providers: [],
    requiredDocuments,
  });
const show = (onResult: () => void) =>
  renderApp(
    <OAuthProfileStep
      step={{
        status: 'PROFILE_REQUIRED',
        ticket: TICKET,
        expiresAt: '2030-01-01T00:00:00.000Z',
        suggestedDisplayName: 'Aida',
      }}
      nameHint={null}
      busy={false}
      onResult={onResult}
      onRestart={() => undefined}
    />,
  );
const chooseBirth = () => {
  fireEvent.change(screen.getByLabelText('Birth month'), { target: { value: '03' } });
  fireEvent.change(screen.getByLabelText('Birth year'), { target: { value: '1990' } });
};

beforeEach(() => localStorage.clear());

describe('OAuthProfileStep', () => {
  it('asks a new Google account for the same age and the same acceptances as the form with a password', async () => {
    const calls = stubApi(({ route }) =>
      route.endsWith('/auth/config') ? config(DOCUMENTS) : json({ status: 'AUTHENTICATED', session: {} }),
    );
    const onResult = vi.fn();
    show(onResult);
    await screen.findByLabelText('Birth month');
    const boxes = screen.getAllByRole('checkbox');
    for (const box of boxes) expect(box).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Birth month')).toBeInvalid();
    expect(screen.getByRole('alert')).toHaveTextContent('Tick both boxes to continue.');
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);

    chooseBirth();
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(onResult).toHaveBeenCalled());
    expect(calls.find(({ route }) => route.startsWith('POST'))!.body).toEqual({
      ticket: TICKET,
      displayName: 'Aida',
      birthMonth: '1990-03',
      acceptedDocuments: DOCUMENTS,
      marketingEmailOptIn: false,
      uiLocale: 'en-US',
    });
  });
  it('asks for new terms that were published in the meantime, and then goes on', async () => {
    const fresh = [{ docType: 'TERMS', version: '3.0' }, DOCUMENTS[1]!];
    let isOld = true;
    const calls = stubApi(({ route }) => {
      if (route.endsWith('/auth/config')) return config(isOld ? DOCUMENTS : fresh);
      if (!isOld) return json({ status: 'AUTHENTICATED', session: {} });
      isOld = false;
      return apiError('VALIDATION_FAILED', 422, {
        details: [{ path: 'body.acceptedDocuments', code: 'custom', message: 'Accept the current version' }],
      });
    });
    const onResult = vi.fn();
    show(onResult);
    await screen.findByLabelText('Birth month');
    const boxes = screen.getAllByRole('checkbox');
    const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    chooseBirth();
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    create();
    // One message, at the boxes, and the focus on the first of them.
    expect(await screen.findByRole('alert')).toHaveTextContent('The terms have changed.');
    await waitFor(() => expect(boxes[0]).toHaveFocus());
    expect(boxes[0]).not.toBeChecked();
    expect(screen.getByLabelText('Birth year')).toHaveValue('1990');
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/auth/config'))).toHaveLength(2));
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    create();
    await waitFor(() => expect(onResult).toHaveBeenCalled());
    const posts = calls.filter(({ route }) => route.startsWith('POST'));
    expect(posts).toHaveLength(2);
    const { acceptedDocuments } = posts[1]!.body as { acceptedDocuments: typeof fresh };
    expect(acceptedDocuments).toEqual(fresh);
  });
});
