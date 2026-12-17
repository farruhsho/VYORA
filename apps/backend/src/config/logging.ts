import type { Params } from 'nestjs-pino';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { API_PREFIX } from '@platform/contracts';
import { genRequestId } from '../common/middleware/request-id';
import { currentContext } from '../kernel/context/request-context';
import type { AppConfig } from './app-config.service';

// Express matches paths without regard to case, so /MEDIA/V1/<token> reaches the router too.
const MEDIA_TOKEN = /^(\/media\/v\d+\/)[^/]+/i;

/** The path for a log line: no query, because it can hold a token or an address, and no playback token. */
export const loggedPath = (url: string): string => url.split('?', 1)[0]!.replace(MEDIA_TOKEN, '$1[token]');

/** One JSON line per event (ARCHITECTURE section 21). Headers, bodies and addresses are never logged. */
export function loggerOptions(config: AppConfig): Params {
  const isLocal = config.get('NODE_ENV') === 'development';
  return {
    // Every path. The default of the library is written for an older router and warns at each start.
    forRoutes: ['{*path}'],
    pinoHttp: {
      level: config.get('LOG_LEVEL'),
      genReqId: genRequestId,
      base: { role: config.processRole, env: config.get('APP_ENV_LABEL') },
      serializers: {
        req: (req: { method: string; url: string }) => ({ method: req.method, path: loggedPath(req.url) }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      /** On every line, also the ones of services and jobs. */
      mixin: () => {
        const context = currentContext();
        if (!context) return {};
        const { actor, requestId, routeId } = context;
        return {
          requestId,
          ...(routeId ? { routeId } : {}),
          actor: actor.kind,
          ...(actor.kind === 'user' ? { userId: actor.userId } : {}),
          ...(actor.kind === 'user' && actor.roles.length > 0 ? { roles: actor.roles } : {}),
          ...(actor.kind === 'guest' ? { guestSessionId: actor.guestSessionId } : {}),
        };
      },
      // A second line of defence: nothing above logs these, but a careless `logger.log({ user })` might.
      redact: {
        paths: SECRET_FIELDS.flatMap((name) => [name, `*.${name}`, `*.*.${name}`]),
        censor: '[redacted]',
      },
      customLogLevel: (_req: IncomingMessage, res: ServerResponse, error?: Error) =>
        error || res.statusCode >= 500 ? 'error' : 'info',
      autoLogging: { ignore: (req) => (req.url ?? '').startsWith(`${API_PREFIX}/health/`) },
      ...(isLocal ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
    },
  };
}

const SECRET_FIELDS = [
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'token',
  'tokenHash',
  'accessToken',
  'refreshToken',
  'idToken',
  'secret',
  'totpSecret',
  'apiKey',
  'email',
  'authorization',
  'cookie',
  'signedUrl',
];
