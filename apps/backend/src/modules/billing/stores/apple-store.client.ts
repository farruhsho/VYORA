import {
  Environment,
  SignedDataVerifier,
  type JWSTransactionDecodedPayload,
  type ResponseBodyV2DecodedPayload,
} from '@apple/app-store-server-library';
import { Injectable } from '@nestjs/common';
import { createHash, X509Certificate } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error';
import { IntegrationVault } from '../../../kernel/integrations/integration-vault';

/**
 * SHA-256 of "Apple Root CA - G3" (DER), as Apple publishes it at https://www.apple.com/certificateauthority/. Every
 * StoreKit 2 transaction and App Store Server Notification V2 is signed by a chain that ends in it. Owner: compare it
 * with Apple's page once before enabling store sales (docs/STORE_SUBMISSION.md).
 */
export const APPLE_ROOT_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';

export const APPLE_VAULT_KEY = 'apple-app-store';

export interface AppleCredentials {
  bundleId: string;
  /** Numeric id of the app in App Store Connect; needed to verify production data. */
  appAppleId: number | null;
  issuerId: string;
  keyId: string;
  privateKeyPem: string;
}

/** Root fingerprints that this process trusts. Tests replace this provider with a test root; nothing else does. */
@Injectable()
export class AppleRoots {
  fingerprints(): readonly string[] {
    return [APPLE_ROOT_G3_SHA256];
  }
}

/**
 * Checks data that Apple signed (JWS with an x5c chain): the root must be one of the pinned roots, the chain and the
 * Apple OIDs of leaf and intermediate are checked by Apple's own library, then bundle id, app id and environment.
 * No network: revocation checks would leave our HTTP client (ARCHITECTURE 20.3), so they are off and the signed date
 * decides the validity of the certificates, as Apple's library does without online checks.
 */
@Injectable()
export class AppleStoreClient {
  constructor(
    private readonly vault: IntegrationVault,
    private readonly roots: AppleRoots,
  ) {}

  /** Null = AWAITING_CONFIGURATION. */
  async credentials(): Promise<AppleCredentials | null> {
    const fields = await this.vault.get(APPLE_VAULT_KEY);
    if (!fields?.bundle_id || !fields.issuer_id || !fields.key_id || !fields.private_key_pem) return null;
    const appId = Number(fields.app_apple_id);
    return {
      bundleId: fields.bundle_id.trim(),
      appAppleId: Number.isSafeInteger(appId) && appId > 0 ? appId : null,
      issuerId: fields.issuer_id.trim(),
      keyId: fields.key_id.trim(),
      privateKeyPem: fields.private_key_pem,
    };
  }

  async require(): Promise<AppleCredentials> {
    const credentials = await this.credentials();
    if (!credentials) throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: APPLE_VAULT_KEY });
    return credentials;
  }

  /** A StoreKit 2 transaction as the device received it. Throws PURCHASE_NOT_VERIFIED. */
  async verifyTransaction(signed: string): Promise<AppleTransaction> {
    const credentials = await this.require();
    const environment = this.environmentOf(signed, (payload) => payload.environment);
    const verifier = this.verifier(signed, credentials, environment);
    const payload = await verifier.verifyAndDecodeTransaction(signed).catch(() => {
      throw new AppError('PURCHASE_NOT_VERIFIED');
    });
    if (payload.bundleId !== credentials.bundleId || !payload.transactionId || !payload.productId) {
      throw new AppError('PURCHASE_NOT_VERIFIED');
    }
    return { ...payload, isSandbox: environment === Environment.SANDBOX } as AppleTransaction;
  }

  /** App Store Server Notification V2 (`signedPayload`). Throws WEBHOOK_SIGNATURE_INVALID. */
  async verifyNotification(signedPayload: string): Promise<AppleNotification> {
    const credentials = await this.require();
    const environment = this.environmentOf(
      signedPayload,
      (payload) => (payload.data as { environment?: unknown } | undefined)?.environment ?? (payload.summary as { environment?: unknown } | undefined)?.environment,
      'WEBHOOK_SIGNATURE_INVALID',
    );
    const verifier = this.verifier(signedPayload, credentials, environment, 'WEBHOOK_SIGNATURE_INVALID');
    const payload = await verifier.verifyAndDecodeNotification(signedPayload).catch(() => {
      throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    });
    if (!payload.notificationUUID) throw new AppError('WEBHOOK_SIGNATURE_INVALID');
    const signedTransaction = payload.data?.signedTransactionInfo ?? null;
    const transaction = signedTransaction
      ? await verifier.verifyAndDecodeTransaction(signedTransaction).catch(() => {
          throw new AppError('WEBHOOK_SIGNATURE_INVALID');
        })
      : null;
    return { ...payload, transaction, isSandbox: environment === Environment.SANDBOX } as AppleNotification;
  }

  /**
   * Production first. A sandbox transaction is accepted too: App Review buys in the sandbox against the production
   * server. It becomes a test payment, which delivers to test accounts only (TV-23). Xcode and local StoreKit files are
   * never accepted: they carry no Apple signature.
   */
  private environmentOf(
    jws: string,
    read: (payload: Record<string, unknown>) => unknown,
    error: 'PURCHASE_NOT_VERIFIED' | 'WEBHOOK_SIGNATURE_INVALID' = 'PURCHASE_NOT_VERIFIED',
  ): Environment {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(Buffer.from(jws.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new AppError(error);
    }
    const value = read(payload);
    if (value === Environment.PRODUCTION) return Environment.PRODUCTION;
    if (value === Environment.SANDBOX) return Environment.SANDBOX;
    throw new AppError(error);
  }

  /** The root is taken from the chain itself, but only when its fingerprint is pinned. */
  private verifier(
    jws: string,
    credentials: AppleCredentials,
    environment: Environment,
    error: 'PURCHASE_NOT_VERIFIED' | 'WEBHOOK_SIGNATURE_INVALID' = 'PURCHASE_NOT_VERIFIED',
  ): SignedDataVerifier {
    let root: Buffer;
    try {
      const header = JSON.parse(Buffer.from(jws.split('.')[0] ?? '', 'base64url').toString('utf8')) as { x5c?: unknown; alg?: unknown };
      if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) throw new Error('chain');
      root = Buffer.from(String(header.x5c[2]), 'base64');
      new X509Certificate(root);
    } catch {
      throw new AppError(error);
    }
    const fingerprint = createHash('sha256').update(root).digest('hex');
    if (!this.roots.fingerprints().includes(fingerprint)) throw new AppError(error);
    if (environment === Environment.PRODUCTION && credentials.appAppleId === null) {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: APPLE_VAULT_KEY });
    }
    return new SignedDataVerifier(
      [root],
      false,
      environment,
      credentials.bundleId,
      environment === Environment.PRODUCTION ? (credentials.appAppleId ?? undefined) : undefined,
    );
  }
}

export type AppleTransaction = JWSTransactionDecodedPayload & {
  transactionId: string;
  productId: string;
  isSandbox: boolean;
};

export type AppleNotification = ResponseBodyV2DecodedPayload & {
  notificationUUID: string;
  transaction: JWSTransactionDecodedPayload | null;
  isSandbox: boolean;
};
