/**
 * Contract -> Dart. zod renders every schema to JSON Schema; this file turns the schemas that viewer routes reach into
 * immutable Dart classes, and the routes into typed methods.
 *
 *   responses   T.decode(json); unknown enum values and union tags become `unknown`, so an old app survives a newer server
 *   requests    toJson(); a field that may be left out is nullable, and one that may also be cleared is a `Settable`
 */

/** Domains a viewer app talks to. Staff routes (auth: {permission}) are never generated. */
const DOMAINS = [
  'auth', 'users', 'catalog', 'playback', 'engagement', 'wallet', 'monetization',
  'notifications', 'moderation', 'analytics', 'marketing',
];
/** Routes for the website only. The app sells through the stores alone and must not link to web payments (ARCHITECTURE 23). */
const WEB_ONLY = (route) =>
  route.path.includes('/web/') ||
  ['catalog.getLanding', 'wallet.grantWebAdReward', 'notifications.unsubscribe', 'marketing.recordLanding'].includes(route.id);

/** Contract names that would hide a Flutter or Dart type. */
const RENAME = { TextDirection: 'LanguageDirection' };
const RESERVED = new Set(
  ('abstract as assert async await break case catch class const continue default do dynamic else enum export extends ' +
    'extension external factory false final finally for get if implements import in interface is late library mixin new null on ' +
    'operator part required rethrow return sealed set static super switch sync this throw true try typedef var void when while ' +
    'with yield index values wire name hashCode').split(' '),
);

const pascal = (text) =>
  text.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ')
    .map((w) => (/^[A-Z0-9]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1))).join('');
const identifier = (text) => {
  const name = pascal(text);
  const camel = name[0].toLowerCase() + name.slice(1);
  return /^[0-9]/.test(camel) ? `v${camel}` : RESERVED.has(camel) ? `${camel}_` : camel;
};
const sortMember = (value) => (value.startsWith('-') ? `${identifier(value.slice(1))}Desc` : identifier(value));
const quote = (text) => `'${text.replace(/[\\'$]/g, (c) => `\\${c}`)}'`;

