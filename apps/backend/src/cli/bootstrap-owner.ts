/**
 * `npm run bootstrap-owner`: creates the first owner of a fresh deployment, where mail may not work yet, so nobody could
 * confirm an address. It reads OWNER_EMAIL, OWNER_PASSWORD and OWNER_BIRTH_MONTH (YYYY-MM) from the environment only;
 * OWNER_DISPLAY_NAME is optional. The password is never taken from the command line or a file, and never printed.
 *
 * The account is made by the registration itself (password policy, Argon2id hash, legal acceptances, consents, age
 * gate), then its address is confirmed and `grantFirstOwner` gives the owner role under the same lock and count as
 * `npm run grant-owner`. It refuses when the platform has an owner already. Two-step sign-in is set up at the first
 * sign-in to the admin panel: staff routes answer MFA_ENROLLMENT_REQUIRED until it is.
 */
// The role `api` starts no job workers.
process.env.PROCESS_ROLE = 'api';

import {
  BirthMonthSchema,
  EmailSchema,
  NewPasswordSchema,
  PASSWORD_POLICY,
  RegisterRequestSchema,
  type RegisterRequest,
} from '@platform/contracts';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AppError } from '../common/errors/app-error';
import { AuditService } from '../kernel/audit/audit.service';
import { CacheService } from '../kernel/cache/cache.service';
import { Clock } from '../kernel/clock/clock';
import { ContextService, systemContext } from '../kernel/context/request-context';
import { CryptoService } from '../kernel/crypto/crypto.service';
import { RegistrationService } from '../modules/auth/registration.service';
import { RolesService } from '../modules/auth/roles.service';
import { SessionsService } from '../modules/auth/sessions.service';
import { PrismaService } from '../prisma/prisma.service';
import { grantFirstOwner } from './grant-owner';

const OWNER = 'owner';

/** A refusal with a message for the operator. The message never contains the password. */
export class BootstrapRefusal extends Error {
  override readonly name = 'BootstrapRefusal';
}

export interface OwnerInput {
  email: string;
  password: string;
  birthMonth: string;
  displayName?: string;
}

/** Reads and checks the environment like the registration form does. Throws BootstrapRefusal. */
export function readOwnerInput(env: NodeJS.ProcessEnv): OwnerInput {
  const email = env.OWNER_EMAIL?.trim().toLowerCase() ?? '';
  const password = env.OWNER_PASSWORD ?? '';
  const birthMonth = env.OWNER_BIRTH_MONTH?.trim() ?? '';
  const displayName = env.OWNER_DISPLAY_NAME?.trim() || undefined;
  const missing = (['OWNER_EMAIL', 'OWNER_PASSWORD', 'OWNER_BIRTH_MONTH'] as const).filter(
    (name) => !env[name],
  );
  if (missing.length > 0) {
    throw new BootstrapRefusal(`Set ${missing.join(', ')} in the environment of this command`);
  }
  if (!EmailSchema.safeParse(email).success)
    throw new BootstrapRefusal('OWNER_EMAIL is not an e-mail address');
  if (!NewPasswordSchema.safeParse(password).success) {
    throw new BootstrapRefusal(
      `OWNER_PASSWORD must have ${PASSWORD_POLICY.minLength} to ${PASSWORD_POLICY.maxLength} characters`,
    );
  }
  if (!BirthMonthSchema.safeParse(birthMonth).success) {
    throw new BootstrapRefusal('OWNER_BIRTH_MONTH must look like 1990-05 (year and month of birth)');
  }
  return { email, password, birthMonth, ...(displayName ? { displayName } : {}) };
}

