import { HttpStatus } from '@nestjs/common';

/**
 * Domain error with a stable machine-readable code. Clients localize by `code`.
 * Thrown anywhere; rendered by AllExceptionsFilter as the standard error envelope:
 *   { "error": { "code", "message", "details"?, "requestId" } }
 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static notFound(what: string, details?: unknown): AppError {
    return new AppError(`${what.toUpperCase()}_NOT_FOUND`, `${what} not found`, HttpStatus.NOT_FOUND, details);
  }
  static forbidden(code = 'FORBIDDEN', message = 'You do not have permission to perform this action'): AppError {
    return new AppError(code, message, HttpStatus.FORBIDDEN);
  }
  static unauthorized(code = 'UNAUTHORIZED', message = 'Authentication required'): AppError {
    return new AppError(code, message, HttpStatus.UNAUTHORIZED);
  }
  static conflict(code: string, message: string, details?: unknown): AppError {
    return new AppError(code, message, HttpStatus.CONFLICT, details);
  }
  static validation(details: unknown, message = 'Request validation failed'): AppError {
    return new AppError('VALIDATION_FAILED', message, HttpStatus.UNPROCESSABLE_ENTITY, details);
  }
  /** External integration whose credentials have not been configured yet (decision D-007). */
  static awaitingConfiguration(integration: string): AppError {
    return new AppError(
      'INTEGRATION_AWAITING_CONFIGURATION',
      `${integration} is not configured yet. An administrator must add credentials before this feature can be used.`,
      HttpStatus.SERVICE_UNAVAILABLE,
      { integration },
    );
  }
}