export function contractFiles(contract) {
  const { z, routes } = contract;

  const picked = DOMAINS.map((domain) => {
    if (!routes[domain]) throw new Error(`The contract has no domain "${domain}"`);
    const list = Object.entries(routes[domain]).filter(
      ([, r]) =>
        typeof r.auth === 'string' &&
        (r.format ?? 'json') === 'json' &&
        !WEB_ONLY(r) &&
        // Not built yet: a call would answer 404, so the app cannot even write it (IMPLEMENTATION_PLAN 8).
        !contract.UNBOUND_ROUTE_IDS.has(r.id),
    );
    return [domain, list];
  }).filter(([, list]) => list.length);

  // ---- JSON Schema ------------------------------------------------------------------------------
  const registry = z.registry();
  for (const [name, schema] of Object.entries(contract)) {
    if (name.endsWith('Schema') && schema instanceof z.ZodType && !registry.has(schema)) registry.add(schema, { id: name.slice(0, -6) });
  }
  for (const [domain, list] of picked) {
    for (const [key, route] of list) {
      for (const part of ['params', 'query', 'body', 'response']) {
        const schema = route[part];
        if (schema && !registry.has(schema)) registry.add(schema, { id: `${pascal(domain)}${pascal(key)}${pascal(part)}` });
      }
    }
  }
  const PREFIX = '#/$defs/';
  const render = (io) => z.toJSONSchema(registry, { io, unrepresentable: 'any', uri: (id) => PREFIX + id }).schemas;
  const defs = { input: render('input'), output: render('output') };
  const idOf = (schema) => registry.get(schema).id;

  // ---- types ------------------------------------------------------------------------------------
  /** Dart name -> { kind: 'enum' | 'object' | 'union', name, signature, uses: Set<'input' | 'output'>, ... } */
  const types = new Map();

  function register(type, io) {
    let { name } = type;
    let existing = types.get(name);
    if (existing && existing.signature !== type.signature && io === 'input') {
      name = `${name}Input`;
      existing = types.get(name);
    }
    if (existing && existing.signature !== type.signature) throw new Error(`Two different types want the name ${name}`);
    if (!existing) types.set(name, (existing = { ...type, name, uses: new Set() }));
    existing.uses.add(io);
    return { k: type.kind, name };
  }

  const withNull = (type) => ({ ...type, nullable: true });
  const typeKey = (t) => `${t.k}:${t.name ?? ''}${t.item ? `<${typeKey(t.item)}>` : ''}${t.nullable ? '?' : ''}`;

  function resolve(schema, hint, io) {
    if (schema.$ref) {
      const id = decodeURIComponent(schema.$ref).slice(PREFIX.length);
      return resolve(defs[io][id], RENAME[id] ?? id, io);
    }
    if (Array.isArray(schema.type)) {
      const rest = schema.type.filter((t) => t !== 'null');
      if (rest.length !== 1) throw new Error(`${hint}: unsupported type list ${schema.type}`);
      const type = resolve({ ...schema, type: rest[0] }, hint, io);
      return schema.type.includes('null') ? withNull(type) : type;
    }
    const alternatives = schema.anyOf ?? schema.oneOf;
    if (alternatives) {
      const rest = alternatives.filter((s) => s.type !== 'null');
      if (rest.length < alternatives.length) {
        const inner = rest.length === 1 ? rest[0] : { oneOf: rest };
        return withNull(resolve(inner, hint, io));
      }
      if (rest.length === 1) return resolve(rest[0], hint, io);
      // Query helpers of the contract: real values for the typed client, text for the query string.
      if (rest.some((s) => s.type === 'boolean')) return { k: 'bool' };
      const array = rest.find((s) => s.type === 'array');
      if (array) return resolve(array, hint, io);
      // A text that is either a fixed word or any other text (`'all' | slug`) is text.
      const plain = (s) => (s.$ref ? defs[io][decodeURIComponent(s.$ref).slice(PREFIX.length)] : s);
      if (rest.every((s) => plain(s).type === 'string' || typeof plain(s).const === 'string')) return { k: 'string' };
      return union(rest, hint, io);
    }
    if (schema.const !== undefined) return { k: 'const', value: schema.const };
    if (schema.enum) {
      if (!schema.enum.every((v) => typeof v === 'string')) throw new Error(`${hint}: only text enums are supported`);
      if (schema.enum.length === 1) return { k: 'const', value: schema.enum[0] };
      return register({ kind: 'enum', name: hint, values: schema.enum, signature: schema.enum.join('|') }, io);
    }
    switch (schema.type) {
      case 'string':
        return { k: schema.format === 'date-time' ? 'date' : 'string' };
      case 'integer':
        return { k: 'int' };
      case 'number':
        return { k: 'double' };
      case 'boolean':
        return { k: 'bool' };
      case 'array':
        return { k: 'list', item: resolve(schema.items, `${hint}Item`, io) };
      case 'object': {
        const extra = schema.additionalProperties;
        if (!schema.properties || !Object.keys(schema.properties).length) {
          return { k: 'map', item: extra && Object.keys(extra).length ? resolve(extra, `${hint}Value`, io) : { k: 'any' } };
        }
        const fields = fieldsOf(schema, hint, io);
        return register({ kind: 'object', name: hint, fields, signature: signatureOf(fields) }, io);
      }
      case undefined:
        return { k: 'any' };
      default:
        throw new Error(`${hint}: unsupported schema ${JSON.stringify(schema).slice(0, 200)}`);
    }
  }

  function fieldsOf(schema, hint, io) {
    const required = new Set(schema.required ?? []);
    return Object.entries(schema.properties).map(([json, value]) => ({
      json,
      dart: identifier(json),
      type: resolve(value, `${hint}${pascal(json)}`, io),
      optional: !required.has(json),
    }));
  }
  const signatureOf = (fields) =>
    fields.map((f) => `${f.json}${f.optional ? '?' : ''}=${f.type.k === 'const' ? JSON.stringify(f.type.value) : typeKey(f.type)}`).join(';');

  function union(alternatives, hint, io) {
    const deref = (s) => (s.$ref ? defs[io][decodeURIComponent(s.$ref).slice(PREFIX.length)] : s);
    const objects = alternatives.map(deref);
    const tag = Object.keys(objects[0].properties ?? {}).find((key) =>
      objects.every((o) => {
        const p = o.properties?.[key];
        return p && (typeof p.const === 'string' || (p.enum?.length === 1 && typeof p.enum[0] === 'string'));
      }),
    );
    // Without a tag an answer could not be read; a request can still be written, each kind named after its own keys.
    if (!tag && (io === 'output' || !objects.every((o) => o.required?.length))) {
      throw new Error(`${hint}: a union needs a common tag, got ${JSON.stringify(alternatives).slice(0, 300)}`);
    }
    const variants = objects.map((o) => {
      const value = tag ? (o.properties[tag].const ?? o.properties[tag].enum[0]) : o.required.join(' ');
      const name = `${hint}${pascal(value)}`;
      return { value, name, fields: fieldsOf(o, name, io) };
    });
    const signature = `${tag ?? ''}{${variants.map((v) => `${v.value}(${signatureOf(v.fields)})`).join(',')}}`;
    return register({ kind: 'union', name: hint, tag, variants, signature }, io);
  }

  // Responses first: they keep the plain names when a request needs another shape.
  const operations = picked.map(([domain, list]) => [
    domain,
    list.map(([key, route]) => {
      const named = (part, io) =>
        route[part] ? resolve({ $ref: PREFIX + encodeURIComponent(idOf(route[part])) }, '', io) : undefined;
      const noContent = (route.status ?? 200) === 204;
      return { key, route, response: noContent ? undefined : named('response', 'output'), named };
    }),
  ]);
  for (const [, list] of operations) {
    for (const op of list) {
      op.body = op.named('body', 'input');
      for (const part of ['params', 'query']) {
        if (!op.route[part]) continue;
        // Plain objects become named arguments of the method, so they need no class.
        const id = idOf(op.route[part]);
        const schema = defs.input[id];
        op[part] = schema.properties
          ? { fields: fieldsOf(schema, RENAME[id] ?? id, 'input') }
          : { type: op.named(part, 'input') };
      }
    }
  }

  return [
    ['lib/generated/contract.g.dart', emitConstants(contract)],
    ['lib/generated/models.g.dart', emitModels([...types.values()])],
    ['lib/generated/api.g.dart', emitApi(operations)],
  ];
}

