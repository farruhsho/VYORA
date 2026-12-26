import {
  hasPermission,
  type AdminUserListItem,
  type Page,
  type UserStatus,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { DAY, addMs } from '../../../kernel/util/time';
import { decodeCursor, toPage } from '../../../kernel/util/pagination';
import { PrismaService } from '../../../prisma/prisma.service';

/** Plans that give access now. The same states as `EntitlementsService.effective`. */
export const LIVE_ENTITLEMENT_STATES = ['ACTIVE', 'GRACE'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UserListQuery {
  q?: string | undefined;
  status?: UserStatus[] | undefined;
  roleKey?: string | undefined;
  isPremium?: boolean | undefined;
  countryCode?: string | undefined;
  isTestAccount?: boolean | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort: 'createdAt' | '-createdAt' | 'lastActiveAt' | '-lastActiveAt';
  cursor?: string | undefined;
  limit: number;
}

interface Row {
  id: string;
  email: string | null;
  status: UserStatus;
  countryCode: string | null;
  isTestAccount: boolean;
  displayName: string | null;
  createdAt: Date;
  lastActiveAt: Date | null;
  sortAt: Date;
}

/** Support and privacy staff see the full address; everyone else `a***@example.com` (ADM-004, PII-minimized). */
export const mayUnmask = (actor: UserActor): boolean =>
  hasPermission(actor.permissions, ['users.support.manage', 'users.privacy.manage']);

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

export const nameOf = (id: string, displayName: string | null | undefined): string =>
  displayName ?? `#${id.slice(-8)}`;

/** `%` and `_` of the person's text are letters, not patterns. */
const likePrefix = (text: string): string => `${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** A02 / ADM-004: the search of accounts. Every figure comes from the tables, nothing is cached or estimated. */
@Injectable()
export class PeopleDirectoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  async list(actor: UserActor, query: UserListQuery): Promise<Page<AdminUserListItem>> {
    const now = this.clock.now();
    const unmask = mayUnmask(actor);
    const desc = query.sort.startsWith('-');
    const byActivity = query.sort.endsWith('lastActiveAt');
    const cursor = decodeCursor(query.cursor);
    const cursorAt = cursor ? new Date(String(cursor[0])) : null;
    const where = this.filters(query, now, unmask);
    const keyset =
      cursor && cursorAt && !Number.isNaN(cursorAt.getTime())
        ? desc
          ? Prisma.sql`WHERE (b."sortAt", b.id) < (${cursorAt}, ${cursor[1]}::uuid)`
          : Prisma.sql`WHERE (b."sortAt", b.id) > (${cursorAt}, ${cursor[1]}::uuid)`
        : Prisma.empty;
    const order = desc ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    // Both orders read an index (schema.prisma and prisma/sql/006_people.sql): `created_at, id` or the last sign-in
    // `COALESCE(last_login_at, created_at), id`, so a page costs the same with a million accounts. The activity order uses
    // the last sign-in, not the last request of a session: the maximum over every session of every account cannot be
    // indexed. The column shown (`lastActiveAt`) is still the latest of both, for the rows of the page only.
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT * FROM (
        SELECT u.id, u.email, u.status::text AS status, u.country_code AS "countryCode",
               u.is_test_account AS "isTestAccount", p.display_name AS "displayName", u.created_at AS "createdAt",
               GREATEST(u.last_login_at, s.last_seen) AS "lastActiveAt",
               ${byActivity ? Prisma.sql`COALESCE(u.last_login_at, u.created_at)` : Prisma.sql`u.created_at`} AS "sortAt"
          FROM users u
          LEFT JOIN profiles p ON p.user_id = u.id
          LEFT JOIN LATERAL (SELECT max(x.last_seen_at) AS last_seen FROM sessions x WHERE x.user_id = u.id) s ON true
         WHERE ${where}
      ) b
      ${keyset}
      ORDER BY b."sortAt" ${order}, b.id ${order}
      LIMIT ${query.limit + 1}`;
    const ids = rows.map(({ id }) => id);
    const [roles, premium, balances] = await Promise.all([
      this.rolesOf(ids, now),
      this.premiumOf(ids, now),
      hasPermission(actor.permissions, 'finance.user_billing.read') ? this.balancesOf(ids) : null,
    ]);
    const page = toPage(
      rows,
      query.limit,
      (row) => [row.sortAt.toISOString(), row.id],
      (row): AdminUserListItem => ({
        id: row.id,
        displayName: nameOf(row.id, row.displayName),
        isTestAccount: row.isTestAccount,
        email: row.email === null ? null : unmask ? row.email : maskEmail(row.email),
        isEmailMasked: row.email !== null && !unmask,
        status: row.status,
        roles: roles.get(row.id) ?? [],
        isPremium: premium.has(row.id),
        coinBalance: balances === null ? null : (balances.get(row.id) ?? 0),
        countryCode: row.countryCode,
        createdAt: row.createdAt.toISOString(),
        lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
      }),
    );
    // A full address is personal data: who saw which accounts unmasked is evidence (BR-850 exports of personal data).
    if (unmask && page.items.some((item) => item.email !== null)) {
      await this.prisma.inTransaction(async (tx) => {
        this.audit.record(tx, {
          action: 'users.pii.view',
          entityType: 'user',
          entityId: null,
          after: { view: 'list', userIds: page.items.map(({ id }) => id) },
        });
      });
    }
    return page;
  }

  private filters(query: UserListQuery, now: Date, unmask: boolean): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    const q = query.q?.trim();
    if (q) {
      if (UUID.test(q)) {
        parts.push(Prisma.sql`u.id = ${q}::uuid`);
      } else {
        // Staff who see masked addresses find an account by its whole address only, so they cannot spell one out.
        // Each branch reads its own index (prisma/sql/006_people.sql and schema.prisma): the trigram indexes on
        // `lower(email::text)` and `lower(display_name)` for the prefixes, the unique address, and the provider ids of
        // payments and plans. The expressions are written exactly as the indexes write them.
        const email = unmask
          ? Prisma.sql`lower(x.email::text) LIKE lower(${likePrefix(q)})`
          : Prisma.sql`x.email = ${q}::citext`;
        parts.push(Prisma.sql`u.id IN (
          SELECT x.id FROM users x WHERE ${email}
          UNION SELECT n.user_id FROM profiles n WHERE lower(n.display_name) LIKE lower(${likePrefix(q)})
          UNION SELECT y.user_id FROM payments y WHERE y.provider_transaction_id = ${q}
          UNION SELECT z.user_id FROM subscriptions z WHERE z.provider_subscription_id = ${q}
        )`);
      }
    }
    if (query.status?.length) parts.push(Prisma.sql`u.status::text IN (${Prisma.join(query.status)})`);
    if (query.countryCode) parts.push(Prisma.sql`u.country_code = ${query.countryCode}`);
    if (query.isTestAccount !== undefined) parts.push(Prisma.sql`u.is_test_account = ${query.isTestAccount}`);
    if (query.from) parts.push(Prisma.sql`u.created_at >= ${new Date(`${query.from}T00:00:00Z`)}`);
    if (query.to) parts.push(Prisma.sql`u.created_at < ${addMs(new Date(`${query.to}T00:00:00Z`), DAY)}`);
    if (query.roleKey) {
      parts.push(Prisma.sql`EXISTS (
        SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
         WHERE a.user_id = u.id AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > ${now})
           AND r.key = ${query.roleKey})`);
    }
    if (query.isPremium !== undefined) {
      const live = Prisma.sql`EXISTS (
        SELECT 1 FROM entitlements e
         WHERE e.user_id = u.id AND e.state::text IN (${Prisma.join([...LIVE_ENTITLEMENT_STATES])})
           AND e.starts_at <= ${now} AND e.access_until > ${now})`;
      parts.push(query.isPremium ? live : Prisma.sql`NOT ${live}`);
    }
    return parts.length > 0 ? Prisma.join(parts, ' AND ') : Prisma.sql`true`;
  }

  /** Keys of the roles each account holds now. */
  async rolesOf(ids: readonly string[], now: Date): Promise<Map<string, string[]>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.userRoleAssignment.findMany({
      where: {
        userId: { in: [...ids] },
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { userId: true, role: { select: { key: true } } },
      orderBy: { grantedAt: 'asc' },
    });
    const map = new Map<string, string[]>();
    for (const row of rows) map.set(row.userId, [...(map.get(row.userId) ?? []), row.role.key]);
    return map;
  }

  private async premiumOf(ids: readonly string[], now: Date): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.entitlement.findMany({
      where: {
        userId: { in: [...ids] },
        state: { in: [...LIVE_ENTITLEMENT_STATES] },
        startsAt: { lte: now },
        accessUntil: { gt: now },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    return new Set(rows.map(({ userId }) => userId));
  }

  /** The coins a person can spend: purchased, bonus and test buckets, as the wallet screen shows them. */
  private async balancesOf(ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.coinWallet.findMany({
      where: { userId: { in: [...ids] } },
      select: { userId: true, purchasedBalance: true, bonusBalance: true, testBalance: true },
    });
    return new Map(rows.map((w) => [w.userId, w.purchasedBalance + w.bonusBalance + w.testBalance]));
  }
}
