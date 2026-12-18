// Route check of docs/IMPLEMENTATION_PLAN.md section 2. Fails when
//   1. a route of a finished wave is not bound,
//   2. a route is neither in a package nor in section 8 (packages/contracts/src/route-plan.ts, which wins),
//   3. a route has two owners,
//   4. code in apps/web/src or apps/mobile/lib calls a route that is not bound yet.
// A route is bound when Nest serves it: a controller of apps/backend/src names it in @Route, and a module that AppModule
// reaches through `imports` lists that controller. Reads the built contracts package.
// Usage: node scripts/check-routes.mjs --wave <last finished wave>   (after npm run build:packages)
//        node scripts/check-routes.mjs --self-test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Calls of a route that its package has not bound yet. Each names the wave that binds it; from then on rule 1 asks for
 * the binding. A staff page of wave 0 that calls such a route shows its error state until then.
 */
export const EARLY_CALLS = {
  'studio.listProjects': {
    wave: 4,
    why: 'project list of wave 0 (features/studio/ProjectList.tsx); W4-2 binds it',
  },
};

const ROUTE_LINE = /^- `(\w+)` \((\d+)\): (.+)$/;

/**
 * Owners of routes as the plan lists them: the 73 routes of wave 0, the "Routes (N)" block of every package and the
 * groups of section 8. A count that does not match its list is an error of the plan.
 */
export function readPlan(text) {
  const owners = [];
  const unbound = [];
  const errors = [];
  let owner = null;
  let inBlock = false;
  /** Null in section 8, whose groups have no total. */
  let declared = null;
  let listed = 0;
  const closeBlock = () => {
    if (inBlock && declared !== null && declared !== listed)
      errors.push(`${owner.name}: the plan says ${declared} routes and lists ${listed}`);
    inBlock = false;
  };
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const heading = /^#### (W(\d+)-\w+)\b/.exec(line);
    const section = /^## (\d+)\./.exec(line);
    const routes = /^\*\*Routes (?:of wave 0 )?\((\d+)\)\*\*/.exec(line);
    const group = /^\*\*(U-\d+) /.exec(line);
    const entry = ROUTE_LINE.exec(line);
    if (heading || section) {
      closeBlock();
      owner = heading ? { name: heading[1], wave: Number(heading[2]) } : null;
      if (section) owner = section[1] === '8' ? { name: 'section 8', wave: null } : null;
    } else if (routes) {
      closeBlock();
      if (line.includes('of wave 0')) owner = { name: 'wave 0', wave: 0 };
      if (!owner) errors.push(`line ${index + 1}: a route block outside a package`);
      inBlock = Boolean(owner);
      declared = Number(routes[1]);
      listed = 0;
    } else if (group && owner?.name === 'section 8') {
      inBlock = true;
      declared = null;
    } else if (entry && inBlock) {
      const [, domain, count, list] = entry;
      const names = list.split(',').map((name) => name.trim());
      if (names.length !== Number(count))
        errors.push(`${owner.name}: \`${domain}\` says ${count} routes and lists ${names.length}`);
      const target = owner.name === 'section 8' ? unbound : owners;
      for (const name of names) target.push({ id: `${domain}.${name}`, owner: owner.name, wave: owner.wave });
      listed += names.length;
    } else if (inBlock && line.trim() !== '' && owner.name !== 'section 8') {
      closeBlock();
    }
  }
  closeBlock();
  return { owners, unbound, errors };
}

const CLASS = /^[ \t]*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/gm;

/**
 * Route ids named in @Route of the given TypeScript sources: `routes.d.name`, `const api = routes.d` with `api.name`,
 * `const { d, e: alias } = routes` with `alias.name`, and `const { name } = routes.d` with `name`. With `mounted`
 * (keys `path#Class` of readMounted) a route of a controller that no module mounts goes to `unmounted`, not `bound`.
 */
