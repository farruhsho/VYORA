import type { AnalyticsViewerFunnel, ViewerFunnelCounts } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { PHONE } from '@/lib/utils/useMediaQuery';
import { FunnelScreen } from './FunnelScreen';

const { address } = vi.hoisted(() => ({ address: { search: '', replace: vi.fn() } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/funnel',
  useSearchParams: () => new URLSearchParams(address.search),
  useRouter: () => ({ replace: address.replace, push: vi.fn() }),
}));

const SERIES = '01a291e5-71ac-7536-8b36-b4ad08b78f1f';
const OWNER = person({ roles: ['owner'], permissions: ['analytics.platform.read', 'finance.report.read'] });
const NONE: ViewerFunnelCounts = {
  visitors: 0,
  startedFirst: 0,
  finishedFirst: 0,
  reachedLocked: 0,
  opened: 0,
  openedByAd: 0,
  openedByCoins: 0,
  openedByPlan: 0,
  signedUp: 0,
  startedPayment: 0,
  paid: 0,
};
const TOTAL: ViewerFunnelCounts = {
  visitors: 400,
  startedFirst: 200,
  finishedFirst: 100,
  reachedLocked: 40,
  opened: 20,
  openedByAd: 18,
  openedByCoins: 3,
  openedByPlan: 1,
  signedUp: 10,
  startedPayment: 3,
  paid: 1,
};
const report = (change: Partial<AnalyticsViewerFunnel> = {}): AnalyticsViewerFunnel => ({
  meta: {
    from: '2026-12-16',
    to: '2026-12-22',
    timeZone: 'UTC',
    includesTest: false,
    generatedAt: '2026-12-22T10:00:00.000Z',
    dataUntil: null,
    money: 'SHOWN',
  },
  groupBy: 'DAY',
  total: TOTAL,
  rows: [{ key: '2026-12-20', label: null, ...TOTAL }],
  unlinkedVisits: 0,
  ...change,
});
const CATALOG = {
  items: [
    { id: SERIES, slug: 'ранг-пепел-4bf3rz', title: 'РАНГ: ПЕПЕЛ', contentType: 'SERIES', episodeCount: 3 },
    {
      id: SERIES.replace(/.$/, '0'),
      slug: 'голос-zbcpf4',
      title: 'Голос',
      contentType: 'FILM',
      episodeCount: 1,
    },
  ],
  nextCursor: null,
  totalCount: 2,
};
const serve = (answer: AnalyticsViewerFunnel | ((url: URL) => AnalyticsViewerFunnel)): Call[] =>
  stubApi(({ route }) => {
    const url = new URL(route.split(' ')[1]!, 'http://x.example');
    if (url.pathname === '/api/v1/catalog/series') return json(CATALOG);
    if (url.pathname === '/api/v1/admin/analytics/viewer-funnel')
      return json(typeof answer === 'function' ? answer(url) : answer);
    return undefined;
  });
const asked = (calls: Call[]) =>
  calls
    .filter(({ route }) => route.includes('/viewer-funnel'))
    .map(({ route }) => Object.fromEntries(new URL(route.split(' ')[1]!, 'http://x.example').searchParams));
