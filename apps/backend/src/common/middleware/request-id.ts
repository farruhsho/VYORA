import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const SAFE_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** Keeps a sane inbound X-Request-Id, else makes one, and echoes it. Also the `genReqId` of pino-http. */
export function genRequestId(req: IncomingMessage & { id?: unknown }, res: ServerResponse): string {
  const inbound = req.headers['x-request-id'];
  const id =
    typeof req.id === 'string'
      ? req.id
      : typeof inbound === 'string' && SAFE_ID.test(inbound)
        ? inbound
        : randomUUID();
  res.setHeader('X-Request-Id', id);
  return id;
}
