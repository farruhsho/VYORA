import { routes } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { TestApp, type TestClient } from '../../../test/harness';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { DAY, HOUR, MINUTE } from '../../kernel/util/time';
import { channelOf, linkedCopyId } from './attribution.service';

const { analytics, auth, marketing, users } = routes;
const PAGE = '/ru/series/rank-ash-4bf3rz/ep/1';
const CLIP = { landingPath: PAGE, utmSource: 'TikTok', utmMedium: 'clip', utmCampaign: 'Clip-1' };
const PHONE = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

async function guest(countryCode = 'KG'): Promise<{ client: TestClient; id: string }> {
  const client = app.client({ countryCode });
  const session = await client.call(auth.createGuestSession, { body: {} });
  client.guestToken = session.token;
  return { client, id: session.id };
}
const land = (client: TestClient, body: object = CLIP, userAgent = PHONE) =>
  client.call(marketing.recordLanding, { body: body as typeof CLIP, headers: { 'User-Agent': userAgent } });
const touchesOf = (guestSessionId: string) =>
  app.prisma.attributionTouch.findMany({ where: { guestSessionId }, orderBy: { occurredAt: 'asc' } });

let count = 0;
async function register(client: TestClient): Promise<string> {
  const { requiredDocuments } = await client.call(auth.config);
  const email = `clip-${++count}@example.test`;
  await client.call(auth.register, {
    body: {
      email,
      password: 'a long enough passphrase 7',
      birthMonth: '1990-05',
      acceptedDocuments: requiredDocuments,
      marketingEmailOptIn: false,
    },
  });
  return (await app.prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

describe('the first page of a visit', () => {
  it('is tied to the guest session with the labels of its link', async () => {
    const { client, id } = await guest();
    await land(client);
    expect(await touchesOf(id)).toEqual([
      expect.objectContaining({
        channel: 'ORGANIC_SOCIAL',
        utmSource: 'tiktok',
        utmMedium: 'clip',
        utmCampaign: 'clip-1',
        landingPath: PAGE,
        userId: null,
        countryCode: 'KG',
        isBot: false,
        isTest: false,
      }),
    ]);
  });

  it('stays the source of the whole visit', async () => {
    const { client, id } = await guest();
    await land(client);
    app.clock.advance(20 * MINUTE);
    await land(client, { landingPath: '/ru', utmSource: 'instagram' });
    expect(await touchesOf(id)).toHaveLength(1);
    app.clock.advance(HOUR);
    await land(client, { landingPath: '/ru', utmSource: 'instagram' });
    expect((await touchesOf(id)).map(({ utmSource }) => utmSource)).toEqual(['tiktok', 'instagram']);
  });

  it('counts once when two tabs open together', async () => {
    const { client, id } = await guest();
    await Promise.all([land(client), land(client), land(client)]);
    expect(await touchesOf(id)).toHaveLength(1);
  });

  it('is counted without any id where nobody consented, and tied after a yes', async () => {
    const { client, id } = await guest('DE');
    const alone = { utmCampaign: 'consent-test' };
    await land(client, { ...CLIP, ...alone });
    const [touch, ...more] = await app.prisma.attributionTouch.findMany({ where: alone });
    expect(more).toEqual([]);
    expect(touch).toMatchObject({
      visitorKey: null,
      guestSessionId: null,
      userId: null,
      utmSource: 'tiktok',
    });
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: true }] },
    });
    await land(client);
    expect(await touchesOf(id)).toHaveLength(1);
  });

  it('is one visit also when the yes came after it was counted', async () => {
    const { client, id } = await guest('DE');
    const body = { ...CLIP, visitId: randomUUID() };
    await land(client, body);
    await land(client, body);
    const first = await app.prisma.attributionTouch.findUniqueOrThrow({
      where: { id: app.get(CryptoService).derivedId(`landing:${body.visitId}`) },
    });
    expect(first).toMatchObject({ visitorKey: null, guestSessionId: null, utmSource: 'tiktok' });
    app.clock.advance(40 * MINUTE);
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: true }] },
    });
    await Promise.all([land(client, body), land(client, body)]);
    // Sent once more much later, from the page that is still open.
    app.clock.advance(HOUR);
    await land(client, body);
    // The first row cannot change (append-only). Its copy names the guest and has the time of the visit.
    expect(await touchesOf(id)).toEqual([
      expect.objectContaining({
        id: linkedCopyId(first.id),
        occurredAt: first.occurredAt,
        landingPath: PAGE,
      }),
    ]);
    const [sql] = await app.prisma.$queryRaw<{ id: string }[]>`
      SELECT md5('linked:' || ${first.id}::uuid::text)::uuid::text AS id`;
    expect(sql!.id).toBe(linkedCopyId(first.id));
  });

  it('is not tied after a no', async () => {
    const { client, id } = await guest('KG');
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: false }] },
    });
    await land(client);
    expect(await touchesOf(id)).toEqual([]);
  });

  it('works before there is a session, and then knows nobody', async () => {
    await land(app.client({ countryCode: 'KG' }), { landingPath: '/ru', utmCampaign: 'no-session' });
    expect(
      await app.prisma.attributionTouch.findFirstOrThrow({ where: { utmCampaign: 'no-session' } }),
    ).toMatchObject({ visitorKey: null, guestSessionId: null, channel: 'DIRECT' });
  });

  it('keeps no query, because it can carry a token', async () => {
    const { client, id } = await guest();
    await land(client, { landingPath: '/ru/reset-password?token=secret#x' });
    expect((await touchesOf(id))[0]!.landingPath).toBe('/ru/reset-password');
  });

  it('marks robots and test accounts', async () => {
    const robot = await guest();
    await land(robot.client, CLIP, 'TelegramBot (like TwitterBot)');
    expect((await touchesOf(robot.id))[0]!.isBot).toBe(true);
    // Also where people are asked first: a robot is nobody, and its session must be known as one.
    const german = await guest('DE');
    await land(german.client, CLIP, 'Mozilla/5.0 (compatible; Googlebot/2.1) Chrome/120');
    expect(await touchesOf(german.id)).toEqual([expect.objectContaining({ isBot: true })]);
    const { client, user } = await app.make.signedIn({ data: { isTestAccount: true }, countryCode: 'KG' });
    client.countryCode = 'KG';
    await land(client);
    expect(await app.prisma.attributionTouch.findFirstOrThrow({ where: { userId: user.id } })).toMatchObject({
      isTest: true,
      guestSessionId: null,
    });
  });

  it('takes a phone of the make CUBOT for a phone', async () => {
    const { client, id } = await guest();
    await land(client, CLIP, 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120 Mobile Safari/537.36');
    expect((await touchesOf(id))[0]!.isBot).toBe(false);
  });

  it('leaves out the team and marks testers also where nothing may be tied', async () => {
    const campaign = { landingPath: '/ru', utmCampaign: 'not-an-audience' };
    const stored = () =>
      app.prisma.attributionTouch.findMany({
        where: { utmCampaign: campaign.utmCampaign },
        select: { visitorKey: true, isTest: true },
      });
    const colleague = await app.make.staff('content_manager');
    colleague.client.countryCode = 'DE';
    await land(colleague.client, campaign);
    expect(await stored()).toEqual([]);

    // The same browsers after signing out.
    const signedOut = async (userId: string) => {
      const { client, id } = await guest('DE');
      const { deviceId } = await app.prisma.guestSession.findUniqueOrThrow({ where: { id } });
      await app.prisma.deviceAccountLink.create({ data: { deviceId: deviceId!, userId } });
      await land(client, campaign);
    };
    await signedOut(colleague.user.id);
    expect(await stored()).toEqual([]);
    await signedOut((await app.make.user({ data: { isTestAccount: true } })).id);
    await signedOut((await app.make.user()).id);
    expect(await stored()).toEqual([
      { visitorKey: null, isTest: true },
      { visitorKey: null, isTest: false },
    ]);
  });

  it('refuses a foreign address as a page', async () => {
    const { client } = await guest();
    const refused = await client.fail(marketing.recordLanding, { body: { landingPath: '//evil.example' } });
    expect(refused).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
  });
});

