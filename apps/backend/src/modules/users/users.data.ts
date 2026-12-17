import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { UserDataContributors, type ExportFile, type UserDataContributor } from './users.types';

export const jsonFile = (path: string, value: unknown): ExportFile => ({
  path,
  content: `${JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item), 2)}\n`,
});

/** Account, profile, consents, sign-ins and devices. Never hashes, secrets or tokens. */
@Injectable()
export class AccountDataContributor implements UserDataContributor, OnModuleInit {
  readonly key = 'account';

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: UserDataContributors,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.key, this);
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        status: true,
        birthDate: true,
        ageBand: true,
        ageSignalSource: true,
        countryCode: true,
        uiLocale: true,
        rewardTimezone: true,
        rewardTimezoneNext: true,
        rewardTimezoneNextFrom: true,
        rewardCountryCode: true,
        referralCode: true,
        mfaEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        oauthAccounts: { select: { provider: true, email: true, linkedAt: true } },
      },
    });
    yield jsonFile('account/account.json', account);
    yield jsonFile('account/profile.json', await this.prisma.profile.findUnique({ where: { userId } }));
    yield jsonFile(
      'account/consents.json',
      await this.prisma.consentRecord.findMany({
        where: { userId },
        select: {
          purpose: true,
          granted: true,
          source: true,
          policyVersion: true,
          countryCode: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    );
    yield jsonFile(
      'account/accepted-documents.json',
      await this.prisma.legalAcceptance.findMany({
        where: { userId },
        select: { docType: true, version: true, locale: true, acceptedAt: true },
        orderBy: { acceptedAt: 'asc' },
      }),
    );
    yield jsonFile(
      'account/sessions.json',
      await this.prisma.session.findMany({
        where: { userId },
        select: {
          clientType: true,
          deviceName: true,
          userAgent: true,
          countryCode: true,
          createdAt: true,
          lastSeenAt: true,
          revokedAt: true,
          revokeReason: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    );
    yield jsonFile(
      'account/security-events.json',
      await this.prisma.securityEvent.findMany({
        where: { userId },
        select: { type: true, occurredAt: true, countryCode: true, userAgent: true },
        orderBy: { occurredAt: 'asc' },
      }),
    );
  }

  /** The acceptances stay as evidence: they hold no personal data besides the id of the anonymous account. */
  async erase(tx: Tx, userId: string): Promise<void> {
    await tx.profile.deleteMany({ where: { userId } });
    await tx.consentRecord.deleteMany({ where: { userId } });
    await tx.testerAllowlistEntry.updateMany({
      where: { userId, removedAt: null },
      data: { removedAt: new Date(), email: null, note: null },
    });
  }
}
