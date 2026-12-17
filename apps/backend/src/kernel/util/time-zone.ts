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
