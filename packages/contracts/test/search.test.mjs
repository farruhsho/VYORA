/** The search page in the contract: "Did you mean" is optional, so older answers still parse (SRCH-002). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import c from '../dist/index.js';

const empty = { items: [], nextCursor: null, totalCount: 0, matching: 'FULL', fallback: [] };

test('a search page without a suggestion still parses', () => {
  const page = c.SearchResultPageSchema.parse(empty);
  assert.equal(page.suggestion, undefined);
});

test('a search page carries the suggestion of the typing-error fallback', () => {
  assert.equal(c.SearchResultPageSchema.parse({ ...empty, suggestion: 'ранг' }).suggestion, 'ранг');
});

test('an empty suggestion is refused', () => {
  assert.equal(c.SearchResultPageSchema.safeParse({ ...empty, suggestion: '' }).success, false);
});
