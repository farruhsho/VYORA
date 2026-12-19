import { FixedClock } from '../../../test/harness/fixed-clock';
import { DAY, HOUR, addMs } from '../../kernel/util/time';
import type { PrismaService, Tx } from '../../prisma/prisma.service';
import type { DevicesService } from '../auth/devices.service';
import { RiskService } from './risk.service';

const clock = new FixedClock();

/** The device of the attempt as `auth` stores it, and what is written for it. */
function setup(over: { riskScore?: number; rewardsBlockedUntil?: Date | null } = {}) {
  const stored = { id: 'device-1', riskScore: 0, rewardsBlockedUntil: null as Date | null, ...over };
  const blocks: { deviceId: string; score: number; until: Date | null }[] = [];
  const flags: unknown[] = [];
  const devices = {
    // Only by the id of the attempt: there is no read of the device of the request any more.
    byId: (deviceId: string) => Promise.resolve(deviceId === stored.id ? { ...stored } : null),
    setRisk: (_tx: Tx, deviceId: string, score: number, until: Date | null) => {
      blocks.push({ deviceId, score, until });
      stored.riskScore = score;
      stored.rewardsBlockedUntil = until;
      return Promise.resolve();
    },
  } as unknown as DevicesService;
  const tx = {
    riskFlag: {
      findFirst: () => Promise.resolve(null),
      create: ({ data }: { data: unknown }) => Promise.resolve(flags.push(data)),
    },
  } as unknown as Tx;
  const prisma = {
    inTransaction: <T>(fn: (db: Tx) => Promise<T>) => fn(tx),
  } as unknown as PrismaService;
  return { risk: new RiskService(prisma, devices, clock), blocks, flags };
}

const signal = (
  over: { capHitStreakDays?: number; accountsOnDevice?: number; isDatacenterIp?: boolean | null } = {},
) => ({
  action: 'REWARDED_UNLOCK' as const,
  capHitStreakDays: 0,
  accountsOnDevice: 1,
  isDatacenterIp: null,
  ...over,
});

describe('the reward risk of one attempt (BR-541)', () => {
  it('adds the points of the signals and names each of them', async () => {
    const { risk } = setup();
    expect(await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal() })).toEqual({
      score: 0,
      blocked: false,
      points: { deviceScore: 0, manyAccounts: 0, datacenterIp: 0, capStreak: 0 },
    });
    expect(
      await risk.score({
        userId: 'u',
        deviceId: 'device-1',
        signal: signal({ isDatacenterIp: true, capHitStreakDays: 7 }),
      }),
    ).toEqual({
      score: 30,
      blocked: false,
      points: { deviceScore: 0, manyAccounts: 0, datacenterIp: 20, capStreak: 10 },
    });
    expect(
      await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal({ accountsOnDevice: 3 }) }),
    ).toMatchObject({
      score: 0,
      blocked: false,
    });
    expect(
      await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal({ accountsOnDevice: 4 }) }),
    ).toMatchObject({
      score: 30,
      blocked: false,
      points: { manyAccounts: 30 },
    });
  });

  it('adds the points to the score that auth stored for the device of the attempt, and only for that device', async () => {
    // A rooted phone (60) whose person hit the daily cap 7 days in a row: 70, above the default highest score of 69.
    const { risk } = setup({ riskScore: 60 });
    expect(
      await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal({ capHitStreakDays: 7 }) }),
    ).toEqual({
      score: 70,
      blocked: false,
      points: { deviceScore: 60, manyAccounts: 0, datacenterIp: 0, capStreak: 10 },
    });
    expect(
      await risk.score({ userId: 'u', deviceId: 'device-2', signal: signal({ capHitStreakDays: 7 }) }),
    ).toMatchObject({
      score: 10,
      blocked: false,
    });
    expect(
      await risk.score({ userId: 'u', deviceId: null, signal: signal({ capHitStreakDays: 7 }) }),
    ).toMatchObject({
      score: 10,
      blocked: false,
      points: { deviceScore: 0 },
    });
  });

  it('caps the score at 100', async () => {
    const { risk } = setup({ riskScore: 80 });
    const all = signal({ accountsOnDevice: 5, isDatacenterIp: true, capHitStreakDays: 9 });
    expect((await risk.score({ userId: 'u', deviceId: 'device-1', signal: all })).score).toBe(100);
  });

  it('blocks the device for 30 days at 90, stores the block once and keeps the score of auth', async () => {
    const { risk, blocks, flags } = setup({ riskScore: 50 });
    const now = clock.now();
    const many = signal({ accountsOnDevice: 4, isDatacenterIp: true });
    expect(await risk.score({ userId: 'u', deviceId: 'device-1', signal: many })).toMatchObject({
      score: 100,
      blocked: true,
    });
    expect(blocks).toEqual([{ deviceId: 'device-1', score: 50, until: addMs(now, 30 * DAY) }]);
    expect(flags).toMatchObject([
      {
        userId: 'u',
        deviceId: 'device-1',
        kind: 'AD_FRAUD',
        score: 100,
        signals: {
          rule: 'risk.reward_block',
          deviceScore: 50,
          manyAccounts: 30,
          datacenterIp: 20,
          capStreak: 0,
        },
      },
    ]);
    // The next attempt finds the block and stores nothing again, also without the signals.
    expect(await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal() })).toMatchObject({
      score: 50,
      blocked: true,
    });
    expect(blocks).toHaveLength(1);
  });

  it('blocks while the device is blocked for rewards', async () => {
    const until = addMs(clock.now(), HOUR);
    const { risk } = setup({ rewardsBlockedUntil: until });
    expect((await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal() })).blocked).toBe(true);
    clock.set(until);
    expect((await risk.score({ userId: 'u', deviceId: 'device-1', signal: signal() })).blocked).toBe(false);
  });
});
