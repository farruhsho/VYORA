import { ApiError } from '@platform/contracts/dist/client';
import type { Translator } from '@/i18n/translator';

export { ApiError };

/** The person closed the question for the password. Nothing happened, so it is not a failure. */
export class ReauthCancelled extends Error {
  override readonly name = 'ReauthCancelled';
}

export interface ErrorText {
  message: string;
  /** "Reference 9f2c…": what support needs to find the request in the logs. */
  reference: string | undefined;
}

function waitText(t: Translator, seconds: number): string {
  return seconds < 90
    ? t('common.seconds', { n: Math.max(1, Math.ceil(seconds)) })
    : t('common.minutes', { n: Math.ceil(seconds / 60) });
}

/** Text for people, chosen by the error code. The English `message` of the API is for developers and is never shown. */
export function describeError(t: Translator, error: unknown): ErrorText {
  if (!(error instanceof ApiError)) return { message: t('errors.UNKNOWN'), reference: undefined };
  const key = `errors.${error.code}`;
  const known = t.has(key);
  const message = known ? t(key as 'errors.UNKNOWN') : t('errors.UNKNOWN');
  const wait = error.retryAfterSeconds;
  return {
    message: wait ? `${message} ${t('errors.retryIn', { time: waitText(t, wait) })}` : message,
    // Only where a person would contact support: our own failures and codes this build does not know.
    reference:
      error.requestId && (error.status >= 500 || !known)
        ? t('errors.reference', { id: error.requestId })
        : undefined,
  };
}

/** Field errors of a VALIDATION_FAILED answer by path: `{ 'address.city': 'too_small' }`. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.is('VALIDATION_FAILED') || !Array.isArray(error.details))
    return {};
  return Object.fromEntries(error.details.map(({ path, code }) => [path, code]));
}

/** Worth another automatic try: the network, a timeout, or the server itself. Never a refusal. */
export const isTransient = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.status === 0 || error.status >= 500) &&
  error.code !== 'INVALID_RESPONSE';
