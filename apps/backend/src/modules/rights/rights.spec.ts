import { routes, type MediaRightsInput } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { DAY } from '../../kernel/util/time';
import { captions } from '../media/clips.fixture-spec';
import { MediaTestApp, type TestEpisode } from '../media/media.fixture-spec';
import { RightsService } from './rights.service';

const { setAssetRights, getAsset } = routes.media;

describe('rights', () => {
  let test: MediaTestApp;
  let rights: RightsService;
  let mine: TestEpisode;
  let assetId: string;

  beforeAll(async () => {
    test = await MediaTestApp.start();
    rights = test.app.get(RightsService);
    mine = await test.episode();
  });
  afterAll(() => test?.close());
  beforeEach(async () => {
    ({ id: assetId } = await test.upload(mine.owner.client, 'SUBTITLE', captions([[0, 1, 'Hello']])));
  });
  const set = (body: MediaRightsInput) =>
    mine.owner.client.call(setAssetRights, { params: { assetId }, body });
  const licence = (patch: Partial<MediaRightsInput> = {}): MediaRightsInput => ({
    rightsType: 'LICENSED',
    licensor: 'North Music',
    licenseRef: 'NM-2026-17',
    territories: [],
    ...patch,
  });
  const inDays = (days: number) => new Date(test.app.clock.now().getTime() + days * DAY).toISOString();

  it('are recorded with the upload and can be corrected, which voids a verification', async () => {
    const before = (await rights.ofAsset(assetId))!;
    expect(before).toMatchObject({ rightsType: 'OWNED_UPLOAD' });
    await test.app.prisma.copyrightRecord.update({
      where: { id: before.id },
      data: { verifiedAt: test.app.clock.now(), verifiedById: mine.owner.user.id },
    });
    const record = await set(licence({ territories: ['KG', 'KZ', 'KG'] }));
    expect(record).toMatchObject({
      id: before.id,
      licensor: 'North Music',
      territories: ['KG', 'KZ'],
      verifiedAt: null,
    });
    expect(await test.app.prisma.copyrightRecord.count({ where: { mediaAssetId: assetId } })).toBe(1);
    const asset = await mine.owner.client.call(getAsset, { params: { assetId } });
    expect(asset).toMatchObject({ rightsType: 'LICENSED', rights: { licenseRef: 'NM-2026-17' } });
    const [entry] = await test.app.prisma.auditLog.findMany({
      where: { action: 'rights.asset.set', entityId: assetId },
    });
    expect(entry).toMatchObject({ actorUserId: mine.owner.user.id });
  });

  it('need the licence of a licensed file, and a document that the person can open', async () => {
    const { client } = mine.owner;
    const params = { assetId };
    const body = { rightsType: 'LICENSED' } as const;
    expect((await client.fail(setAssetRights, { params, body })).code).toBe('VALIDATION_FAILED');
    const other = await test.episode();
    const foreign = await test.upload(other.owner.client, 'SUBTITLE', captions([[0, 1, 'Hi']]));
    const withForeign = licence({ documentAssetId: foreign.id });
    expect((await client.fail(setAssetRights, { params, body: withForeign })).code).toBe('NOT_FOUND');
  });

  it('cover a file only in its time and its countries', async () => {
    const now = test.app.clock.now();
    const coverage = () => rights.coverage({ type: 'ASSET', assetId }, now);
    await expect(coverage()).resolves.toEqual({ ok: true, territories: 'WORLDWIDE', problems: [] });
    await set(licence({ territories: ['KG'], startsAt: inDays(-10), endsAt: inDays(10) }));
    await expect(coverage()).resolves.toEqual({ ok: true, territories: ['KG'], problems: [] });
    await set(licence({ startsAt: inDays(-10), endsAt: inDays(-1) }));
    await expect(coverage()).resolves.toMatchObject({
      ok: false,
      problems: [expect.stringContaining('ended')],
    });
    await set(licence({ startsAt: inDays(1) }));
    await expect(coverage()).resolves.toMatchObject({
      ok: false,
      problems: [expect.stringContaining('starts')],
    });
    await test.app.prisma.copyrightRecord.deleteMany({ where: { mediaAssetId: assetId } });
    await expect(coverage()).resolves.toMatchObject({
      ok: false,
      problems: [expect.stringContaining('nobody recorded')],
    });
  });

  it('of an episode are what all its files allow together', async () => {
    const other = await test.upload(mine.owner.client, 'SUBTITLE', captions([[0, 1, 'Hi']]));
    const episode = await test.episode();
    const { prisma } = test.app;
    const subject = { type: 'EPISODE', episodeId: episode.id } as const;
    await expect(rights.coverage(subject, test.app.clock.now())).resolves.toMatchObject({ ok: false });
    for (const [id, role] of [
      [assetId, 'MUSIC_STEM'],
      [other.id, 'SFX_STEM'],
    ] as const) {
      await prisma.episodeAsset.create({ data: { episodeId: episode.id, assetId: id, role } });
    }
    const { client } = mine.owner;
    await set(licence({ territories: ['KG', 'KZ'] }));
    const put = (territories: string[]) =>
      client.call(setAssetRights, { params: { assetId: other.id }, body: licence({ territories }) });
    await put(['KZ', 'UZ']);
    await expect(rights.coverage(subject, test.app.clock.now())).resolves.toEqual({
      ok: true,
      territories: ['KZ'],
      problems: [],
    });
    await put(['UZ']);
    await expect(rights.coverage(subject, test.app.clock.now())).resolves.toMatchObject({
      ok: false,
      territories: [],
    });
  });

  it('of a voice go only as far as the person agreed', async () => {
    const projectId = mine.projectId;
    const consent = await test.app.prisma.voiceConsent.create({
      data: {
        personName: 'A. Actor',
        documentAssetId: assetId,
        scopeLanguages: ['ru-RU'],
        scopeProjectIds: [projectId],
        allowsCloning: true,
        allowsTranslation: false,
        termStart: new Date(inDays(-1)),
        termEnd: new Date(inDays(30)),
        createdById: mine.owner.user.id,
      },
    });
    const ask = (patch: object = {}) =>
      rights.requireVoiceConsent(consent.id, { projectId, languageCode: 'ru-RU', use: 'CLONE', ...patch });
    await expect(ask()).resolves.toBeUndefined();
    for (const patch of [{ languageCode: 'en-US' }, { projectId: randomUUID() }, { use: 'TRANSLATE' }]) {
      await expect(ask(patch)).rejects.toMatchObject({ code: 'CONSENT_RECORD_REQUIRED' });
    }
    await expect(
      rights.requireVoiceConsent(randomUUID(), { projectId, languageCode: 'ru-RU', use: 'CLONE' }),
    ).rejects.toMatchObject({ code: 'CONSENT_RECORD_REQUIRED' });
    await test.app.prisma.voiceConsent.update({
      where: { id: consent.id },
      data: { status: 'REVOKED', revokedAt: test.app.clock.now() },
    });
    await expect(ask()).rejects.toMatchObject({ code: 'CONSENT_RECORD_REQUIRED' });
  });
});