export function readBindings(files, mounted = null) {
  const bound = new Map();
  const unmounted = new Map();
  const errors = [];
  for (const { path, text: source } of files) {
    const text = withoutComments(source);
    const classes = [...text.matchAll(CLASS)];
    const names = new Map([['routes', { kind: 'all' }]]);
    for (const [, alias, domain] of text.matchAll(/\bconst\s+(\w+)\s*=\s*routes\.(\w+)\s*;/g))
      names.set(alias, { kind: 'domain', domain });
    for (const [, list, domain] of text.matchAll(/\bconst\s*\{([^}]*)\}\s*=\s*routes(?:\.(\w+))?\s*;/g)) {
      for (const part of list
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)) {
        const [key, alias = key] = part.split(':').map((item) => item.trim());
        names.set(
          alias,
          domain ? { kind: 'route', id: `${domain}.${key}` } : { kind: 'domain', domain: key },
        );
      }
    }
    for (const match of text.matchAll(/@Route\(\s*([\w.]+)\s*[,)]/g)) {
      const [head, ...rest] = match[1].split('.');
      const name = names.get(head);
      const id =
        name?.kind === 'route' && rest.length === 0
          ? name.id
          : name?.kind === 'domain' && rest.length === 1
            ? `${name.domain}.${rest[0]}`
            : name?.kind === 'all' && rest.length === 2
              ? rest.join('.')
              : null;
      const line = text.slice(0, match.index).split('\n').length;
      const controller = classes.findLast(({ index }) => index < match.index)?.[1];
      if (id === null) {
        errors.push(`${path}:${line}: cannot read the route of ${match[0]}`);
      } else if (mounted === null || mounted.has(`${path}#${controller}`)) {
        bound.set(id, [...(bound.get(id) ?? []), `${path}:${line}`]);
      } else {
        unmounted.set(id, [...(unmounted.get(id) ?? []), `${path}:${line} (${controller})`]);
      }
    }
  }
  return { bound, unmounted, errors };
}

const QUOTES = new Set(['"', "'", '`']);

/**
 * Index after the string that starts at `start`. A quote or apostrophe ends at the line, so that the apostrophe of JSX
 * text does not swallow the code after it; Dart's ''' and """ and template literals may span lines.
 */
function stringEnd(text, start) {
  const quote = text[start];
  const close = quote !== '`' && text.startsWith(quote.repeat(3), start) ? quote.repeat(3) : quote;
  const multiline = close.length === 3 || quote === '`';
  let index = start + close.length;
  while (index < text.length && !text.startsWith(close, index)) {
    if (!multiline && text[index] === '\n') return index;
    index += text[index] === '\\' ? 2 : 1;
  }
  return index + close.length;
}

/**
 * The text with blanks for its comments, so that indexes and lines stay. A slash after a backslash belongs to a regular
 * expression such as `/\/*$/` or `/^https?:\/\//`, not to a comment.
 */
function withoutComments(text) {
  let out = '';
  for (let index = 0; index < text.length;) {
    let end = index + 1;
    const escaped = text[index - 1] === '\\';
    if (QUOTES.has(text[index])) end = stringEnd(text, index);
    else if (!escaped && text.startsWith('//', index))
      end = text.indexOf('\n', index) === -1 ? text.length : text.indexOf('\n', index);
    else if (!escaped && text.startsWith('/*', index))
      end = text.indexOf('*/', index) === -1 ? text.length : text.indexOf('*/', index) + 2;
    const part = text.slice(index, end);
    out += part.length > 1 && !QUOTES.has(part[0]) ? part.replace(/[^\n]/g, ' ') : part;
    index = end;
  }
  return out;
}

/** Index after the bracket that closes the one at `open`. */
function closing(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (QUOTES.has(text[index])) index = stringEnd(text, index) - 1;
    else if ('([{'.includes(text[index])) depth++;
    else if (')]}'.includes(text[index]) && --depth === 0) return index + 1;
  }
  throw new Error(`no closing bracket for the one at ${open}`);
}

/** The comma-separated items of a list or object body, without what nested brackets contain. */
function items(body) {
  const found = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < body.length; index++) {
    if (QUOTES.has(body[index])) index = stringEnd(body, index) - 1;
    else if ('([{'.includes(body[index])) depth++;
    else if (')]}'.includes(body[index])) depth--;
    else if (body[index] === ',' && depth === 0) {
      found.push(body.slice(start, index));
      start = index + 1;
    }
  }
  found.push(body.slice(start));
  return found.map((item) => item.trim()).filter(Boolean);
}

/** Items of the array literal that starts at `open`. */
const arrayAt = (text, open) => items(text.slice(open + 1, closing(text, open) - 1));

export const APP_MODULE = { path: 'apps/backend/src/app.module.ts', name: 'AppModule' };

