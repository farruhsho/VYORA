// Proves that the migrations build exactly the database that schema.prisma and prisma/sql/*.sql describe:
//   1. `prisma migrate deploy` runs on an empty database.
//   2. Prisma sees no drift between the result and schema.prisma.
//   3. Columns, constraints, indexes, triggers and functions equal those of a database built from the sources.
// Change schema.prisma or prisma/sql without a migration, and this fails.
// Usage: DATABASE_URL=... npm run db:verify   (the server of that URL is used, with two throwaway databases)
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = path.join(root, 'prisma/schema.prisma');
const sqlDir = path.join(root, 'prisma/sql');
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const server = process.env.DATABASE_URL ?? 'postgresql://app:app_dev_only@localhost:54329/postgres';
const suffix = `${process.pid}_test`;
const MIGRATED = `app_migrations_${suffix}`;
const REFERENCE = `app_reference_${suffix}`;

const urlOf = (database) => {
  const url = new URL(server);
  url.pathname = `/${database}`;
  return url.toString();
};
const prisma = (database, args, input) =>
  execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: root,
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, DATABASE_URL: urlOf(database), PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
const withClient = async (database, fn) => {
  const client = new PrismaClient({ datasourceUrl: urlOf(database), errorFormat: 'minimal' });
  try {
    return await fn(client);
  } finally {
    await client.$disconnect();
  }
};

/** Definition of every object, keyed by its name. Extension objects are left out. */
const CATALOG = {
  columns: `select table_name || '.' || column_name as name,
      concat_ws(' ', udt_name, character_maximum_length, numeric_precision, numeric_scale, datetime_precision, is_nullable,
        coalesce(column_default, '-')) as def
    from information_schema.columns where table_schema = 'public' and table_name <> '_prisma_migrations'`,
  constraints: `select conrelid::regclass::text || '.' || conname as name,
      pg_get_constraintdef(oid) || ' ' || condeferrable || ' ' || condeferred as def
    from pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0
      and conrelid::regclass::text <> '_prisma_migrations'`,
  indexes: `select indexname as name, indexdef as def from pg_indexes
    where schemaname = 'public' and tablename <> '_prisma_migrations'`,
  triggers: `select tgrelid::regclass::text || '.' || tgname as name, pg_get_triggerdef(oid) || ' ' || tgenabled::text as def
    from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'pgboss.%'`,
  functions: `select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`,
  enums: `select t.typname as name, string_agg(e.enumlabel, ',' order by e.enumsortorder) as def
    from pg_type t join pg_enum e on e.enumtypid = t.oid
    where t.typnamespace = 'public'::regnamespace group by t.typname`,
};
const snapshot = (client) =>
  Promise.all(
    Object.entries(CATALOG).map(async ([kind, sql]) => [
      kind,
      new Map((await client.$queryRawUnsafe(sql)).map((row) => [row.name, row.def])),
    ]),
  ).then(Object.fromEntries);

const problems = [];
await withClient('postgres', async (admin) => {
  for (const name of [MIGRATED, REFERENCE])
    await admin.$executeRawUnsafe(`create database ${name} template template0 encoding 'UTF8'`);
  try {
    prisma(MIGRATED, ['migrate', 'deploy', '--schema', schema]);
    console.log('ok    migrate deploy on an empty database');

    try {
      prisma(MIGRATED, [
        'migrate',
        'diff',
        '--from-url',
        urlOf(MIGRATED),
        '--to-schema-datamodel',
        schema,
        '--exit-code',
      ]);
      console.log('ok    no drift between the migrated database and schema.prisma');
    } catch (error) {
      problems.push(`drift: ${error.stdout ?? error.message}`);
    }

    const init = prisma(REFERENCE, [
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      schema,
      '--script',
    ]);
    const files = readdirSync(sqlDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();
    const sources = [init, ...files.map((file) => readFileSync(path.join(sqlDir, file), 'utf8'))];
    for (const sql of sources) prisma(REFERENCE, ['db', 'execute', '--schema', schema, '--stdin'], sql);

    const [migrated, reference] = [
      await withClient(MIGRATED, snapshot),
      await withClient(REFERENCE, snapshot),
    ];
    for (const kind of Object.keys(CATALOG)) {
      const [have, want] = [migrated[kind], reference[kind]];
      for (const [name, def] of want) {
        if (!have.has(name)) problems.push(`${kind}: ${name} is missing in the migrations`);
        else if (have.get(name) !== def)
          problems.push(`${kind}: ${name} differs\n  migrations: ${have.get(name)}\n  sources:    ${def}`);
      }
      for (const name of have.keys())
        if (!want.has(name)) problems.push(`${kind}: ${name} exists only in the migrations`);
      console.log(`${problems.length === 0 ? 'ok   ' : 'check'} ${want.size} ${kind} compared`);
    }
  } finally {
    for (const name of [MIGRATED, REFERENCE])
      await admin.$executeRawUnsafe(`drop database if exists ${name} with (force)`);
  }
});
if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n${problems.slice(0, 40).join('\n')}`);
  process.exit(1);
}
