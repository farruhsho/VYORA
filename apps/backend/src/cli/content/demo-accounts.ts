import { DEFAULT_ROLE_PERMISSIONS, type PermissionKey } from '@platform/contracts';
import type { INestApplicationContext } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { AccountsService } from '../../modules/auth/accounts.service';
import { ageBandOf } from '../../modules/auth/age';
import { AccountCreationSteps } from '../../modules/auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { Desk } from './desk';

export interface DemoAccount {
  email: string;
  displayName: string;
  permissions: readonly PermissionKey[];
}

/** Makes the titles: what a creator and a content manager may do together. It cannot verify rights. */
export const DEMO_PRODUCER: DemoAccount = {
  email: 'demo-producer@dastovia.test',
  displayName: 'Demo producer',
  permissions: [
    ...new Set([...DEFAULT_ROLE_PERMISSIONS.creator, ...DEFAULT_ROLE_PERMISSIONS.content_manager]),
  ],
};

/**
 * The second pair of eyes of the demo: rights (G6), the other languages (G7), publication (G8) and the free episodes of
 * its own titles.
 */
export const DEMO_REVIEWER: DemoAccount = {
  email: 'demo-reviewer@dastovia.test',
  displayName: 'Demo reviewer',
  permissions: [
    'content.preview:any',
    'content.publish',
    'studio.rights.verify',
    'localization.approve:any',
    'economy.config.read',
    'economy.config.edit',
  ],
};

/** An adult of no particular age: nothing about these accounts describes a person. */
const BIRTH_DATE = new Date(Date.UTC(1990, 0, 1));

/**
 * The account behind a part of the demo, made on the first run. It is a test account from its first moment, has no
 * password and accepted no legal document, so nobody can sign in with it.
 */
export async function demoDesk(app: INestApplicationContext, account: DemoAccount): Promise<Desk> {
  const prisma = app.get(PrismaService);
  const known = await prisma.user.findUnique({ where: { email: account.email } });
  if (!known) await create(app, account);
  return Desk.demo(app, account.email, account.permissions);
}

async function create(app: INestApplicationContext, { email, displayName }: DemoAccount): Promise<void> {
  const prisma = app.get(PrismaService);
  const crypto = app.get(CryptoService);
  const now = app.get(Clock).now();
  const steps = app.get(AccountCreationSteps, { strict: false });
  const accounts = app.get(AccountsService, { strict: false });
  await prisma.inTransaction(async (tx) => {
    const id = crypto.newId();
    await tx.user.create({
      data: {
        id,
        email,
        emailVerifiedAt: now,
        birthDate: BIRTH_DATE,
        ageBand: ageBandOf(now.getUTCFullYear() - BIRTH_DATE.getUTCFullYear()),
        ageSignalSource: 'SELF_DECLARED',
        uiLocale: 'en-US',
        referralCode: crypto.randomCode(10),
        createdAt: now,
      },
    });
    for (const step of steps.values()) {
      await step(tx, {
        userId: id,
        email,
        displayName,
        uiLocale: 'en-US',
        countryCode: null,
        isAdult: true,
        acceptedDocuments: [],
        marketingEmailOptIn: false,
      });
    }
    await accounts.markAsTest(tx, id);
  });
}
