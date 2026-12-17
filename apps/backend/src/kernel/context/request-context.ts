import type { ClientPlatform } from '@platform/contracts';
import { Injectable, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../../common/errors/app-error';
import { ANONYMOUS, type Actor, type UserActor } from './actor';

export interface IdempotencyContext {
  readonly key: string;
  readonly requestHash: string;
}

export interface RequestContext {
  readonly requestId: string;
  readonly actor: Actor;
  readonly ip: string | null;
  readonly ipHash: string | null;
  readonly userAgent: string | null;
  /** ISO 3166-1 alpha-2 from the trusted edge header, null when unknown. */
  readonly countryCode: string | null;
  readonly platform: ClientPlatform;
  readonly appVersion: string | null;
  readonly installIdHash: string | null;
  readonly locale: string;
  /** Contract route id, or the queue name in a job. */
  readonly routeId: string | null;
  /** Set by the idempotency interceptor. */
  readonly idempotency: IdempotencyContext | null;
}

interface Store {
  context: RequestContext;
  /** Audit entries or evidence rows written while handling this request. */
  auditEntries: number;
}

const storage = new AsyncLocalStorage<Store>();

/** For the logger, which is created before the container. Everything else injects `ContextService`. */
export const currentContext = (): RequestContext | null => storage.getStore()?.context ?? null;

/** Who is asking, from where and with which key. Available in every request and job without passing it around. */
@Injectable()
export class ContextService {
  get(): RequestContext {
    return this.store().context;
  }

  /** Null outside a request or job, for example during start-up. */
  peek(): RequestContext | null {
    return currentContext();
  }

  run<T>(context: RequestContext, fn: () => Promise<T>): Promise<T> {
    return storage.run({ context, auditEntries: 0 }, fn);
  }

  /** For the HTTP middleware: everything after `next()` sees the context. */
  enter(context: RequestContext, next: () => void): void {
    storage.run({ context, auditEntries: 0 }, next);
  }

  /** Guards and interceptors of the kernel only. */
  update(patch: Partial<RequestContext>): void {
    const store = this.store();
    store.context = { ...store.context, ...patch };
  }

  /** The signed-in account, or UNAUTHORIZED. */
  user(): UserActor {
    return requireUser(this.get().actor);
  }

  /** The idempotency key of this request. Only on `idempotent` routes. */
  idempotency(): IdempotencyContext {
    const { idempotency } = this.get();
    if (!idempotency) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
    return idempotency;
  }

  countAuditEntry(): void {
    const store = storage.getStore();
    if (store) store.auditEntries += 1;
  }

  auditEntries(): number {
    return storage.getStore()?.auditEntries ?? 0;
  }

  private store(): Store {
    const store = storage.getStore();
    if (!store) throw new Error('There is no request context here');
    return store;
  }
}

/** Context of work that no request started. */
export const systemContext = (name: string, requestId: string): RequestContext => ({
  requestId,
  actor: { kind: 'system', name },
  ip: null,
  ipHash: null,
  userAgent: null,
  countryCode: null,
  platform: 'WEB',
  appVersion: null,
  installIdHash: null,
  locale: 'en-US',
  routeId: name,
  idempotency: null,
});

function requireUser(actor: Actor): UserActor {
  if (actor.kind !== 'user') throw new AppError('UNAUTHORIZED');
  return actor;
}

const current = (): RequestContext => {
  const store = storage.getStore();
  if (!store) throw new Error('There is no request context here');
  return store.context;
};

/** The caller, whoever it is. */
export const CurrentActor = createParamDecorator(
  (_: unknown, _ctx: ExecutionContext): Actor => current().actor ?? ANONYMOUS,
);
/** The signed-in account. Throws UNAUTHORIZED otherwise. */
export const CurrentUser = createParamDecorator((_: unknown, _ctx: ExecutionContext): UserActor =>
  requireUser(current().actor),
);
export const Ctx = createParamDecorator((_: unknown, _ctx: ExecutionContext): RequestContext => current());
