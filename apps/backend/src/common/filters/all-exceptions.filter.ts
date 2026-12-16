import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { AppError } from '../errors/app-error';

interface Envelope {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}

/** Renders every error as the standard envelope. Never leaks stack traces or SQL. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const requestId = req?.id;

    const { status, body } = this.map(exception);
    body.error.requestId = requestId;

    if (status >= 500) {
      this.logger.error(
        { err: exception, requestId, path: req?.url },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
    }
    if (!res.headersSent) res.status(status).json(body);
  }

  private map(exception: unknown): { status: number; body: Envelope } {
    if (exception instanceof AppError) {
      return {
        status: exception.status,
        body: { error: { code: exception.code, message: exception.message, details: exception.details } },
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();
      const message =
        typeof resp === 'string' ? resp : ((resp as { message?: string | string[] }).message ?? exception.message);
      return {
        status,
        body: {
          error: {
            code: status === HttpStatus.TOO_MANY_REQUESTS ? 'RATE_LIMITED' : HttpStatus[status] ?? 'HTTP_ERROR',
            message: Array.isArray(message) ? message.join('; ') : String(message),
          },
        },
      };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return {
          status: HttpStatus.CONFLICT,
          body: { error: { code: 'UNIQUE_CONSTRAINT', message: 'Resource already exists', details: exception.meta } },
        };
      }
      if (exception.code === 'P2025') {
        return { status: HttpStatus.NOT_FOUND, body: { error: { code: 'NOT_FOUND', message: 'Resource not found' } } };
      }
    }
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } },
    };
  }
}
