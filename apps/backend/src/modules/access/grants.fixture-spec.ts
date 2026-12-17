import type { AccessDecision } from '@platform/contracts';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TestApp } from '../../../test/harness';
import type { Actor } from '../../kernel/context/actor';
import { HOUR, MINUTE, addMs } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import type { ViewerContext } from '../users/users.types';
import { AccessService } from './access.service';
import type { TestEpisode } from './titles.fixture-spec';
import { UnlocksService } from './unlocks.service';

/** Everything that opens an episode, as the modules that own it leave it in the database. */

type Person = Pick<User, 'id'>;

export const viewerOf = (
  app: TestApp,
  actor: Actor,
  countryCode: string | null = null,
): Promise<ViewerContext> => app.asSystem(() => app.get(UsersService).viewerContext(actor, countryCode));

export async function decide(
  app: TestApp,
  actor: Actor,
  episode: Pick<TestEpisode, 'id'>,
  country: string | null = null,
): Promise<AccessDecision> {
  const viewer = await viewerOf(app, actor, country);
  return (await app.asSystem(() => app.get(AccessService).resolve(viewer, episode.id))).decision;
}

export const inTx = <T>(app: TestApp, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  app.asSystem(() => app.prisma.inTransaction(fn));

const NOTHING_PAID = {
  isTest: false,
  coinsSpent: 0,
  priceSnapshot: null,
  operationId: null,
  promoRedemptionId: null,
  grantedById: null,
};

/** An unlock that a colleague gave. */
export const giveUnlock = (app: TestApp, user: Person, episode: TestEpisode, by: Person, isTest = false) =>
  inTx(app, (tx) =>
    app.get(UnlocksService).create(tx, {
      ...NOTHING_PAID,
      isTest,
      userId: user.id,
      episodeId: episode.id,
      seriesId: episode.seriesId,
      source: 'ADMIN',
      grantedById: by.id,
    }),
  );

/** An unlock for coins, with the operation that the wallet books for it. */
export async function buyUnlock(app: TestApp, user: Person, episode: TestEpisode, tx?: Tx) {
  const price = 50;
  const buy = async (db: Tx) => {
    const wallet = await db.coinWallet.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
    });
    const key = randomUUID();
    const operation = await db.coinOperation.create({
      data: {
        walletId: wallet.id,
        userId: user.id,
        operationType: 'EPISODE_UNLOCK',
        idempotencyKey: key,
        requestHash: key.replaceAll('-', '').repeat(2),
        resultCode: 'OK',
        response: {},
        netAmount: -price,
        actorType: 'USER',
        actorId: user.id,
      },
    });
    return app.get(UnlocksService).create(db, {
      ...NOTHING_PAID,
      userId: user.id,
      episodeId: episode.id,
      seriesId: episode.seriesId,
      source: 'COINS',
      coinsSpent: price,
      priceSnapshot: price,
      operationId: operation.id,
    });
  };
  return tx ? buy(tx) : inTx(app, buy);
}

export interface WindowOptions {
  includesEarlyAccess?: boolean;
  endsAt?: Date;
  countryCodes?: string[];
  newUsersOnly?: boolean;
}

/** A free window of marketing (BR-222). Returns its end. */
export async function openWindow(
  app: TestApp,
  target: { seriesId: string } | { episodeId: string },
  over: WindowOptions = {},
): Promise<Date> {
  const now = app.clock.now();
  const endsAt = over.endsAt ?? addMs(now, 3 * HOUR);
  const { id } = await app.prisma.promotion.create({
    data: {
      type: 'FREE_WINDOW',
      status: 'ACTIVE',
      name: 'Weekend',
      startsAt: addMs(now, -HOUR),
      ...over,
      endsAt,
    },
  });
  await app.prisma.promotionTarget.create({ data: { promotionId: id, ...target } });
  return endsAt;
}

export const giveStaffGrant = (
  app: TestApp,
  user: Person,
  seriesId: string,
  by: Person,
  expiresAt: Date | null = null,
) =>
  app.prisma.accessGrant.create({
    data: {
      userId: user.id,
      scope: 'SERIES',
      seriesId,
      expiresAt,
      reasonCode: 'OTHER',
      reasonText: 'A test grant',
      grantedById: by.id,
    },
  });

/**
 * An unlock after a rewarded ad under the live policy, through every step that the database allows. Only the callback of
 * the network is replaced.
 */
export async function giveAdUnlock(
  app: TestApp,
  user: Person,
  episode: TestEpisode,
  target: { scope: 'EPISODE' } | { scope: 'SEASON'; seasonId: string } = { scope: 'EPISODE' },
): Promise<void> {
  const now = app.clock.now();
  const [id, adSessionId, key] = [randomUUID(), randomUUID(), randomUUID()];
  const expiresAt = addMs(now, 30 * MINUTE);
  const network = { platform: 'ANDROID', network: 'ADMOB' } as const;
  const placement = await app.prisma.adPlacement.create({
    data: { ...network, key, format: 'REWARDED', adUnitId: key },
  });
  const { id: policyId, ...rules } = await app.prisma.rewardedUnlockPolicy.findFirstOrThrow({
    where: { retiredAt: null },
    select: {
      id: true,
      dailyLimit: true,
      weeklyLimit: true,
      titleDailyLimit: true,
      cooldownSeconds: true,
      durationMode: true,
      durationHours: true,
      fixedEndAt: true,
    },
  });
  await app.prisma.adSession.create({
    data: {
      ...network,
      id: adSessionId,
      userId: user.id,
      placementId: placement.id,
      adUnitId: key,
      purpose: 'CONTENT_UNLOCK',
      episodeId: episode.id,
      seriesId: episode.seriesId,
      rewardAmount: 1,
      verificationState: 'VERIFIED',
      providerTransactionId: key,
      createdAt: now,
      expiresAt,
    },
  });
  await app.prisma.rewardedUnlock.create({
    data: {
      ...network,
      id,
      userId: user.id,
      scope: target.scope,
      seriesId: episode.seriesId,
      ...(target.scope === 'SEASON' ? { seasonId: target.seasonId } : { episodeId: episode.id }),
      requestedEpisodeId: episode.id,
      policyId,
      ...rules,
      idempotencyKey: key,
      createdAt: now,
      expiresAt,
    },
  });
  await app.prisma.rewardedUnlock.update({
    where: { id },
    data: { status: 'AD_REQUESTED', adSessionId, adRequestedAt: now },
  });
  await app.prisma.rewardedUnlock.update({
    where: { id },
    data: {
      status: 'VERIFIED',
      verificationState: 'VERIFIED',
      verifiedAt: now,
      providerEventId: key,
      providerEventAt: now,
    },
  });
  const [done] = await app.prisma.$queryRaw<{ outcome: string }[]>`
    SELECT outcome FROM app_complete_rewarded_unlock(${id}::uuid, ${now}, 'UTC')`;
  if (done?.outcome !== 'UNLOCKED') throw new Error(`The ad unlock ended as ${done?.outcome}`);
}
