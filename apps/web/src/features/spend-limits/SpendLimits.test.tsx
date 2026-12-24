import { HEADERS } from '@platform/contracts/dist/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { limitFrom, limitParts, limitText } from './limits';
import { SpendLimits } from './SpendLimits';

const owner = () =>
  person({ roles: ['owner'], permissions: ['ai.budget.edit', 'ai.credential.manage', 'studio.generate'] });
const budget = (scope: string, change: object = {}) => ({
  id: scope,
  scope,
  limitMicrosUsd: 0,
  reservedMicrosUsd: 0,
  spentMicrosUsd: 0,
  version: 3,
  ...change,
});

function api(
  day = budget('PLATFORM_DAILY'),
  month = budget('PLATFORM_MONTHLY'),
  put?: (call: Call) => Response,
) {
  const live = { day, month };
  return stubApi((call) => {
    if (call.route.startsWith('GET /api/v1/ai/budgets'))
      return json({ items: [live.month, live.day], nextCursor: null });
    if (call.route !== 'PUT /api/v1/admin/ai/budgets') return undefined;
    if (put) return put(call);
    const { scope, limitMicrosUsd } = call.body as { scope: string; limitMicrosUsd: number };
    const saved = { ...(scope === 'PLATFORM_DAILY' ? live.day : live.month), limitMicrosUsd, version: 4 };
    if (scope === 'PLATFORM_DAILY') live.day = saved;
    else live.month = saved;
    return json(saved);
  });
}

