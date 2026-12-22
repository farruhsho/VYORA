import type { AdminDataRequest } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { PrivacyRequests, decisionsFor } from './PrivacyRequests';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/privacy',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined }),
}));

const export_: AdminDataRequest = {
  id: '0192f0c1-0000-7000-8000-0000000000d1',
  user: { id: '0192f0c1-0000-7000-8000-0000000000a1', displayName: 'Aida', isTestAccount: true },
  type: 'EXPORT',
  status: 'PENDING',
  requestedAt: '2020-01-01T08:00:00.000Z',
  dueAt: '2020-01-15T08:00:00.000Z',
  completedAt: null,
  handledBy: null,
  notes: null,
};
const owner = () => person({ roles: ['owner'], permissions: ['users.privacy.manage'] });

describe('PrivacyRequests', () => {
  beforeEach(() => {
    search = new URLSearchParams();
  });

  it('lists the open requests by due date and marks an overdue one', async () => {
    const calls = stubApi(({ route }) =>
      route.includes('/admin/data-requests') ? json({ items: [export_], nextCursor: null }) : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(), <PrivacyRequests />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Copy of data');
    expect(table).toHaveTextContent('Waiting');
    expect(table).toHaveTextContent('Overdue');
    expect(table).toHaveTextContent('Test account');
    const route = decodeURIComponent(calls[0]!.route);
    expect(route).toContain('status=PENDING,PROCESSING');
    expect(route).toContain('sort=dueAt');
  });

  it('says honestly that nobody is waiting', async () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(owner(), <PrivacyRequests />);
    expect(await screen.findByText('No requests')).toBeInTheDocument();
    expect(screen.getByText('Nobody is waiting for a copy, a deletion or a correction of their data.')).toBeInTheDocument();
  });

  it('refuses a request only with a note of at least ten characters', async () => {
    const refused = { ...export_, status: 'REJECTED' as const, notes: 'No legal basis here', completedAt: '2020-01-02T00:00:00.000Z' };
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.includes('/resolve')) return json(refused);
      if (route.includes('/admin/data-requests')) return json({ items: [export_], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <PrivacyRequests />);
    fireEvent.click(await screen.findByRole('button', { name: /Copy of data, Aida/ }));
    const detail = await screen.findByTestId('app-privacy-detail');
    fireEvent.click(within(detail).getByTestId('app-privacy-reject'));
    const dialog = await screen.findByTestId('app-privacy-confirm');
    const confirm = within(dialog).getByRole('button', { name: 'Refuse' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'No legal basis here' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ body }) => body)).toEqual([
        { decision: 'REJECT', notes: 'No legal basis here' },
      ]),
    );
    await waitFor(() => expect(screen.queryByTestId('app-privacy-confirm')).toBeNull());
    expect(screen.getByTestId('app-privacy-detail')).toHaveTextContent('This request is closed');
  });

  it('offers only what the API allows', () => {
    expect(decisionsFor({ type: 'EXPORT', status: 'PENDING' })).toEqual(['RETRY', 'REJECT']);
    expect(decisionsFor({ type: 'DELETION', status: 'PROCESSING' })).toEqual(['RETRY']);
    expect(decisionsFor({ type: 'CORRECTION', status: 'PENDING' })).toEqual(['COMPLETE', 'REJECT']);
    expect(decisionsFor({ type: 'CORRECTION', status: 'COMPLETED' })).toEqual([]);
  });
});
