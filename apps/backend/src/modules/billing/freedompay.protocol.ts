import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * The wire format of Freedom Pay (formerly PayBox): form fields in, XML out, MD5 signatures
 * (https://freedompay.kg/docs-en/merchant-api/pay). Kept free of Nest, so the fake bank of the tests speaks exactly this.
 */

/** An ordered list of fields; a value is text or a nested list (XML elements, receipt positions). */
export type FpNode = string | FpFields;
export type FpFields = readonly (readonly [string, FpNode])[];

/**
 * `pg_sig`: MD5 over the script name, the values sorted by their flattened names, and the secret key, joined with `;`.
 * Names are flattened as in the PHP example of the documentation: parent name + name + a three-digit position.
 */
export function fpSignature(script: string, fields: FpFields, secret: string): string {
  const values = flatten(fields.filter(([name]) => name !== 'pg_sig'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, value]) => value);
  return createHash('md5').update([script, ...values, secret].join(';'), 'utf8').digest('hex');
}

/** Constant-time check of `pg_sig`. False when it is missing. */
export function fpVerify(script: string, fields: FpFields, secret: string): boolean {
  const given = fpText(fields, 'pg_sig');
  if (!given || !/^[0-9a-f]{32}$/i.test(given)) return false;
  const expected = Buffer.from(fpSignature(script, fields, secret), 'hex');
  return timingSafeEqual(expected, Buffer.from(given.toLowerCase(), 'hex'));
}

/** Adds `pg_salt` and `pg_sig` to a request. */
export function fpSigned(script: string, fields: FpFields, secret: string): [string, string][] {
  const flat: [string, string][] = fields.map(([name, value]) => {
    if (typeof value !== 'string') throw new Error(`Nested field ${name} is not sent by this adapter`);
    return [name, value];
  });
  flat.push(['pg_salt', randomBytes(12).toString('hex')]);
  flat.push(['pg_sig', fpSignature(script, flat, secret)]);
  return flat;
}

export function fpText(fields: FpFields, name: string): string | null {
  const found = fields.find(([key]) => key === name)?.[1];
  return typeof found === 'string' ? found : null;
}

export function fpList(fields: FpFields, name: string): FpFields {
  const found = fields.find(([key]) => key === name)?.[1];
  return typeof found === 'string' || found === undefined ? [] : found;
}

/** Fields of a form body in the order they were sent. */
export function parseForm(body: Buffer | string): FpFields {
  return [...new URLSearchParams(typeof body === 'string' ? body : body.toString('utf8')).entries()];
}

/** `<response>...</response>` as fields. Small on purpose: elements, text, entities and CDATA; no DTD. */
export function parseXml(xml: string): FpFields {
  let at = 0;
  const fail = (why: string): never => {
    throw new Error(`The answer of the gateway is not valid XML: ${why}`);
  };
  const past = (marker: string) => {
    const end = xml.indexOf(marker, at);
    if (end < 0) fail(`${marker} is missing`);
    at = end + marker.length;
  };
  const skip = () => {
    for (;;) {
      while (at < xml.length && /\s/.test(xml[at]!)) at++;
      if (xml.startsWith('<?', at)) past('?>');
      else if (xml.startsWith('<!--', at)) past('-->');
      else if (xml.startsWith('<!', at)) fail('declarations are not accepted');
      else return;
    }
  };
  const element = (): [string, FpNode] => {
    const open = /^<([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(xml.slice(at));
    if (!open) fail(`element expected at ${at}`);
    const [whole, name, , selfClosing] = open!;
    at += whole.length;
    if (selfClosing) return [name!, ''];
    const children: [string, FpNode][] = [];
    let text = '';
    for (;;) {
      if (at >= xml.length) fail(`${name} is not closed`);
      if (xml.startsWith(`</${name}`, at)) {
        const end = xml.indexOf('>', at);
        if (end < 0) fail(`${name} is not closed`);
        at = end + 1;
        return [name!, children.length > 0 ? children : decode(text.trim())];
      }
      if (xml.startsWith('<![CDATA[', at)) {
        const end = xml.indexOf(']]>', at);
        if (end < 0) fail('CDATA is not closed');
        text += xml.slice(at + 9, end).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        at = end + 3;
      } else if (xml.startsWith('<!--', at)) {
        past('-->');
      } else if (xml[at] === '<') {
        children.push(element());
      } else {
        const next = xml.indexOf('<', at);
        text += xml.slice(at, next < 0 ? xml.length : next);
        at = next < 0 ? xml.length : next;
      }
    }
  };
  skip();
  const [, root] = element();
  skip();
  if (at !== xml.length) fail('content after the root element');
  return typeof root === 'string' ? [] : root;
}

/** The answers this server gives to callbacks: `<response>` with the given fields, signed. */
export function fpReplyXml(script: string, fields: FpFields, secret: string): string {
  const signed = fpSigned(script, fields, secret);
  const body = signed.map(([name, value]) => `<${name}>${encode(value)}</${name}>`).join('');
  return `<?xml version="1.0" encoding="utf-8"?><response>${body}</response>`;
}

export function toXml(fields: FpFields): string {
  const node = ([name, value]: readonly [string, FpNode]): string =>
    `<${name}>${typeof value === 'string' ? encode(value) : value.map(node).join('')}</${name}>`;
  return `<?xml version="1.0" encoding="utf-8"?><response>${fields.map(node).join('')}</response>`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code: string) => {
    if (code[0] === '#') {
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return String.fromCodePoint(point);
    }
    return ENTITIES[code.toLowerCase()]!;
  });
}
const encode = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);

function flatten(fields: FpFields, parent = ''): [string, string][] {
  return fields.flatMap(([name, value], index): [string, string][] => {
    const key = `${parent}${name}${String(index + 1).padStart(3, '0')}`;
    return typeof value === 'string' ? [[key, value]] : flatten(value, key);
  });
}

// ---- amounts -----------------------------------------------------------------------------------

/** ISO 4217 currencies whose minor unit is not 1/100. */
const EXPONENTS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0,
  XOF: 0, XPF: 0, BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
}; // prettier-ignore

export const exponentOf = (currency: string): number => EXPONENTS[currency] ?? 2;

/** 35000 KGS -> "350.00". Integer arithmetic only. */
export function toDecimal(minor: number, currency: string): string {
  const exponent = exponentOf(currency);
  if (!Number.isSafeInteger(minor) || minor < 0) throw new Error(`Not an amount: ${minor}`);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, '0');
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/** "350.00" or "350" -> 35000. Null for anything else, also for more decimals than the currency has. */
export function fromDecimal(text: string | null, currency: string): number | null {
  if (text === null) return null;
  const match = /^(-?)(\d{1,12})(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const exponent = exponentOf(currency);
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > exponent) return null;
  const minor = Number(match[2]) * 10 ** exponent + Number(fraction.padEnd(exponent, '0') || '0');
  return match[1] ? -minor : minor;
}
