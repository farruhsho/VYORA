import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

const text = (value: string) => ({ type: 'text', text: value });

describe('parseMarkdown', () => {
  it('reads the blocks of a legal text', () => {
    const blocks = parseMarkdown(
      [
        '# Terms',
        '',
        'First line',
        'goes on here.',
        '',
        '1. One',
        '2. Two',
        '   wrapped',
        '',
        '- a',
        '- b',
        '',
        '| Right | Days |',
        '|---|---|',
        '| Copy | 30 |',
        '',
        '> Note',
        '---',
      ].join('\r\n'),
    );
    expect(blocks).toEqual([
      { type: 'heading', level: 1, children: [text('Terms')] },
      { type: 'paragraph', children: [text('First line goes on here.')] },
      { type: 'list', ordered: true, start: 1, items: [[text('One')], [text('Two wrapped')]] },
      { type: 'list', ordered: false, start: 1, items: [[text('a')], [text('b')]] },
      { type: 'table', head: [[text('Right')], [text('Days')]], rows: [[[text('Copy')], [text('30')]]] },
      { type: 'quote', children: [text('Note')] },
      { type: 'rule' },
    ]);
  });
  it('makes a link only of an address that cannot run a script', () => {
    expect(parseInline('[mail](mailto:a@example.com)')[0]).toMatchObject({ type: 'link' });
    expect(parseInline('[terms](/legal/terms)')[0]).toMatchObject({ type: 'link', href: '/legal/terms' });
    for (const href of ['javascript:alert', 'data:text/html,x', '//evil.example', 'JaVaScRiPt:x']) {
      expect(parseInline(`[x](${href})`)).toEqual([text(`[x](${href})`)]);
    }
  });
  it('keeps markup of a text as text', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([text('<img src=x onerror=alert(1)>')]);
  });
  it('reads strong and emphasised words', () => {
    expect(parseInline('**Never** sell *your* `data`')).toEqual([
      { type: 'strong', children: [text('Never')] },
      text(' sell '),
      { type: 'em', children: [text('your')] },
      text(' '),
      { type: 'code', text: 'data' },
    ]);
  });
});
