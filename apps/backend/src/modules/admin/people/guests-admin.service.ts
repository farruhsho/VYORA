import type { AdminGuestSession, AdminReasonRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { notFound } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { GuestsService } from '../../auth/guests.service';

/** A03 / ADM-005: one guest session by its id, without personal data, and its erasure on request (GUEST-005). */
@Injectable()
export class GuestsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly guests: GuestsService,
  ) {}

  async get(guestSessionId: string): Promise<AdminGuestSession> {
    const row = await this.prisma.guestSession.findUnique({
      where: { id: guestSessionId },
      include: { _count: { select: { watchProgress: { where: { completed: false } } } } },
    });
    if (!row) throw notFound('guest-session');
    return {
      id: row.id,
      platform: row.platform,
      status: row.status,
      countryCode: row.countryCode,
      uiLocale: row.uiLocale,
      episodesInProgress: row._count.watchProgress,
      createdAt: row.createdAt.toISOString(),
      lastActiveAt: row.lastActiveAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      mergedIntoUserId: row.mergedIntoUserId,
      mergedAt: row.mergedAt?.toISOString() ?? null,
    };
  }

  /** Everything the guest owns goes with the row; the audit record keeps only what kind of session it was. */
  async erase(guestSessionId: string, body: AdminReasonRequest): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const session = await this.guests.lock(tx, guestSessionId);
      if (!session) throw notFound('guest-session');
      await this.guests.erase(guestSessionId, tx);
      this.audit.record(tx, {
        action: 'users.guest.erase',
        entityType: 'guest_session',
        entityId: guestSessionId,
        before: { status: session.status, platform: session.platform, createdAt: session.createdAt.toISOString() },
        after: { erased: true },
        reasonCode: body.reasonCode,
        reasonText: body.reasonText,
      });
    });
  }
}
