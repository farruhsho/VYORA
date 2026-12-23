import type { AdminLegalDocumentDetail, AdminTester } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { LegalDocuments } from './LegalDocuments';
import { LegalEditor } from './LegalEditor';
import { missingLocales } from './PublishDialog';
import { Testers } from './Testers';
import { documentState } from './parts';

let search = new URLSearchParams();
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/legal',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined, push: (url: string) => push(url) }),
}));

const draft: AdminLegalDocumentDetail = {
  id: '0192f0c1-0000-7000-8000-0000000000e1',
  docType: 'TERMS',
  version: '1.0',
  isMajorChange: true,
  locale: 'ru',
  title: 'Условия использования',
  effectiveAt: '2026-12-01T00:00:00.000Z',
  publishedAt: null,
  acceptances: 0,
  createdBy: { id: '0192f0c1-0000-7000-8000-0000000000a1', displayName: 'Aida' },
  updatedAt: '2026-12-01T00:00:00.000Z',
  bodyMarkdown: '# Условия\n\nПервый абзац.',
};
const english: AdminLegalDocumentDetail = {
  ...draft,
  id: '0192f0c1-0000-7000-8000-0000000000e2',
  locale: 'en-US',
  title: 'Terms of use',
};
const published: AdminLegalDocumentDetail = {
  ...draft,
  id: '0192f0c1-0000-7000-8000-0000000000e3',
  docType: 'PRIVACY',
  isMajorChange: false,
  version: '1.1',
  publishedAt: '2026-11-01T00:00:00.000Z',
  effectiveAt: '2026-11-01T00:00:00.000Z',
  acceptances: 12,
};
const lawyer = (permissions = ['platform.legal.edit']) =>
  person({ roles: ['owner'], permissions: permissions as never });
const list = (items: object[]) => json({ items, nextCursor: null });
const posts = (calls: { route: string; body?: unknown }[], method = 'POST') =>
  calls.filter(({ route }) => route.startsWith(method)).map(({ body }) => body);

