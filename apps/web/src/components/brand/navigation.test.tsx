import { act, fireEvent, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../../test/render';
import { NAVIGATION_SPLASH_DELAY_MS, NavigationSplash, navigationTarget } from './NavigationSplash';

let pathname = '/ru/discover';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const here = new URL('http://localhost:3000/ru/discover');
function clickOn(href: string, init: MouseEventInit = {}, attrs: Record<string, string> = {}) {
  const a = document.createElement('a');
  a.href = href;
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
  document.body.append(a);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, 'target', { value: a });
  a.remove();
  return event;
}

describe('navigationTarget', () => {
  it('sees a plain tap on a link to another page of the site', () => {
    expect(navigationTarget(clickOn('/ru/series/x'), here)).toBe('/ru/series/x');
  });
  it('ignores what does not change the page in this tab', () => {
    expect(navigationTarget(clickOn('/ru/discover?tab=2'), here)).toBeNull();
    expect(navigationTarget(clickOn('/ru/discover#top'), here)).toBeNull();
    expect(navigationTarget(clickOn('https://example.org/x'), here)).toBeNull();
    expect(navigationTarget(clickOn('/ru/series/x', { ctrlKey: true }), here)).toBeNull();
    expect(navigationTarget(clickOn('/ru/series/x', {}, { target: '_blank' }), here)).toBeNull();
    expect(navigationTarget(clickOn('/ru/file.pdf', {}, { download: '' }), here)).toBeNull();
  });
});

const wait = () =>
  act(() => {
    vi.advanceTimersByTime(NAVIGATION_SPLASH_DELAY_MS + 10);
  });

describe('NavigationSplash', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('covers the old page after a tap and gives it back when the new path lands', () => {
    pathname = '/ru/discover';
    const { rerender } = renderApp(
      <>
        {createElement('a', { href: '/ru/series/x' }, 'open')}
        <NavigationSplash />
      </>,
      'ru',
    );
    expect(screen.queryByTestId('brand-splash')).toBeNull();
    // jsdom does not navigate; the splash only needs to see the tap.
    const link = screen.getByText('open');
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    // A fast page never sees it.
    expect(screen.queryByTestId('brand-splash')).toBeNull();
    wait();
    expect(screen.getByTestId('brand-splash')).toBeInTheDocument();
    expect(within(screen.getByTestId('brand-splash')).getByRole('status')).toHaveTextContent('Загрузка');

    pathname = '/ru/series/x';
    rerender(
      <>
        {createElement('a', { href: '/ru/series/x' }, 'open')}
        <NavigationSplash />
      </>,
    );
    expect(screen.queryByTestId('brand-splash')).toBeNull();
  });

  it('never locks the screen: a tap on it or Back clears it', () => {
    pathname = '/ru/discover';
    renderApp(
      <>
        {createElement('a', { href: '/ru/series/y' }, 'open')}
        <NavigationSplash />
      </>,
      'ru',
    );
    const link = screen.getByText('open');
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    wait();
    fireEvent.click(screen.getByTestId('brand-splash'));
    expect(screen.queryByTestId('brand-splash')).toBeNull();

    fireEvent.click(link);
    wait();
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByTestId('brand-splash')).toBeNull();
  });

  it('leaves a tap alone that a handler stopped or that opened a sheet instead of a page', () => {
    pathname = '/ru/discover';
    renderApp(
      <>
        {createElement('a', { href: '/ru/watch/a' }, 'stopped')}
        {createElement('a', { href: '/ru/watch/b' }, 'sheet')}
        <NavigationSplash />
      </>,
      'ru',
    );
    const stopped = screen.getByText('stopped');
    stopped.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    fireEvent.click(stopped);
    wait();
    expect(screen.queryByTestId('brand-splash')).toBeNull();

    const sheet = screen.getByText('sheet');
    const dialog = document.createElement('div');
    sheet.addEventListener('click', (event) => {
      event.preventDefault();
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      document.body.append(dialog);
    });
    fireEvent.click(sheet);
    wait();
    expect(screen.queryByTestId('brand-splash')).toBeNull();
    dialog.remove();
  });
});
