import {
  hasPermission,
  type AdminUserDetail,
  type AdminUserSessionList,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  LIVE_ENTITLEMENT_STATES,
  PeopleDirectoryService,
  maskEmail,
  mayUnmask,
  nameOf,
} from './people-directory.service';

const OPEN_TICKETS = ['OPEN', 'PENDING_USER', 'IN_PROGRESS'] as const;
const SESSION_LIMIT = 50;

const iso = (date: Date | null | undefined): string | null => date?.toISOString() ?? null;

/** One account for staff: state, consents, plan, wallet summary and the counters of the other tabs. */
@Injectable()
export class UserDetailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly directory: PeopleDirectoryService,
  ) {}

  async get(actor: UserActor, userId: string): Promise<AdminUserDetail> {
    const now = this.clock.now();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: { select: { displayName: true, contentLanguages: true } },
        oauthAccounts: { select: { provider: true }, orderBy: { linkedAt: 'asc' } },
        legalAcceptances: {
          select: { docType: true, version: true, acceptedAt: true },
          orderBy: { acceptedAt: 'desc' },
        },
        mergedGuestSessions: {
          where: { mergedAt: { not: null } },
          select: { id: true, mergedAt: true },
          orderBy: { mergedAt: 'desc' },
        },
        wallet: true,
      },
    });
    if (!user) throw notFound('user');
    const unmask = mayUnmask(actor);
    const billing = hasPermission(actor.permissions, 'finance.user_billing.read');
    const [roles, consents, entitlement, lastActive, counts] = await Promise.all([
      this.directory.rolesOf([userId], now),
      // The newest record of each purpose is the person's current choice.
      this.prisma.$queryRaw<{ purpose: string; granted: boolean; createdAt: Date }[]>`
        SELECT DISTINCT ON (purpose) purpose::text AS purpose, granted, created_at AS "createdAt"
          FROM consent_records WHERE user_id = ${userId}::uuid
         ORDER BY purpose, created_at DESC, id DESC`,
      // A live plan first; otherwise the last one, so staff see that it ended and how.
      this.prisma.entitlement.findFirst({
        where: { userId },
        orderBy: [{ accessUntil: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        select: { state: true, accessUntil: true, startsAt: true },
      }),
      this.prisma.session.aggregate({ where: { userId }, _max: { lastSeenAt: true } }),
      this.counts(userId, now),
    ]);
    const live = await this.prisma.entitlement.findFirst({
      where: {
        userId,
        state: { in: [...LIVE_ENTITLEMENT_STATES] },
        startsAt: { lte: now },
        accessUntil: { gt: now },
      },
      orderBy: { accessUntil: 'desc' },
      select: { state: true, accessUntil: true },
    });
    const shown = live ?? entitlement;
    const suspended = user.status === 'SUSPENDED';
    const lastActiveAt = [user.lastLoginAt, lastActive._max.lastSeenAt]
      .filter((date): date is Date => date !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    const detail: AdminUserDetail = {
      id: user.id,
      displayName: nameOf(user.id, user.profile?.displayName),
      isTestAccount: user.isTestAccount,
      email: user.email === null ? null : unmask ? user.email : maskEmail(user.email),
      isEmailMasked: user.email !== null && !unmask,
      status: user.status,
      roles: roles.get(user.id) ?? [],
      isPremium: live !== null,
      coinBalance: billing ? walletBalance(user.wallet) : null,
      countryCode: user.countryCode,
      createdAt: user.createdAt.toISOString(),
      lastActiveAt: iso(lastActiveAt),
      emailVerified: user.emailVerifiedAt !== null,
      suspension: suspended ? { until: iso(user.suspendedUntil), reason: user.suspensionReason ?? '' } : null,
      deletionScheduledFor: iso(user.deletionScheduledFor),
      ageBand: user.ageBand,
      uiLocale: user.uiLocale,
      contentLanguages: user.profile?.contentLanguages ?? [],
      linkedProviders: [...new Set(user.oauthAccounts.map(({ provider }) => provider))],
      mfaEnabled: user.mfaEnabled,
      lastLoginAt: iso(user.lastLoginAt),
      consents: consents.map((row) => ({
        purpose: row.purpose as AdminUserDetail['consents'][number]['purpose'],
        granted: row.granted,
        updatedAt: row.createdAt.toISOString(),
      })),
      legalAcceptances: user.legalAcceptances.map((row) => ({
        docType: row.docType,
        version: row.version,
        acceptedAt: row.acceptedAt.toISOString(),
      })),
      mergedGuestSessions: user.mergedGuestSessions.map((row) => ({
        id: row.id,
        mergedAt: row.mergedAt!.toISOString(),
      })),
      premium: {
        isActive: live !== null,
        state: shown?.state ?? null,
        accessUntil: iso(shown?.accessUntil),
      },
      // No row in coin_wallets: the wallet is made at the first coin, so there is none to describe. The screen tells
      // the two nulls apart by `coinBalance` (0 here, null without the permission).
      wallet:
        billing && user.wallet
          ? {
              status: user.wallet.status,
              balance: walletBalance(user.wallet),
              coinDebt: user.wallet.coinDebt,
            }
          : null,
      counts,
    };
    if (unmask && user.email !== null) {
      await this.prisma.inTransaction(async (tx) => {
        this.audit.record(tx, {
          action: 'users.pii.view',
          entityType: 'user',
          entityId: user.id,
          after: { view: 'profile' },
        });
      });
    }
    return detail;
  }

  private async counts(userId: string, now: Date): Promise<AdminUserDetail['counts']> {
    const [activeSessions, unlocks, reportsAgainst, activeStrikes, openTickets, openRiskFlags] =
      await Promise.all([
        this.prisma.session.count({
          where: {
            userId,
            revokedAt: null,
            absoluteExpiresAt: { gt: now },
            OR: [{ idleExpiresAt: null }, { idleExpiresAt: { gt: now } }],
          },
        }),
        this.prisma.episodeUnlock.count({ where: { userId, revokedAt: null } }),
        this.prisma.report.count({ where: { targetUserId: userId } }),
        this.prisma.copyrightStrike.count({ where: { userId, removedAt: null, expiresAt: { gt: now } } }),
        this.prisma.supportTicket.count({ where: { userId, status: { in: [...OPEN_TICKETS] } } }),
        this.prisma.riskFlag.count({ where: { userId, status: 'OPEN' } }),
      ]);
    return { activeSessions, unlocks, reportsAgainst, activeStrikes, openTickets, openRiskFlags };
  }

  /** Sessions open now first, then the ended ones, newest first; and every device the account used. */
  async sessions(userId: string): Promise<AdminUserSessionList> {
    const now = this.clock.now();
    const exists = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!exists) throw notFound('user');
    const [rows, links] = await Promise.all([
      this.prisma.session.findMany({
        where: { userId },
        orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
        take: SESSION_LIMIT,
      }),
      this.prisma.deviceAccountLink.findMany({
        where: { userId },
        include: { device: true },
        orderBy: { lastSeenAt: 'desc' },
      }),
    ]);
    const others = await this.otherAccounts(
      links.map(({ deviceId }) => deviceId),
      userId,
    );
    const isOpen = (row: (typeof rows)[number]) =>
      row.revokedAt === null &&
      row.absoluteExpiresAt > now &&
      (row.idleExpiresAt === null || row.idleExpiresAt > now);
    const sorted = [...rows.filter(isOpen), ...rows.filter((row) => !isOpen(row))];
    return {
      items: sorted.map((row) => ({
        id: row.id,
        platform: row.clientType,
        deviceName: row.deviceName,
        countryCode: row.countryCode,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        isStaffSession: row.isStaffSession,
        // An expired session was never revoked: it shows as ended at its end, with no reason.
        revokedAt: row.revokedAt
          ? row.revokedAt.toISOString()
          : isOpen(row)
            ? null
            : endOf(row).toISOString(),
        revokeReason: row.revokeReason,
      })),
      devices: links.map(({ device, firstLinkedAt, lastSeenAt }) => ({
        id: device.id,
        platform: device.platform,
        model: device.model,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
        riskScore: device.riskScore,
        rewardsBlockedUntil:
          device.rewardsBlockedUntil && device.rewardsBlockedUntil > now
            ? device.rewardsBlockedUntil.toISOString()
            : null,
        firstLinkedAt: firstLinkedAt.toISOString(),
        lastSeenAt: lastSeenAt.toISOString(),
        otherAccounts: others.get(device.id) ?? 0,
      })),
    };
  }

  private async otherAccounts(deviceIds: readonly string[], userId: string): Promise<Map<string, number>> {
    if (deviceIds.length === 0) return new Map();
    const rows = await this.prisma.deviceAccountLink.groupBy({
      by: ['deviceId'],
      where: { deviceId: { in: [...deviceIds] }, userId: { not: userId } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.deviceId, row._count._all]));
  }
}

const walletBalance = (
  wallet: { purchasedBalance: number; bonusBalance: number; testBalance: number } | null,
): number => (wallet ? wallet.purchasedBalance + wallet.bonusBalance + wallet.testBalance : 0);

const endOf = (row: { absoluteExpiresAt: Date; idleExpiresAt: Date | null }): Date =>
  row.idleExpiresAt !== null && row.idleExpiresAt < row.absoluteExpiresAt
    ? row.idleExpiresAt
    : row.absoluteExpiresAt;
