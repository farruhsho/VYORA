import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { seedReferenceData } from '../../prisma/seed/reference-data';
import { ensureQueues } from '../../src/kernel/jobs/boss';

const ROOT = resolve(__dirname, '../..');
/** Everything that decides what a fresh database looks like. */
const SOURCES = [
  'prisma/migrations',
  'prisma/seed',
  'src/kernel/jobs/jobs.registry.ts',
  '../../packages/contracts/dist',
];
const UNUSED_TEMPLATE_MS = 3 * 24 * 3_600_000;
const NAME = /^app_[a-z0-9_]+_test$/;

const serverUrl = (): URL =>
  new URL(process.env.DATABASE_URL ?? 'postgresql://app:app_dev_only@localhost:54329/app_test?schema=public');

function urlOf(database: string): string {
  const url = serverUrl();
  url.pathname = `/${database}`;
  url.searchParams.delete('options');
  return url.toString();
}

function hashOf(path: string, hash = createHash('sha256')): ReturnType<typeof createHash> {
  if (!statSync(path).isDirectory()) return hash.update(readFileSync(path));
  for (const name of readdirSync(path).sort()) {
    if (!name.endsWith('.map')) hashOf(join(path, name), hash.update(name));
  }
  return hash;
}

/** A migrated and seeded database that every suite copies. It is built once per version of the migrations and seeds. */
export function templateName(): string {
  const hash = createHash('sha256');
  for (const source of SOURCES) hashOf(resolve(ROOT, source), hash);
  return `app_tpl_${hash.digest('hex').slice(0, 16)}_test`;
}

async function withAdmin<T>(fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const url = new URL(urlOf('postgres'));
  url.searchParams.set('connection_limit', '1');
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

export async function ensureTemplate(): Promise<string> {
  const name = templateName();
  await withAdmin(async (db) => {
    // Two test runs at the same time build it once.
    await db.$executeRaw`SELECT pg_advisory_lock(hashtextextended(${name}, 0))`;
    const [found] = await db.$queryRaw<{ ready: string | null }[]>`
      SELECT shobj_description(oid, 'pg_database') AS ready FROM pg_database WHERE datname = ${name}`;
    if (!found?.ready) {
      await drop(db, name);
      // template0 and UTF8: the default encoding on Windows is the one of the system language.
      await db.$executeRawUnsafe(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
      await build(name);
    }
    await db.$executeRawUnsafe(`COMMENT ON DATABASE ${name} IS '${new Date().toISOString()}'`);
    await dropUnused(db, name);
  });
  return name;
}

async function build(name: string): Promise<void> {
  const env = { ...process.env, DATABASE_URL: urlOf(name) };
  const cli = require.resolve('prisma/build/index.js');
  execFileSync(process.execPath, [cli, 'migrate', 'deploy'], { cwd: ROOT, env, stdio: 'pipe' });
  await ensureQueues(urlOf(name));
  const db = new PrismaClient({ datasourceUrl: urlOf(name) });
  try {
    await seedReferenceData(db, { developmentLegalTexts: true });
  } finally {
    await db.$disconnect();
  }
}

async function dropUnused(db: PrismaClient, current: string): Promise<void> {
  const templates = await db.$queryRaw<{ name: string; used: string | null }[]>`
    SELECT datname AS name, shobj_description(oid, 'pg_database') AS used
      FROM pg_database WHERE datname LIKE 'app\_tpl\_%\_test'`;
  for (const { name, used } of templates) {
    if (name !== current && used && Date.now() - Date.parse(used) > UNUSED_TEMPLATE_MS) await drop(db, name);
  }
}

/** Copies the template for one suite. */
export async function createDatabase(name: string): Promise<void> {
  const template = process.env.APP_TEST_TEMPLATE;
  if (!template)
    throw new Error('The template database is missing: jest must run test/harness/global-setup.ts');
  if (!NAME.test(name)) throw new Error(`"${name}" is not a test database`);
  await withAdmin(async (db) => {
    for (let attempt = 1; ; attempt++) {
      try {
        // The default strategy (WAL_LOG). FILE_COPY syncs about 2,000 files one by one, which takes 40 s on Windows.
        await db.$executeRawUnsafe(`CREATE DATABASE ${name} TEMPLATE ${template}`);
        return;
      } catch (error) {
        // The template cannot be copied while somebody is connected to it.
        if (attempt === 20 || !String(error).includes('being accessed by other users')) throw error;
        await sleep(250);
      }
    }
  });
}

export async function dropDatabase(name: string): Promise<void> {
  if (!NAME.test(name)) throw new Error(`"${name}" is not a test database`);
  await withAdmin((db) => drop(db, name));
}

/** Databases of this run that a crashed suite left behind. */
export async function dropRun(run: string): Promise<void> {
  await withAdmin(async (db) => {
    const prefix = `app_s_${run}_`;
    const left = await db.$queryRaw<{ name: string }[]>`
      SELECT datname AS name FROM pg_database WHERE starts_with(datname, ${prefix})`;
    for (const { name } of left) await drop(db, name);
  });
}

async function drop(db: PrismaClient, name: string): Promise<void> {
  await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}
