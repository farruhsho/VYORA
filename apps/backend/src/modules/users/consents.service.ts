import type { ConsentPurpose, ConsentState, RecordConsentsRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import type { AnalyticsConsentPort } from '../../kernel/ports/ports';
import { isConsentRequired } from '../../kernel/util/regions';
import { iso } from '../../kernel/util/time';
import { effectiveAge } from './effective-age';

type Owner = { userId: string } | { guestSessionId: string };
type PersonalizedAds = ConsentState['personalizedAds'];
const TTL_SECONDS = 30;

export function consentOwner(actor: Actor): Owner {
  if (actor.kind === 'user') return { userId: actor.userId };
  if (actor.kind === 'guest') return { guestSessionId: actor.guestSessionId };
  throw new AppError('UNAUTHORIZED');
}

/** Choices about data. Every choice is a new row; the newest one per purpose counts (NFR-PRIV-02). */
@Injectable()
export class ConsentsService implements AnalyticsConsentPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly context: ContextService,
  ) {}

  async state(actor: Actor, countryCode: string | null): Promise<ConsentState> {
    const owner = consentOwner(actor);
    return {
      cmpRequired: isConsentRequired(countryCode),
      personalizedAds: await this.personalizedAds(actor, countryCode),
      consents: [...(await this.latest(owner))].map(([purpose, { granted, at }]) => ({
        purpose,
        granted,
        updatedAt: at,
      })),
    };
  }

  async record(actor: Actor, request: RecordConsentsRequest): Promise<void> {
    if (request.source === 'CMP' && !request.tcString) {
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'body.tcString',
          code: 'custom',
          message: 'The consent platform must send its consent string',
        },
      ]);
    }
    const owner = consentOwner(actor);
    await this.prisma.inTransaction((tx) => this.append(tx, owner, request));
  }

  async append(tx: Tx, owner: Owner, request: RecordConsentsRequest): Promise<void> {
    const { countryCode, platform, ipHash } = this.context.get();
    // Two entries about one purpose in a request: the last one is the answer.
    const choices = new Map(request.consents.map(({ purpose, granted }) => [purpose, granted]));
    await tx.consentRecord.createMany({
      data: [...choices].map(([purpose, granted]) => ({
        ...owner,
        purpose,
        granted,
        source: request.source,
        policyVersion: request.policyVersion ?? null,
        tcString: request.tcString ?? null,
        countryCode,
        platform,
        ipHash,
        createdAt: this.clock.now(),
      })),
    });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(tagOf(owner)));
  }

  /** BR-1404, with the reason for the settings screen. */
  async personalizedAds(actor: Actor, countryCode: string | null): Promise<PersonalizedAds> {
    if (actor.kind !== 'user') return 'AGE_UNKNOWN';
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    const { years, band } = effectiveAge(user, this.clock.now());
    if (years === null && band === 'UNKNOWN') return 'AGE_UNKNOWN';
    if (band !== 'ADULT') return 'MINOR';
    const choices = await this.latest({ userId: actor.userId });
    if (choices.get('DO_NOT_SELL_SHARE')?.granted) return 'OPTED_OUT';
    const ads = choices.get('PERSONALIZED_ADS');
    if (isConsentRequired(countryCode)) return ads?.granted ? 'ALLOWED' : 'NO_CONSENT';
    return ads?.granted === false ? 'OPTED_OUT' : 'ALLOWED';
  }

  /** ANALYTICS_CONSENT: optional usage events. Where a consent dialog applies, silence means no. */
  async allows(actor: Actor, countryCode: string | null): Promise<boolean> {
    if (actor.kind !== 'user' && actor.kind !== 'guest') return !isConsentRequired(countryCode);
    const choice = (await this.latest(consentOwner(actor))).get('ANALYTICS');
    return choice ? choice.granted : !isConsentRequired(countryCode);
  }

  /** A choice of the guest holds for the account, unless the person has already answered there. */
  async copyFromGuest(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
    const known = await this.latest({ userId });
    const missing = [...(await this.latest({ guestSessionId }))].filter(([purpose]) => !known.has(purpose));
    if (missing.length === 0) return;
    const rows = await tx.consentRecord.findMany({ where: { id: { in: missing.map(([, { id }]) => id) } } });
    await tx.consentRecord.createMany({
      data: rows.map(({ id: _id, guestSessionId: _guest, ...row }) => ({ ...row, userId })),
    });
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(tagOf({ userId })));
  }

  private async latest(owner: Owner) {
    const rows = await this.cache.wrap(
      `consents:${tagOf(owner)}`,
      TTL_SECONDS,
      () =>
        this.prisma.consentRecord.findMany({
          where: owner,
          orderBy: [{ purpose: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
          distinct: ['purpose'],
          select: { id: true, purpose: true, granted: true, createdAt: true },
        }),
      [tagOf(owner)],
    );
    return new Map<ConsentPurpose, { id: string; granted: boolean; at: string }>(
      rows.map(({ id, purpose, granted, createdAt }) => [
        purpose,
        { id, granted, at: iso(new Date(createdAt)) },
      ]),
    );
  }
}

const tagOf = (owner: Owner): string =>
  'userId' in owner ? `user:${owner.userId}` : `guest:${owner.guestSessionId}`;