// ---- Dart text -----------------------------------------------------------------------------------

const HEAD = `// GENERATED by tool/generate.mjs from packages/contracts/src. Do not edit by hand.
// dart format off
// ignore_for_file: type=lint
`;

function dartType(t) {
  const base = {
    string: 'String', int: 'int', double: 'double', bool: 'bool', date: 'DateTime', any: 'Object?',
  }[t.k] ?? (t.k === 'list' ? `List<${dartType(t.item)}>` : t.k === 'map' ? `Map<String, ${dartType(t.item)}>` : t.name);
  return t.nullable && t.k !== 'any' ? `${base}?` : base;
}

function decoder(t) {
  const base = {
    string: 'asString', int: 'asInt', double: 'asDouble', bool: 'asBool', date: 'asDateTime', any: 'asAny',
  }[t.k] ?? (t.k === 'list' ? `listOf(${decoder(t.item)})` : t.k === 'map' ? `mapOf(${decoder(t.item)})` : `${t.name}.decode`);
  return t.nullable && t.k !== 'any' ? `nullable(${base})` : base;
}

/** Expression for the wire value of `value`, which is not null. */
function encode(t, value) {
  const inner = (item) => {
    const body = encode(item, 'v');
    if (body === 'v') return undefined;
    return item.nullable ? `v == null ? null : ${body}` : body;
  };
  switch (t.k) {
    case 'date':
      return `encodeDateTime(${value})`;
    case 'enum':
      return `${value}.wire`;
    case 'object':
    case 'union':
      return `${value}.toJson()`;
    case 'list': {
      const body = inner(t.item);
      return body ? `[for (final v in ${value}) ${body}]` : value;
    }
    case 'map': {
      const body = inner(t.item);
      return body ? `${value}.map((k, v) => MapEntry(k, ${body}))` : value;
    }
    default:
      return value;
  }
}

