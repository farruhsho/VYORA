import type { GuestMergePreview, GuestMergeRequest, GuestMergeResult } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import type { UserActor } from '../../kernel/context/actor';
import { OutboxService } from '../../kernel/events/outbox.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { GuestMergeContributors } from '../auth/auth.types';
import { GuestsService } from '../auth/guests.service';
import { ConsentsService } from './consents.service';
import { ProfilesService } from './profiles.service';

type Counts = GuestMergeResult['merged'];
const COUNTED = ['episodesInProgress', 'historyItems', 'favorites', 'likes'] as const;
const NOTHING: Counts = { episodesInProgress: 0, historyItems: 0, favorites: 0, likes: 0 };

/** Moves what a guest did on this device into the account (BR-750 to BR-756). */
@Injectable()
export class GuestMergeService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contributors: GuestMergeContributors,
    private readonly guests: GuestsService,
    private readonly profiles: ProfilesService,
    private readonly consents: ConsentsService,
    private readonly outbox: OutboxService,
    private readonly analytics: AnalyticsService,
  ) {}

  onModuleInit(): void {
    this.contributors.register('users', {
      key: 'users',
      // Languages and consents follow silently; they alone are no reason to ask a question.
      preview: () => Promise.resolve(0),
      merge: async (tx, guestSessionId, userId) => {
        const guest = await tx.guestSession.findUniqueOrThrow({ where: { id: guestSessionId } });
        await this.profiles.copyFromGuest(tx, guest, userId);
        await this.consents.copyFromGuest(tx, guestSessionId, userId);
      },
    });
  }

  async preview(req: Request): Promise<GuestMergePreview> {
    const guest = await this.guests.mergeable(req);
    if (!guest) return { offer: null };
    const { total, counts } = await this.count(guest.id);
    return { offer: total === 0 ? null : { guestSessionId: guest.id, counts } };
  }

  async decide(
    actor: UserActor,
    req: Request,
    { guestSessionId, accept }: GuestMergeRequest,
  ): Promise<GuestMergeResult> {
    // The id alone proves nothing: the caller must hold the token of that guest.
    const token = this.guests.tokenOf(req);
    const guest = token === null ? null : await this.guests.find(token);
    if (guest?.id !== guestSessionId) throw new AppError('MERGE_NOT_AVAILABLE');
    const { counts } = await this.count(guestSessionId);
    return this.prisma.inTransaction(async (tx) => {
      const locked = await this.guests.lock(tx, guestSessionId);
      if (locked?.status === 'MERGED' && locked.mergedIntoUserId === actor.userId && accept) {
        return { status: 'MERGED' as const, merged: NOTHING };
      }
      const isOpen =
        locked?.status === 'ACTIVE' || (locked?.status === 'MERGE_DECLINED' && locked.mergeOfferCount < 2);
      if (!locked || !isOpen) throw new AppError('MERGE_NOT_AVAILABLE');
      if (!accept) {
        await this.guests.markDeclined(tx, locked);
        return { status: 'DECLINED' as const, merged: NOTHING };
      }
      for (const contributor of this.contributors.values())
        await contributor.merge(tx, guestSessionId, actor.userId);
      await this.guests.markMerged(tx, guestSessionId, actor.userId);
      await this.outbox.publish(tx, 'guest.merged', { guestSessionId, userId: actor.userId });
      await this.analytics.track(
        tx,
        'merge_completed',
        { progress: counts.episodesInProgress, favorites: counts.favorites, likes: counts.likes },
        { userId: actor.userId, isTest: actor.isTestAccount },
      );
      return { status: 'MERGED' as const, merged: counts };
    });
  }

  private async count(guestSessionId: string): Promise<{ total: number; counts: Counts }> {
    const counts = { ...NOTHING };
    let total = 0;
    for (const contributor of this.contributors.values()) {
      const found = await contributor.preview(guestSessionId);
      total += found;
      const name = COUNTED.find((item) => item === contributor.key);
      if (name) counts[name] = found;
    }
    return { total, counts };
  }
}