describe('LegalDocuments', () => {
  beforeEach(() => {
    search = new URLSearchParams();
    push.mockReset();
  });

  it('lists the texts with their state, kind of change and language', async () => {
    const calls = stubApi(({ route }) =>
      route.includes('/admin/legal-documents') ? list([draft, published]) : apiError('NOT_FOUND', 404),
    );
    renderAs(lawyer(), <LegalDocuments />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Условия использования');
    expect(table).toHaveTextContent('Draft');
    expect(table).toHaveTextContent('Published');
    expect(table).toHaveTextContent('Major change');
    expect(table).toHaveTextContent('12');
    expect(decodeURIComponent(calls[0]!.route)).not.toContain('isPublished');
  });

  it('sends the filters of the address to the API', async () => {
    search = new URLSearchParams('type=PRIVACY&status=draft&locale=ru');
    const calls = stubApi(() => list([]));
    renderAs(lawyer(), <LegalDocuments />);
    await screen.findByText('No legal texts');
    const route = decodeURIComponent(calls[0]!.route);
    expect(route).toContain('docType=PRIVACY');
    expect(route).toContain('isPublished=false');
    expect(route).toContain('locale=ru');
    expect(screen.getByText('No text matches these filters.')).toBeInTheDocument();
  });

  it('says honestly that nothing is written yet', async () => {
    stubApi(() => list([]));
    renderAs(lawyer(), <LegalDocuments />);
    expect(await screen.findByText('No legal texts')).toBeInTheDocument();
    expect(screen.getByText('Nothing has been written yet. Create the first draft.')).toBeInTheDocument();
  });

  it('creates a draft only with a valid version and opens it', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.includes('/admin/legal-documents')) return json(draft, 201);
      return list([]);
    });
    renderAs(lawyer(), <LegalDocuments />);
    fireEvent.click(await screen.findByTestId('app-legal-new'));
    const dialog = await screen.findByTestId('app-legal-create-dialog');
    fireEvent.change(within(dialog).getByTestId('app-legal-version'), { target: { value: '1' } });
    fireEvent.change(within(dialog).getByTestId('app-legal-title'), { target: { value: 'Условия' } });
    fireEvent.change(within(dialog).getByTestId('app-legal-body'), { target: { value: '# Условия' } });
    fireEvent.click(within(dialog).getByTestId('app-legal-create'));
    expect(await within(dialog).findByText(/two numbers with a dot, for example 2.0\./)).toBeInTheDocument();
    expect(posts(calls)).toEqual([]);
    fireEvent.change(within(dialog).getByTestId('app-legal-version'), { target: { value: '1.0' } });
    fireEvent.click(within(dialog).getByTestId('app-legal-create'));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/admin/legal/${draft.id}`));
    expect(posts(calls)).toEqual([
      expect.objectContaining({
        docType: 'TERMS',
        version: '1.0',
        locale: 'ru',
        title: 'Условия',
        bodyMarkdown: '# Условия',
      }),
    ]);
  });
});

describe('LegalEditor', () => {
  beforeEach(() => {
    push.mockReset();
  });

  const server = (doc: AdminLegalDocumentDetail, others: AdminLegalDocumentDetail[] = []) =>
    stubApi(({ route }) => {
      if (route.includes('/admin/legal-documents/publish'))
        return json({
          documents: [{ ...doc, publishedAt: '2026-12-21T00:00:00.000Z' }],
          missingLocales: [],
          usersToAccept: 7,
        });
      if (route.includes(`/admin/legal-documents/${doc.id}`)) return json(doc);
      if (route.includes('/admin/legal-documents')) return list([doc, ...others]);
      return apiError('NOT_FOUND', 404);
    });

  it('saves only what changed and previews the Markdown', async () => {
    const calls = server(draft);
    renderAs(lawyer(), <LegalEditor documentId={draft.id} />);
    const title = await screen.findByTestId('app-legal-title');
    expect(screen.getByTestId('app-legal-save')).toBeDisabled();
    fireEvent.change(title, { target: { value: 'Условия сервиса' } });
    expect(screen.getByText('There are unsaved changes.')).toBeInTheDocument();
    expect(screen.getByTestId('app-legal-publish')).toBeDisabled();
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    const preview = await screen.findByTestId('app-legal-preview');
    expect(within(preview).getByRole('heading', { level: 2, name: 'Условия' })).toBeInTheDocument();
    expect(preview).toHaveTextContent('Первый абзац.');
    fireEvent.click(screen.getByTestId('app-legal-save'));
    await waitFor(() => expect(posts(calls, 'PATCH')).toEqual([{ title: 'Условия сервиса' }]));
  });

  it('publishes a major version only after the sign-off, naming its languages and the missing ones', async () => {
    const calls = server(draft, [english]);
    renderAs(lawyer(), <LegalEditor documentId={draft.id} />);
    fireEvent.click(await screen.findByTestId('app-legal-publish'));
    const dialog = await screen.findByTestId('app-legal-publish-dialog');
    expect(within(dialog).getByTestId('app-legal-publish-impact')).toHaveTextContent(
      'Every account must accept it before its next purchase, reward or unlock',
    );
    expect(await within(dialog).findByText(/Goes live in 2 languages at once/)).toBeInTheDocument();
    expect(within(dialog).getByText(/No text of this version in:/)).toBeInTheDocument();
    const confirm = within(dialog).getByTestId('app-legal-publish-confirm');
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox'));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(posts(calls)).toEqual([{ docType: 'TERMS', version: '1.0', confirmIrreversible: true }]),
    );
    expect(await screen.findByText('Published. 7 accounts must accept it.')).toBeInTheDocument();
  });

  it('counts the languages of a version from every page of the list, not only the first', async () => {
    const newer = { ...english, id: '0192f0c1-0000-7000-8000-0000000000e9', version: '2.0', locale: 'kk' };
    const calls = stubApi(({ route }) => {
      if (route.includes(`/admin/legal-documents/${draft.id}`)) return json(draft);
      if (route.includes('/admin/legal-documents'))
        return decodeURIComponent(route).includes('cursor=page-2')
          ? list([english])
          : json({ items: [newer, draft], nextCursor: 'page-2' });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(lawyer(), <LegalEditor documentId={draft.id} />);
    fireEvent.click(await screen.findByTestId('app-legal-publish'));
    const dialog = await screen.findByTestId('app-legal-publish-dialog');
    expect(await within(dialog).findByText(/Goes live in 2 languages at once/)).toBeInTheDocument();
    const lists = calls.filter(({ route }) => /\/admin\/legal-documents\?/.test(route));
    expect(lists.some(({ route }) => decodeURIComponent(route).includes('cursor=page-2'))).toBe(true);
  });

  it('shows a published text read-only', async () => {
    server(published);
    renderAs(lawyer(), <LegalEditor documentId={published.id} />);
    expect(await screen.findByText(/This text is published and cannot change/)).toBeInTheDocument();
    expect(screen.queryByTestId('app-legal-save')).toBeNull();
    expect(screen.queryByTestId('app-legal-publish')).toBeNull();
    expect(screen.getByTestId('app-legal-facts')).toHaveTextContent('Accepted by 12 people');
  });

  it('deletes a draft after a confirmation and goes back to the list', async () => {
    const calls = server(draft);
    renderAs(lawyer(), <LegalEditor documentId={draft.id} />);
    fireEvent.click(await screen.findByTestId('app-legal-delete'));
    const dialog = await screen.findByTestId('app-dialog-confirm');
    expect(dialog).toHaveTextContent('deleted for good');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/legal'));
    expect(calls.some(({ route }) => route.startsWith('DELETE') && route.includes(draft.id))).toBe(true);
  });
});

describe('Testers', () => {
  const tester: AdminTester = {
    id: '0192f0c1-0000-7000-8000-0000000000f1',
    user: null,
    email: 'qa@example.com',
    store: 'GOOGLE',
    note: 'Android QA',
    addedBy: { id: '0192f0c1-0000-7000-8000-0000000000a1', displayName: 'Aida' },
    createdAt: '2026-12-01T00:00:00.000Z',
  };

  it('lists the allowlist and lets a reader only read it', async () => {
    stubApi(() => list([tester]));
    renderAs(person({ roles: ['finance'], permissions: ['testing.account.read'] }), <Testers />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('qa@example.com');
    expect(table).toHaveTextContent('Google Play');
    expect(screen.queryByTestId('app-testers-add')).toBeNull();
  });

  it('adds a person by email', async () => {
    const calls = stubApi(({ route }) => (route.startsWith('POST') ? json(tester, 201) : list([])));
    renderAs(person({ roles: ['owner'], permissions: ['testing.account.manage'] }), <Testers />);
    expect(await screen.findByText('No testers')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('app-testers-add'));
    const dialog = await screen.findByTestId('app-testers-add-dialog');
    fireEvent.change(within(dialog).getByTestId('app-testers-email'), {
      target: { value: 'qa@example.com' },
    });
    fireEvent.click(within(dialog).getByTestId('app-testers-add-confirm'));
    await waitFor(() => expect(posts(calls)).toEqual([{ email: 'qa@example.com', store: null }]));
  });
});

describe('helpers', () => {
  it('tells a draft, a scheduled and a published text apart', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z');
    expect(documentState({ publishedAt: null, effectiveAt: '2026-01-01T00:00:00.000Z' }, now)).toBe('DRAFT');
    expect(
      documentState(
        { publishedAt: '2026-12-20T00:00:00.000Z', effectiveAt: '2027-01-20T00:00:00.000Z' },
        now,
      ),
    ).toBe('SCHEDULED');
    expect(
      documentState(
        { publishedAt: '2026-12-20T00:00:00.000Z', effectiveAt: '2026-12-20T00:00:00.000Z' },
        now,
      ),
    ).toBe('PUBLISHED');
  });

  it('names the launch languages without a text', () => {
    const missing = missingLocales([{ locale: 'ru' }, { locale: 'en-US' }]);
    expect(missing).not.toContain('ru');
    expect(missing).toContain('ky');
    expect(missing).toHaveLength(14);
  });
});
