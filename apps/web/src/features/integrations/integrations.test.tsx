import type { AdminIntegration } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { Integrations } from './Integrations';

const SECRET = 'sk_test_never_shown_4711';
const owner = () => person({ roles: ['owner'], permissions: ['platform.payment_provider.manage'] });

const gateway = (change: Partial<AdminIntegration> = {}): AdminIntegration => ({
  key: 'gateway-freedom-pay',
  status: 'AWAITING_CONFIGURATION',
  isTestMode: true,
  fields: [
    { name: 'secretKey', isRequired: true, isSecret: true, isSet: false, display: null, source: 'ADMIN' },
  ],
  webhookUrl: 'https://api.example.test/api/v1/billing/webhooks/freedom-pay',
  lastCheckedAt: null,
  lastError: null,
  updatedBy: null,
  updatedAt: null,
  ...change,
});

describe('Integrations', () => {
  it('saves a credential write-only, tests it at once and shows the result, never the value', async () => {
    let live = gateway();
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET')) return json({ items: [live] });
      if (route.startsWith('PUT')) {
        live = gateway({
          status: 'SANDBOX',
          fields: [{ ...live.fields[0]!, isSet: true, display: '...4711' }],
        });
        return json(live);
      }
      if (route.endsWith('/test')) {
        live = gateway({ ...live, status: 'ACTIVE', lastCheckedAt: '2026-12-18T09:00:00.000Z' });
        return json({ ok: true, latencyMs: 182, message: null, checkedAt: '2026-12-18T09:00:00.000Z' });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <Integrations />);
    const card = await screen.findByTestId('app-integration');
    expect(card).toHaveTextContent('Bank gateway Freedom Pay');
    expect(card).toHaveTextContent('Awaiting configuration');
    expect(card).toHaveTextContent('Nothing is sent to this service until they are entered.');
    expect(within(card).getByRole('button', { name: 'Test connection' })).toBeDisabled();

    fireEvent.click(within(card).getByRole('button', { name: 'Enter credentials' }));
    const dialog = await screen.findByTestId('app-configure-integration');
    const field = within(dialog).getByLabelText(/Secret key/);
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.change(field, { target: { value: SECRET } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save and test' }));

    expect(await screen.findByTestId('app-integration-test')).toHaveTextContent(
      'Connected, answered in 182 ms',
    );
    await waitFor(() => expect(screen.getByTestId('app-integration')).toHaveTextContent('...4711'));
    expect(screen.getByTestId('app-integration')).toHaveTextContent('Connected');
    expect(document.body.textContent).not.toContain(SECRET);
    const writes = calls.filter(({ route }) => !route.startsWith('GET'));
    expect(writes.map(({ route }) => route)).toEqual([
      'PUT /api/v1/admin/integrations/gateway-freedom-pay/credentials',
      'POST /api/v1/admin/integrations/gateway-freedom-pay/test',
    ]);
    expect(writes[0]!.body).toEqual({ values: { secretKey: SECRET } });
  });

  it('says plainly when a service has no free connection test yet', async () => {
    const set = gateway({
      key: 'google-sign-in',
      status: 'SANDBOX',
      fields: [
        {
          name: 'clientIds',
          isRequired: true,
          isSecret: false,
          isSet: true,
          display: 'abc.apps',
          source: 'ADMIN',
        },
      ],
      webhookUrl: null,
    });
    stubApi(({ route }) =>
      route.startsWith('GET')
        ? json({ items: [set] })
        : json({
            ok: false,
            latencyMs: null,
            message: 'No free test',
            checkedAt: '2026-12-18T09:00:00.000Z',
          }),
    );
    renderAs(
      person({ roles: ['tech_admin'], permissions: ['platform.integration.manage'] }),
      <Integrations />,
    );
    expect(await screen.findByTestId('app-integration-field')).toHaveTextContent('Client IDs');
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    const result = await screen.findByTestId('app-integration-test');
    expect(result).toHaveTextContent('Saved. This service has no free connection test yet.');
    expect(result).toHaveTextContent('Whether the service accepts them shows when it is first used.');
    // The English text of the API is for the logs.
    expect(result).not.toHaveTextContent('No free test');
  });

  it('offers no change to someone who may only read the list', async () => {
    stubApi(() => json({ items: [gateway({ status: 'ACTIVE' })] }));
    renderAs(
      person({ roles: ['tech_admin'], permissions: ['platform.integration.manage'] }),
      <Integrations />,
    );
    const card = await screen.findByTestId('app-integration');
    expect(within(card).queryByRole('button')).toBeNull();
  });
});
