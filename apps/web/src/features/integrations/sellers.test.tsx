import type { AdminIntegration } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { VideoSellers } from './VideoSellers';

/** Shaped like a key and made up here. */
const FAKE_KEY = 'fake-key-id-0000:fake-key-secret-1111';
const owner = () =>
  person({ roles: ['owner'], permissions: ['ai.credential.manage', 'ai.budget.edit', 'studio.generate'] });

const field = (name: string, isSecret: boolean, display: string | null = null) => ({
  name,
  isRequired: true,
  isSecret,
  isSet: display !== null,
  display,
  source: 'ADMIN' as const,
});
const seller = (key: string, fields: AdminIntegration['fields']): AdminIntegration => ({
  key,
  status: fields.every(({ isSet }) => isSet) ? 'ACTIVE' : 'AWAITING_CONFIGURATION',
  isTestMode: true,
  fields,
  webhookUrl: null,
  lastCheckedAt: null,
  lastError: null,
  updatedBy: null,
  updatedAt: null,
});
const fal = (display: string | null = null) => seller('fal-ai', [field('apiKey', true, display)]);
const alibaba = () =>
  seller('alibaba-model-studio', [
    field('region', false),
    field('workspaceId', false),
    field('apiKey', true),
  ]);
const budget = (scope: string, limitMicrosUsd: number) => ({
  id: scope,
  scope,
  limitMicrosUsd,
  reservedMicrosUsd: 0,
  spentMicrosUsd: 0,
  version: 1,
});

function api(extra: (call: Call) => Response | undefined = () => undefined, limit = 0) {
  return stubApi((call) => {
    const own = extra(call);
    if (own) return own;
    if (call.route.startsWith('GET /api/v1/ai/budgets')) {
      return json({
        items: [budget('PLATFORM_DAILY', limit), budget('PLATFORM_MONTHLY', limit)],
        nextCursor: null,
      });
    }
    // Another service and the other order, to see that this section sorts and filters by itself.
    if (call.route === 'GET /api/v1/admin/integrations')
      return json({ items: [seller('resend', [field('apiKey', true)]), alibaba(), fal()] });
    return undefined;
  });
}
const cards = async () => {
  await screen.findAllByTestId('app-integration');
  return screen.getAllByTestId('app-integration');
};

