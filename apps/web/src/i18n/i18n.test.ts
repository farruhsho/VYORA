// @vitest-environment node
import { BRAND } from '@platform/contracts/dist/brand';
import { LAUNCH_LOCALES } from '@platform/contracts/dist/common';
import { ERRORS } from '@platform/contracts/dist/errors';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createFormatter } from './format';
import { formatMessage, formatRich, MessageSyntaxError, parseMessage } from './icu';
import { CATALOGS, COMPLETE_LOCALES, DRAFT_LOCALES } from './messages';
import { coverageOf, NAMESPACES, resolveMessages } from './resolve';
import { createTranslator } from './translator';

const entries = Object.entries(CATALOGS).flatMap(([locale, catalog]) =>
  Object.entries(catalog ?? {}).flatMap(([namespace, messages]) =>
    Object.entries(messages as Record<string, string>).map(([key, text]) => ({
      locale,
      id: `${namespace}.${key}`,
      text,
    })),
  ),
);

/** Names of the values and tags that a message uses. */
function names(text: string): string[] {
  const found = new Set<string>();
  const walk = (nodes: ReturnType<typeof parseMessage>) => {
    for (const node of nodes) {
      if (typeof node === 'string' || node.type === 'pound') continue;
      found.add(node.type === 'tag' ? `<${node.name}>` : node.name);
      if (node.type === 'tag') walk(node.children);
      if (node.type === 'plural' || node.type === 'select') node.cases.forEach(walk);
    }
  };
  walk(parseMessage(text));
  return [...found].sort();
}

describe('message catalogs', () => {
  it.each(COMPLETE_LOCALES)('%s has every message', (locale) => {
    expect(coverageOf(locale).missing).toEqual([]);
  });

  it('has no message that English does not know', () => {
    for (const { code } of LAUNCH_LOCALES) expect(coverageOf(code).unknown).toEqual([]);
  });

  it('has a text for every error code of the API', () => {
    const texts = CATALOGS['en-US'].errors;
    expect(Object.keys(ERRORS).filter((code) => !(code in texts))).toEqual([]);
  });

  it('can be parsed, and uses the same values in every language', () => {
    const source = new Map(
      entries.filter(({ locale }) => locale === 'en-US').map(({ id, text }) => [id, names(text)]),
    );
    const different = entries.filter(({ id, text }) => String(names(text)) !== String(source.get(id)));
    expect(different.map(({ locale, id }) => `${locale} ${id}`)).toEqual([]);
  });

  it('never contains the public name', () => {
    const pattern = new RegExp(BRAND.name, 'i');
    expect(entries.filter(({ text }) => pattern.test(text))).toEqual([]);
  });

  it('has every plural form that the language needs', () => {
    const missing: string[] = [];
    const check = (locale: string, id: string, nodes: ReturnType<typeof parseMessage>) => {
      for (const node of nodes) {
        if (typeof node === 'string' || node.type !== 'plural') continue;
        const forms = new Intl.PluralRules(locale, {
          type: node.ordinal ? 'ordinal' : 'cardinal',
        }).resolvedOptions().pluralCategories;
        for (const form of forms) {
          // Arabic drafts may lean on `other` for zero, which has its own word only in some sentences.
          if (!node.cases.has(form) && form !== 'zero') missing.push(`${locale} ${id}: ${form}`);
        }
      }
    };
    for (const { locale, id, text } of entries) check(locale, id, parseMessage(text));
    expect(missing).toEqual([]);
  });
});

it('the report script knows the same languages', () => {
  const script = readFileSync(new URL('../../scripts/i18n-report.mjs', import.meta.url), 'utf8');
  const list = (name: string) =>
    JSON.parse(new RegExp(`const ${name} = (\\[.*\\]);`).exec(script)![1]!.replaceAll("'", '"'));
  expect(list('COMPLETE')).toEqual(COMPLETE_LOCALES);
  expect(list('DRAFT')).toEqual(DRAFT_LOCALES);
});

