/**
 * `node apps/backend/dist/cli/test-plan.js <test viewer e-mail> [--plan premium_monthly] [--days 7]`: gives a TEST account
 * a plan for some days, so a stand can try what a plan opens (1080p, downloads, no ads) without any payment. Refused in
 * production and for real accounts. The row is an ADMIN_COMP entitlement with `is_test`, granted by the demo reviewer
 * (a test account) with reason TEST, and is in the audit log like every comp. Benefits are copied from the plan row.
 * `--mark-test` first makes an account with an address under `.test` (the QA viewers `qa-*@dastovia.test`) a test
 * account, also audited: a test plan counts only for test accounts (BR-804).
 */
// The role `api` starts no job workers.
process.env.PROCESS_ROLE = 'api';

import { NestFactory } from '@nestjs/core';
import type { QualityHeight } from '../modules/access/access.types';
import { AppModule } from '../app.module';
import { Clock } from '../kernel/clock/clock';
import { ContextService, systemContext } from '../kernel/context/request-context';
import { CryptoService } from '../kernel/crypto/crypto.service';
import { DAY, addMs } from '../kernel/util/time';
import { EntitlementsService } from '../modules/access/entitlements.service';
import { AccountsService } from '../modules/auth/accounts.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_REVIEWER, demoDesk } from './content/demo-accounts';
import { parseArguments, refuseProduction } from './content/runner';

const USAGE =
  'Usage: node dist/cli/test-plan.js <test viewer e-mail> [--plan premium_monthly] [--days 7] [--mark-test]';

async function main(): Promise<void> {
  refuseProduction(process.env.NODE_ENV, 'A test plan');
  const { positional, options, flags } = parseArguments(process.argv.slice(2), ['mark-test']);
  const [email, ...rest] = positional;
  const code = options.get('plan')?.[0] ?? 'premium_monthly';
  const days = Number(options.get('days')?.[0] ?? '7');
  if (!email || rest.length > 0 || !Number.isInteger(days) || days < 1 || days > 90) throw new Error(USAGE);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    const now = app.get(Clock).now();
    const viewer = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!viewer) throw new Error(`There is no account ${email}`);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { code } });
    if (!plan) throw new Error(`There is no plan ${code}`);
    const granter = await demoDesk(app, DEMO_REVIEWER);
    const context = {
      ...systemContext('cli:test-plan', app.get(CryptoService).newId()),
      actor: granter.actor,
    };
    if (!viewer.isTestAccount) {
      if (!flags.has('mark-test') || !viewer.email?.endsWith('.test'))
        throw new Error(
          `${email} is not a test account. Real accounts get plans by payment; an address under .test can be made a test account with --mark-test`,
        );
      await app
        .get(ContextService)
        .run(context, () =>
          prisma.inTransaction((tx) => app.get(AccountsService, { strict: false }).markAsTest(tx, viewer.id)),
        );
      console.log(`${email} is a test account now`);
    }
    const { entitlementId } = await app.get(ContextService).run(context, () =>
      prisma.inTransaction((tx) =>
        app.get(EntitlementsService, { strict: false }).grantComp(tx, {
          userId: viewer.id,
          planId: plan.id,
          benefits: {
            tier: plan.tier,
            contentAccess: plan.contentAccess,
            adExperience: plan.adExperience,
            earlyAccess: plan.earlyAccess,
            maxQualityHeight: plan.maxQualityHeight as QualityHeight,
            maxStreams: plan.maxStreams,
            maxDevices: plan.maxDevices,
            downloadsAllowed: plan.downloadsAllowed,
          },
          startsAt: now,
          accessUntil: addMs(now, days * DAY),
          grantedBy: granter.actor,
          reason: {
            reasonCode: 'TEST',
            reasonText: `Test plan ${code} for the stand, ${days} days, no payment`,
          },
          approvalId: null,
          isTest: true,
        }),
      ),
    );
    console.log(
      `${email}: ${code} (${plan.tier}, ${plan.maxQualityHeight}p, downloads ${plan.downloadsAllowed ? 'yes' : 'no'}) ` +
        `until ${addMs(now, days * DAY).toISOString()}, entitlement ${entitlementId}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
