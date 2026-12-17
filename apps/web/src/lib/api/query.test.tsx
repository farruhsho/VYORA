import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { onlineManager, useMutation } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ui/Toast';
import { localeFromSegment } from '@/i18n/locales';
import { I18nProvider } from '@/i18n/provider';
import { NAMESPACES, resolveMessages } from '@/i18n/resolve';
import { stubApi } from '../../../test/network';
import { apiFor } from './client';
import { QueryProvider } from './query';

const api = apiFor({ users: usersRoutes });

function Revoke() {
  const revoke = useMutation({ mutationFn: () => api.users.revokeSession({ params: { sessionId: 's-1' } }) });
  return (
    <button type="button" onClick={() => revoke.mutate()} data-testid="revoke">
      {revoke.status}
    </button>
  );
}

afterEach(() => onlineManager.setOnline(true));

describe('QueryProvider', () => {
  it('fails a write at once without a network and says so, instead of holding it as if it were done', async () => {
    // Every call fails like a lost connection.
    const calls = stubApi(() => undefined);
    const locale = localeFromSegment('en')!;
    render(
      <I18nProvider locale={locale} messages={resolveMessages(locale.code, NAMESPACES)}>
        <ToastProvider>
          <QueryProvider>
            <Revoke />
          </QueryProvider>
        </ToastProvider>
      </I18nProvider>,
    );
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByTestId('revoke'));
    expect(await screen.findByText(/We can't reach the server/)).toBeVisible();
    expect(screen.getByTestId('revoke')).toHaveTextContent('error');
    expect(calls).toHaveLength(1);
  });
});