describe('formatMessage', () => {
  it('chooses Russian plural forms', () => {
    const t = createTranslator('ru', resolveMessages('ru', ['common']));
    expect([1, 2, 5, 21].map((n) => t('common.coins', { n }))).toEqual([
      '1 монета',
      '2 монеты',
      '5 монет',
      '21 монета',
    ]);
  });
  it('supports exact cases, select, nesting and quotes', () => {
    const text = "{n, plural, =0 {none} other {# {kind, select, a {A''s} other {'{x}'}}}}";
    expect(formatMessage(text, 'en', { n: 0, kind: 'a' })).toBe('none');
    expect(formatMessage(text, 'en', { n: 1200, kind: 'a' })).toBe("1,200 A's");
    expect(formatMessage(text, 'en', { n: 2, kind: 'b' })).toBe('2 {x}');
  });
  it('keeps the words of a tag in plain text and renders it in rich text', () => {
    expect(formatMessage('Read <link>the {what}</link>.', 'en', { what: 'terms' })).toBe('Read the terms.');
    expect(
      formatRich('Read <link>the {what}</link>.', 'en', { what: 'terms' }, { link: (c) => ({ link: c }) }),
    ).toEqual(['Read ', { link: ['the terms'] }, '.']);
  });
  it('fails loudly on a broken message and on a missing value', () => {
    expect(() => parseMessage('{n, plural, one {x}')).toThrow(MessageSyntaxError);
    expect(() => formatMessage('{name}', 'en', {})).toThrow(/name/);
  });
  it('explains which namespace a client component lacks', () => {
    expect(() => createTranslator('en', {})('common.save')).toThrow(/namespace/);
  });
});

describe('resolveMessages', () => {
  it('shows English for a missing translation and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const messages = resolveMessages('de', ['common']);
    resolveMessages('de', ['common']);
    expect(messages['common.save']).toBe('Save');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/de: \d+ of \d+ messages are shown in English/);
  });
  it('isolates English inside of a right-to-left page', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const messages = resolveMessages('ar', NAMESPACES);
    expect(messages['common.save']).not.toMatch(/[⁨⁩]/);
    expect(messages['staff.auditBody']).toMatch(/^⁨.*⁩$/);
  });
});

describe('createFormatter', () => {
  it('gives a day that can end a sentence, without a second full stop', () => {
    const day = '2026-12-24T09:00:00Z';
    expect(createFormatter('ru').date(day, 'day', 'UTC')).toBe('24 дек.');
    expect(createFormatter('ru').date(day, 'dayLong', 'UTC')).toBe('24 декабря');
    expect(createFormatter('en-US').date(day, 'dayLong', 'UTC')).toBe('December 24');
  });
  it('formats numbers, money and time for the language', () => {
    const ru = createFormatter('ru');
    expect(ru.number(1234.5).replace(/\s/g, ' ')).toBe('1 234,5');
    expect(ru.money({ amountMinor: 49_900, currency: 'KGS' }).replace(/\s/g, ' ')).toBe('499,00 KGS');
    expect(ru.usd(500_000).replace(/\s/g, ' ')).toBe('0,50 $');
    expect(ru.usdCents(14_571_300).replace(/\s/g, ' ')).toBe('14,57 $');
    expect(ru.usdCents(9_999_900, Math.floor).replace(/\s/g, ' ')).toBe('9,99 $');
    const en = createFormatter('en-US');
    // A price per second of a seller has parts of a cent.
    expect([125_000, 56_000, 46_207, 0].map(en.usd)).toEqual(['$0.125', '$0.056', '$0.0462', '$0.00']);
    expect(en.money({ amountMinor: 500, currency: 'JPY' })).toBe('¥500');
    expect(en.duration(65_000)).toBe('1:05');
    expect(en.duration(3_725_000)).toBe('1:02:05');
    expect(en.relative('2026-01-01T00:00:00Z', Date.parse('2026-01-03T00:00:00Z'))).toBe('2 days ago');
  });
});
