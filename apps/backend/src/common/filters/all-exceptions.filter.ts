import { ERRORS, errorCodeForStatus, type ErrorCode, type ErrorEnvelope } from '@platform/contracts';
import {
  Catch,
  HttpException,
  Injectable,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { loggedPath } from '../../config/logging';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { SQLSTATE, sqlStateOf } from '../../prisma/sqlstate';
import { AppError } from '../errors/app-error';

export interface MappedError {
  code: ErrorCode;
  details?: unknown;
  /** Something that must never happen: an invariant of the database stopped it. */
  alert?: string;
}

const ALERT_STATES: Readonly<Record<string, string>> = {
  [SQLSTATE.IMMUTABLE_ROW]: 'integrity.immutable-row',
  [SQLSTATE.LEDGER_BROKEN]: 'integrity.ledger',
  [SQLSTATE.WALLET_MISMATCH]: 'integrity.wallet',
  [SQLSTATE.TRUNCATE_BLOCKED]: 'integrity.truncate',
  [SQLSTATE.CHECK]: 'integrity.check',
  [SQLSTATE.FOREIGN_KEY]: 'integrity.foreign-key',
};

/** Turns any error into a code of the contract. Messages of the database and of libraries never reach a client. */
export function mapError(exception: unknown): MappedError {
  if (exception instanceof AppError) return { code: exception.code, details: exception.details };
  if (exception instanceof HttpException) return { code: errorCodeForStatus(exception.getStatus()) };

  const state = sqlStateOf(exception);
  if (state === SQLSTATE.UNIQUE) return { code: 'UNIQUE_CONSTRAINT' };
  if (state === SQLSTATE.SEQUENCE_LOCKED) return { code: 'SEQUENCE_LOCKED' };
  if (state === SQLSTATE.FORBIDDEN_TRANSITION)
    return { code: 'INVALID_STATE', details: { currentState: 'UNKNOWN' } };
  if (state === SQLSTATE.LOCK_NOT_AVAILABLE || state === SQLSTATE.STATEMENT_TIMEOUT) {
    return { code: 'SERVICE_UNAVAILABLE' };
  }
  if (state !== null && ALERT_STATES[state]) return { code: 'INTERNAL_ERROR', alert: ALERT_STATES[state] };

  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2025') return { code: 'NOT_FOUND' };
    // No free connection, or no transaction slot in time.
    if (exception.code === 'P2024' || exception.code === 'P2028') return { code: 'SERVICE_UNAVAILABLE' };
  }
  if (exception instanceof Prisma.PrismaClientInitializationError) return { code: 'SERVICE_UNAVAILABLE' };

  // Errors of the body parser and other middleware carry an HTTP status.
  const status = (exception as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500)
    return { code: errorCodeForStatus(status) };
  return { code: 'INTERNAL_ERROR' };
}

/** Renders every error as the envelope of the contract. */
@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  constructor(private readonly metrics: MetricsService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request & { id?: unknown }>();
    const requestId = String(req.id ?? res.getHeader('X-Request-Id') ?? 'unknown');
    const mapped = mapError(exception);
    const { status, message } = ERRORS[mapped.code];

    if (status >= 500 && !(exception instanceof AppError)) {
      this.logger.error(
        { err: exception, requestId, path: loggedPath(req.originalUrl ?? req.url), alert: mapped.alert },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
      this.metrics.error(exception, { requestId });
    }
    if (mapped.alert) this.metrics.alert(mapped.alert, { requestId });
    this.metrics.count('http.errors', { code: mapped.code });

    if (res.headersSent) {
      // A stream broke in the middle: ending the connection is the only way to tell the client.
      res.destroy();
      return;
    }
    const retryAfter = (mapped.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds;
    if (typeof retryAfter === 'number') res.setHeader('Retry-After', String(Math.ceil(retryAfter)));
    const body: ErrorEnvelope = {
      error: {
        code: mapped.code,
        message,
        ...(mapped.details === undefined ? {} : { details: mapped.details }),
        requestId,
      },
    };
    res.status(status).json(body);
  }
}
