import { HEADERS, IdempotencyKeySchema, type RouteDef } from '@platform/contracts';
import {
  Injectable,
  Logger,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import { AppError } from '../../../common/errors/app-error';
import { parseOrThrow } from '../../../common/pipes/zod-validation.pipe';
import { AppConfig } from '../../../config/app-config.service';
import { ContextService } from '../../context/request-context';
import { MetricsService } from '../../metrics/metrics.service';
import { contentHash } from '../../util/canonical-json';
import { routeOf } from '../guards/actor.guard';
import { RawReply } from '../raw-reply';
import { setRouteInput, type RouteInput } from '../route.decorator';

/**
 * Makes a handler keep its contract: parses the input before it and the answer after it. Fields that the contract does
 * not name are dropped from the answer, so an internal column cannot leak by accident.
 */
@Injectable()
export class ContractInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Contract');

  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
    private readonly context: ContextService,
    private readonly metrics: MetricsService,
  ) {}

  intercept(execution: ExecutionContext, next: CallHandler): Observable<unknown> {
    const route = routeOf(this.reflector, execution);
    if (!route) return next.handle();
    const http = execution.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const startedAt = process.hrtime.bigint();

    setRouteInput(req, this.parseInput(route, req));
    return next.handle().pipe(
      map((value: unknown) => {
        this.checkAudit(route);
        this.metrics.count('http.requests', { route: route.id });
        this.metrics.observe('http.duration_ms', Number(process.hrtime.bigint() - startedAt) / 1e6, {
          route: route.id,
        });
        if (value instanceof RawReply) {
          res.status(value.status).type(value.contentType);
          return value.body;
        }
        return this.parseOutput(route, value);
      }),
    );
  }

  private parseInput(route: RouteDef, req: Request): RouteInput<RouteDef> {
    const parse = (schema: RouteDef['params'], value: unknown, source: string) =>
      schema ? parseOrThrow(schema, value, source) : undefined;
    if (
      !route.rawBody &&
      route.body &&
      !req.is('application/json') &&
      req.headers['content-length'] !== '0'
    ) {
      const hasBody =
        req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
      if (hasBody) throw new AppError('UNSUPPORTED_MEDIA_TYPE');
    }
    return {
      params: parse(route.params, req.params, 'params'),
      query: parse(route.query, req.query, 'query'),
      body: route.rawBody ? undefined : parse(route.body, req.body ?? {}, 'body'),
      rawBody: route.rawBody && Buffer.isBuffer(req.body) ? req.body : undefined,
    } as RouteInput<RouteDef>;
  }

  private parseOutput(route: RouteDef, value: unknown): unknown {
    if (route.format !== undefined && route.format !== 'json') return value;
    if (value instanceof StreamableFile) return value;
    if (route.status === 204) return undefined;
    const result = route.response.safeParse(value);
    if (result.success) return result.data;
    this.metrics.count('contract.response_mismatch', { route: route.id });
    this.logger.error(
      { routeId: route.id, issues: result.error.issues.slice(0, 10) },
      'A response does not match the contract',
    );
    // The action has already happened, so a live client gets the answer as it is. Everywhere else this is a bug to fix.
    if (this.config.isProduction) return value;
    throw new Error(`The response of ${route.id} does not match the contract: ${result.error.message}`);
  }

  private checkAudit(route: RouteDef): void {
    if (!route.audited || this.context.auditEntries() > 0) return;
    this.metrics.count('audit.missing_entry', { route: route.id });
    this.metrics.alert('audit.missing-entry', { routeId: route.id });
    if (this.config.isTest) throw new Error(`${route.id} is audited but wrote no audit entry`);
  }
}

/**
 * Requires a UUID in `Idempotency-Key` on idempotent routes and hashes the request. It stores nothing: the service stores
 * the key in the transaction of the effect (ARCHITECTURE section 4.3).
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly context: ContextService,
  ) {}

  intercept(execution: ExecutionContext, next: CallHandler): Observable<unknown> {
    const route = routeOf(this.reflector, execution);
    if (!route?.idempotent) return next.handle();
    const req = execution.switchToHttp().getRequest<Request>();
    const key = IdempotencyKeySchema.safeParse(req.headers[HEADERS.idempotencyKey.toLowerCase()]);
    if (!key.success) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
    const requestHash = contentHash({
      route: route.id,
      params: req.params,
      query: req.query,
      body: Buffer.isBuffer(req.body) ? req.body : (req.body ?? null),
    });
    this.context.update({ idempotency: { key: key.data.toLowerCase(), requestHash } });
    return next.handle();
  }
}
