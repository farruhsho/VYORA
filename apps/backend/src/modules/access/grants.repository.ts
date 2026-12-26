import type { UnlockSource } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';
import { NO_GRANTS, effectiveType, type EpisodeGrants, type Grant } from './access-rules';

interface UserRow {
  episodeId: string;
  planHeight: number | null;
  adminFound: boolean;
  adminUntil: Date | null;
  promoUntil: Date | null;
  earlyPromoUntil: Date | null;
  planUntil: Date | null;
  earlyPlanUntil: Date | null;
  unlockSource: UnlockSource | null;
  unlockRevoked: boolean | null;
  adFound: boolean;
  adUntil: Date | null;
}

export interface GrantsOfViewer {
  byEpisode: Map<string, EpisodeGrants>;
  /** Best picture of the live plans. Null: no plan, so the FREE plan decides. */
  planHeight: number | null;
}

/**
 * Everything a person holds for a set of episodes, in one statement: staff grants, promotions, plans, unlocks and
 * rewarded unlocks. Never cached (ARCHITECTURE 4.6). Reads tables of other modules on purpose (ARCHITECTURE 3.2).
 */
@Injectable()
export class GrantsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  /** Best picture of the live plans of a person, for an episode that needs no grant. */
  async planHeight({ actor, isTest }: ViewerContext, at: Date, tx?: Tx): Promise<number | null> {
    if (actor.kind !== 'user') return null;
    const [row] = await (tx ?? this.prisma).$queryRaw<{ planHeight: number | null }[]>`
      SELECT max(max_quality_height)::int AS "planHeight" FROM (${live(actor.userId, isTest, at)}) l`;
    return row?.planHeight ?? null;
  }

  async of(
    viewer: ViewerContext,
    episodes: readonly EpisodeAccessFacts[],
    at: Date,
    tx?: Tx,
  ): Promise<GrantsOfViewer> {
    const { actor } = viewer;
    if (episodes.length === 0) return { byEpisode: new Map(), planHeight: null };
    if (actor.kind === 'user') return this.ofUser(actor.userId, viewer, episodes, at, tx);
    const byEpisode = new Map<string, EpisodeGrants>();
    if (actor.kind === 'guest') {
      const rows = await (tx ?? this.prisma).guestGrant.findMany({
        where: {
          guestSessionId: actor.guestSessionId,
          episodeId: { in: episodes.map(({ episodeId }) => episodeId) },
          transferredAt: null,
        },
        select: { episodeId: true },
      });
      for (const { episodeId } of rows) byEpisode.set(episodeId, { ...NO_GRANTS, guest: true });
      // Rewarded ads of the guest (D-035), live ones only. Read whether or not the owner switch is on now.
      const ads = await (tx ?? this.prisma).$queryRaw<{ episodeId: string; isPermanent: boolean; until: Date | null }[]>`
        SELECT w.episode_id AS "episodeId", bool_or(g.access_expires_at IS NULL) AS "isPermanent",
               max(g.access_expires_at) AS "until"
          FROM unnest(${episodes.map((facts) => facts.episodeId)}::uuid[], ${episodes.map((facts) => facts.seriesId)}::uuid[])
               AS w(episode_id, series_id)
          JOIN guest_ad_unlocks g ON g.guest_session_id = ${actor.guestSessionId}::uuid AND g.status = 'UNLOCKED'
               ${this.isRealGuestAd(false)}
               AND (g.access_expires_at IS NULL OR g.access_expires_at > ${at})
               AND ((g.scope = 'EPISODE' AND g.episode_id = w.episode_id) OR (g.scope = 'FILM' AND g.series_id = w.series_id))
         GROUP BY w.episode_id`;
      for (const { episodeId, isPermanent, until } of ads) {
        byEpisode.set(episodeId, { ...(byEpisode.get(episodeId) ?? NO_GRANTS), ad: { until: isPermanent ? null : until } });
      }
    }
    return { byEpisode, planHeight: null };
  }

  private async ofUser(
    userId: string,
    { countryCode, isTest }: ViewerContext,
    episodes: readonly EpisodeAccessFacts[],
    at: Date,
    tx?: Tx,
  ): Promise<GrantsOfViewer> {
    const column = <T>(of: (facts: EpisodeAccessFacts) => T): T[] => episodes.map(of);
    // A trailer belongs to no season, and the catalogue says so with an empty id.
    const rows = await (tx ?? this.prisma).$queryRaw<UserRow[]>`
      WITH wanted AS (
        SELECT episode_id, series_id, NULLIF(season, '')::uuid AS season_id, is_premium_only, is_plan_eligible
          FROM unnest(
            ${column((facts) => facts.episodeId)}::uuid[],
            ${column((facts) => facts.seriesId)}::uuid[],
            ${column((facts) => facts.seasonId)}::text[],
            ${column((facts) => effectiveType(facts) === 'PREMIUM_ONLY')}::boolean[],
            ${column((facts) => facts.premiumEligible)}::boolean[]
          ) AS w(episode_id, series_id, season, is_premium_only, is_plan_eligible)
      ), live AS (${live(userId, isTest, at)})
      SELECT w.episode_id AS "episodeId",
             (SELECT max(max_quality_height) FROM live)::int AS "planHeight",
             staff.n > 0 AS "adminFound",
             CASE WHEN staff.is_permanent THEN NULL ELSE staff.until END AS "adminUntil",
             promo.until AS "promoUntil", promo.early_until AS "earlyPromoUntil",
             plan.until AS "planUntil", plan.early_until AS "earlyPlanUntil",
             u.source::text AS "unlockSource", (u.revoked_at IS NOT NULL) AS "unlockRevoked",
             ad.n > 0 AS "adFound",
             CASE WHEN ad.is_permanent THEN NULL ELSE ad.until END AS "adUntil"
        FROM wanted w
        LEFT JOIN episode_unlocks u ON u.user_id = ${userId}::uuid AND u.episode_id = w.episode_id ${isReal(isTest, 'u')}
       CROSS JOIN LATERAL (
          SELECT count(*) AS n, bool_or(g.expires_at IS NULL) AS is_permanent, max(g.expires_at) AS until
            FROM access_grants g
           WHERE g.user_id = ${userId}::uuid AND g.revoked_at IS NULL
             AND (g.expires_at IS NULL OR g.expires_at > ${at})
             AND (g.episode_id = w.episode_id OR g.series_id = w.series_id)) AS staff
       CROSS JOIN LATERAL (
          SELECT max(p.ends_at) AS until, max(p.ends_at) FILTER (WHERE p.includes_early_access) AS early_until
            FROM promotion_targets t JOIN promotions p ON p.id = t.promotion_id
           WHERE (t.episode_id = w.episode_id OR t.series_id = w.series_id)
             AND p.type = 'FREE_WINDOW' AND p.status = 'ACTIVE' AND p.starts_at <= ${at} AND p.ends_at > ${at}
             AND (cardinality(p.country_codes) = 0 OR ${countryCode}::text = ANY (p.country_codes))
             AND (NOT p.new_users_only OR EXISTS (
               SELECT 1 FROM users a WHERE a.id = ${userId}::uuid AND a.created_at > ${at}::timestamptz - interval '7 days'))) AS promo
       CROSS JOIN LATERAL (
          SELECT max(l.access_until) AS until, max(l.access_until) FILTER (WHERE l.early_access) AS early_until
            FROM live l
           WHERE w.is_plan_eligible
             AND (l.content_access = 'ALL' OR (l.content_access = 'STANDARD' AND NOT w.is_premium_only))) AS plan
       CROSS JOIN LATERAL (
          SELECT count(*) AS n, bool_or(r.access_expires_at IS NULL) AS is_permanent, max(r.access_expires_at) AS until
            FROM rewarded_unlocks r
           WHERE r.user_id = ${userId}::uuid AND r.status = 'UNLOCKED' ${this.isRealAd(isTest)}
             AND (r.access_expires_at IS NULL OR r.access_expires_at > ${at})
             AND ((r.scope = 'EPISODE' AND r.episode_id = w.episode_id)
               OR (r.scope = 'FILM' AND r.series_id = w.series_id)
               OR (r.scope = 'SEASON' AND r.season_id = w.season_id)
               OR (r.scope = 'BUNDLE' AND w.series_id = ANY (r.covered_series_ids)))) AS ad0
       -- The rewarded ads that the person watched as a guest before the merge stay theirs until they end (D-035).
       CROSS JOIN LATERAL (
          SELECT count(*) AS n, bool_or(g.access_expires_at IS NULL) AS is_permanent, max(g.access_expires_at) AS until
            FROM guest_ad_unlocks g JOIN guest_sessions s ON s.id = g.guest_session_id
           WHERE s.merged_into_user_id = ${userId}::uuid AND g.status = 'UNLOCKED' ${this.isRealGuestAd(isTest)}
             AND (g.access_expires_at IS NULL OR g.access_expires_at > ${at})
             AND ((g.scope = 'EPISODE' AND g.episode_id = w.episode_id) OR (g.scope = 'FILM' AND g.series_id = w.series_id))) AS gad
       CROSS JOIN LATERAL (
          SELECT ad0.n + gad.n AS n,
                 coalesce(ad0.is_permanent, false) OR coalesce(gad.is_permanent, false) AS is_permanent,
                 greatest(ad0.until, gad.until) AS until) AS ad`;
    return {
      byEpisode: new Map(rows.map((row) => [row.episodeId, grantsOf(row)])),
      planHeight: rows[0]?.planHeight ?? null,
    };
  }

  /** The same for `guest_ad_unlocks g`. */
  private isRealGuestAd(isTest: boolean): Prisma.Sql {
    if (isTest) return Prisma.empty;
    return this.config.adsTestNetworkEnabled
      ? Prisma.sql`AND (NOT g.is_test OR g.network = 'TEST_WEB')`
      : isReal(false, 'g');
  }

  /** `isReal` for `rewarded_unlocks r`, with the TEST ad of a development stand (see `isReal`). */
  private isRealAd(isTest: boolean): Prisma.Sql {
    if (isTest) return Prisma.empty;
    return this.config.adsTestNetworkEnabled
      ? Prisma.sql`AND (NOT r.is_test OR r.network = 'TEST_WEB')`
      : isReal(false, 'r');
  }
}

