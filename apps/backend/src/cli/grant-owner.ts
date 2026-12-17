/**
 * `npm run grant-owner -- <email>`: makes an existing, verified account the first owner (D-021). It works only while the
 * platform has no owner. Later owners are appointed by an owner, through an approval.
 */
// The role `api` starts no job workers.
process.env.PROCESS_ROLE = 'api';

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Clock } from '../kernel/clock/clock';
import { ContextService, systemContext } from '../kernel/context/request-context';
import { CryptoService } from '../kernel/crypto/crypto.service';
import { RolesService } from '../modules/auth/roles.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

const OWNER = 'owner';

export async function grantFirstOwner(
  tx: Tx,
  roles: RolesService,
  email: string,
  now: Date,
): Promise<string> {
  // One caller at a time, so two people cannot both become the first owner.
  await tx.$queryRaw`SELECT id FROM roles WHERE key = ${OWNER} FOR UPDATE`;
  const owners = await tx.userRoleAssignment.count({
    where: { role: { key: OWNER }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
  });
  if (owners > 0)
    throw new Error('The platform already has an owner. Ask them to appoint another one in the admin panel');
  const user = await tx.user.findUnique({ where: { email } });
  if (!user) throw new Error('There is no account with this address. Register first');
  if (user.status !== 'ACTIVE') throw new Error('This account is not active');
  if (!user.emailVerifiedAt) throw new Error('Confirm the e-mail address of this account first');
  await roles.assign(tx, user.id, OWNER);
  return user.id;
}

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run grant-owner -- <email>');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const [prisma, roles, clock] = [
      app.get(PrismaService),
      app.get(RolesService, { strict: false }),
      app.get(Clock),
    ];
    const context = systemContext('cli:grant-owner', app.get(CryptoService).newId());
    const userId = await app
      .get(ContextService)
      .run(context, () => prisma.inTransaction((tx) => grantFirstOwner(tx, roles, email, clock.now())));
    console.log(`Account ${userId} is the owner now. Sign in again and set up the second factor`);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
