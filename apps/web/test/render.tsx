import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import { localeFromSegment } from '@/i18n/locales';
import { I18nProvider } from '@/i18n/provider';
import { NAMESPACES, resolveMessages } from '@/i18n/resolve';

/** Renders with the strings, toasts and the query cache that every component may use. */
export function renderApp(ui: ReactElement, segment = 'en'): RenderResult {
  const locale = localeFromSegment(segment)!;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(ui, {
    wrapper: ({ children }) => (
      <I18nProvider locale={locale} messages={resolveMessages(locale.code, NAMESPACES)}>
        <ToastProvider>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </ToastProvider>
      </I18nProvider>
    ),
  });
}
