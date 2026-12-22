import type {
  AdminTicketDetail,
  FinanceRefundRequestItem,
  ModerationCase,
  ModerationCaseDetail,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { CaseDetail } from './CaseDetail';
import { CaseQueue } from './CaseQueue';
import { RefundRequests } from './RefundRequests';
import { TicketThread } from './TicketThread';

let search = new URLSearchParams();
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/moderation',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined, push }),
}));

const ID = (n: number) => `0192f0c1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const moderator = () => person({ roles: ['moderator'], permissions: ['moderation.case.manage'] });

const item: ModerationCase = {
  id: ID(1),
  target: {
    type: 'EPISODE',
    episode: { id: ID(2), seriesId: ID(3), seriesTitle: 'Ash Rank', seasonNumber: 1, episodeNumber: 3, title: 'The fire' },
    status: 'PUBLISHED',
    rating: 'AGE_16',
  },
  priority: 'P2',
  status: 'OPEN',
  reportCount: 2,
  categories: [
    { category: 'HATE', count: 1 },
    { category: 'HARASSMENT', count: 1 },
  ],
  assignedTo: null,
  slaDueAt: '2020-01-01T08:00:00.000Z',
  isOverdue: true,
  hasPendingAppeal: false,
  decisionAction: null,
  decidedAt: null,
  createdAt: '2019-12-31T08:00:00.000Z',
};
const detail: ModerationCaseDetail = {
  ...item,
  reports: [
    {
      id: ID(4),
      caseId: ID(1),
      target: item.target,
      category: 'HATE',
      priority: 'P2',
      description: 'Insults in the dialogue',
      status: 'LINKED',
      reporter: { kind: 'GUEST', userId: null, isDeprioritized: false },
      slaDueAt: item.slaDueAt,
      acknowledgedAt: item.createdAt,
      createdAt: item.createdAt,
    },
  ],
  statement: null,
  decidedBy: null,
  actions: [],
  appeals: [],
  owner: { user: { id: ID(5), displayName: 'Producer', isTestAccount: false }, priorDecisions: 1, activeStrikes: 0 },
  noticeId: null,
  isProtected: false,
  closedAt: null,
};

describe('moderation queue', () => {
  beforeEach(() => {
    search = new URLSearchParams();
    push.mockReset();
  });

  it('asks for the open cases, most urgent first, and marks an overdue one', async () => {
    const calls = stubApi(({ route }) =>
      route.includes('/admin/moderation/cases') ? json({ items: [item], nextCursor: null }) : apiError('NOT_FOUND', 404),
    );
    renderAs(moderator(), <CaseQueue />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Ash Rank, S1 E3: The fire');
    expect(table).toHaveTextContent('P2 · 72 hours');
    expect(table).toHaveTextContent('Hate (1), Harassment (1)');
    expect(table).toHaveTextContent('Overdue');
    const route = decodeURIComponent(calls[0]!.route);
    expect(route).toContain('status=OPEN,IN_REVIEW');
    expect(route).toContain('sort=urgency');
    fireEvent.click(screen.getByRole('button', { name: /Episode: Ash Rank/ }));
    expect(push).toHaveBeenCalledWith(`/admin/moderation/${item.id}`);
  });

  it('says honestly that the queue is empty', async () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(moderator(), <CaseQueue />);
    expect(await screen.findByText('The queue is empty')).toBeInTheDocument();
  });
});

describe('case decision', () => {
  it('needs a ground and facts, offers only the measures this build applies, and sends a key', async () => {
    const decided = { ...detail, status: 'CLOSED' as const, decisionAction: 'NONE' as const };
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.endsWith('/decide')) return json(decided);
      if (route.includes(`/admin/moderation/cases/${item.id}`)) return json(detail);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(moderator(), <CaseDetail caseId={item.id} />);
    expect(await screen.findByText('Insults in the dialogue')).toBeInTheDocument();
    expect(screen.getByText('Measures in 12 months: 1 · active strikes: 0')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('app-case-decide-open'));
    const dialog = await screen.findByTestId('app-case-decide');
    const confirm = within(dialog).getByRole('button', { name: 'Confirm: No breach' });
    expect(confirm).toBeDisabled();
    const [ground, facts] = within(dialog).getAllByRole('textbox');
    fireEvent.change(ground!, { target: { value: 'No breach of the rules' } });
    fireEvent.change(facts!, { target: { value: 'The dialogue is within the rating of the series.' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => {
      const posted = calls.filter(({ route }) => route.startsWith('POST'));
      expect(posted.map(({ body }) => body)).toEqual([
        { action: 'NONE', ground: 'No breach of the rules', facts: 'The dialogue is within the rating of the series.' },
      ]);
      expect(posted[0]!.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});

describe('ticket thread', () => {
  const ticket: AdminTicketDetail = {
    id: ID(10),
    reference: 'T-ABC234',
    user: { id: ID(11), displayName: 'Aida', isTestAccount: false },
    category: 'TECHNICAL',
    priority: 'P3',
    status: 'OPEN',
    subject: 'Video stops',
    assignee: null,
    isInternal: false,
    createdAt: '2020-01-01T08:00:00.000Z',
    closedAt: null,
    body: 'The video stops after ten seconds.',
    contactEmail: null,
    storeTransactionId: null,
    relatedEntity: null,
    attachments: [],
    messages: [
      {
        id: ID(12),
        author: 'STAFF',
        staff: { id: ID(13), displayName: 'Bakyt' },
        body: 'CDN issue, checking.',
        isInternal: true,
        createdAt: '2020-01-01T09:00:00.000Z',
      },
    ],
  };

  it('marks an internal note and sends a note as internal', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.endsWith('/messages')) return json(ticket, 201);
      if (route.includes(`/admin/support/tickets/${ticket.id}`)) return json(ticket);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person({ roles: ['support_agent'], permissions: ['users.support.manage'] }), <TicketThread ticketId={ticket.id} />);
    const thread = await screen.findByTestId('app-ticket-thread');
    expect(thread).toHaveTextContent('The video stops after ten seconds.');
    expect(thread).toHaveTextContent('Internal note');
    const form = screen.getByTestId('app-ticket-reply');
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Internal note' }));
    fireEvent.change(within(form).getByRole('textbox'), { target: { value: 'Asked the CDN team.' } });
    fireEvent.click(within(form).getByTestId('app-ticket-send'));
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ body }) => body)).toEqual([
        { body: 'Asked the CDN team.', isInternal: true },
      ]),
    );
  });
});

describe('refund requests', () => {
  const request: FinanceRefundRequestItem = {
    id: ID(20),
    reference: 'T-REF234',
    user: { id: ID(21), displayName: 'Aida', isTestAccount: true },
    payment: {
      id: ID(22),
      provider: 'GATEWAY',
      kind: 'COIN_PACK',
      product: { id: ID(23), sku: 'coins_500' },
      gross: { amountMinor: 35_000, currency: 'KGS' },
      purchasedAt: '2020-01-01T08:00:00.000Z',
    },
    reason: 'Bought by mistake.',
    requestedAt: '2020-01-02T08:00:00.000Z',
    coinsLeft: 500,
    eligibility: 'AUTOMATIC',
  };

  it('shows the figures from the server and declines only with a message and a reason', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.endsWith('/decline')) return json(request);
      if (route.includes('/admin/refund-requests')) return json({ items: [request], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    const owner = person({ roles: ['finance'], permissions: ['finance.refund.manage'] });
    renderAs(owner, <RefundRequests />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('T-REF234');
    expect(table).toHaveTextContent('500');
    expect(table).toHaveTextContent('Right to a refund');
    fireEvent.click(screen.getByRole('button', { name: /T-REF234, Aida/ }));
    const sheet = await screen.findByTestId('app-refund-request');
    expect(sheet).toHaveTextContent('Bought by mistake.');
    fireEvent.click(within(sheet).getByTestId('app-refund-request-decline'));
    const dialog = await screen.findByTestId('app-refund-decline');
    const confirm = within(dialog).getByRole('button', { name: 'Decline' });
    expect(confirm).toBeDisabled();
    const [message, reason] = within(dialog).getAllByRole('textbox');
    fireEvent.change(message!, { target: { value: 'The coins were already spent on episodes.' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(reason!, { target: { value: 'Coins of the purchase were used' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ body }) => body)).toEqual([
        {
          message: 'The coins were already spent on episodes.',
          reasonCode: 'SUPPORT_COMPENSATION',
          reasonText: 'Coins of the purchase were used',
        },
      ]),
    );
  });
});