describe('VideoSellers', () => {
  it('shows fal.ai first and then Alibaba, each with short lines and official pages (ru)', async () => {
    api();
    renderAs(owner(), <VideoSellers />, 'ru');
    const [first, second, ...rest] = await cards();
    expect(rest).toEqual([]);
    expect(first).toHaveTextContent('fal.ai (HappyWan)');
    expect(second).toHaveTextContent('Alibaba Model Studio (HappyWan)');
    expect(screen.getByText('Достаточно одного продавца. Проще начать с fal.ai.')).toBeVisible();
    // Without a key a card says where the key is, and nothing about what is not there.
    for (const card of [first!, second!]) {
      expect(within(card).queryAllByTestId('app-integration-field')).toEqual([]);
      expect(within(card).queryByRole('button', { name: 'Проверить ключ' })).toBeNull();
      expect(card).not.toHaveTextContent('Интеграция готова');
      expect(card).not.toHaveTextContent('Не задано');
    }
    // One main button, on the simpler of the two; the steps of Alibaba wait behind one press.
    expect(within(first!).getByRole('button', { name: 'Ввести ключ' })).toHaveClass(
      'bg-(--vy-button-primary-bg)',
    );
    expect(within(second!).getByRole('button', { name: 'Ввести ключ' })).toHaveClass(
      'bg-(--vy-button-secondary-bg)',
    );
    expect(within(first!).getByTestId('app-seller-guide')).toBeVisible();
    expect(within(second!).getByTestId('app-seller-guide')).not.toBeVisible();
    expect(within(second!).getByText('Подробнее')).toBeVisible();
    const hosts = within(second!)
      .getAllByRole('link')
      .map((link) => new URL(link.getAttribute('href')!).hostname);
    expect(new Set(hosts)).toEqual(new Set(['www.alibabacloud.com', 'modelstudio.console.alibabacloud.com']));
    for (const link of within(first!).getAllByRole('link')) {
      expect(new URL(link.getAttribute('href')!).hostname).toBe('fal.ai');
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    }
    // Every key of a seller spends real money, so it is never called a test key.
    expect(first).not.toHaveTextContent('Тестовые ключи');
    // This page is on localhost.
    expect(screen.queryByTestId('app-unencrypted-address')).toBeNull();
  });

  it('saves the fal.ai key write-only, checks it at once and shows only the mask (ru)', async () => {
    let live = fal();
    const calls = api(({ route }) => {
      if (route === 'GET /api/v1/admin/integrations') return json({ items: [live] });
      if (route.startsWith('PUT')) return json((live = fal('...1111')));
      if (route.endsWith('/test'))
        return json({ ok: true, latencyMs: 210, message: null, checkedAt: '2026-12-23T09:00:00.000Z' });
      return undefined;
    });
    renderAs(owner(), <VideoSellers />, 'ru');
    fireEvent.click(await screen.findByRole('button', { name: 'Ввести ключ' }));
    const dialog = await screen.findByTestId('app-configure-integration');
    const input = within(dialog).getByLabelText(/Ключ API/);
    expect(input).toHaveAttribute('type', 'password');
    expect(dialog).toHaveTextContent('Create Key');
    fireEvent.change(input, { target: { value: ` ${FAKE_KEY} ` } });
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByTestId('app-integration-test')).toHaveTextContent('Ключ принят');
    await waitFor(() => expect(screen.getByTestId('app-integration')).toHaveTextContent('...1111'));
    expect(document.body.innerHTML).not.toContain(FAKE_KEY);
    const write = calls.find(({ route }) => route.startsWith('PUT'))!;
    expect(write.route).toBe('PUT /api/v1/admin/integrations/fal-ai/credentials');
    expect(write.body).toEqual({ values: { apiKey: FAKE_KEY } });
  });

  it('shows the values and the check of a seller that has a key, and hurries nobody to the other one (ru)', async () => {
    const half = seller('alibaba-model-studio', [
      field('region', false, 'ap-southeast-1'),
      field('workspaceId', false),
      field('apiKey', true),
    ]);
    api(({ route }) =>
      route === 'GET /api/v1/admin/integrations' ? json({ items: [half, fal()] }) : undefined,
    );
    renderAs(owner(), <VideoSellers />, 'ru');
    const [first, second] = await cards();
    expect(
      within(second!)
        .getAllByTestId('app-integration-field')
        .map((row) => row.dataset.name),
    ).toEqual(['region', 'workspaceId', 'apiKey']);
    expect(second).toHaveTextContent('Не задано');
    expect(within(second!).getByRole('button', { name: 'Проверить ключ' })).toBeDisabled();
    expect(within(first!).getByRole('button', { name: 'Ввести ключ' })).toHaveClass(
      'bg-(--vy-button-secondary-bg)',
    );
  });

  it('starts Alibaba in Singapore and names the field that was refused (ru)', async () => {
    const calls = api(({ route }) =>
      route.startsWith('PUT')
        ? apiError('VALIDATION_FAILED', 422, {
            details: [{ path: 'values.workspaceId', code: 'custom', message: 'x' }],
          })
        : undefined,
    );
    renderAs(owner(), <VideoSellers />, 'ru');
    const [, second] = await cards();
    fireEvent.click(within(second!).getByRole('button', { name: 'Ввести ключ' }));
    const dialog = await screen.findByTestId('app-configure-integration');
    expect(within(dialog).getByRole('combobox', { name: /Регион/ })).toHaveValue('Сингапур');
    fireEvent.change(within(dialog).getByLabelText(/Workspace ID/), { target: { value: 'https://x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить и проверить' }));
    expect(await within(dialog).findByText(/Нужен только сам ID/)).toBeInTheDocument();
    expect(calls.find(({ route }) => route.startsWith('PUT'))!.body).toEqual({
      values: { region: 'ap-southeast-1', workspaceId: 'https://x' },
    });
  });

  it('says that the limits are still 0, and links to them (ru)', async () => {
    api();
    renderAs(owner(), <VideoSellers />, 'ru');
    const line = await screen.findByTestId('app-limits-line');
    expect(line).toHaveTextContent('Платная съёмка закрыта');
    expect(within(line).getByRole('link', { name: 'Задать лимит' })).toHaveAttribute(
      'href',
      '/admin/ai/settings',
    );
  });

  it('shows the limits and the way to the studio when both are set (ru)', async () => {
    api(undefined, 5_000_000);
    renderAs(owner(), <VideoSellers />, 'ru');
    const line = await screen.findByTestId('app-limits-line');
    expect(line).toHaveTextContent('Лимит: 5,00 $ в день и 5,00 $ в месяц. Сегодня потрачено 0,00 $.');
    expect(within(line).getByRole('link', { name: 'Снять клип' })).toHaveAttribute(
      'href',
      '/studio/generate',
    );
  });
});