describe('SpendLimits', () => {
  it('starts at 0 and says that nothing paid starts until both limits are set (ru)', async () => {
    api();
    renderAs(owner(), <SpendLimits />, 'ru');
    expect(await screen.findByTestId('app-limits-closed')).toHaveTextContent(
      'Пока оба лимита не заданы, ничего платного не запустится',
    );
    expect(screen.getByTestId('app-limit-PLATFORM_DAILY')).toHaveTextContent('0,00 $');
    expect(screen.getAllByRole('button', { name: /^Задать лимит/ })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Ключи продавцов' })).toHaveAttribute(
      'href',
      '/admin/settings?tab=integrations',
    );
    expect(screen.getByRole('link', { name: 'Снять клип' })).toHaveAttribute('href', '/studio/generate');
  });

  it('shows what is spent, on hold and left (ru)', async () => {
    api(
      budget('PLATFORM_DAILY', {
        limitMicrosUsd: 5_000_000,
        spentMicrosUsd: 1_250_000,
        reservedMicrosUsd: 125_000,
      }),
      budget('PLATFORM_MONTHLY', { limitMicrosUsd: 30_000_000, spentMicrosUsd: 31_000_000 }),
    );
    renderAs(owner(), <SpendLimits />, 'ru');
    const day = await screen.findByTestId('app-limit-PLATFORM_DAILY');
    expect(within(day).getByTestId('app-limit-spent')).toHaveTextContent('Потрачено1,25 $');
    expect(within(day).getByTestId('app-limit-reserved')).toHaveTextContent('Отложено0,13 $');
    expect(within(day).getByTestId('app-limit-left')).toHaveTextContent('Осталось3,62 $');
    // A limit that was lowered below what is spent leaves nothing, not a negative amount.
    const month = screen.getByTestId('app-limit-PLATFORM_MONTHLY');
    expect(within(month).getByTestId('app-limit-left')).toHaveTextContent('Осталось0,00 $');
    expect(screen.queryByTestId('app-limits-closed')).toBeNull();
  });

  it.each([
    [{ limitMicrosUsd: 60_000_000, spentMicrosUsd: 16_463_000, reservedMicrosUsd: 0 }, [16.47, 0, 43.53]],
    [
      { limitMicrosUsd: 60_000_000, spentMicrosUsd: 16_463_000, reservedMicrosUsd: 134_400 },
      [16.47, 0.13, 43.4],
    ],
    [{ limitMicrosUsd: 5_000_000, spentMicrosUsd: 1_250_000, reservedMicrosUsd: 0 }, [1.25, 0, 3.75]],
    // Less than a cent is spent: it is not hidden, and not counted twice.
    [{ limitMicrosUsd: 5_000_000, spentMicrosUsd: 100, reservedMicrosUsd: 100 }, [0.01, 0, 4.99]],
  ])('adds up in cents to the limit: %j', (budget, shown) => {
    const { spent, reserved, left } = limitParts(budget);
    expect([spent, reserved, left].map((micros) => micros / 1_000_000)).toEqual(shown);
    expect(spent + reserved + left).toBe(budget.limitMicrosUsd);
    // What is left is never shown higher than it is.
    expect(left).toBeLessThanOrEqual(
      budget.limitMicrosUsd - budget.spentMicrosUsd - budget.reservedMicrosUsd,
    );
  });

  it('saves an amount with a comma, its version and a note for the audit log (ru)', async () => {
    const calls = api();
    renderAs(owner(), <SpendLimits />, 'ru');
    fireEvent.click(await screen.findByRole('button', { name: 'Задать лимит: Лимит на день' }));
    const dialog = await screen.findByTestId('app-edit-limit');
    const amount = within(dialog).getByLabelText('Сумма в долларах');
    const save = within(dialog).getByRole('button', { name: 'Сохранить' });
    expect(save).toBeDisabled();
    fireEvent.change(amount, { target: { value: 'пять' } });
    expect(dialog).toHaveTextContent('Введите сумму, например 5 или 12,50.');
    fireEvent.change(amount, { target: { value: '12,50' } });
    fireEvent.click(save);
    expect(await screen.findByText('Лимит сохранён: 12,50 $.')).toBeInTheDocument();
    const put = calls.find(({ route }) => route.startsWith('PUT'))!;
    expect(put.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    expect(put.body).toEqual({
      scope: 'PLATFORM_DAILY',
      limitMicrosUsd: 12_500_000,
      version: 3,
      reasonCode: 'OTHER',
      reasonText: 'Владелец задал лимит расходов на платное видео.',
    });
    // The other limit is still missing, so the page still says that nothing starts.
    await waitFor(() =>
      expect(screen.getByTestId('app-limits-closed')).toHaveTextContent('Осталось задать лимит на месяц'),
    );
  });

  it('says what a lower limit does to waiting takes, and only when it is lower (ru)', async () => {
    api(budget('PLATFORM_DAILY', { limitMicrosUsd: 5_000_000 }), budget('PLATFORM_MONTHLY'));
    renderAs(owner(), <SpendLimits />, 'ru');
    fireEvent.click(await screen.findByRole('button', { name: /Лимит на день/ }));
    const dialog = await screen.findByTestId('app-edit-limit');
    const amount = within(dialog).getByLabelText('Сумма в долларах');
    fireEvent.change(amount, { target: { value: '6' } });
    expect(within(dialog).queryByText(/не помещаются в новый лимит, не отправятся/)).toBeNull();
    fireEvent.change(amount, { target: { value: '2' } });
    expect(within(dialog).getByText(/не помещаются в новый лимит, не отправятся/)).toBeVisible();
  });

  it('keeps the price rule in sight and the counting behind one press (ru)', async () => {
    api();
    renderAs(owner(), <SpendLimits />, 'ru');
    expect(
      await screen.findByText('Сколько можно потратить на съёмку. Лимит 0 $ её закрывает.'),
    ).toBeVisible();
    const note = await screen.findByText(/^«Отложено»/);
    expect(note).not.toBeVisible();
    // jsdom has no press on a summary, so the element is opened as the browser would do it.
    const more = note.closest('details')!;
    expect(within(more).getByText('Как это считается')).toBeVisible();
    more.open = true;
    expect(note).toBeVisible();
  });

  it('the month is not explained with the day (ru)', async () => {
    api();
    renderAs(owner(), <SpendLimits />, 'ru');
    fireEvent.click(await screen.findByRole('button', { name: /^Задать лимит.*месяц/ }));
    const dialog = await screen.findByTestId('app-edit-limit');
    expect(dialog).toHaveTextContent('дальше каждый месяц');
    expect(dialog).not.toHaveTextContent('каждый день');
  });

  it('keeps the dialog and explains a refusal', async () => {
    api(undefined, undefined, () => apiError('VERSION_CONFLICT', 409));
    renderAs(owner(), <SpendLimits />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set a limit: Limit per month' }));
    const dialog = await screen.findByTestId('app-edit-limit');
    fireEvent.change(within(dialog).getByLabelText('Amount in US dollars'), { target: { value: '30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('reads amounts as people write them', () => {
    expect(limitFrom('20')).toBe(20_000_000);
    expect(limitFrom('0')).toBe(0);
    expect(limitFrom('-5')).toBeNull();
    expect(limitFrom('2000000')).toBeNull();
    expect(limitText(12_500_000)).toBe('12.5');
  });
});