/**
 * Controllers that Nest mounts: keys `path#Class` of the `controllers` of every module that `entry` reaches through
 * `imports`, including `forwardRef(() => X)`, `X.forRoot(...)` and spread constant arrays. Names resolve through the
 * relative imports and re-exports of each file; a name from a package is not ours and is skipped. Modules inside the
 * options of a dynamic module (`X.forRoot({ imports: [Y] })`) are not followed: their controllers read as not served.
 */
export function readMounted(files, entry = APP_MODULE) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const errors = [];
  const fileOf = (from, specifier) => {
    const base = posix.join(posix.dirname(from), specifier);
    return [`${base}.ts`, `${base}/index.ts`, base].find((candidate) => byPath.has(candidate)) ?? null;
  };
  /** `path#name` of the declaration, null for a package, undefined when nothing declares it. */
  const declaration = (path, name, depth = 0) => {
    const { text } = byPath.get(path);
    const declared = new RegExp(
      `^[ \\t]*(?:export\\s+)?(?:default\\s+)?(?:abstract\\s+)?(?:class|const|let)\\s+${name}\\b`,
      'm',
    );
    if (declared.test(text)) return `${path}#${name}`;
    if (depth > 20) return undefined;
    for (const [, list, specifier] of text.matchAll(
      /\b(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g,
    )) {
      for (const part of list.split(',')) {
        const [original, local = original] = part
          .replace(/^\s*type\s+/, '')
          .split(/\s+as\s+/)
          .map((item) => item.trim());
        if (local !== name) continue;
        if (!specifier.startsWith('.')) return null;
        const target = fileOf(path, specifier);
        return target ? declaration(target, original, depth + 1) : undefined;
      }
    }
    for (const [, specifier] of text.matchAll(/\bexport\s*\*\s*from\s*['"](\.[^'"]+)['"]/g)) {
      const target = fileOf(path, specifier);
      const found = target ? declaration(target, name, depth + 1) : undefined;
      if (found !== undefined) return found;
    }
    return undefined;
  };

  const modules = new Map();
  for (const { path, text } of files) {
    if (!text.includes('@Module(')) continue;
    const code = withoutComments(text);
    for (const match of code.matchAll(/@Module\(/g)) {
      const open = match.index + match[0].length - 1;
      const end = closing(code, open);
      const name = /\bclass\s+(\w+)/.exec(code.slice(end))?.[1];
      const argument = code.slice(open + 1, end - 1).trim();
      const meta = { path, imports: [], controllers: [] };
      if (argument.startsWith('{')) {
        for (const part of items(argument.slice(1, closing(argument, 0) - 1))) {
          const property = /^(imports|controllers)\s*:\s*\[/.exec(part);
          if (property) meta[property[1]] = arrayAt(part, property[0].length - 1);
        }
      }
      modules.set(`${path}#${name}`, meta);
    }
  }

  /** `path#Class` of each item of a module list. */
  const refs = (path, list) =>
    list.flatMap((item) => {
      const spread = /^\.\.\.\s*(\w+)$/.exec(item)?.[1];
      const name =
        spread ??
        /^forwardRef\(\s*\(\)\s*=>\s*(\w+)\s*\)$/.exec(item)?.[1] ??
        /^\{[\s\S]*?\bmodule\s*:\s*(\w+)/.exec(item)?.[1] ??
        /^(\w+)/.exec(item)?.[1];
      const key = name === undefined ? undefined : declaration(path, name);
      if (key === null) return [];
      if (key === undefined) {
        errors.push(`${path}: cannot find ${item} of a module`);
        return [];
      }
      if (!spread) return [key];
      const [file] = key.split('#');
      const code = withoutComments(byPath.get(file).text);
      const array = new RegExp(`\\b(?:const|let)\\s+${spread}\\b[^=]*=\\s*\\[`).exec(code);
      if (array) return refs(file, arrayAt(code, array.index + array[0].length - 1));
      errors.push(`${path}: cannot read the list ${spread} of a module`);
      return [];
    });

  const mounted = new Set();
  const start = `${entry.path}#${entry.name}`;
  if (!modules.has(start)) errors.push(`${entry.path} declares no module ${entry.name}`);
  const seen = new Set();
  for (const queue = [start]; queue.length > 0;) {
    const key = queue.shift();
    const module = modules.get(key);
    // A class without @Module is a provider or comes from a package; neither mounts our controllers.
    if (seen.has(key) || !module) continue;
    seen.add(key);
    queue.push(...refs(module.path, module.imports));
    for (const controller of refs(module.path, module.controllers)) mounted.add(controller);
  }
  return { mounted, errors };
}

/**
 * Routes that client code calls: `<anything>.<domain>.<name>`, and aliases followed by `alias.<name>` or
 * `alias().<name>`: `const auth = api.auth;`, `final auth = ref.read(apiProvider).auth;`, and Dart fields and
 * parameters of a domain client type such as `final PlaybackApi api;` or `final AuthApi Function() auth;`. A TS client
 * typed `ApiClient<{ wallet: ... }>` is called as `client.wallet.<name>`, the first form. Only names that are routes of
 * that domain count, so `state.wallet.balance` is not a call.
 */
export function readCalls(files, routeIds) {
  const domains = new Map();
  for (const id of routeIds) {
    const [domain, name] = id.split('.');
    if (!domains.has(domain)) domains.set(domain, new Set());
    domains.get(domain).add(name);
  }
  const pattern = [...domains.keys()].join('|');
  const calls = new Map();
  const add = (id, where) => calls.set(id, [...(calls.get(id) ?? []), where]);
  for (const { path, text: source } of files) {
    // A usage example in a comment is not a call.
    const text = withoutComments(source);
    const lineOf = (index) => text.slice(0, index).split('\n').length;
    for (const match of text.matchAll(new RegExp(`\\.\\s*(${pattern})\\s*\\.\\s*(\\w+)\\b`, 'g'))) {
      const [, domain, name] = match;
      if (domains.get(domain).has(name)) add(`${domain}.${name}`, `${path}:${lineOf(match.index)}`);
    }
    const aliases = [
      ...text.matchAll(
        new RegExp(`\\b(?:const|let|final|var)\\s+(\\w+)\\s*=\\s*[^;=]*?\\.\\s*(${pattern})\\s*;`, 'g'),
      ),
    ].map(([, alias, domain]) => [alias, domain]);
    if (path.endsWith('.dart')) {
      for (const [, type, alias] of text.matchAll(
        /\b([A-Z]\w*?)Api\??\s+(?:Function\s*\([^)]*\)\??\s+)?(\w+)\s*[;,)=]/g,
      )) {
        const domain = type[0].toLowerCase() + type.slice(1);
        if (domains.has(domain)) aliases.push([alias, domain]);
      }
    }
    for (const [alias, domain] of aliases) {
      for (const match of text.matchAll(
        new RegExp(`\\b${alias}\\s*(?:\\(\\s*\\))?\\s*[?!]?\\.\\s*(\\w+)\\b`, 'g'),
      )) {
        if (domains.get(domain).has(match[1])) add(`${domain}.${match[1]}`, `${path}:${lineOf(match.index)}`);
      }
    }
  }
  return calls;
}

/**
 * The four rules. `wave` is the last finished wave. `unmounted` holds the routes of controllers that no module mounts:
 * they are not bound, but they name the reason. Returns failures and notes; a note does not fail.
 */
export function check({
  routeIds,
  plan,
  unboundIds,
  bound,
  unmounted = new Map(),
  calls,
  wave,
  earlyCalls = EARLY_CALLS,
}) {
  const failures = [...plan.errors];
  const notes = [];
  const known = new Set(routeIds);
  const notServed = (id) =>
    unmounted.has(id) ? `: ${unmounted.get(id)[0]} is in no module that AppModule imports` : '';
  const owners = new Map();
  for (const { id, owner, wave: of } of plan.owners) {
    if (!known.has(id)) failures.push(`${owner} lists ${id}, which the contract does not have`);
    owners.set(id, [...(owners.get(id) ?? []), { owner, wave: of }]);
  }
  for (const id of unboundIds)
    owners.set(id, [...(owners.get(id) ?? []), { owner: 'section 8', wave: null }]);

  // Rule 3: one owner per route.
  for (const [id, list] of owners)
    if (list.length > 1)
      failures.push(`${id} has ${list.length} owners: ${list.map(({ owner }) => owner).join(', ')}`);
  // Rule 2: every route of the contract has a place.
  for (const id of routeIds)
    if (!owners.has(id)) failures.push(`${id} is in no package and not in section 8`);
  // Rule 1: the routes of finished waves are bound.
  for (const [id, list] of owners) {
    const of = list.find(({ wave: w }) => w !== null);
    if (of && of.wave <= wave && !bound.has(id))
      failures.push(`${id} of ${of.owner} (wave ${of.wave}) is not bound${notServed(id)}`);
  }
  // Also unmounted controllers: Nest refuses to start once a second binding or an unknown route gets mounted.
  for (const id of new Set([...bound.keys(), ...unmounted.keys()])) {
    const where = [...(bound.get(id) ?? []), ...(unmounted.get(id) ?? [])];
    if (!known.has(id)) failures.push(`${where[0]} binds ${id}, which the contract does not have`);
    if (unboundIds.has(id)) failures.push(`${where[0]} binds ${id} of section 8`);
    if (where.length > 1) failures.push(`${id} is bound ${where.length} times: ${where.join(', ')}`);
  }
  // Rule 4: clients call only bound routes.
  for (const [id, where] of calls) {
    if (bound.has(id)) continue;
    const early = earlyCalls[id];
    if (early && wave < early.wave)
      notes.push(`${id} is called before wave ${early.wave} binds it: ${early.why}`);
    else
      failures.push(
        `${where[0]} calls ${id}, which is not bound${where.length > 1 ? ` (and ${where.length - 1} more)` : ''}` +
          notServed(id),
      );
  }
  for (const id of Object.keys(earlyCalls))
    if (bound.has(id)) notes.push(`${id} is bound now: take it off EARLY_CALLS`);
  return { failures, notes };
}

function sources(root, { extensions, skip }) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const name = relative(root, path).replaceAll('\\', '/');
      if (skip(name)) continue;
      if (entry.isDirectory()) walk(path);
      else if (extensions.some((extension) => entry.name.endsWith(extension)))
        found.push({
          path: relative(process.cwd(), path).replaceAll('\\', '/'),
          text: readFileSync(path, 'utf8'),
        });
    }
  };
  walk(root);
  return found;
}

