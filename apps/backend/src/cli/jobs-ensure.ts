/** `npm run jobs:ensure`: installs pg-boss and creates the queues. Runs at deploy, after the migrations. */
import { PrismaClient } from '@prisma/client';
import { ensureQueues } from '../kernel/jobs/boss';

async function main(): Promise<void> {
  // Prisma reads .env, so the command works with the same file as the application.
  new PrismaClient();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  console.log(`${await ensureQueues(databaseUrl)} queues are ready`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
