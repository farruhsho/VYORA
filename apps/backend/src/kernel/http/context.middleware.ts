import { ClientPlatformSchema, HEADERS, LAUNCH_LOCALES, type ClientPlatform } from '@platform/contracts';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../../config/app-config.service';
import { genRequestId } from '../../common/middleware/request-id';
import { ANONYMOUS } from '../context/actor';
import type { ContextService } from '../context/request-context';
import type { CryptoService } from '../crypto/crypto.service';

/** Gives every request its id, also the ones that fail before the router. */
export const requestIdMiddleware: RequestHandler = (req: Request & { id?: unknown }, res, next) => {
  req.id = genRequestId(req, res);
  next();
};

/** Opens the request context. Must run after the body parsers: their callbacks would lose it. */
export function contextMiddleware(
  context: ContextService,
  crypto: CryptoService,
  config: AppConfig,
): RequestHandler {
  return (req: Request & { id?: unknown }, _res: Response, next: NextFunction) => {
    const ip = req.ip ?? null;
    const installId = header(req, HEADERS.installId, 128);
    context.enter(
      {
        requestId: String(req.id),
        actor: ANONYMOUS,
        ip,
        ipHash: ip === null ? null : crypto.hashIp(ip),
        userAgent: header(req, 'user-agent', 512),
        countryCode: countryOf(req, config),
        platform: platformOf(req),
        appVersion: header(req, HEADERS.appVersion, 32),
        installIdHash: installId === null || installId.length < 8 ? null : crypto.sha256Hex(installId),
        locale: localeOf(req),
        routeId: null,
        idempotency: null,
      },
      next,
    );
  };
}

function header(req: Request, name: string, maxLength: number): string | null {
  const value = req.headers[name.toLowerCase()];
  return typeof value === 'string' && value.length > 0 ? value.slice(0, maxLength) : null;
}

function platformOf(req: Request): ClientPlatform {
  const parsed = ClientPlatformSchema.safeParse(header(req, HEADERS.clientPlatform, 16)?.toUpperCase());
  return parsed.success ? parsed.data : 'WEB';
}

/** Only the edge may say where a client is. `XX` and `T1` (Tor) mean unknown. */
function countryOf(req: Request, config: AppConfig): string | null {
  const name = config.get('TRUSTED_COUNTRY_HEADER');
  const value = name ? header(req, name, 8)?.toUpperCase() : undefined;
  if (value && /^[A-Z]{2}$/.test(value) && value !== 'XX') return value;
  return config.isProduction ? null : (config.get('DEV_COUNTRY_CODE') ?? null);
}

/** First language of Accept-Language that the platform speaks. */
export function localeOf(req: Pick<Request, 'headers'>): string {
  const wanted = (req.headers['accept-language'] ?? '')
    .slice(0, 512)
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = Number(params.find((param) => param.trim().startsWith('q='))?.split('=')[1] ?? 1);
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0 };
    })
    .filter(({ tag, q }) => tag.length > 0 && q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of wanted) {
    const exact = LAUNCH_LOCALES.find(({ code }) => code.toLowerCase() === tag);
    if (exact) return exact.code;
    const language = tag.split('-')[0];
    const close = LAUNCH_LOCALES.find(({ code }) => code.toLowerCase().split('-')[0] === language);
    if (close) return close.code;
  }
  return 'en-US';
}
