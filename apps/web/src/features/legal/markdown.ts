/**
 * The part of Markdown that our legal texts use. The result is data, not HTML: a text from the database can therefore
 * never bring markup or a script into the page.
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong' | 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'quote'; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { type: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' };

/** Code, strong, emphasis, then the label and the address of a link. */
const INLINE = /(`[^`]+`)|(\*\*[^*]+(?:\*[^*]+\*[^*]*)*\*\*)|(\*[^*\s][^*]*\*)|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Web, mail and our own pages. Everything else (`javascript:`, `data:`) stays plain text. */
const isSafeHref = (href: string): boolean => /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href);

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > at) out.push({ type: 'text', text: source.slice(at, match.index) });
    at = match.index + match[0].length;
    const [, code, strong, em, label, href] = match;
    if (code) out.push({ type: 'code', text: code.slice(1, -1) });
    else if (strong) out.push({ type: 'strong', children: parseInline(strong.slice(2, -2)) });
    else if (em) out.push({ type: 'em', children: parseInline(em.slice(1, -1)) });
    else if (href && isSafeHref(href)) out.push({ type: 'link', href, children: parseInline(label!) });
    else out.push({ type: 'text', text: match[0] });
  }
  if (at < source.length) out.push({ type: 'text', text: source.slice(at) });
  return out;
}

const cells = (line: string): Inline[][] =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => parseInline(cell.trim()));

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.+)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const QUOTE = /^\s*>\s?/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  const startsBlock = (line: string) =>
    !line.trim() || HEADING.test(line) || ITEM.test(line) || RULE.test(line) || QUOTE.test(line);

  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    if (!line.trim()) {
      i += 1;
    } else if (heading) {
      const level = Math.min(heading[1]!.length, 3) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, children: parseInline(heading[2]!) });
      i += 1;
    } else if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
    } else if (QUOTE.test(line)) {
      const text: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) text.push(lines[i++]!.replace(QUOTE, ''));
      blocks.push({ type: 'quote', children: parseInline(text.join(' ').trim()) });
    } else if (line.includes('|') && DIVIDER.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && lines[i]!.includes('|'); i += 1) rows.push(cells(lines[i]!));
      blocks.push({ type: 'table', head, rows });
    } else if (item) {
      const ordered = item[1] !== undefined;
      const items: string[] = [];
      for (let found = ITEM.exec(lines[i] ?? ''); found && (found[1] !== undefined) === ordered;) {
        let text = found[2]!;
        // A wrapped line belongs to the item above it.
        for (i += 1; i < lines.length && !startsBlock(lines[i]!); i += 1) text += ` ${lines[i]!.trim()}`;
        items.push(text);
        found = ITEM.exec(lines[i] ?? '');
      }
      blocks.push({ type: 'list', ordered, start: Number(item[1] ?? 1), items: items.map(parseInline) });
    } else {
      const text = [line.trim()];
      for (i += 1; i < lines.length && !startsBlock(lines[i]!); i += 1) text.push(lines[i]!.trim());
      blocks.push({ type: 'paragraph', children: parseInline(text.join(' ')) });
    }
  }
  return blocks;
}