const steps = async () => {
  const table = await screen.findByRole('table', { name: 'Все шаги' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent!.replace(/\s/g, ' '));
};

beforeEach(() => {
  address.search = '';
  address.replace.mockReset();
});

describe('the funnel of the owner', () => {
  it('lists every step with the people and their part of all new people', async () => {
    const calls = serve(report());
    renderAs(OWNER, <FunnelScreen />, 'ru');
    expect(await steps()).toEqual([
      'Новые люди400100 %',
      'Начали 1-ю серию20050 %',
      'Досмотрели 1-ю серию10025 %',
      'Дошли до закрытой серии4010 %',
      'Открыли закрытую серию205 %',
      'за рекламу185 %',
      'за монеты30,8 %',
      'по подписке10,3 %',
      'Создали аккаунт103 %',
      'Начали оплату30,8 %',
      'Оплатили10,3 %',
    ]);
    expect(asked(calls)[0]).toMatchObject({ groupBy: 'DAY' });
    // Seven days, today included, in the days of the reader.
    const { from, to } = asked(calls)[0]!;
    expect((Date.parse(to!) - Date.parse(from!)) / 86_400_000).toBe(6);
  });

  it('hides payments from whoever may not see them, instead of showing zero', async () => {
    const hidden = { ...TOTAL, startedPayment: null, paid: null };
    serve(report({ total: hidden, rows: [{ key: '2026-12-20', label: null, ...hidden }] }));
    renderAs(
      person({ roles: ['analyst'], permissions: ['analytics.platform.read'] }),
      <FunnelScreen />,
      'ru',
    );
    expect((await steps()).join()).not.toContain('плат');
    expect(screen.queryByRole('columnheader', { name: 'Оплатили' })).toBeNull();
  });

  it('says plainly that nobody came, and still offers a link for a clip', async () => {
    serve(report({ total: NONE, rows: [] }));
    renderAs(OWNER, <FunnelScreen />, 'ru');
    expect(await screen.findByText('За эти дни новых людей не было')).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/без согласия на статистику/)).toBeNull();
    expect(screen.getByText('Ссылка под клип')).toBeVisible();
  });

  it('does not offer the visits without consent as more people', async () => {
    serve(report({ unlinkedVisits: 2 }));
    renderAs(OWNER, <FunnelScreen />, 'ru');
    expect(await screen.findByText(/^2 захода были без согласия на статистику/)).toHaveTextContent(
      'Новые люди среди них уже посчитаны, с источником «Неизвестно»',
    );
  });

  it('opens a source by day and keeps the period', async () => {
    address.search = 'days=30&by=SOURCE';
    const calls = serve(
      report({
        groupBy: 'SOURCE',
        rows: [
          { key: 'tiktok', label: null, ...TOTAL },
          { key: 'unknown', label: null, ...NONE, visitors: 1 },
        ],
      }),
    );
    renderAs(OWNER, <FunnelScreen />, 'ru');
    const table = await screen.findByRole('table', { name: 'Откуда' });
    expect(within(table).getByText('Неизвестно')).toBeVisible();
    fireEvent.click(within(table).getByRole('button', { name: /tiktok/ }));
    expect(asked(calls)[0]).toMatchObject({ groupBy: 'SOURCE' });
    expect(address.replace).toHaveBeenCalledWith('/admin/funnel?days=30&source=tiktok', { scroll: false });
  });

  it('names the title it is limited to, and lets go of it', async () => {
    address.search = `series=${SERIES}`;
    serve((url) =>
      report({
        groupBy: url.searchParams.get('groupBy') as 'DAY',
        rows:
          url.searchParams.get('groupBy') === 'SERIES'
            ? [{ key: SERIES, label: 'РАНГ: ПЕПЕЛ', ...TOTAL }]
            : [{ key: '2026-12-20', label: null, ...TOTAL }],
      }),
    );
    renderAs(OWNER, <FunnelScreen />, 'ru');
    const remove = await screen.findByRole('button', { name: /Тайтл: РАНГ: ПЕПЕЛ/ });
    fireEvent.click(remove);
    expect(address.replace).toHaveBeenCalledWith('/admin/funnel', { scroll: false });
  });

  it('says how many people opened no title, and lists only titles that can be opened', async () => {
    address.search = 'by=SERIES';
    serve(
      report({
        groupBy: 'SERIES',
        rows: [
          { key: null, label: null, ...NONE, visitors: 365 },
          { key: SERIES, label: 'РАНГ: ПЕПЕЛ', ...TOTAL },
        ],
      }),
    );
    renderAs(OWNER, <FunnelScreen />, 'ru');
    expect(await screen.findByText('365 человек не открыли ни одного тайтла.')).toBeVisible();
    const table = screen.getByRole('table', { name: 'Тайтлы' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    fireEvent.click(within(table).getByRole('button', { name: /РАНГ: ПЕПЕЛ/ }));
    expect(address.replace).toHaveBeenCalledWith(`/admin/funnel?series=${SERIES}`, { scroll: false });
  });

  it('shows every step of a day at once on a phone, without a wide table', async () => {
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...wide(query), matches: query === PHONE })) as typeof wide;
    try {
      serve(report());
      renderAs(OWNER, <FunnelScreen />, 'ru');
      const list = await screen.findByRole('list', { name: 'Дни' });
      const card = within(list).getByRole('listitem').textContent!.replace(/\s+/g, ' ');
      expect(card).toContain('Новые: 400');
      expect(card).toContain('Начали 1-ю 200 50 %');
      expect(card).toContain('Оплатили 1 0,3 %');
      expect(screen.queryByRole('table', { name: 'Дни' })).toBeNull();
    } finally {
      window.matchMedia = wide;
    }
  });

  it('shows an error with a way to try again', async () => {
    let fail = true;
    stubApi(({ route }) => {
      if (route.includes('/catalog/series')) return json(CATALOG);
      return fail ? json({ error: { code: 'INTERNAL', message: 'x' } }, 500) : json(report());
    });
    renderAs(OWNER, <FunnelScreen />, 'ru');
    const retry = await screen.findByRole('button', { name: /Повторить|Попробовать/ });
    fail = false;
    fireEvent.click(retry);
    expect(await steps()).toHaveLength(11);
  });
});

describe('the link for a clip', () => {
  const pick = async (field: string, option: string) => {
    fireEvent.click(await screen.findByRole('combobox', { name: new RegExp(field) }));
    fireEvent.click(await screen.findByRole('option', { name: option }));
  };

  it('opens the chosen episode and names the clip', async () => {
    serve(report());
    renderAs(OWNER, <FunnelScreen />, 'ru');
    expect(screen.queryByLabelText('Готовая ссылка')).toBeNull();
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Тайтл/ })).toBeEnabled());
    await pick('Тайтл', 'РАНГ: ПЕПЕЛ');
    await pick('Серия', '2');
    await pick('Где выложен клип', 'Instagram Reels');
    fireEvent.change(screen.getByLabelText('Название клипа'), { target: { value: 'Лестница 1' } });
    const link = new URL((screen.getByLabelText('Готовая ссылка') as HTMLTextAreaElement).value);
    expect(link.pathname).toBe('/s/4bf3rz/2');
    expect(Object.fromEntries(link.searchParams)).toEqual({
      utm_source: 'instagram',
      utm_medium: 'clip',
      utm_campaign: 'лестница-1',
    });
  });

  it('asks for no episode of a film, and helps where the browser does not copy', async () => {
    serve(report());
    renderAs(OWNER, <FunnelScreen />, 'ru');
    await pick('Тайтл', 'Голос');
    expect(screen.queryByRole('combobox', { name: /^Серия/ })).toBeNull();
    expect((screen.getByLabelText('Готовая ссылка') as HTMLTextAreaElement).value).toContain('/s/zbcpf4/1?');
    // jsdom has no clipboard, like a page on plain http.
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать' }));
    expect(await screen.findByText(/Нажмите на ссылку и скопируйте её сами/)).toBeInTheDocument();
  });
});
