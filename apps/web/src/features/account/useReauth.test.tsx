import { useMutation } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { ApiError } from '@/lib/api/errors';
import { QueryProvider } from '@/lib/api/query';
import { person, renderAs } from './testing';
import { useConfirmedQuery } from './useConfirmedQuery';
import { useReauth, visibleError } from './useReauth';

const VALID = '2026-12-17T10:00:00.000Z';
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function Probe({ action }: { action: () => Promise<string> }) {
  const { confirmed, dialog } = useReauth();
  const run = useMutation({ mutationFn: () => confirmed(action), meta: { handlesError: true } });
  return (
    <>
      <button type="button" onClick={() => run.mutate()}>
        Do it
      </button>
      <p data-testid="result">{run.data ?? (visibleError(run.error) ? 'failed' : run.status)}</p>
      {dialog}
    </>
  );
}
const asksFirst = () =>
  vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(
      new ApiError({ code: 'REAUTH_REQUIRED', status: 401, routeId: 'users.x', message: 'x' }),
    )
    .mockResolvedValue('done');

describe('useReauth', () => {
  it('asks for the password only when the API wants it, then runs the action again', async () => {
    const calls = stubApi(() => json({ validUntil: VALID }));
    const action = asksFirst();
    renderAs(person(), <Probe action={action} />);
    press('Do it');
    await screen.findByRole('dialog', { name: "Confirm it's you" });
    expect(screen.queryByLabelText('Code from your app')).toBeNull();
    press('Continue');
    expect(screen.getByLabelText('Password')).toBeInvalid();
    expect(calls).toHaveLength(0);
    type('Password', 'a test password');
    press('Continue');
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('done'));
    expect(calls.map(({ route, body }) => [route, body])).toEqual([
      ['POST /api/v1/auth/reauth', { method: 'PASSWORD', password: 'a test password' }],
    ]);
    expect(action).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('also asks for the second factor, as an app code or as a recovery code', async () => {
    const calls = stubApi(({ body }) =>
      (body as { factor: { type: string } }).factor.type === 'TOTP'
        ? apiError('MFA_CODE_INVALID', 401)
        : json({ validUntil: VALID }),
    );
    renderAs(
      person({ mfa: { enabled: true, required: false, verifiedThisSession: true } }),
      <Probe action={asksFirst()} />,
    );
    press('Do it');
    const dialog = await screen.findByRole('dialog', { name: "Confirm it's you" });
    expect(dialog).toHaveTextContent('Enter your password and the code from your app.');
    type(
      (await screen.findByLabelText('Password')).getAttribute('name') === 'password' ? 'Password' : '',
      'pw',
    );
    type('Code from your app', '123 456');
    press('Continue');
    await waitFor(() => expect(screen.getByLabelText('Code from your app')).toBeInvalid());
    type('Code from your app', 'abcd-efgh');
    press('Continue');
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('done'));
    expect(calls.map(({ body }) => (body as { factor: unknown }).factor)).toEqual([
      { type: 'TOTP', code: '123456' },
      { type: 'RECOVERY_CODE', code: 'abcd-efgh' },
    ]);
  });
  it('does nothing and complains about nothing when the person closes the question', async () => {
    const calls = stubApi(() => undefined);
    const action = asksFirst();
    renderAs(person(), <Probe action={action} />);
    press('Do it');
    await screen.findByRole('dialog');
    press('Cancel');
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('error'));
    expect(action).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });
  it('shows no error message of the page after «Cancel», and still shows a real error', async () => {
    stubApi(() => undefined);
    function Bare({ action }: { action: () => Promise<string> }) {
      const { confirmed, dialog } = useReauth();
      const run = useMutation({ mutationFn: () => confirmed(action) });
      return (
        <>
          <button type="button" onClick={() => run.mutate()}>
            Do it
          </button>
          <p data-testid="result">{run.status}</p>
          {dialog}
        </>
      );
    }
    const action = asksFirst().mockRejectedValueOnce(
      new ApiError({ code: 'INTERNAL_ERROR', status: 500, routeId: 'users.x', message: 'x' }),
    );
    renderAs(
      person(),
      <QueryProvider>
        <Bare action={action} />
      </QueryProvider>,
    );
    press('Do it');
    await screen.findByRole('dialog');
    press('Cancel');
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('error'));
    expect(screen.queryByTestId('app-toast')).toBeNull();
    press('Do it');
    expect(await screen.findByTestId('app-toast')).toBeInTheDocument();
  });
});

describe('useConfirmedQuery', () => {
  const refusesUntilConfirmed = () => {
    let isConfirmed = false;
    const calls = stubApi(({ route }) => {
      if (route !== 'POST /api/v1/auth/reauth') return undefined;
      isConfirmed = true;
      return json({ validUntil: VALID });
    });
    const load = (name: string) =>
      vi.fn(() =>
        isConfirmed
          ? Promise.resolve(name)
          : Promise.reject(
              new ApiError({ code: 'REAUTH_REQUIRED', status: 403, routeId: 'admin.x', message: 'x' }),
            ),
      );
    return { calls, load };
  };
  function List({ name, load }: { name: string; load: () => Promise<string> }) {
    const { query, dialog } = useConfirmedQuery({ queryKey: [name], queryFn: load });
    return (
      <>
        <p data-testid={name}>{query.data ?? query.status}</p>
        {dialog}
      </>
    );
  }

  it('opens one window for all lists of a page, and one password fills them all', async () => {
    const { calls, load } = refusesUntilConfirmed();
    const [flags, payments] = [load('flags'), load('payments')];
    renderAs(
      person(),
      <>
        <List name="flags" load={flags} />
        <List name="payments" load={payments} />
      </>,
    );
    // Nothing was pressed.
    await screen.findByRole('dialog', { name: "Confirm it's you" });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    type('Password', 'a test password');
    press('Continue');
    await waitFor(() => expect(screen.getAllByText(/^(flags|payments)$/)).toHaveLength(2));
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ends the waiting of the other list when the one with the window goes away', async () => {
    const { load } = refusesUntilConfirmed();
    const lists = (names: string[]) =>
      names.map((name) => <List key={name} name={name} load={loads[name]!} />);
    const loads: Record<string, () => Promise<string>> = { first: load('first'), second: load('second') };
    function Page() {
      const [names, setNames] = useState(['first', 'second']);
      return (
        <>
          <button type="button" onClick={() => setNames(['second'])}>
            Leave the first
          </button>
          {lists(names)}
        </>
      );
    }
    renderAs(person(), <Page />);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByText('Leave the first'));
    // It does not wait for ever for an answer that nobody can give any more.
    await waitFor(() => expect(screen.getByTestId('second')).toHaveTextContent('error'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