/**
 * Test value opens nothing for a real person (BR-801). The one exception lives only on a development stand with
 * ADS_TEST_NETWORK on, never in production: there the TEST ad of the stand (network TEST_WEB, always `is_test`) opens its
 * episode for any viewer, so a stand without an ad account can walk the rewarded unlock (test-ad-network.ts).
 */
const isReal = (isTest: boolean, row: string): Prisma.Sql =>
  isTest ? Prisma.empty : Prisma.sql`AND NOT ${Prisma.raw(row)}.is_test`;

/** Plans that hold at this moment. A period that was stacked after another one has not begun yet (BR-223). */
const live = (userId: string, isTest: boolean, at: Date): Prisma.Sql => Prisma.sql`
  SELECT content_access, early_access, access_until, max_quality_height
    FROM entitlements e
   WHERE user_id = ${userId}::uuid AND state IN ('ACTIVE', 'GRACE')
     AND starts_at <= ${at} AND access_until > ${at} ${isReal(isTest, 'e')}`;

const until = (end: Date | null): Grant | null => (end === null ? null : { until: end });

const grantsOf = (row: UserRow): EpisodeGrants => ({
  admin: row.adminFound ? { until: row.adminUntil } : null,
  promo: until(row.promoUntil),
  earlyPromo: until(row.earlyPromoUntil),
  plan: until(row.planUntil),
  earlyPlan: until(row.earlyPlanUntil),
  unlock: row.unlockSource ? { source: row.unlockSource, isRevoked: row.unlockRevoked === true } : null,
  ad: row.adFound ? { until: row.adUntil } : null,
  guest: false,
});
