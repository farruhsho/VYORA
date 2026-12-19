import { Injectable } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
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

  /** The stored risk of a device by its id, for a decision about the device an attempt is bound to (BR-541). */
  async byId(deviceId: string, db: Tx | PrismaClient = this.prisma): Promise<DeviceView | null> {
    return db.device.findUnique({ where: { id: deviceId }, select: VIEW });
  }

  /**
   * Distinct accounts used on the device since `since`, by their links (a signal of BR-541). `including` is the account
   * making the attempt: it is on the device now, so it counts once whether its link was refreshed in the window or not (a
   * long-lived session does not refresh `lastSeenAt`).
   */
  async accountsOnDevice(
    db: Tx | PrismaClient,
    deviceId: string,
    since: Date,
    including: string | null = null,
  ): Promise<number> {
    const rows = await db.deviceAccountLink.findMany({
      where: { deviceId, lastSeenAt: { gte: since } },
      distinct: ['userId'],
      select: { userId: true },
    });
    const users = new Set(rows.map((row) => row.userId));
    if (including !== null) users.add(including);
    return users.size;
  }

  async setRisk(tx: Tx, deviceId: string, score: number, rewardsBlockedUntil: Date | null): Promise<void> {
    await tx.device.update({ where: { id: deviceId }, data: { riskScore: score, rewardsBlockedUntil } });
  }

  /** BR-1401. Only the block is stored, not the reason or the date of birth. */
  async blockAgeGate(deviceId: string, until: Date): Promise<void> {
    await this.prisma.device.update({ where: { id: deviceId }, data: { ageGateBlockedUntil: until } });
  }
}
