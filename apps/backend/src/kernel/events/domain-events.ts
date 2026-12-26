import type { UserStatus } from '@platform/contracts';

/**
 * Facts that one module tells the others (ARCHITECTURE section 6). Ids and facts the consumer cannot read back, never
 * personal data. Delivery is at least once.
 */
export interface DomainEvents {
  'user.registered': { userId: string; countryCode: string | null; isTest: boolean };
  'user.status-changed': { userId: string; from: UserStatus; to: UserStatus };
  'guest.merged': { guestSessionId: string; userId: string };
  'session.revoked': { sessionId: string; userId: string; reason: string };
  'episode.published': { episodeId: string; seriesId: string };
  'episode.unpublished': { episodeId: string; seriesId: string };
  'episode.removed': { episodeId: string; seriesId: string };
  /** A scheduled release did not happen. `reasons` are the codes of the publication blockers (BR-1009). */
  'episode.schedule-failed': { episodeId: string; seriesId: string; reasons: string[] };
  'episode.completed': {
    userId: string | null;
    guestSessionId: string | null;
    episodeId: string;
    seriesId: string;
  };
  'episode.unlocked': { userId: string; episodeId: string; source: string; scope: string };
  'wallet.credited': { userId: string; operationId: string; amount: number };
  'wallet.debt-changed': { userId: string; operationId: string; amount: number };
  'wallet.frozen': { userId: string; reason: string };
  'payment.completed': { paymentId: string; userId: string; isTest: boolean };
  'payment.refunded': { paymentId: string; userId: string; isTest: boolean };
  'payment.disputed': { paymentId: string; userId: string; isTest: boolean };
  'settlement.imported': { settlementId: string; providerKey: string };
  'entitlement.changed': { userId: string; entitlementId: string; from: string | null; to: string };
  'upload.ready': { assetId: string };
  'upload.rejected': { assetId: string; reason: string };
  'render.finished': {
    renderJobId: string;
    status: string;
    stageRunId: string | null;
    localizationJobId: string | null;
  };
  /** A video that was packaged before is the one of its episode again. No `render.finished` comes for it. */
  'video.returned': { videoAssetId: string };
  'ai.job.finished': {
    generationJobId: string;
    status: string;
    stageRunId: string | null;
    localizationJobId: string | null;
  };
  'gate.decided': { gate: string; artifact: { type: string; id: string; hash: string }; decision: string };
  'artifact.stale': { gate: string; artifact: { type: string; id: string; hash: string } };
  'identity.locked': { characterId: string; identityVersionId: string };
  'localization.track-approved': { trackId: string; episodeId: string; languageCode: string };
}
export type DomainEventName = keyof DomainEvents;

export interface EventMeta {
  /** Same for every delivery of one event. Derive row ids from it. */
  readonly eventId: string;
  readonly name: DomainEventName;
}
