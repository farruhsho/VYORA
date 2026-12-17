import { AppError } from '../../common/errors/app-error';
import type { Tx } from '../../prisma/prisma.service';
import { knowsTimeZone } from '../../kernel/util/time-zone';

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
