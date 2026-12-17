import {
  hasPermission,
  type PermissionKey,
  type RouteBody,
  type RouteBodyInput,
  type RouteDef,
} from '@platform/contracts';
import type { INestApplicationContext, Type } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService, systemContext } from '../../kernel/context/request-context';
import { requiredPermissions } from '../../kernel/http/route.decorator';
import { contentHash } from '../../kernel/util/canonical-json';
import { RolesService } from '../../modules/auth/roles.service';
import { PrismaService } from '../../prisma/prisma.service';

export const CLI_NAME = 'cli:content';
/** Not a role of the database: the name of the permissions a demo account gets for one run. */
const DEMO_ROLE = 'demo';

/**
 * Does the work of a member of staff from the command line. Whoever starts it already controls the server, so nobody
 * signs in, and no session exists that could be stolen or that claims a second factor. Everything else is like a
 * request: the permissions are those of the account, the contract checks every body, and the audit log names the person.
 */
export class Desk {
  constructor(
    private readonly app: INestApplicationContext,
    readonly actor: UserActor,
  ) {}

  /** `email`: an existing, active account with a staff role. */
  static async of(app: INestApplicationContext, email: string): Promise<Desk> {
    const user = await app
      .get(PrismaService)
      .user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) throw new Error(`There is no account with the address ${email}`);
    if (user.status !== 'ACTIVE') throw new Error(`The account ${email} is not active`);
    const { roles, permissions } = await app.get(RolesService, { strict: false }).permissionsOf(user.id);
    if (roles.length === 0) throw new Error(`The account ${email} has no staff role`);
    return new Desk(app, staffActor(user, roles, permissions));
  }

  /**
   * An account of the demo catalogue. It acts with the permissions named here for this run only, so no role that could
   * publish or verify rights stays behind on it. Outside production, and only for a test account: what it uploads and
   * approves is test material (BR-801, BR-804).
   */
  static async demo(
    app: INestApplicationContext,
    email: string,
    permissions: readonly PermissionKey[],
  ): Promise<Desk> {
    if (app.get(AppConfig).isProduction) throw new Error('The demo catalogue is never made in production');
    const user = await app.get(PrismaService).user.findUnique({ where: { email } });
    if (user?.status !== 'ACTIVE') throw new Error(`There is no active account ${email}`);
    if (!user.isTestAccount) throw new Error(`${email} is not a test account`);
    return new Desk(app, staffActor(user, [DEMO_ROLE], permissions));
  }

  get<T>(token: Type<T>): T {
    return this.app.get(token, { strict: false });
  }

  may(route: RouteDef): boolean {
    return requiredPermissions(route).some((name) => hasPermission(this.actor.permissions, name));
  }

  /** Runs the service behind a route with the checked body. `run` gets what a controller would get. */
  async do<R extends RouteDef, T>(
    route: R,
    body: RouteBodyInput<R>,
    run: (actor: UserActor, body: RouteBody<R>) => Promise<T>,
  ): Promise<T> {
    if (!this.may(route))
      throw new Error(
        `This account may not do ${route.id}. It needs ${requiredPermissions(route).join(' or ')}`,
      );
    const checked = (route.body ? route.body.parse(body) : undefined) as RouteBody<R>;
    const requestId = randomUUID();
    const context = {
      ...systemContext(CLI_NAME, requestId),
      actor: this.actor,
      userAgent: CLI_NAME,
      routeId: route.id,
      idempotency: { key: requestId, requestHash: contentHash({ route: route.id, body: checked ?? null }) },
    };
    return this.app.get(ContextService).run(context, () => run(this.actor, checked));
  }
}

export const staffActor = (
  user: { id: string; isTestAccount: boolean; emailVerifiedAt: Date | null },
  roles: readonly string[],
  permissions: readonly PermissionKey[],
): UserActor => ({
  kind: 'user',
  userId: user.id,
  sessionId: randomUUID(),
  deviceId: null,
  status: 'ACTIVE',
  isTestAccount: user.isTestAccount,
  emailVerified: user.emailVerifiedAt !== null,
  // Nobody signed in, so nothing may take this for a fresh confirmation.
  authenticatedAt: new Date(0),
  isStaffSession: true,
  mfaVerifiedAt: null,
  roles,
  permissions,
});