const isTest = (name) =>
  /\.(spec|test|fixture-spec)\.tsx?$/.test(name) || /(^|\/)(test|__tests__)\//.test(name);

function run(wave) {
  const repo = resolve(fileURLToPath(import.meta.url), '../..');
  process.chdir(repo);
  const contracts = createRequire(import.meta.url)(resolve(repo, 'packages/contracts/dist/index.js'));
  const routeIds = contracts.routeList.map(({ id }) => id);
  const plan = readPlan(readFileSync('docs/IMPLEMENTATION_PLAN.md', 'utf8'));
  const unboundIds = contracts.UNBOUND_ROUTE_IDS;
  const backend = sources(resolve('apps/backend/src'), {
    extensions: ['.ts'],
    skip: (name) => name.endsWith('.d.ts') || isTest(name),
  });
  const { mounted, errors: moduleErrors } = readMounted(backend);
  const { bound, unmounted, errors } = readBindings(backend, mounted);
  const calls = readCalls(
    [
      ...sources(resolve('apps/web/src'), { extensions: ['.ts', '.tsx'], skip: isTest }),
      ...sources(resolve('apps/mobile/lib'), {
        extensions: ['.dart'],
        skip: (name) => name.startsWith('generated'),
      }),
    ],
    routeIds,
  );
  const { failures, notes } = check({ routeIds, plan, unboundIds, bound, unmounted, calls, wave });
  failures.unshift(...moduleErrors, ...errors);
  const idle = new Map();
  for (const where of [...unmounted.values()].flat()) {
    const controller = / \((\w+)\)$/.exec(where)[1];
    idle.set(controller, (idle.get(controller) ?? 0) + 1);
  }
  if (idle.size > 0)
    notes.push(
      `not served, no module that AppModule imports lists them: ${[...idle].map(([name, count]) => `${name} (${count})`).join(', ')}`,
    );
  const documented = new Set(plan.unbound.map(({ id }) => id));
  const drift =
    [...unboundIds].filter((id) => !documented.has(id)).length +
    [...documented].filter((id) => !unboundIds.has(id)).length;
  if (drift > 0)
    notes.push(`section 8 of the plan and route-plan.ts differ in ${drift} routes; route-plan.ts wins`);
  for (const note of notes) console.log(`note  ${note}`);
  for (const failure of failures) console.log(`FAIL  ${failure}`);
  console.log(
    `${routeIds.length} routes: ${plan.owners.length} in packages, ${unboundIds.size} in section 8, ${bound.size} bound, ` +
      `${unmounted.size} in unmounted controllers, ${calls.size} called by clients; last finished wave ${wave}: ${failures.length === 0 ? 'ok' : `${failures.length} failures`}`,
  );
  return failures.length === 0;
}

