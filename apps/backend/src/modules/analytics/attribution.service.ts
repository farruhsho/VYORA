import type { AttributionChannel, RecordMarketingLandingRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import { actorKey, type Actor, type GuestActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { ANALYTICS_CONSENT, PortsService, type AnalyticsConsentPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, MINUTE, addMs } from '../../kernel/util/time';

/** A second landing of the same person within this time belongs to the same visit: its first source stays. */
export const VISIT_MS = 30 * MINUTE;

const SEARCH = /^(google|bing|yandex|duckduckgo|yahoo|baidu|ecosia)$/;
const SOCIAL =
  /^(tiktok|instagram|ig|youtube|youtu|shorts|reels|telegram|t|whatsapp|wa|facebook|fb|threads|twitter|x|vk|ok|snapchat|pinterest|reddit|linkedin)$/;
/** Previews of links and crawlers. They open pages too, and some of them run scripts. CUBOT is a make of phones. */
const BOT =
  /(?<!cu)bot\b|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|telegrambot|vkshare|skypeuripreview|embedly|headlesschrome|lighthouse/i;

/** `www.google.co.uk` -> `google`, `l.instagram.com` -> `instagram`, `t.me` -> `t`. */
const siteName = (host: string): string => {
  const parts = host.split('.').filter((part) => !/^(www|m|l|lm|web|out|away|com|co|net|org)$/.test(part));
  return parts.length > 1 ? parts[parts.length - 2]! : (parts[0] ?? host);
};

/** The kind of place a visit came from, by its link or by the page before it. */
export function channelOf(visit: {
  utmSource: string | null;
  utmMedium: string | null;
  referrerHost: string | null;
}): AttributionChannel {
  const { utmSource, utmMedium, referrerHost } = visit;
  const name = utmSource ?? (referrerHost ? siteName(referrerHost) : null);
  if (name === null) return utmMedium ? 'OTHER' : 'DIRECT';
  if (utmMedium) {
    if (/^(cpc|ppc|cpm|cpv|paid|ads?|paid[_-]?\w+)$/.test(utmMedium))
      return SEARCH.test(name) ? 'PAID_SEARCH' : 'PAID_SOCIAL';
    if (/^(e-?mail|newsletter)$/.test(utmMedium)) return 'EMAIL';
    if (utmMedium === 'push') return 'PUSH';
    if (/^(influencer|blogger|creator)$/.test(utmMedium)) return 'INFLUENCER';
    if (utmMedium === 'referral') return 'REFERRAL';
  }
  if (SOCIAL.test(name)) return 'ORGANIC_SOCIAL';
  if (SEARCH.test(name)) return 'ORGANIC_SEARCH';
  return utmSource ? 'OTHER' : 'REFERRAL';
}

/**
 * Visits are never changed (an append-only table). When a person allows statistics after the visit was stored without an
 * id, a copy that names the person is stored next to it. Its id follows from the first one, so there is one copy at most,
 * and whoever counts visits without a person can leave out those that have one (viewer-funnel.service.ts).
 */
export const linkedCopyId = (touchId: string): string =>
  createHash('md5')
    .update(`linked:${touchId}`)
    .digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** The path alone. A query can carry a one-time token or a search of the person, and nobody needs it here. */
const pathOnly = (path: string): string => path.split(/[?#]/, 1)[0]!;

/**
 * Where people come from (UR-08): the first page of a visit with the labels of its link. A visit is tied to the guest
 * session or the account only where the consent rules allow it. Elsewhere it is counted alone, without any id. Robots are
 * nobody, so their visits always stay with their session: that is how the reports recognise and leave out the session.
 */
@Injectable()
export class AttributionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly ports: PortsService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
  ) {}

  async recordLanding(actor: Actor, landing: RecordMarketingLandingRequest): Promise<void> {
    const { countryCode, platform, userAgent } = this.context.get();
    const now = this.clock.now();
    const label = (value: string | undefined) => value?.trim().toLowerCase() || null;
    const host = label(landing.referrerHost)?.replace(/^www\./, '') ?? null;
    const visit = {
      utmSource: label(landing.utmSource),
      utmMedium: label(landing.utmMedium),
      utmCampaign: label(landing.utmCampaign),
      // A page of our own is no source.
      referrerHost: host === this.ownHost() ? null : host,
    };
    const isBot = BOT.test(userAgent ?? '');
    const key = actorKey(actor);
    const linked = key !== null && (isBot || (await this.mayLink(actor, countryCode)));
    // Nobody can sort out a visit without an id later, so the team is left out here. It is no audience.
    if (!linked && (await this.isFrom(actor, 'STAFF'))) return;
    const isTest = (actor.kind === 'user' || !linked) && (await this.isFrom(actor, 'TESTER'));
    const owner = !linked
      ? {}
      : actor.kind === 'user'
        ? { userId: actor.userId }
        : actor.kind === 'guest'
          ? { guestSessionId: actor.guestSessionId }
          : {};
    const visitorKey = linked ? this.crypto.sha256Hex(key) : null;
    const { visitId } = landing;
    const id = visitId ? this.crypto.derivedId(`landing:${visitId}`) : this.crypto.newId();
    await this.prisma.inTransaction(async (tx) => {
      const before = visitId ? await tx.attributionTouch.findUnique({ where: { id } }) : null;
      // The same visit again, and nothing new is known about it.
      if (before && (before.visitorKey !== null || visitorKey === null)) return;
      const occurredAt = before?.occurredAt ?? now;
      if (visitorKey) {
        // Two tabs opened together must not both count as the first page.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`landing:${visitorKey}`}, 0))`;
        const same = await tx.attributionTouch.findFirst({
          where: { visitorKey, occurredAt: { gt: addMs(occurredAt, -VISIT_MS) } },
          select: { id: true },
        });
        if (same) return;
      }
      await tx.attributionTouch.createMany({
        data: [
          {
            id: before ? linkedCopyId(id) : id,
            occurredAt,
            channel: channelOf(visit),
            ...visit,
            visitorKey,
            ...owner,
            landingPath: pathOnly(landing.landingPath),
            countryCode,
            platform,
            isBot,
            isTest,
          },
        ],
        // The browser sent the same visit twice at once.
        skipDuplicates: true,
      });
    });
  }

  /**
   * The new account keeps the source of its guest session: the first visit, and the last one that was not direct within
   * the window (UR-08). Runs in the transaction of the registration. Without a linked visit there is nothing to keep.
   */
  async creditRegistration(tx: Tx, userId: string, { guestSessionId }: GuestActor): Promise<void> {
    const touches = await tx.attributionTouch.findMany({
      where: { visitorKey: this.crypto.sha256Hex(`guest:${guestSessionId}`), isBot: false },
      orderBy: { occurredAt: 'asc' },
      take: 200,
    });
    const [first] = touches;
    if (!first) return;
    const now = this.clock.now();
    const days = await this.settings.get('marketing.attribution_window_days');
    const recent = touches.filter(({ occurredAt }) => occurredAt >= addMs(now, -days * DAY));
    const last = recent.findLast(({ channel }) => channel !== 'DIRECT') ?? recent.at(-1);
    const credit = [
      { model: 'FIRST_TOUCH' as const, touch: first },
      ...(last ? [{ model: 'LAST_TOUCH' as const, touch: last }] : []),
    ];
    await tx.attributionConversion.createMany({
      data: credit.map(({ model, touch }) => ({
        id: this.crypto.newId(),
        occurredAt: now,
        type: 'REGISTRATION' as const,
        model,
        subjectId: userId,
        userId,
        guestSessionId,
        touchId: touch.id,
        channel: touch.channel,
        campaignId: touch.campaignId,
        linkId: touch.linkId,
        landingPath: touch.landingPath,
        isTest: touch.isTest,
      })),
      skipDuplicates: true,
    });
  }

  /** Whether facts of this person may be tied together (NFR-PRIV-01). Nobody answers for the port = no. */
  async mayLink(actor: Actor, countryCode: string | null): Promise<boolean> {
    if (actor.kind !== 'user' && actor.kind !== 'guest') return false;
    const consent = this.ports.find<AnalyticsConsentPort>(ANALYTICS_CONSENT);
    return (await consent?.allows(actor, countryCode)) ?? false;
  }

  /** Somebody of the team or a tester, also as a guest on a device where such an account was signed in. */
  private async isFrom(actor: Actor, whom: 'STAFF' | 'TESTER'): Promise<boolean> {
    if (actor.kind === 'user') return whom === 'STAFF' ? actor.roles.length > 0 : actor.isTestAccount;
    if (actor.kind !== 'guest' || actor.deviceId === null) return false;
    const user: Prisma.UserWhereInput =
      whom === 'STAFF' ? { roleAssignments: { some: { role: { isStaff: true } } } } : { isTestAccount: true };
    return (await this.prisma.deviceAccountLink.count({ where: { deviceId: actor.deviceId, user } })) > 0;
  }

  private ownHost(): string {
    return new URL(this.config.get('PUBLIC_WEB_URL')).hostname.replace(/^www\./, '');
  }
}
