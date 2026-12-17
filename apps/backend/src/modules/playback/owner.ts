import { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import type { Actor, GuestActor, UserActor } from '../../kernel/context/actor';

/** People who can have progress, history and streams. */
export type Watcher = GuestActor | UserActor;

export const isWatcher = (actor: Actor): actor is Watcher => actor.kind === 'user' || actor.kind === 'guest';

export const ownerId = (actor: Watcher): string =>
  actor.kind === 'user' ? actor.userId : actor.guestSessionId;

/** Filter and columns of the owner in `playback_sessions`, `watch_progress` and `watch_history`. */
export const ownerOf = (actor: Watcher): { userId: string } | { guestSessionId: string } =>
  actor.kind === 'user' ? { userId: actor.userId } : { guestSessionId: actor.guestSessionId };

export const ownerSql = (actor: Watcher): Prisma.Sql =>
  actor.kind === 'user'
    ? Prisma.sql`user_id = ${actor.userId}::uuid`
    : Prisma.sql`guest_session_id = ${actor.guestSessionId}::uuid`;

/** Who a statistics event is about. */
export const subjectOf = (
  actor: Watcher,
): { userId: string; isTest: boolean } | { guestSessionId: string; isTest: boolean } =>
  actor.kind === 'user'
    ? { userId: actor.userId, isTest: actor.isTestAccount }
    : { guestSessionId: actor.guestSessionId, isTest: false };

/** The reports of one person are stored one after the other, from every device and also during a guest merge. */
export async function lockProgress(tx: Tx, owner: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`progress:${owner}`}, 0))`;
}

/** Two devices that start in the same moment must see each other. */
export async function lockStreams(tx: Tx, owner: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stream:${owner}`}, 0))`;
}
