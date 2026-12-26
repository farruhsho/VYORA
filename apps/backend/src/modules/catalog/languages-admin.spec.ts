import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { MINUTE } from '../../kernel/util/time';
import { MediaModule } from '../media/media.module';
import { CatalogModule } from './catalog.module';
import { CatalogReadService } from './catalog-read.service';
import { publishTitle } from './published-title.fixture-spec';

const { localization } = routes;
const REASON = { reasonCode: 'OTHER' as const, reasonText: 'Nobody translates Korean yet' };

let app: TestApp;
let techAdmin: SignedIn;
beforeAll(async () => {
  app = await TestApp.start({ imports: [MediaModule, CatalogModule] });
  techAdmin = await app.make.staff('tech_admin');
});
afterAll(() => app.close());

const find = async (code: string) => {
  const { items } = await techAdmin.client.call(localization.listLanguages);
  return items.find((item) => item.code === code)!;
};
const auditOf = (code: string) =>
  app.prisma.auditLog.findMany({
    where: { action: 'localization.language.update', entityId: code },
    orderBy: { seq: 'asc' },
  });

describe('languages of the admin (A08)', () => {
  it('lists every seeded language with the titles that use it, counted in the database', async () => {
    const before = { ja: await find('ja'), ky: await find('ky') };
    // Two episodes: Japanese sound and subtitles, Kyrgyz subtitles.
    await publishTitle(app, { titles: [['ja', 'Тихий берег']], audio: ['ja'], subtitles: ['ja', 'ky'] });
    // A draft in Japanese counts as an original, never in the public counts.
    await app.prisma.series.create({
      data: {
        slug: 'draft-ja',
        contentType: 'SERIES',
        originalLanguageCode: 'ja',
        translations: { create: { languageCode: 'ja', title: 'Draft' } },
      },
    });
    const { items } = await techAdmin.client.call(localization.listLanguages);
    const seeded = await app.prisma.language.count();
    expect(items).toHaveLength(seeded);
    expect(items.map(({ code }) => code)).toEqual(expect.arrayContaining(['ru', 'en-US', 'ky', 'ja']));
    const ja = items.find(({ code }) => code === 'ja')!;
    expect(ja).toMatchObject({
      nativeName: '日本語',
      maxReadingCps: 10,
      enabled: true,
      // The server cannot measure the texts and fonts of the apps, so it says so.
      uiCompletenessPct: null,
      hasFont: null,
      originalSeriesCount: before.ja.originalSeriesCount + 2,
      audioSeriesCount: before.ja.audioSeriesCount + 1,
      subtitleSeriesCount: before.ja.subtitleSeriesCount + 1,
      publishedTrackCount: before.ja.publishedTrackCount + 4,
    });
    const ky = items.find(({ code }) => code === 'ky')!;
    expect(ky).toMatchObject({
      originalSeriesCount: before.ky.originalSeriesCount,
      audioSeriesCount: before.ky.audioSeriesCount,
      subtitleSeriesCount: before.ky.subtitleSeriesCount + 1,
      publishedTrackCount: before.ky.publishedTrackCount + 2,
    });
  });

  it('switches a language off with a reason and on again, each change in the audit log', async () => {
    const { client } = techAdmin;
    const params = { languageCode: 'ko' };
    const bare = await client.fail(localization.updateLanguage, { params, body: { enabled: false } });
    expect(bare).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(await auditOf('ko')).toHaveLength(0);

    const disabled = await client.call(localization.updateLanguage, {
      params,
      body: { enabled: false, isContentLanguage: false, ...REASON },
    });
    // The interface switch is not touched: it waits for U-12.
    expect(disabled).toMatchObject({
      code: 'ko',
      enabled: false,
      isContentLanguage: false,
      isUiLocale: true,
    });
    // The public catalogue forgot its copy.
    expect((await app.get(CatalogReadService).languages()).some(({ code }) => code === 'ko')).toBe(false);
    // Switching on needs no reason.
    const on = await client.call(localization.updateLanguage, { params, body: { enabled: true } });
    expect(on).toMatchObject({ enabled: true, isContentLanguage: false, isUiLocale: true });

    const audit = await auditOf('ko');
    expect(
      audit.map(({ before, after, reasonCode, reasonText, result, actorUserId }) => ({
        before,
        after,
        reasonCode,
        reasonText,
        result,
        actorUserId,
      })),
    ).toEqual([
      {
        before: { enabled: true, isContentLanguage: true },
        after: { enabled: false, isContentLanguage: false },
        ...REASON,
        result: 'SUCCESS',
        actorUserId: techAdmin.user.id,
      },
      {
        before: { enabled: false },
        after: { enabled: true },
        reasonCode: null,
        reasonText: null,
        result: 'SUCCESS',
        actorUserId: techAdmin.user.id,
      },
    ]);
  });

  it('refuses what the founder decides, what is in use and what changes nothing', async () => {
    const { client } = techAdmin;
    // The interface languages are the founder's decision (NEEDS_DECISION, U-12): neither on nor off.
    for (const isUiLocale of [true, false]) {
      const ui = await client.fail(localization.updateLanguage, {
        params: { languageCode: 'ky' },
        body: { isUiLocale, ...REASON } as never,
      });
      expect(ui).toMatchObject({ status: 400 });
    }
    expect(await find('ky')).toMatchObject({ isUiLocale: true });
    expect(await auditOf('ky')).toHaveLength(0);
    // Names and order are not switches.
    const rename = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'ko' },
      body: { nativeName: 'Korean' } as never,
    });
    expect(rename).toMatchObject({ status: 400 });
    const fallback = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'ru' },
      body: { isContentLanguage: false, ...REASON },
    });
    expect(fallback).toMatchObject({ status: 409, details: { currentState: 'FALLBACK_LANGUAGE' } });
    // Japanese has published tracks and titles from the first test.
    const used = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'ja' },
      body: { enabled: false, ...REASON },
    });
    expect(used).toMatchObject({ status: 409, details: { currentState: 'IN_USE' } });
    expect(await find('ja')).toMatchObject({ enabled: true });
    const same = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'ja' },
      body: { enabled: true },
    });
    expect(same).toMatchObject({ status: 409, details: { currentState: 'UNCHANGED' } });
    const unknown = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'xx' },
      body: { enabled: true },
    });
    expect(unknown).toMatchObject({ status: 404 });
    const empty = await client.fail(localization.updateLanguage, {
      params: { languageCode: 'ja' },
      body: {},
    });
    expect(empty).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(await auditOf('ja')).toHaveLength(0);
    expect(await auditOf('ru')).toHaveLength(0);
  });

  it('is closed to staff without the permission, and the refused change is audited', async () => {
    const manager = await app.make.staff('content_manager');
    const params = { languageCode: 'ky' };
    expect(await manager.client.fail(localization.listLanguages)).toMatchObject({ status: 403 });
    expect(
      await manager.client.fail(localization.updateLanguage, {
        params,
        body: { enabled: false, ...REASON },
      }),
    ).toMatchObject({ status: 403 });
    const denied = await app.prisma.auditLog.findMany({
      where: { action: 'localization.updateLanguage', actorUserId: manager.user.id },
    });
    expect(denied.map(({ result }) => result)).toEqual(['DENIED']);
    expect(await find('ky')).toMatchObject({ enabled: true });

    const viewer = await app.make.signedIn();
    expect(await viewer.client.fail(localization.listLanguages)).toMatchObject({ status: 403 });
    expect(await app.client().fail(localization.listLanguages)).toMatchObject({ status: 401 });
  });

  // Last: it moves the clock past the fresh sign-in of the tech admin.
  it('asks for a fresh sign-in and an idempotency key before a change', async () => {
    const params = { languageCode: 'ko' };
    const body = { enabled: false, ...REASON };
    const keyless = await techAdmin.client.fail(localization.updateLanguage, {
      params,
      body,
      idempotencyKey: null,
    });
    expect(keyless).toMatchObject({ status: 400 });
    app.clock.advance(6 * MINUTE);
    const stale = await techAdmin.client.fail(localization.updateLanguage, { params, body });
    expect(stale.code).toBe('REAUTH_REQUIRED');
    expect(await find('ko')).toMatchObject({ enabled: true });
    const fresh = await app.make.signIn(techAdmin.user, {}, true);
    expect(await fresh.client.call(localization.updateLanguage, { params, body })).toMatchObject({
      enabled: false,
    });
  });
});