function emitModels(all) {
  const out = [HEAD, "import '../core/api/json.dart';\n"];
  for (const type of all.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (type.kind === 'enum') out.push(emitEnum(type));
    else if (type.kind === 'object') out.push(emitClass(type.name, type.fields, type.uses));
    else out.push(emitUnion(type));
  }
  return out.join('\n');
}

function emitEnum({ name, values, uses }) {
  const members = values.map((v) => [sortMember(v), v]);
  if (new Set(members.map(([m]) => m)).size !== members.length) throw new Error(`${name}: two values map to one Dart name`);
  const decodes = uses.has('output');
  if (decodes && !members.some(([m]) => m === 'unknown')) members.push(['unknown', '']);
  return `enum ${name} implements WireEnum {
${members.map(([m, v]) => `  ${m}(${quote(v)})`).join(',\n')};

  const ${name}(this.wire);
  @override
  final String wire;
${decodes ? `\n  static ${name} decode(Object? value) => asEnum(values, value, ${name}.unknown);\n` : ''}}
`;
}

function emitClass(name, fields, uses, variantOf) {
  const reads = uses.has('output');
  const writes = uses.has('input');
  const data = fields.filter((f) => f.type.k !== 'const');
  const settable = (f) => writes && !reads && f.optional && f.type.nullable;
  const fieldType = (f) => {
    if (settable(f)) return `Settable<${dartType({ ...f.type, nullable: false })}>?`;
    return dartType(f.optional ? { ...f.type, nullable: true } : f.type);
  };
  const isRequired = (f) => !f.optional && (writes || !f.type.nullable) && f.type.k !== 'any';
  const lines = [`final class ${name}${variantOf ? ` extends ${variantOf.name}` : ''} {`];
  lines.push(data.length
    ? `  const ${name}({${data.map((f) => `${isRequired(f) ? 'required ' : ''}this.${f.dart}`).join(', ')}});`
    : `  const ${name}();`);
  if (data.length) lines.push('', ...data.map((f) => `  final ${fieldType(f)} ${f.dart};`));
  if (reads) {
    const read = (f) => `    ${f.dart}: readField(json, ${quote(f.json)}, ${decoder(f.optional ? { ...f.type, nullable: true } : f.type)})`;
    lines.push('', data.length
      ? `  factory ${name}.fromJson(JsonMap json) => ${name}(\n${data.map(read).join(',\n')},\n  );`
      : `  factory ${name}.fromJson(JsonMap json) => const ${name}();`);
    if (!variantOf) lines.push(`  static ${name} decode(Object? value) => ${name}.fromJson(asMap(value));`);
  }
  if (writes) {
    const write = (f) => {
      const key = quote(f.json);
      if (f.type.k === 'const') return `    ${key}: ${typeof f.type.value === 'string' ? quote(f.type.value) : f.type.value}`;
      if (settable(f)) return `    if (${f.dart} case final v?) ${key}: ${settableValue(f.type)}`;
      const value = encode(f.type, f.dart);
      if (f.optional) return value === f.dart ? `    ${key}: ?${f.dart}` : `    if (${f.dart} case final v?) ${key}: ${encode(f.type, 'v')}`;
      if (f.type.nullable && value !== f.dart) return `    ${key}: switch (${f.dart}) { null => null, final v => ${encode(f.type, 'v')} }`;
      return `    ${key}: ${value}`;
    };
    if (variantOf) lines.push('  @override');
    lines.push(`  JsonMap toJson() => {\n${fields.map(write).join(',\n')}${fields.length ? ',\n' : ''}  };`);
  }
  lines.push('}\n');
  return lines.join('\n');
}

function settableValue(type) {
  const value = encode({ ...type, nullable: false }, 'w');
  return value === 'w' ? 'v.value' : `switch (v.value) { null => null, final w => ${value} }`;
}