describe('a new account', () => {
  it('keeps the first source of its guest session, and the last one', async () => {
    const { client, id } = await guest();
    await land(client);
    app.clock.advance(2 * DAY);
    await land(client, { landingPath: '/ru', referrerHost: 'www.google.com' });
    app.clock.advance(DAY);
    await land(client, { landingPath: '/ru' });
    const userId = await register(client);
    const credits = await app.prisma.attributionConversion.findMany({
      where: { userId },
      orderBy: { model: 'asc' },
    });
    expect(credits).toEqual([
      expect.objectContaining({
        type: 'REGISTRATION',
        model: 'FIRST_TOUCH',
        channel: 'ORGANIC_SOCIAL',
        guestSessionId: id,
        landingPath: PAGE,
      }),
      // The address typed by hand on the last day is no source, so the search before it counts.
      expect.objectContaining({ model: 'LAST_TOUCH', channel: 'ORGANIC_SEARCH', guestSessionId: id }),
    ]);
    const signUp = await app.prisma.analyticsEvent.findFirstOrThrow({
      where: { userId, eventName: 'signup_completed' },
    });
    expect(signUp).toMatchObject({ actorType: 'USER', guestSessionId: id });
  });

  it('is one person with its guest visits in the funnel', async () => {
    const { client } = await guest();
    await land(client, { ...CLIP, utmSource: 'one-person' });
    app.clock.advance(HOUR);
    await register(client);
    const owner = await app.make.staff('owner');
    const { total } = await owner.client.call(analytics.getViewerFunnel, { query: { source: 'one-person' } });
    expect(total).toMatchObject({ visitors: 1, signedUp: 1 });
  });

  it('is not tied to a guest who said no', async () => {
    const { client } = await guest('DE');
    await land(client);
    const userId = await register(client);
    expect(await app.prisma.attributionConversion.count({ where: { userId } })).toBe(0);
    expect(
      await app.prisma.analyticsEvent.findFirstOrThrow({ where: { userId, eventName: 'signup_completed' } }),
    ).toMatchObject({ guestSessionId: null });
  });
});

describe('the channel', () => {
  const visit = (utmSource: string | null, utmMedium: string | null, referrerHost: string | null) =>
    channelOf({ utmSource, utmMedium, referrerHost });
  it.each([
    [visit('tiktok', 'clip', null), 'ORGANIC_SOCIAL'],
    [visit('instagram', 'cpc', null), 'PAID_SOCIAL'],
    [visit('google', 'cpc', null), 'PAID_SEARCH'],
    [visit('news', 'email', null), 'EMAIL'],
    [visit('aida', 'blogger', null), 'INFLUENCER'],
    [visit('partner', null, null), 'OTHER'],
    [visit(null, null, 'google.co.uk'), 'ORGANIC_SEARCH'],
    [visit(null, null, 'yandex.ru'), 'ORGANIC_SEARCH'],
    [visit(null, null, 'l.instagram.com'), 'ORGANIC_SOCIAL'],
    [visit(null, null, 't.me'), 'ORGANIC_SOCIAL'],
    [visit(null, null, 'youtu.be'), 'ORGANIC_SOCIAL'],
    [visit(null, null, 'blog.example.org'), 'REFERRAL'],
    [visit(null, null, null), 'DIRECT'],
  ])('is %s', (actual, expected) => expect(actual).toBe(expected));
});
