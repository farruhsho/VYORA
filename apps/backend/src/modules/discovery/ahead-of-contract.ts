import type { EpisodeList, EpisodeListItem, FeedItem, FeedPage } from '@platform/contracts';

/**
 * Fields that the API computes before the contract names them (K-015). Every response passes the schema of its route,
 * which drops a field it does not name, so clients get these with the change request that adds them to
 * `EpisodeListItemSchema` and `FeedItemSchema`. Then the contract types replace these.
 */
export type EpisodeListItemAhead = EpisodeListItem & { likeCount: number; isLiked: boolean };
export type EpisodeListAhead = Omit<EpisodeList, 'items'> & { items: EpisodeListItemAhead[] };
/** "Episodes 1-N are free" on a locked item. */
export type FeedItemAhead = FeedItem & { freeEpisodeCount: number };
export type FeedPageAhead = Omit<FeedPage, 'items'> & { items: FeedItemAhead[] };