/** Creates the first owner. Must run inside a request context. Returns the id of the account. */
export async function bootstrapOwner(app: INestApplicationContext, input: OwnerInput): Promise<string> {
  const get = <T>(type: abstract new (...args: never[]) => T): T => app.get(type as never, { strict: false });
  const [prisma, registration, roles, sessions, audit, cache, clock] = [
    get(PrismaService),
    get(RegistrationService),
    get(RolesService),
    get(SessionsService),
    get(AuditService),
    get(CacheService),
    get(Clock),
  ];

  // Early answers, so that a refusal leaves nothing behind. `grantFirstOwner` checks the owner again under its lock.
  const owners = await prisma.userRoleAssignment.count({
    where: { role: { key: OWNER }, revokedAt: null },
  });
  if (owners > 0) {
    throw new BootstrapRefusal(
      'The platform already has an owner. Ask them to appoint another one in the admin panel',
    );
  }
  if ((await prisma.user.count({ where: { email: input.email } })) > 0) {
    throw new BootstrapRefusal(
      'There is an account with this address already. Confirm its address and use `npm run grant-owner -- <email>`',
    );
  }
  const required = await registration.requiredDocuments();
  if (required.length === 0) {
    throw new BootstrapRefusal(
      'Registration is closed: the terms and the privacy policy are not published. See docs/DEPLOYMENT.md',
    );
  }

  const request: RegisterRequest = RegisterRequestSchema.parse({
    email: input.email,
    password: input.password,
    birthMonth: input.birthMonth,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    acceptedDocuments: required,
    marketingEmailOptIn: false,
  });
  let tokens;
  try {
    tokens = await registration.withPassword(request);
  } catch (error) {
    throw refusalOf(error);
  }
  if (tokens === null) {
    throw new BootstrapRefusal('Somebody registered this address a moment ago. Nothing was changed');
  }
  const { userId, sessionId } = tokens;

  try {
    await prisma.inTransaction(async (tx) => {
      const now = clock.now();
      // The operator vouches for the address: the link of the verification mail is used up, so that mail is not sent.
      await tx.emailToken.updateMany({
        where: { userId, purpose: 'VERIFY_EMAIL', consumedAt: null, invalidatedAt: null },
        data: { consumedAt: now },
      });
      await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: now } });
      audit.record(tx, {
        action: 'users.email.confirm_by_operator',
        entityType: 'user',
        entityId: userId,
        after: { emailVerified: true, via: 'cli:bootstrap-owner' },
      });
      // The registration opened a session for a client that does not exist.
      await sessions.revoke(tx, sessionId, 'LOGOUT');
      await grantFirstOwner(tx, roles, input.email, now);
      prisma.afterCommit(tx, () => cache.invalidateTag(`user:${userId}`));
    });
  } catch (error) {
    throw new BootstrapRefusal(
      `The account ${userId} was registered, but it did not become the owner: ${messageOf(error)}`,
    );
  }
  return userId;
}

/** The whole command, with its output. Returns the exit code. */
export async function runBootstrapOwner(
  app: INestApplicationContext,
  env: NodeJS.ProcessEnv,
  out: { log: (line: string) => void; error: (line: string) => void } = console,
): Promise<number> {
  try {
    const input = readOwnerInput(env);
    const context = systemContext('cli:bootstrap-owner', app.get(CryptoService).newId());
    const userId = await app.get(ContextService).run(context, () => bootstrapOwner(app, input));
    out.log(
      `Account ${userId} (${input.email}) is the owner now. Sign in at /admin and set up two-step sign-in. ` +
        'Remove OWNER_PASSWORD from the environment',
    );
    return 0;
  } catch (error) {
    out.error(`bootstrap-owner refused: ${messageOf(error)}`);
    return 1;
  }
}

/** Errors of the registration, in words for the operator. */
function refusalOf(error: unknown): Error {
  if (!(error instanceof AppError)) return error instanceof Error ? error : new Error(String(error));
  switch (error.code) {
    case 'PASSWORD_REJECTED': {
      const reason = (error.details as { reason?: string } | undefined)?.reason;
      return new BootstrapRefusal(
        reason === 'CONTAINS_EMAIL'
          ? 'OWNER_PASSWORD was refused: it contains the e-mail address'
          : reason === 'TOO_COMMON'
            ? 'OWNER_PASSWORD was refused: it is a common password'
            : 'OWNER_PASSWORD was refused by the password policy',
      );
    }
    case 'FEATURE_DISABLED':
      return new BootstrapRefusal(
        'Registration is closed: the switch `registrations` is off or the legal documents are not published',
      );
    case 'REGISTRATION_REFUSED':
      return new BootstrapRefusal(
        'The registration refused this account: check OWNER_BIRTH_MONTH (minimum age)',
      );
    case 'REGION_NOT_SERVED':
      return new BootstrapRefusal('The registration refused this account: the region is not served');
    default:
      return new BootstrapRefusal(`The registration refused this account: ${error.code}`);
  }
}

function messageOf(error: unknown): string {
  if (error instanceof AppError) return error.code;
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    process.exitCode = await runBootstrapOwner(app, process.env);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    // Nest and Prisma errors never carry the environment, so the password cannot be in this message.
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
