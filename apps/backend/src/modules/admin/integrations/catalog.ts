import type { Env } from '../../../config/env';
import {
  ALIBABA_ADAPTER_KEY,
  ALIBABA_API_KEY,
  WORKSPACE_ID,
  isAlibabaRegion,
} from '../../ai/adapters/happywan/alibaba.adapter';
import { FAL_ADAPTER_KEY, FAL_API_KEY } from '../../ai/adapters/happywan/fal.adapter';

export interface FieldSpec {
  /** Name in the API. The vault keeps it in snake case: `secretKey` is `secret_key`. */
  readonly name: string;
  readonly isRequired: boolean;
  readonly isSecret: boolean;
  /** Set by the deployment instead, read-only here (ARCHITECTURE 22.1). */
  readonly env?: keyof Env;
  /** Refuses a value that cannot be right before it is stored. Null: fine. The text never repeats the value. */
  readonly check?: (value: string) => string | null;
}

export interface IntegrationSpec {
  readonly fields: readonly FieldSpec[];
  /**
   * The AI adapter that reads this integration. Its `test()` checks the key without a generation. Such a seller has no
   * sandbox: a saved key spends real money in every environment, so the page never calls it one.
   */
  readonly aiAdapter?: string;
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
  // modules/ai/adapters/happywan: the two sellers of the paid video model HappyWan (D-045).
  'fal-ai': {
    aiAdapter: FAL_ADAPTER_KEY,
    fields: [
      {
        ...secret('apiKey'),
        check: (value) => (FAL_API_KEY.test(value) ? null : 'This does not look like a key of fal.ai'),
      },
    ],
  },
  'alibaba-model-studio': {
    aiAdapter: ALIBABA_ADAPTER_KEY,
    fields: [
      {
        ...plain('region'),
        check: (value) =>
          isAlibabaRegion(value) ? null : 'Use ap-southeast-1, ap-northeast-1 or eu-central-1',
      },
      {
        ...plain('workspaceId'),
        check: (value) =>
          WORKSPACE_ID.test(value.toLowerCase()) ? null : 'Use the Workspace ID alone, without an address',
      },
      {
        ...secret('apiKey'),
        check: (value) =>
          value.startsWith('sk-sp-')
            ? 'A key of a coding plan (sk-sp-) does not work for video. Use a key of Model Studio'
            : ALIBABA_API_KEY.test(value)
              ? null
              : 'A key of Model Studio starts with sk-',
      },
    ],
  },
};

/** A bank gateway of `payment_providers`: its merchant id is public configuration, the key is the secret. */
export const GATEWAY: IntegrationSpec = { fields: [secret('secretKey')] };
export const GATEWAY_PREFIX = 'gateway-';

export const vaultName = (field: string): string =>
  field.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);
