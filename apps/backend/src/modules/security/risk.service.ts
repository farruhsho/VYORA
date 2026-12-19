import { Injectable } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { DAY, addMs } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { DevicesService } from '../auth/devices.service';
import type { RiskFlagInput, RiskPoints, RiskScore, RiskSignal } from './security.types';

/**
 * BR-541: points per signal. Attestation, emulator and root (+50) are facts of `auth`, which keeps them in the stored
 * score of the device; the points here are added to it.
 */
const POINTS = { manyAccounts: 30, datacenterIp: 20, capStreak: 10 } as const;
const MAX_ACCOUNTS = 3;
const CAP_STREAK_DAYS = 7;
const BLOCK_SCORE = 90;
const BLOCK_DAYS = 30;
const MAX_SCORE = 100;

/** Reward risk (BR-541) and the review queue of `risk_flags`. */
@Injectable()
export class RiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
    private readonly clock: Clock,
  ) {}

  /**
   * The score of one reward attempt: the stored score of the device of the attempt plus the points of the signals,
   * capped at 100. A device that is still blocked blocks the reward whatever the score. A score of 90 or more blocks the
   * device for 30 days; the block and its signals are stored at once, so they outlive the refusal (BR-541, BR-546).
   * The device is the one the attempt is bound to, never the install id of the request, which the client chooses.
   */
  async score(input: { userId: string; deviceId: string | null; signal: RiskSignal }): Promise<RiskScore> {
    const { signal } = input;
    const known = input.deviceId === null ? null : await this.deviceRisk(input.deviceId);
    const deviceScore = known?.riskScore ?? 0;
    const points: RiskPoints = {
      deviceScore,
      manyAccounts: signal.accountsOnDevice > MAX_ACCOUNTS ? POINTS.manyAccounts : 0,
      datacenterIp: signal.isDatacenterIp ? POINTS.datacenterIp : 0,
      capStreak: signal.capHitStreakDays >= CAP_STREAK_DAYS ? POINTS.capStreak : 0,
    };
    const score = Math.min(MAX_SCORE, deviceScore + points.manyAccounts + points.datacenterIp + points.capStreak);
    const now = this.clock.now();
    const blockedUntil = known?.rewardsBlockedUntil ?? null;
    const isBlocked = blockedUntil !== null && blockedUntil > now;
    if (known && score >= BLOCK_SCORE && !isBlocked) {
      await this.prisma.inTransaction(async (tx) => {
        // The stored score stays that of `auth`: storing this sum would add the same points again next time.
        await this.devices.setRisk(tx, known.id, deviceScore, addMs(now, BLOCK_DAYS * DAY));
        await this.raise(tx, {
          userId: input.userId,
          deviceId: known.id,
          kind: 'AD_FRAUD',
          score,
          signals: { rule: 'risk.reward_block', ...points, blockDays: BLOCK_DAYS },
        });
      });
    }
    return { score, blocked: score >= BLOCK_SCORE || isBlocked, points };
  }

  /**
   * One open flag per person or device, kind and rule: a repeated signal updates it instead of filling the queue, and a
   * decision under another rule keeps its own signals (BR-546).
   */
  async raise(tx: Tx, flag: RiskFlagInput): Promise<void> {
    const where = {
      kind: flag.kind,
      status: 'OPEN' as const,
      userId: flag.userId ?? null,
      deviceId: flag.deviceId ?? null,
    };
    const open = await tx.riskFlag.findFirst({
      where: { ...where, signals: { path: ['rule'], equals: flag.signals.rule } },
      orderBy: { createdAt: 'desc' },
    });
    if (open) {
      await tx.riskFlag.update({
        where: { id: open.id },
        data: {
          signals: flag.signals,
          score: flag.score === undefined ? open.score : Math.max(open.score ?? 0, flag.score),
        },
      });
      return;
    }
    await tx.riskFlag.create({
      data: { ...where, score: flag.score ?? null, signals: flag.signals },
    });
  }

  /**
   * The stored risk of a device by its id. `auth` offers this read only for the device of the request (change request
   * of W2-2: `DevicesService.byId`); until then it is read here, and never written.
   */
  private deviceRisk(deviceId: string) {
    return this.prisma.device.findUnique({
      where: { id: deviceId },
      select: { id: true, riskScore: true, rewardsBlockedUntil: true },
    });
  }
}
