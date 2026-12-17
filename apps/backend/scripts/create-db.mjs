// Creates the database of DATABASE_URL when it does not exist, always with UTF-8. PostgreSQL on Windows otherwise uses the
// encoding of the system language, and then most of our 16 languages cannot be stored.
// Usage: npm run db:create -w @platform/backend   (reads .env like Prisma)
import { PrismaClient } from '@prisma/client';

new PrismaClient(); // loads .env
const url = new URL(process.env.DATABASE_URL ?? '');
const name = decodeURIComponent(url.pathname.slice(1));
if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`"${name}" is not a valid database name`);
url.pathname = '/postgres';

const admin = new PrismaClient({ datasourceUrl: url.toString() });
try {
  const [found] = await admin.$queryRaw`
    select pg_encoding_to_char(encoding) as encoding from pg_database where datname = ${name}`;
  if (!found) {
    await admin.$executeRawUnsafe(`create database "${name}" template template0 encoding 'UTF8'`);
    console.log(`Created database ${name}`);
  } else if (found.encoding === 'UTF8') {
    console.log(`Database ${name} exists`);
  } else {
    console.error(`Database ${name} has the encoding ${found.encoding}. Drop it and run this again.`);
    process.exitCode = 1;
  }
} finally {
  await admin.$disconnect();
}
