import type { SearchResultPage, SearchSuggestions } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { card, TITLES } from '../../../e2e/stub-catalog.mts';
import { json, stubApi } from '../../../test/network';
import { renderAs } from '@/features/account/testing';
import { SearchScreen } from './SearchScreen';

const SERIES = TITLES[0]!;
function server() {
  return stubApi(({ route }) => {
    if (!route.includes('/search/suggest')) return undefined;
    const { id, contentType, slug, title, poster } = card(SERIES, 'en-US');
    return json({
      series: [{ id, contentType, slug, title, poster, isAiGenerated: true }],
      genres: [],
    } satisfies SearchSuggestions);
  });
}

beforeEach(() => {
  window.history.replaceState(null, '', '/en/search');
  localStorage.clear();
  return () => window.history.replaceState(null, '', '/en');
});

describe('SearchScreen', () => {
  it('asks for suggestions once the typing pauses, not for every key', async () => {
    const calls = server();
    renderAs(null, <SearchScreen genres={[]} languages={[]} />);
    const field = screen.getByRole('searchbox');
    for (const text of ['t', 'th', 'the', 'the l', 'the la', 'the last']) {
      fireEvent.change(field, { target: { value: text } });
    }
    const list = await screen.findByTestId('app-suggestions');
    expect(within(list).getByRole('button', { name: 'Search for "the last"' })).toBeVisible();
    expect(await within(list).findByText('The Last Platform')).toBeVisible();
    const suggest = calls.filter(({ route }) => route.includes('/search/suggest'));
    expect(suggest).toHaveLength(1);
    expect(suggest[0]!.route).toContain('q=the%20last&');
  });

  it('labels an AI-generated series among the suggestions', async () => {
    server();
    renderAs(null, <SearchScreen genres={[]} languages={[]} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'platform' } });
    const row = await screen.findByRole('link', { name: /The Last Platform/ });
    await waitFor(() => expect(row).toHaveTextContent('AI-generated'));
  });

  it('offers "Did you mean" from the typing-error fallback and searches for it on a tap', async () => {
    const calls = stubApi(({ route }) => {
      if (!route.includes('/search?')) return undefined;
      const typo = route.includes('q=rnak');
      return json({
        items: [card(SERIES, 'en-US')],
        nextCursor: null,
        totalCount: 1,
        matching: 'FULL',
        fallback: [],
        ...(typo ? { suggestion: 'rank' } : {}),
      } satisfies SearchResultPage);
    });
    window.history.replaceState(null, '', '/en/search?q=rnak');
    renderAs(null, <SearchScreen genres={[]} languages={[]} />);
    const line = await screen.findByTestId('app-did-you-mean');
    expect(line).toHaveTextContent('Did you mean: rank');
    fireEvent.click(within(line).getByRole('button', { name: 'rank' }));
    await waitFor(() => expect(window.location.search).toBe('?q=rank'));
    await waitFor(() =>
      expect(calls.some(({ route }) => route.includes('/search?') && route.includes('q=rank'))).toBe(true),
    );
    await waitFor(() => expect(screen.queryByTestId('app-did-you-mean')).toBeNull());
  });

  it('shows no suggestion when the search found the text itself', async () => {
    stubApi(({ route }) =>
      route.includes('/search?')
        ? json({
            items: [card(SERIES, 'en-US')],
            nextCursor: null,
            totalCount: 1,
            matching: 'FULL',
            fallback: [],
          } satisfies SearchResultPage)
        : undefined,
    );
    window.history.replaceState(null, '', '/en/search?q=platform');
    renderAs(null, <SearchScreen genres={[]} languages={[]} />);
    expect(await screen.findByText('The Last Platform')).toBeVisible();
    expect(screen.queryByTestId('app-did-you-mean')).toBeNull();
  });
});
