import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { setOnline } from '../../../test/offline';
import { renderApp } from '../../../test/render';
import { ADMIN_MENU, visibleGroups } from '@/config/nav';
import { localeFromSegment } from '@/i18n/locales';
import { I18nProvider } from '@/i18n/provider';
import { NAMESPACES, resolveMessages } from '@/i18n/resolve';
import { SessionProvider } from '@/lib/session/provider';
import { person, renderAs } from '@/features/account/testing';
import { StaffFrame } from './StaffFrame';
import { StaffShell } from './StaffShell';
import { MENU_GROUPS_KEY } from './useMenuGroups';
import { ViewerFrame } from './ViewerFrame';

const visit = (offline = false) =>
  renderApp(
    <SessionProvider hasSession={false} hasGuest={false} allowGuest>
      <ViewerFrame offline={offline}>
        <h1>Catalog</h1>
      </ViewerFrame>
    </SessionProvider>,
  );

describe('StaffFrame', () => {
  type Permissions = NonNullable<Parameters<typeof person>[0]>['permissions'];
  const OWNER: Permissions = [
    'finance.report.read',
    'ai.spend.approve',
    'studio.project.read',
    'studio.generate',
    'content.edit',
    'platform.settings.edit',
    'ai.budget.edit',
  ];
  const show = (app: 'studio' | 'admin', permissions: Permissions, path = '/admin') => {
    window.history.replaceState(null, '', path);
    stubApi(() => undefined);
    return renderAs(
      person({ roles: ['owner'] as never, permissions }),
      <StaffFrame app={app} environment="DEV">
        <h1>Page</h1>
      </StaffFrame>,
      'ru',
    );
  };
  const group = (name: string) => screen.getByRole('button', { name });
  const inMenu = () =>
    within(screen.getByRole('navigation', { name: 'Управление' }))
      .getAllByRole('link')
      .map((link) => link.textContent);

  beforeEach(() => localStorage.clear());
  afterEach(() => window.history.replaceState(null, '', '/en'));

  it('starts the admin menu with four entries in words and keeps the groups closed', () => {
    show('admin', OWNER);
    expect(inMenu()).toEqual(['Панель', 'Согласования', 'Мои сериалы', 'Снять клип']);
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'false');
    // Their way out of the area is never inside a group.
    for (const name of ['Студия', 'Вход и устройства', 'Сайт для зрителей']) {
      expect(screen.getByRole('link', { name })).toBeVisible();
    }
  });

  it('offers the studio shortcuts only to somebody who may use them', () => {
    show('admin', ['ai.budget.edit', 'ai.spend.approve']);
    expect(inMenu()).toEqual(['Согласования']);
  });

  it('opens the group of the open page, and lets a person close it', () => {
    show('admin', OWNER, '/admin/ai/settings');
    const ai = group('ИИ');
    expect(ai).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Лимиты расходов на ИИ' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(ai);
    expect(ai).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Лимиты расходов на ИИ' })).toBeNull();
  });

  it('moves the menu, and only the menu, to a marked link outside the picture', async () => {
    const at = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return this.matches('[aria-current="page"]') ? at(750, 40) : at(80, 500);
    });
    show('admin', OWNER, '/admin/ai/settings');
    const menu = group('ИИ').closest('nav')!.parentElement!;
    // The link stands in the middle of the menu then.
    await waitFor(() => expect(menu.scrollTop).toBe(440));
    place.mockRestore();
  });

  it('remembers on this computer which groups were opened', () => {
    const first = show('admin', OWNER);
    fireEvent.click(group('Контент'));
    const series = screen.getByRole('link', { name: 'Сериалы' });
    expect(series).toBeVisible();
    expect(group('Контент').getAttribute('aria-controls')).toBe(series.closest('ul')!.id);
    first.unmount();
    show('admin', OWNER);
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(group('Контент'));
    expect(localStorage.getItem(MENU_GROUPS_KEY)).toBe('');
  });

  it('opens groups also when the browser keeps nothing', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    show('admin', OWNER);
    fireEvent.click(group('Контент'));
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'true');
    blocked.mockRestore();
    // The next choice that can be kept takes over.
    fireEvent.click(group('Контент'));
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives the server and the browser the same first picture, then opens what was remembered', () => {
    localStorage.setItem(MENU_GROUPS_KEY, 'nav.groupContent');
    window.history.replaceState(null, '', '/admin');
    stubApi(() => undefined);
    const app = (
      <I18nProvider locale={localeFromSegment('ru')!} messages={resolveMessages('ru', NAMESPACES)}>
        <StaffShell
          title="Управление"
          home="/admin"
          groups={visibleGroups(ADMIN_MENU, () => true)}
          path="/admin"
          environment="DEV"
          userName="Nadia"
          onSignOut={() => {}}
        >
          <h1>Page</h1>
        </StaffShell>
      </I18nProvider>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(app);
    expect(within(container).getByRole('button', { name: 'Контент', hidden: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    const errors: unknown[] = [];
    document.body.append(container);
    const { unmount } = render(app, {
      container,
      hydrate: true,
      onRecoverableError: (error) => errors.push(error),
    });
    expect(errors).toEqual([]);
    expect(group('Контент')).toHaveAttribute('aria-expanded', 'true');
    unmount();
    container.remove();
  });

  it('names the four places of the studio in words, without a group to open', () => {
    show('studio', OWNER, '/studio');
    const menu = screen.getByRole('navigation', { name: 'Студия' });
    expect(
      within(menu)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Мои сериалы', 'Снять клип', 'Очередь', 'Модели и цены']);
    expect(within(menu).queryByRole('button')).toBeNull();
  });
});

describe('ViewerFrame', () => {
  it('says that the service is not open in this country, without a useless second try', async () => {
    stubApi(() => apiError('REGION_NOT_SERVED', 403));
    visit();
    expect(await screen.findByRole('heading', { name: /isn't in your country yet/ })).toBeVisible();
    expect(screen.queryByText('Catalog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // An account from another country still opens.
    expect(
      screen
        .getAllByRole('link', { name: 'Sign in' })
        .some((link) => link.getAttribute('href') === '/en/login'),
    ).toBe(true);
  });

  it('keeps the page through every other failure', async () => {
    stubApi(() => apiError('SERVICE_UNAVAILABLE', 503));
    visit();
    expect(screen.getByRole('heading', { name: 'Catalog' })).toBeVisible();
  });

  it('asks about statistics where the law wants an answer first', async () => {
    stubApi(({ route }) =>
      route.includes('/guest-sessions')
        ? json({ id: crypto.randomUUID(), token: null }, 201)
        : json({ cmpRequired: true, personalizedAds: 'NO_CONSENT', consents: [] }),
    );
    visit();
    expect(await screen.findByTestId('app-consent')).toBeVisible();
  });

  it('says that the network is gone, keeps the page, and takes the note back with the network', () => {
    stubApi(() => new Promise<Response>(() => {}));
    window.history.replaceState(null, '', '/en/series/the-last-platform-stub0001');
    visit(true);
    const region = screen.getByTestId('app-offline');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    setOnline(false);
    expect(region).toHaveTextContent("You're offline");
    expect(region).toHaveTextContent('Saving, following and opening episodes work again');
    expect(screen.getByRole('heading', { name: 'Catalog' })).toBeVisible();
    setOnline(true);
    expect(region).toBeEmptyDOMElement();
    window.history.replaceState(null, '', '/en');
  });

  it('leaves the note to the player, where a banner above would push the picture away', () => {
    stubApi(() => new Promise<Response>(() => {}));
    window.history.replaceState(null, '', '/en/series/the-last-platform-stub0001/ep/1');
    setOnline(false);
    visit(true);
    expect(screen.queryByTestId('app-offline')).toBeNull();
    window.history.replaceState(null, '', '/en');
  });
});
