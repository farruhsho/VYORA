/**
 * The part of ICU MessageFormat that the interface strings use (NFR-I18N-02):
 *
 *   {name}                              value as text
 *   {n, number}                         locale number
 *   {n, plural, =0 {…} one {# …} other {# …}}   also `selectordinal`
 *   {kind, select, coins {…} other {…}}
 *   <link>…</link>                      rich text, see `formatRich`
 *   ''                                  one apostrophe; '{' … '}' quotes syntax characters
 *
 * Dates and money arrive already formatted as `{name}` values (see format.ts).
 */
export type MessageValue = string | number;
export type MessageValues = Readonly<Record<string, MessageValue>>;

type Node =
  | string
  | { type: 'arg'; name: string }
  | { type: 'number'; name: string }
  | { type: 'pound' }
  | { type: 'plural'; name: string; ordinal: boolean; cases: Map<string, Node[]> }
  | { type: 'select'; name: string; cases: Map<string, Node[]> }
  | { type: 'tag'; name: string; children: Node[] };

export class MessageSyntaxError extends Error {
  override readonly name = 'MessageSyntaxError';
}

class Parser {
  private pos = 0;
  constructor(private readonly source: string) {}

  parse(): Node[] {
    const nodes = this.nodes(false, null);
    if (this.pos < this.source.length) this.fail('unexpected "}"');
    return nodes;
  }

  private fail(reason: string): never {
    throw new MessageSyntaxError(`${reason} at ${this.pos} in "${this.source}"`);
  }

  private nodes(inPlural: boolean, closingTag: string | null): Node[] {
    const out: Node[] = [];
    let text = '';
    const flush = () => {
      if (text) out.push(text);
      text = '';
    };
    while (this.pos < this.source.length) {
      const char = this.source[this.pos]!;
      if (char === "'") {
        const next = this.source[this.pos + 1];
        if (next === "'") {
          text += "'";
          this.pos += 2;
        } else if (next === '{' || next === '}' || next === '<' || (inPlural && next === '#')) {
          const end = this.source.indexOf("'", this.pos + 1);
          if (end < 0) this.fail('unclosed quote');
          text += this.source.slice(this.pos + 1, end);
          this.pos = end + 1;
        } else {
          text += char;
          this.pos += 1;
        }
      } else if (char === '{') {
        flush();
        this.pos += 1;
        out.push(this.argument());
      } else if (char === '}') {
        break;
      } else if (char === '#' && inPlural) {
        flush();
        out.push({ type: 'pound' });
        this.pos += 1;
      } else if (char === '<') {
        const tag = /^<(\/?)([a-z][a-zA-Z0-9]*)>/.exec(this.source.slice(this.pos));
        if (!tag) {
          text += char;
          this.pos += 1;
          continue;
        }
        if (tag[1]) {
          if (tag[2] !== closingTag) this.fail(`unexpected </${tag[2]}>`);
          this.pos += tag[0].length;
          flush();
          return out;
        }
        flush();
        this.pos += tag[0].length;
        out.push({ type: 'tag', name: tag[2]!, children: this.nodes(inPlural, tag[2]!) });
      } else {
        text += char;
        this.pos += 1;
      }
    }
    if (closingTag) this.fail(`missing </${closingTag}>`);
    flush();
    return out;
  }

  private take(pattern: RegExp, what: string): string {
    const match = pattern.exec(this.source.slice(this.pos));
    if (!match) this.fail(`expected ${what}`);
    this.pos += match[0].length;
    return match[1] ?? match[0];
  }

  private argument(): Node {
    const name = this.take(/^\s*([A-Za-z][A-Za-z0-9_]*)\s*/, 'an argument name');
    if (this.source[this.pos] === '}') {
      this.pos += 1;
      return { type: 'arg', name };
    }
    this.take(/^,\s*/, '","');
    const kind = this.take(/^([a-z]+)\s*/, 'an argument type');
    if (kind === 'number') {
      this.take(/^\}/, '"}"');
      return { type: 'number', name };
    }
    if (kind !== 'plural' && kind !== 'selectordinal' && kind !== 'select')
      this.fail(`unknown type "${kind}"`);
    this.take(/^,\s*/, '","');
    const cases = new Map<string, Node[]>();
    while (this.source[this.pos] !== '}') {
      const key = this.take(/^(=\d+|[A-Za-z_][A-Za-z0-9_]*)\s*\{/, 'a case');
      cases.set(key, this.nodes(kind !== 'select', null));
      this.take(/^\}\s*/, '"}"');
    }
    this.pos += 1;
    if (!cases.has('other')) this.fail(`"${name}" has no "other" case`);
    return kind === 'select'
      ? { type: 'select', name, cases }
      : { type: 'plural', name, ordinal: kind === 'selectordinal', cases };
  }
}

