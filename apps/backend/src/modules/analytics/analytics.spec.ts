import { clientEvent, routes, type ClientEventBatch } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type TestClient } from '../../../test/harness';
import { DAY, HOUR, addMs } from '../../kernel/util/time';
import { AnalyticsService } from './analytics.service';

const { analytics, auth, users } = routes;
const SERIES = randomUUID();
let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

type RawEvent = ClientEventBatch['events'][number];
const validEvent = (over: Partial<RawEvent> = {}): RawEvent => ({
  ...clientEvent(randomUUID(), 'series_view', { seriesId: SERIES, source: 'feed' }, app.clock.now()),
  ...over,
});
const batch = (events: ClientEventBatch['events'], appSessionId = randomUUID()) => ({
  body: { appSessionId, locale: 'en-US' as const, events },
});

async function guest(countryCode = 'KG'): Promise<{ client: TestClient; id: string }> {
  const client = app.client({ countryCode });
  const session = await client.call(auth.createGuestSession, { body: {} });
  client.guestToken = session.token;
  return { client, id: session.id };
}

describe('event intake', () => {
  it('stores a batch once and names what it refuses', async () => {
    const { client, id } = await guest();
    const good = validEvent();
    const events = [
      good,
      validEvent({ name: 'no_such_event' }),
      validEvent({ name: 'session_start', properties: { isFirst: true } }),
      validEvent({ properties: { nonsense: 1 } }),
    ];
    const input = batch(events);
    const result = await client.call(analytics.ingestEvents, input);
    expect(result).toEqual({
      accepted: 1,
      rejected: [
        { id: events[1]!.id, reason: 'UNKNOWN_EVENT' },
        { id: events[2]!.id, reason: 'SERVER_ONLY' },
        { id: events[3]!.id, reason: 'INVALID_PROPERTIES' },
      ],
    });
    await Promise.all([
      client.call(analytics.ingestEvents, input),
      client.call(analytics.ingestEvents, input),
    ]);
    const rows = await app.prisma.analyticsEvent.findMany({
      where: { guestSessionId: id },
      orderBy: { eventName: 'asc' },
    });
    const own = rows.filter(({ appSessionId }) => appSessionId !== null);
    expect(own.map(({ eventName }) => eventName).sort()).toEqual([good.name, 'session_start'].sort());
    expect(own.find(({ eventName }) => eventName === good.name)).toMatchObject({
      id: good.id,
      seriesId: SERIES,
      actorType: 'GUEST',
      countryCode: 'KG',
      platform: 'ANDROID',
      serverAuthored: false,
      isTest: false,
    });
    expect(own.find(({ eventName }) => eventName === 'session_start')?.properties).toEqual({ isFirst: true });
  });

  it('does not trust the clock of the device', async () => {
    const { client, id } = await guest();
    const now = app.clock.now();
    const events = [addMs(now, DAY), addMs(now, -HOUR), addMs(now, -400 * DAY)].map((at) =>
      validEvent({ tsClient: at.toISOString() }),
    );
    await client.call(analytics.ingestEvents, batch(events));
    const rows = await app.prisma.analyticsEvent.findMany({
      where: { guestSessionId: id, serverAuthored: false },
      orderBy: { occurredAt: 'asc' },
    });
    expect(rows.map(({ occurredAt }) => occurredAt.getTime())).toEqual(
      [addMs(now, -7 * DAY), addMs(now, -HOUR), now].map((at) => at.getTime()),
    );
  });

  it('stores nothing without consent where the law asks for it', async () => {
    const { client, id } = await guest('DE');
    const before = await client.call(analytics.ingestEvents, batch([validEvent()]));
    expect(before).toEqual({ accepted: 0, rejected: [] });
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: true }] },
    });
    expect((await client.call(analytics.ingestEvents, batch([validEvent()]))).accepted).toBe(1);
    expect(
      await app.prisma.analyticsEvent.count({ where: { guestSessionId: id, serverAuthored: false } }),
    ).toBe(1);
  });

  it('marks test accounts, so reports can leave them out', async () => {
    const { client, user } = await app.make.signedIn({ data: { isTestAccount: true }, countryCode: 'KG' });
    client.countryCode = 'KG';
    await client.call(analytics.ingestEvents, batch([validEvent()]));
    const rows = await app.prisma.analyticsEvent.findMany({ where: { userId: user.id } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(({ isTest }) => isTest)).toBe(true);
  });

  it('needs at least a guest session', async () => {
    expect((await app.client().fail(analytics.ingestEvents, batch([validEvent()]))).status).toBe(401);
  });
});

describe('server events', () => {
  it('exist only when the transaction commits', async () => {
    const { user } = await app.make.signedIn();
    const subject = { userId: user.id, isTest: false };
    const service = app.get(AnalyticsService);
    const where = { userId: user.id, eventName: 'data_export_request' };
    const lost = app.prisma.inTransaction(async (tx) => {
      await service.track(tx, 'data_export_request', {}, subject);
      throw new Error('rolled back');
    });
    await expect(lost).rejects.toThrow('rolled back');
    expect(await app.prisma.analyticsEvent.count({ where })).toBe(0);
    await service.track(null, 'data_export_request', {}, subject);
    expect(await app.prisma.analyticsEvent.findFirst({ where })).toMatchObject({
      serverAuthored: true,
      actorType: 'USER',
    });
  });
});
