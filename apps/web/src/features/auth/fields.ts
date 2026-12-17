import type { ErrorCode } from '@platform/contracts';
import { EmailSchema } from '@platform/contracts/dist/auth';
import type { Translator } from '@/i18n/translator';
import { ApiError } from '@/lib/api/errors';

export const isEmail = (value: string): boolean => EmailSchema.safeParse(value.trim()).success;

const REJECTED = {
  TOO_COMMON: 'auth.passwordCommon',
  CONTAINS_EMAIL: 'auth.passwordHasEmail',
  SAME_AS_CURRENT: 'auth.passwordSame',
} as const;

/** The server refuses passwords that are easy to guess. The reason stands at the field, not in a banner. */
export function passwordRefusal(t: Translator, error: unknown): string | undefined {
  if (!(error instanceof ApiError) || !error.is('PASSWORD_REJECTED')) return undefined;
  return t(REJECTED[error.details?.reason] ?? 'auth.passwordCommon');
}

/** What is wrong with a new password before it is sent. */
export function newPasswordError(
  t: Translator,
  password: string,
  policy: { minLength: number; maxLength: number },
): string | undefined {
  if (password.length < policy.minLength) return t('auth.passwordShort', { n: policy.minLength });
  if (password.length > policy.maxLength) return t('auth.passwordLong', { n: policy.maxLength });
  return undefined;
}

export const isCode = (error: unknown, code: ErrorCode): boolean =>
  error instanceof ApiError && error.is(code);