const parsed = new Map<string, Node[]>();

/** Parses once per distinct string. Throws `MessageSyntaxError`; a test parses every message of every language. */
export function parseMessage(source: string): readonly Node[] {
  let nodes = parsed.get(source);
  if (!nodes) {
    nodes = new Parser(source).parse();
    parsed.set(source, nodes);
  }
  return nodes;
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const pluralRules = new Map<string, Intl.PluralRules>();

/** Western digits everywhere: server and browser ship different locale data and must print the same text. */
export const digitsTag = (locale: string): string => `${locale}-u-nu-latn`;

function formatNumber(locale: string, value: number): string {
  let format = numberFormats.get(locale);
  if (!format) numberFormats.set(locale, (format = new Intl.NumberFormat(digitsTag(locale))));
  return format.format(value);
}

function pluralCategory(locale: string, value: number, ordinal: boolean): string {
  const key = `${locale}|${ordinal}`;
  let rules = pluralRules.get(key);
  if (!rules) {
    rules = new Intl.PluralRules(locale, { type: ordinal ? 'ordinal' : 'cardinal' });
    pluralRules.set(key, rules);
  }
  return rules.select(value);
}

type TagRenderer<T> = (children: (string | T)[], index: number) => T;

function walk<T>(
  nodes: readonly Node[],
  locale: string,
  values: MessageValues,
  tags: Readonly<Record<string, TagRenderer<T>>> | null,
  pound: number | null,
  out: (string | T)[],
): void {
  const push = (text: string) => {
    const last = out.length - 1;
    if (typeof out[last] === 'string') out[last] = (out[last] as string) + text;
    else out.push(text);
  };
  const value = (name: string): MessageValue => {
    const found = values[name];
    if (found === undefined) throw new Error(`Missing value "${name}" for a message`);
    return found;
  };
  for (const node of nodes) {
    if (typeof node === 'string') push(node);
    else if (node.type === 'arg') push(String(value(node.name)));
    else if (node.type === 'number') push(formatNumber(locale, Number(value(node.name))));
    else if (node.type === 'pound') push(formatNumber(locale, pound ?? 0));
    else if (node.type === 'tag') {
      const children: (string | T)[] = [];
      walk(node.children, locale, values, tags, pound, children);
      const render = tags?.[node.name];
      // Plain `format` drops the markup and keeps the words.
      if (render) out.push(render(children, out.length));
      else
        for (const child of children) {
          if (typeof child === 'string') push(child);
          else out.push(child);
        }
    } else if (node.type === 'select') {
      const branch = node.cases.get(String(value(node.name))) ?? node.cases.get('other')!;
      walk(branch, locale, values, tags, pound, out);
    } else {
      const count = Number(value(node.name));
      const branch =
        node.cases.get(`=${count}`) ??
        node.cases.get(pluralCategory(locale, count, node.ordinal)) ??
        node.cases.get('other')!;
      walk(branch, locale, values, tags, count, out);
    }
  }
}

export function formatMessage(source: string, locale: string, values: MessageValues = {}): string {
  const out: string[] = [];
  walk<never>(parseMessage(source), locale, values, null, null, out);
  return out.join('');
}

/** Like `formatMessage`, with `<name>…</name>` handed to `tags.name`. */
export function formatRich<T>(
  source: string,
  locale: string,
  values: MessageValues,
  tags: Readonly<Record<string, TagRenderer<T>>>,
): (string | T)[] {
  const out: (string | T)[] = [];
  walk(parseMessage(source), locale, values, tags, null, out);
  return out;
}
