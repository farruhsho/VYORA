import type { Env } from '../../../config/env';

export interface FieldSpec {
  /** Name in the API. The vault keeps it in snake case: `secretKey` is `secret_key`. */
  readonly name: string;
  readonly isRequired: boolean;
  readonly isSecret: boolean;
  /** Set by the deployment instead, read-only here (ARCHITECTURE 22.1). */
  readonly env?: keyof Env;
}

export interface IntegrationSpec {
  readonly fields: readonly FieldSpec[];
}

const secret = (name: string): FieldSpec => ({ name, isRequired: true, isSecret: true });
const plain = (name: string, env?: keyof Env): FieldSpec => ({
  name,
  isRequired: true,
  isSecret: false,
  ...(env ? { env } : {}),
});

/**
 * Services whose credentials this build reads from the vault, with the fields their adapters use. A key of
 * ADMIN_INTEGRATIONS that is missing here has no adapter yet and is not offered: storing a key that nothing reads would
 * look like a working integration. Stripe, the two stores and Cloudflare Stream come back with their adapters.
 */
export const INTEGRATIONS: Readonly<Record<string, IntegrationSpec>> = {
  // modules/ads/admob-reporting.ts: the revenue report of the AdMob API, with the refresh token of the account owner.
  admob: {
    fields: [plain('publisherId'), plain('clientId'), secret('clientSecret'), secret('refreshToken')],
  },
  // modules/auth/oidc.verifier.ts: the audiences of the identity tokens.
  'google-sign-in': { fields: [plain('clientIds', 'GOOGLE_OAUTH_CLIENT_IDS')] },
  'apple-sign-in': { fields: [plain('clientIds', 'APPLE_SIGN_IN_CLIENT_IDS')] },
};

/** A bank gateway of `payment_providers`: its merchant id is public configuration, the key is the secret. */
export const GATEWAY: IntegrationSpec = { fields: [secret('secretKey')] };
export const GATEWAY_PREFIX = 'gateway-';

export const vaultName = (field: string): string =>
  field.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);