function emitUnion(type) {
  const { name, tag, variants, uses } = type;
  const reads = uses.has('output');
  const lines = [`/// One of: ${variants.map((v) => v.value).join(', ')}.`, `sealed class ${name} {`, `  const ${name}();`];
  if (reads) {
    lines.push(
      '',
      `  static ${name} decode(Object? value) {`,
      '    final json = asMap(value);',
      `    return switch (readField(json, ${quote(tag)}, asString)) {`,
      ...variants.map((v) => `      ${quote(v.value)} => ${v.name}.fromJson(json),`),
      `      final tag => ${name}Unknown(tag),`,
      '    };',
      '  }',
    );
  }
  if (uses.has('input')) lines.push('', '  JsonMap toJson();');
  lines.push('}\n');
  for (const v of variants) lines.push(emitClass(v.name, v.fields, uses, type));
  if (reads) {
    lines.push(`/// A kind this build does not know yet.\nfinal class ${name}Unknown extends ${name} {\n  const ${name}Unknown(this.tag);\n  final String tag;${
      uses.has('input') ? "\n  @override\n  JsonMap toJson() => throw StateError('Unknown kind');" : ''}\n}\n`);
  }
  return lines.join('\n');
}

function emitApi(operations) {
  const out = [HEAD, "import '../core/api/api_route.dart';\nimport '../core/api/json.dart';\nimport 'models.g.dart';\n"];
  out.push(`/// Every route a viewer app may call, grouped like the contract: \`api.playback.reportProgress(...)\`.
final class Api {
  const Api(this._caller);

  final ApiCaller _caller;

${operations.map(([domain]) => `  ${pascal(domain)}Api get ${domain} => ${pascal(domain)}Api(_caller);`).join('\n')}
}
`);
  for (const [domain, list] of operations) {
    const name = `${pascal(domain)}Api`;
    out.push(`extension type const ${name}(ApiCaller _caller) {`);
    for (const op of list) out.push(emitOperation(op));
    out.push('}\n');
  }
  // Only routes that send files use bytes; the viewer's routes may have none.
  if (out.some((part) => part.includes('Uint8List'))) out[1] = `import 'dart:typed_data';\n\n${out[1]}`;
  return out.join('\n');
}

function emitOperation({ key, route, params, query, body, response }) {
  const args = [];
  const call = [];
  if (params) {
    args.push(...params.fields.map((f) => `required ${dartType(f.type)} ${f.dart}`));
    call.push(`params: {${params.fields.map((f) => `${quote(f.json)}: ${f.type.k === 'string' ? f.dart : `${encode(f.type, f.dart)}.toString()`}`).join(', ')}}`);
  }
  if (query?.fields) {
    args.push(...query.fields.map((f) => (f.optional ? `${dartType({ ...f.type, nullable: true })} ${f.dart}` : `required ${dartType(f.type)} ${f.dart}`)));
    const entry = (f) => {
      const value = encode(f.type, f.dart);
      if (!f.optional) return `${quote(f.json)}: ${value}`;
      return value === f.dart ? `${quote(f.json)}: ?${f.dart}` : `if (${f.dart} case final v?) ${quote(f.json)}: ${encode(f.type, 'v')}`;
    };
    call.push(`query: {${query.fields.map(entry).join(', ')}}`);
  } else if (query) {
    args.push(`required ${dartType(query.type)} query`);
    call.push('query: query.toJson()');
  }
  if (body) {
    args.push(`required ${dartType(body)} body`);
    call.push(`body: ${encode(body, 'body')}`);
  }
  if (route.rawBody) {
    args.push('required Uint8List bytes', 'required String contentType');
    call.push('bytes: bytes', 'contentType: contentType');
  }
  if (route.idempotent) {
    args.push('required String idempotencyKey');
    call.push('idempotencyKey: idempotencyKey');
  }
  args.push('CancelSignal? cancel');
  call.push('cancel: cancel');
  const type = response ? dartType(response) : 'void';
  const flags = [route.idempotent && 'idempotent: true'].filter(Boolean).map((f) => `, ${f}`).join('');
  const doc = route.description.replace(/\s+/g, ' ');
  return `  /// ${doc}${/[.!?]$/.test(doc) ? '' : '.'}
  Future<${type}> ${identifier(key)}({${args.join(', ')}}) => _caller.call(
    const ApiRoute('${route.id}', '${route.method}', ${quote(route.path)}, RouteAuth.${route.auth}${flags}),
    ${call.join(', ')}, decode: ${response ? decoder(response) : 'asNothing'},
  );
`;
}

