import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';

/**
 * The contract already accepts only names that Node knows. PostgreSQL computes with the zone too and has its own list, so
 * a name is stored only when both know it.
 */
export async function knowsTimeZone(db: Tx, name: string): Promise<boolean> {
  const [row] = await db.$queryRaw<{ known: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${name}) AS known`;
  return row!.known;
}

export async function requireTimeZone(db: Tx, name: string): Promise<void> {
  if (await knowsTimeZone(db, name)) return;
  throw new AppError('VALIDATION_FAILED', [
    { path: 'body.timeZone', code: 'custom', message: 'This time zone is unknown' },
  ]);
}

/** The first midnight after `at` in this zone. */
export async function nextMidnight(db: Tx, at: Date, timeZone: string): Promise<Date> {
  const [row] = await db.$queryRaw<{ midnight: Date }[]>`
    SELECT (date_trunc('day', ${at}::timestamptz AT TIME ZONE ${timeZone}) + interval '1 day')
             AT TIME ZONE ${timeZone} AS midnight`;
  return row!.midnight;
}
