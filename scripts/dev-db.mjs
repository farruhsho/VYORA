// Local development PostgreSQL 17 without Docker (decision D-003).
// Starts a real Postgres server from the embedded-postgres npm binaries,
// creates the app_dev and app_test databases, and stays in the foreground.
// Usage: npm run db:start   (Ctrl+C to stop)
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = Number(process.env.APP_DEV_PG_PORT ?? 54329);
const USER = 'app';
const PASSWORD = 'app_dev_only'; // local-only credential; never used outside this machine
const dataDir = resolve(process.cwd(), '.dev/pg');
const DATABASES = ['app_dev', 'app_test'];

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

const admin = new pg.Client({
  connectionString: `postgres://${USER}:${PASSWORD}@localhost:${PORT}/postgres`,
});
await admin.connect();
for (const db of DATABASES) {
  const { rows } = await admin.query(
    'select pg_encoding_to_char(encoding) as encoding from pg_database where datname = $1',
    [db],
  );
  if (rows.length === 0) {
    // UTF-8 always: the cluster on Windows has the encoding of the system language, which cannot store our 16 languages.
    await admin.query(`create database ${db} template template0 encoding 'UTF8'`);
    console.log(`[dev-db] created database ${db}`);
  } else if (rows[0].encoding !== 'UTF8') {
    console.warn(
      `[dev-db] ${db} has the encoding ${rows[0].encoding}. Drop it and run npm run db:setup again.`,
    );
  }
}
await admin.end();

console.log(`[dev-db] PostgreSQL ready on localhost:${PORT}`);
console.log(`[dev-db] DATABASE_URL=postgresql://${USER}:${PASSWORD}@localhost:${PORT}/app_dev?schema=public`);

const stop = async () => {
  console.log('\n[dev-db] stopping...');
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
