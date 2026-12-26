/** Why a two-step action failed, in words. The two cases a person must not misread have a text of their own. */
import { ApiError } from '@platform/contracts/dist/client';
import { describeError } from '@/lib/api/errors';
import type { StudioI18n } from './messages';
import { AnswerLost } from './spend';

/** Between the press and the start somebody changed what is bought, for example in another tab. Nothing was started. */
export class ChangedMeanwhile extends Error {
  override readonly name = 'ChangedMeanwhile';
}
/** The shot could not be saved, so no take was started from it. */
export class NotSaved extends Error {
  override readonly name = 'NotSaved';
}
/** The server compares the confirmed price with the exact request: text, pictures, seconds and takes. */
const isAnotherRequest = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.is('VALIDATION_FAILED') &&
  error.details.some(({ path }) => path === 'body.estimateToken');

export function spendErrorText({ s, t }: Pick<StudioI18n, 's' | 't'>, error: unknown): string {
  // The takes may have started, so nobody should simply press the button again.
  if (error instanceof AnswerLost) return s('generate.answerLost');
  // The signed price is over: it was confirmed too long ago, or the price of the seller changed.
  if (error instanceof ApiError && error.code === 'GONE') return s('generate.priceChanged');
  if (error instanceof NotSaved) return s('generate.notSaved');
  if (error instanceof ChangedMeanwhile || isAnotherRequest(error)) return s('generate.changed');
  // A picture that the server could not open or is still checking. Its own word for it is «quarantine».
  if (error instanceof ApiError && error.code === 'FILE_QUARANTINED') return s('generate.blocked.picture');
  const { message, reference } = describeError(t, error);
  return reference ? `${message} ${reference}` : message;
}
