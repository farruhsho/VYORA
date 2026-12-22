import type { LanguageSettings, PermissionName } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { Languages } from './Languages';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/languages',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
}));

const PERMISSIONS: PermissionName[] = ['platform.languages.edit'];
const techAdmin = () => person({ roles: ['tech_admin'], permissions: PERMISSIONS });

const language = (change: Partial<LanguageSettings>): LanguageSettings => ({
  code: 'ky',
  englishName: 'Kyrgyz',
  nativeName: 'Кыргызча',
  script: 'Cyrl',
  direction: 'LTR',
  isUiLocale: true,
  isContentLanguage: true,
  enabled: true,
  sortOrder: 13,
  maxReadingCps: 20,
  uiCompletenessPct: null,
  hasFont: null,
  publishedTrackCount: 0,
  originalSeriesCount: 0,
  audioSeriesCount: 0,
  subtitleSeriesCount: 0,
  updatedAt: '2026-12-18T08:00:00.000Z',
  ...change,
});
const RU = language({
  code: 'ru',
  englishName: 'Russian',
  nativeName: 'Русский',
  sortOrder: 2,
  publishedTrackCount: 24,
  originalSeriesCount: 3,
  audioSeriesCount: 2,
  subtitleSeriesCount: 2,
});
const KO = language({
  code: 'ko',
  englishName: 'Korean',
  nativeName: '한국어',
  isUiLocale: false,
  enabled: false,
});
const KY = language({});

beforeEach(() => {
  search = new URLSearchParams();
});

describe('languages (A08)', () => {
  it('lists each language with the titles that use it, in Russian', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/languages' ? json({ items: [RU, KY, KO] }) : apiError('NOT_FOUND', 404),
    );
    renderAs(techAdmin(), <Languages />, 'ru');
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Русский');
    expect(table).toHaveTextContent('оригинал: 3 · озвучка: 2 · субтитры: 2');
    expect(table).toHaveTextContent('24');
    // The founder decides on new languages; the screen says so.
    expect(screen.getByText(/решает основатель/)).toBeInTheDocument();
    // The phone gets a card per language with the same facts.
    expect(screen.getAllByTestId('app-language-card')).toHaveLength(3);
  });

  it('turns a language off only with a reason, and on without one', async () => {
    const calls = stubApi(({ route, body }) => {
      if (route === 'GET /api/v1/admin/languages') return json({ items: [KY, KO] });
      if (route === 'PATCH /api/v1/admin/languages/ky') return json({ ...KY, ...(body as object) });
      if (route === 'PATCH /api/v1/admin/languages/ko') return json({ ...KO, ...(body as object) });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(techAdmin(), <Languages />);
    const table = await screen.findByRole('table');
    const kyRow = within(table).getByText('Кыргызча').closest('tr')!;
    fireEvent.click(within(kyRow).getByRole('switch', { name: 'Audio and subtitles' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Turn off' });
    expect(confirm).toBeDisabled();
    expect(calls.some(({ route }) => route.startsWith('PATCH'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Other' }));
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Nobody dubs Kyrgyz yet' } });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.some(({ route }) => route === 'PATCH /api/v1/admin/languages/ky')).toBe(true),
    );
    expect(calls.find(({ route }) => route === 'PATCH /api/v1/admin/languages/ky')!.body).toEqual({
      isContentLanguage: false,
      reasonCode: 'OTHER',
      reasonText: 'Nobody dubs Kyrgyz yet',
    });

    // The change carries an idempotency key made when it started.
    expect(
      calls.find(({ route }) => route === 'PATCH /api/v1/admin/languages/ky')!.headers.get('idempotency-key'),
    ).toMatch(/^[0-9a-f-]{36}$/);
    // The interface switch is shown only: the founder decides (U-12).
    const koRow = within(table).getByText('한국어').closest('tr')!;
    expect(within(koRow).getByRole('switch', { name: 'Interface' })).toBeDisabled();
    // Turning a language on asks for no reason.
    fireEvent.click(within(koRow).getByRole('switch', { name: 'On' }));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === 'PATCH /api/v1/admin/languages/ko')).toBe(true),
    );
  });

  it('locks in advance what the server keeps on, and says why', async () => {
    const DE = language({ code: 'de', englishName: 'German', nativeName: 'Deutsch', publishedTrackCount: 1 });
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/languages' ? json({ items: [RU, DE, KY] }) : apiError('NOT_FOUND', 404),
    );
    renderAs(techAdmin(), <Languages />);
    const table = await screen.findByRole('table');
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    for (const name of ['On', 'Audio and subtitles', 'Interface']) {
      expect(within(row('Русский')).getByRole('switch', { name })).toBeDisabled();
      expect(within(row('Deutsch')).getByRole('switch', { name })).toBeDisabled();
    }
    expect(within(row('Русский')).getAllByText(/every text falls back to them/)[0]).toBeVisible();
    expect(within(row('Deutsch')).getAllByText(/Used in titles/)[0]).toBeVisible();
    // An unused language can be turned off; only its interface switch waits for the founder.
    expect(within(row('Кыргызча')).getByRole('switch', { name: 'On' })).toBeEnabled();
    expect(within(row('Кыргызча')).getByRole('switch', { name: 'Interface' })).toBeDisabled();
  });

  it('explains a refusal that came after the list was loaded', async () => {
    stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/languages') return json({ items: [KY] });
      if (route === 'PATCH /api/v1/admin/languages/ky')
        return apiError('INVALID_STATE', 409, { details: { currentState: 'IN_USE' } });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(techAdmin(), <Languages />);
    const table = await screen.findByRole('table');
    fireEvent.click(within(table).getByRole('switch', { name: 'On' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Other' }));
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Testing the in-use rule' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByText(/Titles use this language/)).toBeVisible();
  });

  it('shows an honest empty result for a filter', async () => {
    search = new URLSearchParams('q=zz');
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/languages' ? json({ items: [RU, KY] }) : apiError('NOT_FOUND', 404),
    );
    renderAs(techAdmin(), <Languages />);
    expect(await screen.findByText('No language matches')).toBeInTheDocument();
  });
});
