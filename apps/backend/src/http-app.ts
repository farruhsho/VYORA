import { API_PREFIX, HEADERS, type RouteDef } from '@platform/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import type { IncomingMessage } from 'node:http';
import { AppConfig } from './config/app-config.service';
import { ContextService } from './kernel/context/request-context';
import { CryptoService } from './kernel/crypto/crypto.service';
import { contextMiddleware, requestIdMiddleware } from './kernel/http/context.middleware';
import { RouteMatcher } from './kernel/http/route.decorator';

const MB = 1024 * 1024;
const HEALTH_PATH = `${API_PREFIX}/health/`;

/**
 * Express settings, shared by `main.ts` and the tests. Create the application with `bodyParser: false`: which parser a
 * request gets depends on its contract route.
 */
export function configureHttpApp(app: NestExpressApplication): void {
  const config = app.get(AppConfig);

  // One proxy in front: the edge. `req.ip` is the address it reports.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // Outside /api/v1: only the media gate and the signed download links of the development storage. The contract routes
  // below /media (uploads, assets, episodes) keep the prefix.
  app.setGlobalPrefix(API_PREFIX.slice(1), {
    exclude: ['media/v1/{*path}', 'media/public/{*path}', 'media/download'],
  });

  app.use(requestIdMiddleware);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.enableCors({
    origin: config.get('CORS_ORIGINS'),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language', ...Object.values(HEADERS)],
    exposedHeaders: [HEADERS.requestId, HEADERS.retryAfter],
    maxAge: 600,
  });
  if (!config.role.servesApi) app.use(onlyHealth);

  app.use(cookieParser());
  // Signed callbacks need the exact bytes. Upload parts stay a stream: their controller pipes them to storage.
  const raw = new RouteMatcher(API_PREFIX, (route) => route.rawBody === true);
  const isBuffered = (route: RouteDef | null, large: boolean) =>
    route !== null && route.rateLimit !== 'upload' && (route.rateLimit === 'form') === large;
  const rawRoute = (req: IncomingMessage) => raw.match(req.method, req.url);
  app.useBodyParser('raw', { type: (req: IncomingMessage) => isBuffered(rawRoute(req), false), limit: MB });
  app.useBodyParser('raw', {
    type: (req: IncomingMessage) => isBuffered(rawRoute(req), true),
    limit: 10 * MB,
  });
  app.useBodyParser('json', {
    type: (req: IncomingMessage) =>
      rawRoute(req) === null && /^application\/json\b/i.test(req.headers['content-type'] ?? ''),
    limit: MB,
  });

  app.use(contextMiddleware(app.get(ContextService), app.get(CryptoService), config));
}

/** Workers answer health checks only. */
function onlyHealth(req: Request, res: Response, next: NextFunction): void {
  if (req.path.startsWith(HEALTH_PATH)) {
    next();
    return;
  }
  res.status(404).end();
}
