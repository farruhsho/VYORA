// Local development PostgreSQL 17 without Docker (decision D-003).
// Starts a real Postgres server from the embedded-postgres npm binaries,
// creates the vyora_dev and vyora_test databases, and stays in the foreground.
// Usage: npm run db:start   (Ctrl+C to stop)
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = Number(process.env.VYORA_DEV_PG_PORT ?? 54329);
const USER = 'vyora';
const PASSWORD = 'vyora_dev_only'; // local-only credential; never used outside this machine
const dataDir = resolve(process.cwd(), '.dev/pg');
const DATABASES = ['vyora_dev', 'vyora_test'];

const server = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: USER,
  password: PASSWORD,
  port: PORT,
  persistent: true,
  onLog: () => {},
});

if (!existsSync(resolve(dataDir, 'PG_VERSION'))) {
  console.log(`[dev-db] initialising cluster in ${dataDir}`);
  await server.initialise();
}
await server.start();

const admin = new pg.Client({ connectionString: `postgres://${USER}:${PASSWORD}@localhost:${PORT}/postgres` });
await admin.connect();
for (const db of DATABASES) {
  const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [db]);
  if (!rowCount) {
    await admin.query(`create database ${db}`);
    console.log(`[dev-db] created database ${db}`);
  }
}
await admin.end();

console.log(`[dev-db] PostgreSQL ready on localhost:${PORT}`);
console.log(`[dev-db] DATABASE_URL=postgresql://${USER}:${PASSWORD}@localhost:${PORT}/vyora_dev?schema=public`);

const stop = async () => {
  console.log('\n[dev-db] stopping...');
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
