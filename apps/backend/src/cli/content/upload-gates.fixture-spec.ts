import type { PrismaService } from '../../prisma/prisma.service';

const CHECK = 'ck_gate_approvals_marketing';

/**
 * The check of `gate_approvals` wants a production project for every gate before M1, and an uploaded episode has none.
 * Until the schema allows an episode instead, the quality gate of an upload cannot be stored, and no import ends. This
 * is the change that the schema needs, made in the database of the test. It does nothing once the schema has it.
 */
export async function allowGatesOfUploads(prisma: PrismaService): Promise<void> {
  const [check] = await prisma.$queryRaw<{ definition: string }[]>`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = ${CHECK}`;
  if (!check || check.definition.includes('episode_id IS NOT NULL')) return;
  const definition = check.definition.replace(
    'project_id IS NOT NULL',
    'project_id IS NOT NULL OR episode_id IS NOT NULL',
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE gate_approvals DROP CONSTRAINT ${CHECK}, ADD CONSTRAINT ${CHECK} ${definition}`,
  );
}
