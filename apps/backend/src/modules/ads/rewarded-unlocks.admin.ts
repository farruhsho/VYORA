import type {
  FinanceRevokeUnlockRequest,
  FinanceRewardedUnlock,
  Page,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { ContextService } from '../../kernel/context/request-context';
import { USER_DIRECTORY, PortsService, type UserDirectoryPort } from '../../kernel/ports/ports';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { ApprovalExecutors } from '../approvals/approvals.types';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { CatalogService } from '../catalog/catalog.service';
import { RewardedUnlocksService } from './rewarded-unlocks.service';

type ListQuery = RouteQuery<typeof routes.finance.listRewardedUnlocks>;
const LOCALE = 'en-US';

/** Rows of the payload of UNLOCK_REVOKE that this module executes. */
interface ReversePayload {
  kind: 'REWARDED_UNLOCK';
  rewardedUnlockId: string;
  reasonCode: FinanceRevokeUnlockRequest['reasonCode'];
  reasonText: string;
  caseRef: string;
}

/** Finance and security: every attempt with its proof, and the reversal of an unlock obtained by fraud (BR-856). */
@Injectable()
export class RewardedUnlocksAdmin implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly ports: PortsService,
    private readonly approvals: ApprovalsService,
    private readonly executors: ApprovalExecutors,
    private readonly catalogRead: CatalogReadService,
    private readonly catalog: CatalogService,
    private readonly unlocks: RewardedUnlocksService,
  ) {}

  onModuleInit(): void {
    this.executors.register('UNLOCK_REVOKE', {
      execute: async (tx, command) => {
        const payload = command.payload as unknown as ReversePayload;
        if (payload.kind !== 'REWARDED_UNLOCK') throw new Error(`UNLOCK_REVOKE of ${String(payload.kind)} is not built`);
        await this.unlocks.reverse(tx, payload.rewardedUnlockId, {
          approvalId: command.id,
          reason: { reasonCode: payload.reasonCode, reasonText: payload.reasonText },
          actor: this.context.user(),
          isOwnerDecision: command.isOwnerDecision,
        });
        return { resultRef: payload.rewardedUnlockId };
      },
      summarize: (payload) => `End the rewarded unlock ${String(payload.rewardedUnlockId)} (case ${String(payload.caseRef)})`,
    });
  }

  async list(query: ListQuery): Promise<Page<FinanceRewardedUnlock>> {
    const descending = query.sort.startsWith('-');
    const column = query.sort.replace('-', '') as 'createdAt' | 'riskScore';
    const cursor = decodeCursor(query.cursor);
    const op = descending ? 'lt' : 'gt';
    const after: Prisma.RewardedUnlockWhereInput = !cursor
      ? {}
      : column === 'createdAt'
        ? {
            OR: [
              { createdAt: { [op]: new Date(String(cursor[0])) } },
              { createdAt: new Date(String(cursor[0])), id: { [op]: cursor[1] } },
            ],
          }
        : {
            OR: [
              { riskScore: { [op]: Number(cursor[0]) } },
              { riskScore: Number(cursor[0]), id: { [op]: cursor[1] } },
            ],
          };
    const rows = await this.prisma.rewardedUnlock.findMany({
      where: {
        AND: [
          after,
          {
            ...(query.userId ? { userId: query.userId } : {}),
            ...(query.seriesId ? { seriesId: query.seriesId } : {}),
            ...(query.status ? { status: { in: query.status } } : {}),
            ...(query.failureCode ? { failureCode: { in: query.failureCode } } : {}),
            ...(query.platform ? { platform: query.platform } : {}),
            ...(query.network ? { network: query.network } : {}),
            ...(query.countryCode ? { countryCode: query.countryCode } : {}),
            ...(query.minRiskScore !== undefined ? { riskScore: { gte: query.minRiskScore } } : {}),
            ...(query.includeTest ? {} : { isTest: false }),
            ...(query.from || query.to
              ? {
                  createdAt: {
                    ...(query.from ? { gte: new Date(`${query.from}T00:00:00Z`) } : {}),
                    ...(query.to ? { lt: new Date(Date.parse(`${query.to}T00:00:00Z`) + 86_400_000) } : {}),
                  },
                }
              : {}),
          },
        ],
      },
      include: { policy: { select: { version: true } }, counter: { select: { rewardDay: true } } },
      orderBy: [{ [column]: descending ? 'desc' : 'asc' }, { id: descending ? 'desc' : 'asc' }],
      take: query.limit + 1,
    });
    const views = await this.views(rows.slice(0, query.limit));
    const byId = new Map(views.map((view) => [view.id, view]));
    return toPage(
      rows,
      query.limit,
      (row) => [column === 'createdAt' ? iso(row.createdAt) : row.riskScore, row.id],
      (row) => byId.get(row.id)!,
    );
  }

  /** Always through an approval; the owner decides at once and the record is flagged (BR-859). */
  async reverse(rewardedUnlockId: string, request: FinanceRevokeUnlockRequest): Promise<FinanceRewardedUnlock> {
    await this.prisma.inTransaction(async (tx) => {
      const row = await tx.rewardedUnlock.findUnique({ where: { id: rewardedUnlockId } });
      if (!row) throw notFound('rewarded unlock');
      if (row.status !== 'UNLOCKED') throw new AppError('INVALID_STATE', { currentState: row.status });
      const payload: ReversePayload = { kind: 'REWARDED_UNLOCK', rewardedUnlockId, ...request };
      await this.approvals.requestOrDecide(tx, {
        action: 'UNLOCK_REVOKE',
        payload: { ...payload },
        targetUserId: row.userId,
        reason: { reasonCode: request.reasonCode, reasonText: request.reasonText },
      });
    });
    const row = await this.prisma.rewardedUnlock.findUniqueOrThrow({
      where: { id: rewardedUnlockId },
      include: { policy: { select: { version: true } }, counter: { select: { rewardDay: true } } },
    });
    const [view] = await this.views([row]);
    return view!;
  }

  private async views(
    rows: readonly Prisma.RewardedUnlockGetPayload<{
      include: { policy: { select: { version: true } }; counter: { select: { rewardDay: true } } };
    }>[],
  ): Promise<FinanceRewardedUnlock[]> {
    if (rows.length === 0) return [];
    const people = await this.ports
      .require<UserDirectoryPort>(USER_DIRECTORY)
      .refs([...new Set(rows.map((row) => row.userId))]);
    const seriesIds = [...new Set(rows.flatMap((row) => (row.seriesId ? [row.seriesId] : [])))];
    const series = await this.catalogRead.seriesByIds(seriesIds, LOCALE);
    const episodeIds = [...new Set(rows.flatMap((row) => (row.requestedEpisodeId ? [row.requestedEpisodeId] : [])))];
    const episodes = episodeIds.length ? await this.catalog.details(this.prisma, { episodeIds }) : new Map();
    return rows.map((row) => {
      const person = people.get(row.userId);
      const title = row.seriesId ? (series.get(row.seriesId)?.title ?? '') : '';
      const episode = row.requestedEpisodeId ? episodes.get(row.requestedEpisodeId) : undefined;
      return {
        id: row.id,
        user: person ?? { id: row.userId, displayName: '', isTestAccount: row.isTest },
        scope: row.scope,
        target: { id: row.episodeId ?? row.seasonId ?? row.seriesId ?? row.bundleId ?? row.id, title },
        requestedEpisode:
          row.requestedEpisodeId && row.seriesId && episode
            ? {
                id: row.requestedEpisodeId,
                seriesId: row.seriesId,
                seriesTitle: title,
                seasonNumber: episode.seasonNumber,
                episodeNumber: episode.episodeNumber,
                title: episode.title ?? '',
              }
            : null,
        status: row.status,
        failureCode: row.failureCode,
        platform: row.platform,
        network: row.network,
        countryCode: row.countryCode,
        adSessionId: row.adSessionId,
        providerEventId: row.providerEventId,
        verificationState: row.verificationState,
        policyVersion: row.policy.version,
        rewardDay: row.counter ? iso(row.counter.rewardDay).slice(0, 10) : null,
        counterBefore: row.counterBefore,
        counterAfter: row.counterAfter,
        dailyLimit: row.dailyLimit,
        riskScore: row.riskScore,
        createdAt: iso(row.createdAt),
        verifiedAt: isoOrNull(row.verifiedAt),
        unlockedAt: isoOrNull(row.unlockedAt),
        accessExpiresAt: isoOrNull(row.accessExpiresAt),
        reversedAt: isoOrNull(row.reversedAt),
        reverseReason: row.reverseReason,
        isTest: row.isTest,
      };
    });
  }
}