function emitConstants(contract) {
  const { API_PREFIX, HEADERS, ERRORS, LAUNCH_LOCALES, PASSWORD_POLICY, PLAYBACK_INTERVALS, PROGRESS_BATCH_LIMITS, EVENTS, errorCodeForStatus } = contract;
  for (const [name, value] of Object.entries({ API_PREFIX, HEADERS, ERRORS, LAUNCH_LOCALES, PASSWORD_POLICY, PLAYBACK_INTERVALS, PROGRESS_BATCH_LIMITS, EVENTS, errorCodeForStatus })) {
    if (value === undefined) throw new Error(`The contract no longer exports ${name}`);
  }
  const client = { networkError: 'NETWORK_ERROR', timeout: 'TIMEOUT', invalidResponse: 'INVALID_RESPONSE' };
  const codes = Object.entries(ERRORS).map(([code, spec]) => `  ${identifier(code)}(${quote(code)}, ${spec.status})`);
  const byStatus = [];
  for (let status = 400; status < 600; status += 1) {
    const code = errorCodeForStatus(status);
    if (code !== (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST')) byStatus.push(`    ${status} => ${identifier(code)},`);
  }
  const events = Object.entries(EVENTS).filter(([, e]) => e.origin === 'client');
  return `${HEAD}
const String apiPrefix = ${quote(API_PREFIX)};

/// Header names of the API.
abstract final class ApiHeaders {
${Object.entries(HEADERS).map(([k, v]) => `  static const String ${identifier(k)} = ${quote(v)};`).join('\n')}
}

abstract final class PlaybackIntervals {
${Object.entries(PLAYBACK_INTERVALS).map(([k, v]) => `  static const Duration ${identifier(k)} = Duration(seconds: ${v});`).join('\n')}
}

abstract final class ProgressBatchLimits {
  static const int maxEvents = ${PROGRESS_BATCH_LIMITS.maxEvents};
  static const Duration maxAge = Duration(days: ${PROGRESS_BATCH_LIMITS.maxAgeDays});
}

abstract final class PasswordPolicy {
  static const int minLength = ${PASSWORD_POLICY.minLength};
  static const int maxLength = ${PASSWORD_POLICY.maxLength};
}

/// The interface languages at launch. \`urlSegment\` is the first part of a web address: /ru/series/...
enum LaunchLocale {
${LAUNCH_LOCALES.map((l) => `  ${identifier(l.code)}(${quote(l.code)}, ${quote(l.urlSegment)}, rtl: ${l.direction === 'RTL'})`).join(',\n')};

  const LaunchLocale(this.code, this.urlSegment, {required this.rtl});
  final String code;
  final String urlSegment;
  final bool rtl;
}

/// Client events accepted by \`api.analytics.ingestEvents\`.
enum ClientEventName {
${events.map(([name, e]) => `  ${identifier(name)}(${quote(name)}, ${e.version ?? 1})`).join(',\n')};

  const ClientEventName(this.wire, this.version);
  final String wire;
  final int version;
}

/// Codes of error answers. Texts for people are chosen by code, never from the English \`message\`.
enum ApiErrorCode {
${codes.join(',\n')},

  /// Failures before a valid answer exists.
${Object.entries(client).map(([k, v]) => `  ${k}(${quote(v)}, 0)`).join(',\n')},

  /// A code this build does not know yet.
  unknown('', 0);

  const ApiErrorCode(this.wire, this.status);
  final String wire;
  final int status;

  static final Map<String, ApiErrorCode> _byWire = {for (final code in values) code.wire: code};
  static ApiErrorCode parse(String wire) => _byWire[wire] ?? unknown;

  /// For answers without an envelope, for example from a proxy.
  static ApiErrorCode forStatus(int status) => switch (status) {
${byStatus.join('\n')}
    >= 500 => internalError,
    _ => badRequest,
  };
}
`;
}
