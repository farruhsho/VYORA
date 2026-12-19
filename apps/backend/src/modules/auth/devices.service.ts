import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import type { DeviceInfo, DeviceView } from './auth.types';

const VIEW = { id: true, riskScore: true, rewardsBlockedUntil: true, ageGateBlockedUntil: true } as const;

/** Installations of the apps and browsers. Known only by the hash of the id that the client made. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
  ) {}

  async touch(installIdHash: string, info: DeviceInfo): Promise<DeviceView> {
    const now = this.clock.now();
    return this.prisma.device.upsert({
      where: { installIdHash },
      create: { installIdHash, ...info, firstSeenAt: now, lastSeenAt: now },
      update: { ...info, lastSeenAt: now },
      select: VIEW,
    });
  }

  /** A stored device by its id, without touching it; null when it does not exist. */
  byId(deviceId: string): Promise<DeviceView | null> {
    return this.prisma.device.findUnique({ where: { id: deviceId }, select: VIEW });
  }

  /** The device of the current request, or null when the client sent no install id. */
  async current(): Promise<DeviceView | null> {
    const { installIdHash, platform, appVersion } = this.context.get();
    return installIdHash === null ? null : this.touch(installIdHash, { platform, appVersion });
  }

  /** Returns true when the account was never used on this device. */
  async link(tx: Tx, deviceId: string, userId: string): Promise<boolean> {
    const now = this.clock.now();
    const { count } = await tx.deviceAccountLink.updateMany({
      where: { deviceId, userId },
      data: { lastSeenAt: now },
    });
    if (count > 0) return false;
    await tx.deviceAccountLink.createMany({
      data: [{ deviceId, userId, firstLinkedAt: now, lastSeenAt: now }],
      skipDuplicates: true,
    });
    return true;
  }

  async isLinked(deviceId: string, userId: string): Promise<boolean> {
    return (await this.prisma.deviceAccountLink.count({ where: { deviceId, userId } })) > 0;
  }

  /**
   * Accounts used on the device since `since`: distinct links whose `last_seen_at` is not older (a signal of BR-541).
   * `exceptUserId` leaves one account out, for a caller that counts it itself.
   */
  accountsOnDevice(db: Tx, deviceId: string, since: Date, exceptUserId?: string): Promise<number> {
    // One link per device and account (a unique key), so the rows are the distinct accounts.
    return db.deviceAccountLink.count({
      where: { deviceId, lastSeenAt: { gte: since }, ...(exceptUserId ? { userId: { not: exceptUserId } } : {}) },
    });
  }

  async setRisk(tx: Tx, deviceId: string, score: number, rewardsBlockedUntil: Date | null): Promise<void> {
    await tx.device.update({ where: { id: deviceId }, data: { riskScore: score, rewardsBlockedUntil } });
  }

  /** BR-1401. Only the block is stored, not the reason or the date of birth. */
  async blockAgeGate(deviceId: string, until: Date): Promise<void> {
    await this.prisma.device.update({ where: { id: deviceId }, data: { ageGateBlockedUntil: until } });
  }
}