function selfTest() {
  const plan = readPlan(
    [
      '## 2. Work',
      '**Routes of wave 0 (2)**',
      '',
      '- `auth` (2): login, logout',
      '## 4. Packages',
      '#### W1-1 Media',
      '**Routes (3)**',
      '',
      '- `media` (2): getAsset, listAssets',
      '- `admin` (1): listSeries',
      '',
      '**Decisions**',
      '- `media` (1): notARoute',
      '#### W2-1 Wallet',
      '**Routes (2)**',
      '- `wallet` (1): getWallet, listLedger',
      '## 8. Unbound routes',
      '**U-01 Store**',
      '- `wallet` (1): claimDailyReward',
      '## 9. Requests',
    ].join('\n'),
  );
  assert.deepEqual(
    plan.owners.map(({ id, wave }) => `${id}@${wave}`),
    [
      'auth.login@0',
      'auth.logout@0',
      'media.getAsset@1',
      'media.listAssets@1',
      'admin.listSeries@1',
      'wallet.getWallet@2',
      'wallet.listLedger@2',
    ],
  );
  assert.deepEqual(
    plan.unbound.map(({ id }) => id),
    ['wallet.claimDailyReward'],
  );
  assert.deepEqual(plan.errors, ['W2-1: `wallet` says 1 routes and lists 2']);

  const { bound, errors } = readBindings([
    {
      path: 'a.ts',
      text: 'const api = routes.media;\n@Route(api.getAsset)\n@Route(routes.auth.login, { x: 1 })',
    },
    {
      path: 'b.ts',
      text: 'const { admin, wallet: money } = routes;\n@Route(admin.listSeries)\n@Route(money.getWallet)',
    },
    { path: 'c.ts', text: 'const { listAssets: list } = routes.media;\n@Route(list)\n@Route(other.thing)' },
  ]);
  assert.deepEqual([...bound.keys()].sort(), [
    'admin.listSeries',
    'auth.login',
    'media.getAsset',
    'media.listAssets',
    'wallet.getWallet',
  ]);
  assert.deepEqual(errors, ['c.ts:3: cannot read the route of @Route(other.thing)']);

  const routeIds = [
    'auth.login',
    'auth.logout',
    'media.getAsset',
    'media.listAssets',
    'admin.listSeries',
    'wallet.getWallet',
    'wallet.listLedger',
    'wallet.claimDailyReward',
    'studio.listProjects',
  ];
  const calls = readCalls(
    [
      {
        path: 'w.tsx',
        text: 'await api.wallet.getWallet();\nstate.wallet.balance;\nconst q = api.wallet\n  .listLedger;',
      },
      {
        path: 'm.dart',
        text: 'final auth = ref\n  .read(apiProvider)\n  .auth;\nawait auth.logout();\napi.studio.listProjects();',
      },
      // A domain client held in a field (playback_service.dart), or behind a getter function (session_manager.dart).
      {
        path: 'p.dart',
        text: [
          'class Service {',
          '  Service({required this.api, required this.login});',
          '  final MediaApi api;',
          '  final AuthApi Function() login;',
          "  // api.listAssets() is only a comment, and so is login().logout() in 'quotes'",
          '  Future<void> show() => api.getAsset(id: 1);',
          '  Future<void> enter() => login().login(body: x);',
          '  Future<void> wallet(WalletApi? money) async => money?.listLedger();',
          '}',
        ].join('\n'),
      },
      {
        path: 'c.ts',
        text: [
          '/**',
          ' * Example: `await api.wallet.claimDailyReward();`',
          ' */',
          '// api.auth.login()',
          "const base = url.replace(/\\/*$/, '');",
          'await api.media.getAsset();',
        ].join('\n'),
      },
    ],
    routeIds,
  );
  assert.deepEqual([...calls.keys()].sort(), [
    'auth.login',
    'auth.logout',
    'media.getAsset',
    'studio.listProjects',
    'wallet.getWallet',
    'wallet.listLedger',
  ]);
  assert.deepEqual(calls.get('auth.logout'), ['m.dart:4']);
  assert.deepEqual(calls.get('media.getAsset'), ['p.dart:6', 'c.ts:6']);
  assert.deepEqual(calls.get('auth.login'), ['p.dart:7']);
  assert.deepEqual(calls.get('wallet.listLedger'), ['w.tsx:3', 'p.dart:8']);

  // Bound means served: a controller counts only when a module that AppModule reaches lists it.
  const backend = [
    {
      path: 'src/app.module.ts',
      text: [
        "import { Module, forwardRef } from '@nestjs/common';",
        "import { LoggerModule } from 'nestjs-pino';",
        "import { MediaModule } from './media/media.module';",
        "import { WalletModule as Money } from './wallet';",
        "import { EXTRA } from './extra';",
        '@Module({',
        '  imports: [',
        '    // OrphanModule is not here',
        '    LoggerModule.forRootAsync({ inject: [Config], useFactory: () => ({}) }),',
        '    forwardRef(() => MediaModule),',
        '    Money,',
        '    ...EXTRA,',
        '  ],',
        '})',
        'export class AppModule {}',
      ].join('\n'),
    },
    {
      path: 'src/extra.ts',
      text: "import { AuthModule } from './auth/auth.module';\nexport const EXTRA = [AuthModule];",
    },
    {
      path: 'src/media/media.module.ts',
      text: "import { MediaController } from './media.controller';\n@Module({ controllers: [MediaController] })\nexport class MediaModule {}",
    },
    {
      path: 'src/media/media.controller.ts',
      text: [
        '@Controller()',
        'export class MediaController {',
        '  @Route(routes.media.getAsset)',
        '  get() {}',
        '}',
        '/** The class that a module forgot. */',
        '@Controller()',
        'export class MediaAdminController {',
        '  @Route(routes.media.listAssets)',
        '  list() {}',
        '}',
      ].join('\n'),
    },
    { path: 'src/wallet/index.ts', text: "export * from './wallet.module';" },
    {
      path: 'src/wallet/wallet.module.ts',
      text: [
        "import { WalletController } from './wallet.controller';",
        '@Module({ imports: [], controllers: [WalletController, LedgerController] })',
        'export class WalletModule {}',
        'class LedgerController {',
        '  @Route(routes.wallet.listLedger)',
        '  list() {}',
        '}',
      ].join('\n'),
    },
    {
      path: 'src/wallet/wallet.controller.ts',
      text: 'export class WalletController {\n  @Route(routes.wallet.getWallet)\n  get() {}\n}',
    },
    {
      path: 'src/auth/auth.module.ts',
      text: "import { AuthController } from './auth.controller';\n@Module({ controllers: [AuthController] })\nexport class AuthModule {}",
    },
    {
      path: 'src/auth/auth.controller.ts',
      text: 'export class AuthController {\n  @Route(routes.auth.login)\n  in() {}\n}',
    },
    {
      path: 'src/orphan/orphan.module.ts',
      text: "import { OrphanController } from './orphan.controller';\n@Module({ controllers: [OrphanController] })\nexport class OrphanModule {}",
    },
    {
      path: 'src/orphan/orphan.controller.ts',
      text: 'export class OrphanController {\n  @Route(routes.admin.listSeries)\n  list() {}\n}',
    },
  ];
  const entry = { path: 'src/app.module.ts', name: 'AppModule' };
  const served = readMounted(backend, entry);
  assert.deepEqual(served.errors, []);
  assert.deepEqual([...served.mounted].sort(), [
    'src/auth/auth.controller.ts#AuthController',
    'src/media/media.controller.ts#MediaController',
    'src/wallet/wallet.controller.ts#WalletController',
    'src/wallet/wallet.module.ts#LedgerController',
  ]);
  const split = readBindings(backend, served.mounted);
  assert.deepEqual([...split.bound.keys()].sort(), [
    'auth.login',
    'media.getAsset',
    'wallet.getWallet',
    'wallet.listLedger',
  ]);
  assert.deepEqual(Object.fromEntries(split.unmounted), {
    'media.listAssets': ['src/media/media.controller.ts:9 (MediaAdminController)'],
    'admin.listSeries': ['src/orphan/orphan.controller.ts:2 (OrphanController)'],
  });
  const lost = readMounted(
    [
      {
        path: 'src/app.module.ts',
        text: "import { Gone } from './gone';\n@Module({ imports: [Gone] })\nexport class AppModule {}",
      },
    ],
    entry,
  );
  assert.deepEqual(lost.errors, ['src/app.module.ts: cannot find Gone of a module']);
  assert.deepEqual(readMounted([], entry).errors, ['src/app.module.ts declares no module AppModule']);

  const base = {
    routeIds,
    plan: { ...plan, errors: [] },
    unboundIds: new Set(['wallet.claimDailyReward']),
    calls: new Map(),
    earlyCalls: {},
  };
  const all = new Map(
    routeIds
      .filter((id) => !id.startsWith('studio') && id !== 'wallet.claimDailyReward')
      .map((id) => [id, [`${id}.ts:1`]]),
  );
  // Rule 2: studio.listProjects has no place.
  assert.deepEqual(check({ ...base, bound: all, wave: 2 }).failures, [
    'studio.listProjects is in no package and not in section 8',
  ]);
  const placed = { ...base, routeIds: routeIds.filter((id) => !id.startsWith('studio')) };
  assert.deepEqual(check({ ...placed, bound: all, wave: 2 }).failures, []);
  // Rule 1: wave 2 is finished, so its routes must be bound; while only wave 1 is, they may wait.
  const early = new Map([...all].filter(([id]) => !id.startsWith('wallet')));
  assert.deepEqual(check({ ...placed, bound: early, wave: 1 }).failures, []);
  assert.deepEqual(check({ ...placed, bound: early, wave: 2 }).failures, [
    'wallet.getWallet of W2-1 (wave 2) is not bound',
    'wallet.listLedger of W2-1 (wave 2) is not bound',
  ]);
  // A route whose controller no module mounts answers 404: rules 1 and 4 fail and say why.
  const forgotten = new Map([['wallet.getWallet', ['wallet.controller.ts:3 (WalletController)']]]);
  const notMounted = 'wallet.controller.ts:3 (WalletController) is in no module that AppModule imports';
  assert.deepEqual(
    check({
      ...placed,
      bound: new Map([...all].filter(([id]) => id !== 'wallet.getWallet')),
      unmounted: forgotten,
      calls: new Map([['wallet.getWallet', ['w.tsx:1']]]),
      wave: 2,
    }).failures,
    [
      `wallet.getWallet of W2-1 (wave 2) is not bound: ${notMounted}`,
      `w.tsx:1 calls wallet.getWallet, which is not bound: ${notMounted}`,
    ],
  );
  assert.match(
    check({ ...placed, bound: all, unmounted: forgotten, wave: 2 }).failures[0],
    /wallet.getWallet is bound 2 times: wallet.getWallet.ts:1, wallet.controller.ts:3/,
  );
  // Rule 3: two owners, and two bindings.
  const twice = { ...placed, unboundIds: new Set(['wallet.claimDailyReward', 'media.getAsset']) };
  assert.deepEqual(check({ ...twice, bound: all, wave: 2 }).failures, [
    'media.getAsset has 2 owners: W1-1, section 8',
    'media.getAsset.ts:1 binds media.getAsset of section 8',
  ]);
  assert.match(
    check({ ...placed, bound: new Map([...all, ['auth.login', ['x.ts:1', 'y.ts:2']]]), wave: 2 }).failures[0],
    /auth.login is bound 2 times/,
  );
  // Rule 4: a call of a route that is not bound fails, unless it is a known early call of a later wave.
  const called = new Map([['wallet.getWallet', ['w.tsx:1']]]);
  assert.deepEqual(check({ ...placed, bound: early, calls: called, wave: 1 }).failures, [
    'w.tsx:1 calls wallet.getWallet, which is not bound',
  ]);
  const allowed = { 'wallet.getWallet': { wave: 2, why: 'test' } };
  const waiting = check({ ...placed, bound: early, calls: called, wave: 1, earlyCalls: allowed });
  assert.deepEqual(waiting.failures, []);
  assert.deepEqual(waiting.notes, ['wallet.getWallet is called before wave 2 binds it: test']);
  console.log('check-routes self-test passed');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    selfTest();
  } else {
    const wave = Number(args[args.indexOf('--wave') + 1]);
    if (!args.includes('--wave') || !Number.isInteger(wave) || wave < 0) {
      console.error('Usage: node scripts/check-routes.mjs --wave <last finished wave> | --self-test');
      process.exit(2);
    }
    process.exit(run(wave) ? 0 : 1);
  }
}
