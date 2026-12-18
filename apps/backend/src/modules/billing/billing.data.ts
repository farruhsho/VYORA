import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';

/**
 * Orders, payments, refunds and saved cards as personal data (BR-1430, BR-1432). Payments and refunds stay for the books
 * (NFR-RET) under the tombstone of the account; erasing closes open orders and destroys the card tokens.
 */
@Injectable()
export class BillingData implements UserDataContributor, OnModuleInit {
  readonly key = 'billing';

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly exports: UserDataContributors,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [payments, refunds, orders, methods] = await Promise.all([
      this.prisma.payment.findMany({
        where: { userId },
        select: {
          id: true,
          kind: true,
          status: true,
          providerKey: true,
          methodKind: true,
          grossMinor: true,
          currency: true,
          coinsCredited: true,
          storefrontCountry: true,
          withdrawalWaiverAt: true,
          withdrawalWaiverVersion: true,
          purchasedAt: true,
          capturedAt: true,
          isTest: true,
          product: { select: { sku: true } },
        },
        orderBy: { purchasedAt: 'asc' },
      }),
      this.prisma.refund.findMany({
        where: { payment: { userId } },
        select: { paymentId: true, kind: true, status: true, amountMinor: true, currency: true, coinsClawedBack: true, occurredAt: true },
        orderBy: { occurredAt: 'asc' },
      }),
      this.prisma.checkoutSession.findMany({
        where: { userId },
        select: {
          id: true,
          purpose: true,
          status: true,
          providerKey: true,
          amountMinor: true,
          currency: true,
          coins: true,
          countryCode: true,
          recurringConsentAt: true,
          recurringConsentVersion: true,
          renewalAmountMinor: true,
          withdrawalWaiverAt: true,
          withdrawalWaiverVersion: true,
          createdAt: true,
          completedAt: true,
          paymentId: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      // Never the token, sealed or not.
      this.prisma.savedPaymentMethod.findMany({
        where: { userId },
        select: { kind: true, last4: true, expiryMonth: true, expiryYear: true, consentAt: true, consentVersion: true, revokedAt: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    yield jsonFile('billing/payments.json', payments);
    yield jsonFile('billing/refunds.json', refunds);
    yield jsonFile('billing/orders.json', orders);
    yield jsonFile('billing/payment-methods.json', methods);
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    const now = this.clock.now();
    await tx.checkoutSession.updateMany({
      where: { userId, status: { in: ['CREATED', 'REDIRECTED'] } },
      data: { status: 'CANCELLED', redirectUrl: null, formFields: Prisma.DbNull },
    });
    // The sealed token is replaced, so no key can ever open it again; the bank keeps its own copy until it expires.
    const methods = await tx.savedPaymentMethod.findMany({ where: { userId }, select: { id: true, revokedAt: true } });
    for (const method of methods) {
      const sealed = this.crypto.seal('erased', `saved-method:${method.id}`);
      await tx.savedPaymentMethod.update({
        where: { id: method.id },
        data: {
          tokenCiphertext: new Uint8Array(sealed.ciphertext),
          tokenIv: new Uint8Array(sealed.iv),
          tokenAuthTag: new Uint8Array(sealed.authTag),
          keyVersion: sealed.keyVersion,
          last4: null,
          expiryMonth: null,
          expiryYear: null,
          revokedAt: method.revokedAt ?? now,
        },
      });
    }
  }
}
