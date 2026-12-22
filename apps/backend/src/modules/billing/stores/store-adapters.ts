import type { IntegrationStatus } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { createPrivateKey } from 'node:crypto';
import { PaymentAdapters, type PaymentAdapter, type PaymentProviderView, type PurchaseTruth } from '../billing.types';
import { AppleStoreClient } from './apple-store.client';
import { GooglePlayClient } from './google-play.client';

/**
 * The two stores as payment providers (rows `apple-app-store` and `google-play` of `payment_providers`). The row status
 * is the owner's switch "store sales on this platform": it starts AWAITING_CONFIGURATION, can be turned ACTIVE only
 * once the credentials are in the vault and the connection test passes, and DISABLED turns sales off again.
 *
 * Purchases do not come through `fetchPurchase`: the app sends a signed transaction (Apple) or a purchase token (Google)
 * and StorePurchasesService reads the truth from it or from Google's API.
 */
@Injectable()
export class AppleStoreAdapter implements PaymentAdapter {
  readonly adapterKey = 'apple-app-store';
  readonly store = 'APPLE' as const;
  readonly name = 'App Store (StoreKit 2)';
  readonly configFields = [] as const;

  constructor(private readonly apple: AppleStoreClient) {}

  async status(provider: PaymentProviderView): Promise<IntegrationStatus> {
    if (provider.status === 'DISABLED') return 'DISABLED';
    return (await this.apple.credentials()) ? provider.status : 'AWAITING_CONFIGURATION';
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const credentials = await this.apple.credentials();
    if (!credentials) return { ok: false, message: 'Bundle id, issuer id, key id or private key is missing' };
    if (credentials.appAppleId === null) return { ok: false, message: 'The Apple ID of the app (app_apple_id) is missing' };
    try {
      const key = createPrivateKey(credentials.privateKeyPem);
      if (key.asymmetricKeyType !== 'ec') return { ok: false, message: 'The private key is not the .p8 key of App Store Connect' };
    } catch {
      return { ok: false, message: 'The private key cannot be read' };
    }
    return { ok: true, message: 'The keys are readable. Transactions are checked against Apple Root CA - G3' };
  }

  fetchPurchase(): Promise<PurchaseTruth | null> {
    return Promise.resolve(null);
  }
}

@Injectable()
export class GooglePlayAdapter implements PaymentAdapter {
  readonly adapterKey = 'google-play';
  readonly store = 'GOOGLE' as const;
  readonly name = 'Google Play Billing';
  readonly configFields = [] as const;

  constructor(private readonly google: GooglePlayClient) {}

  async status(provider: PaymentProviderView): Promise<IntegrationStatus> {
    if (provider.status === 'DISABLED') return 'DISABLED';
    return (await this.google.credentials()) ? provider.status : 'AWAITING_CONFIGURATION';
  }

  testConnection(): Promise<{ ok: boolean; message: string }> {
    return this.google.testConnection();
  }

  fetchPurchase(): Promise<PurchaseTruth | null> {
    return Promise.resolve(null);
  }
}

/** Registers both adapters, like BillingModule registers FreedomPay. */
@Injectable()
export class StoreAdaptersRegistration implements OnModuleInit {
  constructor(
    private readonly adapters: PaymentAdapters,
    private readonly apple: AppleStoreAdapter,
    private readonly google: GooglePlayAdapter,
  ) {}

  onModuleInit(): void {
    for (const adapter of [this.apple, this.google]) {
      if (!this.adapters.get(adapter.adapterKey)) this.adapters.register(adapter.adapterKey, adapter);
    }
  }
}
