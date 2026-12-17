import { ERRORS, type ErrorCode, type ErrorDetails } from '@platform/contracts';

/**
 * The only error a service throws on purpose. Code, status and message come from the contract, so a free-form code is
 * not possible. `details` has the shape that the contract declares for the code.
 */
export class AppError<C extends ErrorCode = ErrorCode> extends Error {
  readonly code: C;
  readonly status: number;
  readonly details: ErrorDetails<C> | undefined;

  constructor(
    code: C,
    ...[details]: undefined extends ErrorDetails<C> ? [ErrorDetails<C>?] : [ErrorDetails<C>]
  ) {
    super(ERRORS[code].message);
    this.name = 'AppError';
    this.code = code;
    this.status = ERRORS[code].status;
    this.details = details as ErrorDetails<C> | undefined;
  }
}

export const isAppError = <C extends ErrorCode>(error: unknown, code?: C): error is AppError<C> =>
  error instanceof AppError && (code === undefined || error.code === code);

export const notFound = (resource?: string): AppError<'NOT_FOUND'> =>
  new AppError('NOT_FOUND', resource === undefined ? undefined : { resource });
