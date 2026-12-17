// Proves that schema.prisma + prisma/sql/*.sql really apply to PostgreSQL 17 (not just `prisma validate`).
// Builds the init SQL from the Prisma datamodel, applies it to a throwaway database, then applies every
// integrity SQL file TWICE (they must be idempotent). Prints table/trigger/check/index counts.
// Needs the dev database running (`npm run db:start`), or the server of DATABASE_URL. It creates its own database there.
// Usage: npm run db:check [-- --keep] [-- --db <name_test>]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import pg from 'pg';

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const dbArg = args.indexOf('--db');
const db = dbArg >= 0 ? args[dbArg + 1] : 'app_schema_check_test';
if (!/^[a-z0-9_]+_test$/.test(db)) {
  console.error('Refusing to run: the scratch database name must end in _test');
  process.exit(2);
}

// The server of DATABASE_URL (CI), or the local development server. Only the host and the account are taken from it.
const server = new URL(
  process.env.DATABASE_URL ?? `postgres://app:app_dev_only@localhost:${process.env.APP_DEV_PG_PORT ?? 54329}`,
);
const urlOf = (name) => Object.assign(new URL(server), { pathname: `/${name}`, search: '' }).href;
const schema = resolve('apps/backend/prisma/schema.prisma');
const sqlDir = resolve('apps/backend/prisma/sql');
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');

const prisma = (...a) =>
  execFileSync(process.execPath, [prismaCli, ...a], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, DATABASE_URL: urlOf(db) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

prisma('validate', '--schema', schema);
const init = prisma('migrate', 'diff', '--from-empty', '--to-schema-datamodel', schema, '--script');

const admin = new pg.Client({ connectionString: urlOf('postgres') });
await admin.connect();
await admin.query(`drop database if exists ${db} with (force)`);
await admin.query(`create database ${db} template template0 encoding 'UTF8'`);

const client = new pg.Client({ connectionString: urlOf(db) });
await client.connect();

let failed = false;
const apply = async (label, sql) => {
  try {
    await client.query(sql);
    console.log(`ok    ${label}`);
  } catch (e) {
    failed = true;
    const pos = Number(e.position || 0);
    const line = pos ? sql.slice(0, pos).split('\n').length : '?';
    console.error(`FAIL  ${label}: [${e.code}] ${e.message} (line ${line})`);
    if (pos) console.error(sql.slice(Math.max(0, pos - 160), pos + 160));
  }
};

await apply('init (from schema.prisma)', init);
const files = readdirSync(sqlDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
for (const pass of [1, 2]) {
  for (const f of files) {
    if (!failed) await apply(`${f} (pass ${pass})`, readFileSync(resolve(sqlDir, f), 'utf8'));
  }
}

if (!failed) {
  const { rows } = await client.query(`select
    (select count(*)::int from information_schema.tables where table_schema = 'public') as tables,
    (select count(*)::int from pg_trigger where not tgisinternal) as triggers,
    (select count(*)::int from pg_constraint where contype = 'c') as checks,
    (select count(*)::int from pg_indexes where schemaname = 'public') as indexes`);
  console.log(rows[0]);
}
await client.end();
if (!keep) await admin.query(`drop database if exists ${db} with (force)`);
await admin.end();
process.exit(failed ? 1 : 0);
