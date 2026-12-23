import { routes, type Screenplay } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { StudioCharactersModule } from '../../src/modules/studio/characters/studio-characters.module';
import { TestApp, type SignedIn } from '../harness';

const api = routes.characters;
const studio = routes.studio;

const SCREENPLAY: Screenplay = {
  title: 'Ранг: Пепел',
  scenes: [
    {
      id: 'sc-1',
      heading: { setting: 'INT', locationId: null, locationName: 'Склад', timeOfDay: 'НОЧЬ' },
      blocks: [{ id: 'b-1', type: 'ACTION', text: 'Дождь стучит по крыше.' }],
    },
  ],
};
const LOOK = '28 лет, тонкое лицо, длинные тёмные волосы, чёрное пальто';

/**
 * «Актёры» of a series over HTTP: a writer makes adult characters with pictures; a stranger with the same role sees
 * nothing; what the safety rules refuse never becomes a character.
 */
describe('studio characters', () => {
  let app: TestApp;
  let writer: SignedIn;
  let director: SignedIn;
  let stranger: SignedIn;
  let projectId: string;
  let otherProjectId: string;
  let lenaId: string;

  /** A READY picture, as an upload of the writer would leave it. */
  const file = async (change: Record<string, unknown> = {}) =>
    (
      await app.prisma.mediaAsset.create({
        data: {
          kind: 'IMAGE',
          status: 'READY',
          storageDriver: 'LOCAL',
          bucket: 'private',
          objectKey: `test/${randomUUID()}.png`,
          mimeType: 'image/png',
          contentSha256: 'b'.repeat(64),
          sizeBytes: 1024,
          scanStatus: 'CLEAN',
          width: 1088,
          height: 1920,
          projectId,
          uploadedById: writer.user.id,
          isTest: true,
          ...change,
        },
      })
    ).id;
  const audits = (action: string, entityId: string) =>
    app.prisma.auditLog.count({ where: { action, entityId } });
  const create = (body: Record<string, unknown>) =>
    writer.client.fail(api.createCharacter, {
      params: { projectId },
      body: { name: 'Кто-то', role: 'LEAD', ageYears: 30, ...body } as never,
    });

  beforeAll(async () => {
    app = await TestApp.start({ imports: [StudioCharactersModule] });
    writer = await app.make.staff('creator');
    director = await app.make.staff('owner');
    stranger = await app.make.staff('creator');
    const project = (title: string) =>
      writer.client.call(studio.createProject, { body: { title, originalLanguageCode: 'ru' } });
    projectId = (await project('Ранг: Пепел')).id;
    otherProjectId = (await project('Другой сериал')).id;
  });
  afterAll(() => app.close());

  it('creates a character with a draft look that holds the age, and lists it by name', async () => {
    const lena = await writer.client.call(api.createCharacter, {
      params: { projectId },
      body: { name: 'Лена', role: 'LEAD', description: LOOK, ageYears: 28 },
    });
    lenaId = lena.id;
    expect(lena).toMatchObject({
      projectId,
      name: 'Лена',
      role: 'LEAD',
      status: 'DRAFT',
      version: 1,
      description: LOOK,
      ageYears: 28,
      isRealPerson: false,
      portrait: null,
      mainReferences: [],
      lockedIdentity: null,
      neededVoiceLanguages: ['ru'],
      episodeCount: 0,
    });
    expect(lena.slug).toMatch(/^lena-[0-9a-z]{6}$/);
    const looks = await app.prisma.characterIdentityVersion.findMany({ where: { characterId: lenaId } });
    expect(looks).toHaveLength(1);
    expect(looks[0]).toMatchObject({
      version: 1,
      state: 'DRAFT',
      ageYears: 28,
      visualDescription: LOOK,
      allowsSensualStyling: false,
      createdById: writer.user.id,
    });
    expect(await audits('studio.character.create', lenaId)).toBe(1);

    await writer.client.call(api.createCharacter, {
      params: { projectId },
      body: { name: 'Арен', role: 'SUPPORTING', ageYears: 35 },
    });
    const list = await writer.client.call(api.listCharacters, { params: { projectId } });
    expect(list.items.map(({ name }) => name)).toEqual(['Арен', 'Лена']);
    // Page after page, in the same order.
    const first = await writer.client.call(api.listCharacters, {
      params: { projectId },
      query: { limit: 1 },
    });
    expect(first.items.map(({ name }) => name)).toEqual(['Арен']);
    const second = await writer.client.call(api.listCharacters, {
      params: { projectId },
      query: { limit: 1, cursor: first.nextCursor! },
    });
    expect(second.items.map(({ name }) => name)).toEqual(['Лена']);
    expect(second.nextCursor).toBeNull();
    const leads = await writer.client.call(api.listCharacters, {
      params: { projectId },
      query: { role: ['LEAD'] },
    });
    expect(leads.items.map(({ id }) => id)).toEqual([lenaId]);
    // Every series has its own actors.
    const other = await writer.client.call(api.listCharacters, { params: { projectId: otherProjectId } });
    expect(other.items).toEqual([]);
  });

  it('refuses minors, real people and a second person with the same name, and saves nothing of them', async () => {
    const before = await app.prisma.character.count({ where: { projectId } });
    const minors = { status: 422, code: 'PROMPT_BLOCKED', details: { rule: 'MINORS' } };
    expect(await create({ ageYears: 17 })).toMatchObject(minors);
    expect(await create({ description: 'Школьница, 16 лет, русые волосы' })).toMatchObject(minors);
    expect(await create({ description: 'A teenager with red hair' })).toMatchObject(minors);
    expect(await create({ personality: 'Ведёт себя как подросток' })).toMatchObject(minors);
    expect(await create({ isRealPerson: true, likenessReleaseId: randomUUID() })).toMatchObject({
      status: 409,
      code: 'CONSENT_RECORD_REQUIRED',
    });
    expect(await create({ name: 'лена' })).toMatchObject({ status: 409, code: 'UNIQUE_CONSTRAINT' });

    await app.prisma.aiSafetyTerm.create({
      data: { list: 'REAL_PERSON', term: 'Примерова Звезда', normalizedTerm: 'примерова звезда' },
    });
    const real = { status: 422, code: 'PROMPT_BLOCKED', details: { rule: 'REAL_PERSON' } };
    expect(await create({ description: 'Лицо как у Примерова Звезда, 30 лет' })).toMatchObject(real);
    expect(await create({ name: 'Примерова Звезда' })).toMatchObject(real);
    expect(await app.prisma.character.count({ where: { projectId } })).toBe(before);

    // An edit is checked the same way.
    const edit = (body: Record<string, unknown>) =>
      writer.client.fail(api.updateCharacter, { params: { characterId: lenaId }, body });
    expect(await edit({ description: 'Девочка с косичками' })).toMatchObject(minors);
    expect(await edit({ ageYears: 15 })).toMatchObject(minors);
    expect(await edit({ name: 'Арен' })).toMatchObject({ code: 'UNIQUE_CONSTRAINT' });
    expect((await writer.client.call(api.getCharacter, { params: { characterId: lenaId } })).version).toBe(1);
  });

  it('hides the characters of a project from people who are not in it', async () => {
    const { client } = stranger;
    const hidden = { status: 404, code: 'NOT_FOUND' };
    const params = { characterId: lenaId };
    expect(await client.fail(api.listCharacters, { params: { projectId } })).toMatchObject(hidden);
    expect(await client.fail(api.getCharacter, { params })).toMatchObject(hidden);
    expect(await client.fail(api.updateCharacter, { params, body: { name: 'Чужая' } })).toMatchObject(hidden);
    expect(await client.fail(api.deleteCharacter, { params })).toMatchObject(hidden);
    expect(await client.fail(api.listReferences, { params })).toMatchObject(hidden);
    expect(
      await client.fail(api.addReference, { params, body: { assetId: await file(), kind: 'FACE_FRONT' } }),
    ).toMatchObject(hidden);
    expect(
      await client.fail(api.createCharacter, {
        params: { projectId },
        body: { name: 'Чужая', role: 'LEAD', ageYears: 30 },
      }),
    ).toMatchObject(hidden);
    // The owner role sees every project.
    expect((await director.client.call(api.getCharacter, { params })).id).toBe(lenaId);
  });

  it('keeps one main picture per kind, and the main face is the portrait', async () => {
    const params = { characterId: lenaId };
    const [faceA, faceB, body] = [await file(), await file(), await file()];
    const add = (assetId: string, kind: 'FACE_FRONT' | 'FULL_BODY', isPrimary?: boolean) =>
      writer.client.call(api.addReference, {
        params,
        body: { assetId, kind, ...(isPrimary === undefined ? {} : { isPrimary }) },
      });
    const full = await add(body, 'FULL_BODY');
    expect(full).toMatchObject({ kind: 'FULL_BODY', isPrimary: true, source: 'UPLOADED', sortOrder: 0 });
    const lena = () => writer.client.call(api.getCharacter, { params });
    // Without a face the body stands on the card.
    expect((await lena()).portrait?.id).toBe(body);

    const first = await add(faceA, 'FACE_FRONT');
    const second = await add(faceB, 'FACE_FRONT');
    expect([first.isPrimary, second.isPrimary]).toEqual([true, false]);
    expect((await lena()).mainReferences.map(({ asset }) => asset.id)).toEqual([faceA, body]);

    const chosen = await writer.client.call(api.updateReference, {
      params: { referenceId: second.id },
      body: { isPrimary: true, label: 'Крупно' },
    });
    expect(chosen).toMatchObject({ isPrimary: true, label: 'Крупно' });
    expect(await audits('studio.character_reference.update', second.id)).toBe(1);
    expect((await lena()).portrait?.id).toBe(faceB);
    const gallery = await writer.client.call(api.listReferences, { params });
    expect(gallery.items.map(({ asset, isPrimary }) => [asset.id, isPrimary])).toEqual([
      [body, true],
      [faceA, false],
      [faceB, true],
    ]);
    const faces = await writer.client.call(api.listReferences, {
      params,
      query: { kind: ['FACE_FRONT'], limit: 1 },
    });
    expect(faces.items.map(({ asset }) => asset.id)).toEqual([faceA]);
    expect(faces.nextCursor).not.toBeNull();

    // Another order, a rejected picture, and the place of the main one goes on by itself.
    await writer.client.call(api.updateReference, {
      params: { referenceId: second.id },
      body: { rejected: true },
    });
    expect((await lena()).portrait?.id).toBe(faceA);
    expect((await writer.client.call(api.listReferences, { params })).items).toHaveLength(2);
    expect(
      await writer.client.fail(api.updateReference, {
        params: { referenceId: second.id },
        body: { isPrimary: true },
      }),
    ).toMatchObject({ status: 409, code: 'INVALID_STATE', details: { currentState: 'REJECTED' } });
    await writer.client.call(api.updateReference, {
      params: { referenceId: second.id },
      body: { rejected: false, sortOrder: 0 },
    });
    expect((await lena()).portrait?.id).toBe(faceA);

    // Removing the main face gives its place to the other one. The file stays in the media library.
    await writer.client.call(api.deleteReference, { params: { referenceId: first.id } });
    expect((await lena()).portrait?.id).toBe(faceB);
    expect(await app.prisma.mediaAsset.count({ where: { id: faceA } })).toBe(1);
    expect(await audits('studio.character_reference.delete', first.id)).toBe(1);
    expect(await audits('studio.character_reference.create', first.id)).toBe(1);
    expect(
      await writer.client.fail(api.deleteReference, { params: { referenceId: first.id } }),
    ).toMatchObject({ status: 404 });
  });

  it('takes only checked pictures of the same project, once', async () => {
    const add = (body: Record<string, unknown>) =>
      writer.client.fail(api.addReference, { params: { characterId: lenaId }, body: body as never });
    const used = (await writer.client.call(api.getCharacter, { params: { characterId: lenaId } })).portrait!
      .id;
    expect(await add({ assetId: used, kind: 'FULL_BODY' })).toMatchObject({
      status: 409,
      code: 'UNIQUE_CONSTRAINT',
    });
    expect(
      await add({ assetId: await file({ projectId: otherProjectId }), kind: 'FACE_FRONT' }),
    ).toMatchObject({ status: 404 });
    expect(await add({ assetId: await file({ status: 'VALIDATING' }), kind: 'FACE_FRONT' })).toMatchObject({
      code: 'FILE_QUARANTINED',
    });
    expect(
      await add({ assetId: await file({ kind: 'VIDEO', mimeType: 'video/mp4' }), kind: 'FACE_FRONT' }),
    ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await add({ assetId: await file(), kind: 'VOICE_SAMPLE' })).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(await add({ assetId: await file(), kind: 'LOCATION' })).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('marks the takes of its scenes stale on an edit, and stays while a scene shows it', async () => {
    const [episode] = (
      await writer.client.call(studio.createEpisodes, {
        params: { projectId },
        body: { episodes: [{ episodeNumber: 1 }] },
      })
    ).items;
    const params = { episodeId: episode!.id };
    const draft = await writer.client.call(studio.saveScriptDraft, {
      params,
      body: { content: SCREENPLAY, revision: 0 },
    });
    const version = await writer.client.call(studio.createScriptVersion, {
      params,
      body: { revision: draft.revision },
    });
    await director.client.call(studio.decideGate, {
      body: { gate: 'G1_SCRIPT', artifactId: version.id, artifactVersion: 1, decision: 'APPROVED' },
    });
    const scene = await writer.client.call(studio.createScene, {
      params,
      body: { heading: 'Склад', characterIds: [lenaId] },
    });
    const made = await app.prisma.shot.create({
      data: { sceneId: scene.id, shotNumber: 1, durationMs: 2500, status: 'GENERATED' },
    });
    const stateOf = async () => [
      (await app.prisma.scene.findUniqueOrThrow({ where: { id: scene.id } })).status,
      (await app.prisma.shot.findUniqueOrThrow({ where: { id: made.id } })).status,
    ];

    // Saving the same words changes nothing.
    const same = await writer.client.call(api.updateCharacter, {
      params: { characterId: lenaId },
      body: { name: 'Лена', description: LOOK, ageYears: 28 },
    });
    expect(same.version).toBe(1);
    expect(await stateOf()).toEqual([scene.status, 'GENERATED']);

    const look = LOOK.replace('28 лет', '31 год');
    const edited = await writer.client.call(api.updateCharacter, {
      params: { characterId: lenaId },
      body: { description: look, ageYears: 31 },
    });
    expect(edited).toMatchObject({ version: 2, description: look, ageYears: 31, episodeCount: 1 });
    expect(await stateOf()).toEqual(['STALE', 'STALE']);
    const [draftLook] = await app.prisma.characterIdentityVersion.findMany({
      where: { characterId: lenaId },
    });
    expect(draftLook).toMatchObject({ version: 1, ageYears: 31, visualDescription: look });
    expect(await audits('studio.character.update', lenaId)).toBe(1);

    const params2 = { characterId: lenaId };
    expect(await writer.client.fail(api.deleteCharacter, { params: params2 })).toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
      details: { currentState: 'IN_SCENES' },
    });
    await app.prisma.sceneCharacter.deleteMany({ where: params2 });
    // The clip form knows its actors only by their pictures, so a shot with one of them counts as well.
    const { asset } = (await writer.client.call(api.listReferences, { params: params2 })).items[0]!;
    await app.prisma.shotReference.create({
      data: { shotId: made.id, assetId: asset.id, kind: 'FACE_FRONT' },
    });
    expect(await writer.client.fail(api.deleteCharacter, { params: params2 })).toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
      details: { currentState: 'IN_SCENES' },
    });
    await app.prisma.shotReference.deleteMany({ where: { shotId: made.id } });
    await writer.client.call(api.deleteCharacter, { params: params2 });
    expect(await writer.client.fail(api.getCharacter, { params: params2 })).toMatchObject({ status: 404 });
    expect(await audits('studio.character.delete', lenaId)).toBe(1);
    // The name is free again.
    await writer.client.call(api.createCharacter, {
      params: { projectId },
      body: { name: 'Лена', role: 'LEAD', ageYears: 30 },
    });
  });

  it('never changes the pictures or the age of an approved look', async () => {
    const { id } = await writer.client.call(api.createCharacter, {
      params: { projectId },
      body: { name: 'Марат', role: 'SUPPORTING', description: '40 лет, седые виски', ageYears: 40 },
    });
    const params = { characterId: id };
    const [look] = await app.prisma.characterIdentityVersion.findMany({ where: params });
    const kept = await writer.client.call(api.addReference, {
      params,
      body: { assetId: await file(), kind: 'FACE_FRONT', identityVersionId: look!.id },
    });
    expect(kept).toMatchObject({ isPrimary: true, identityVersionId: look!.id });
    await app.prisma.characterIdentityVersion.update({
      where: { id: look!.id },
      data: { state: 'CANDIDATE' },
    });
    await app.prisma.characterIdentityVersion.update({
      where: { id: look!.id },
      data: {
        state: 'APPROVED',
        contentHash: 'c'.repeat(64),
        approvedById: director.user.id,
        approvedAt: app.clock.now(),
      },
    });
    const locked = { status: 409, code: 'IDENTITY_LOCKED' };
    expect(
      await writer.client.fail(api.updateReference, {
        params: { referenceId: kept.id },
        body: { isPrimary: false },
      }),
    ).toMatchObject(locked);
    expect(await writer.client.fail(api.deleteReference, { params: { referenceId: kept.id } })).toMatchObject(
      locked,
    );
    expect(
      await writer.client.fail(api.addReference, {
        params,
        body: { assetId: await file(), kind: 'FACE_FRONT', identityVersionId: look!.id },
      }),
    ).toMatchObject(locked);
    expect(await writer.client.fail(api.updateCharacter, { params, body: { ageYears: 41 } })).toMatchObject(
      locked,
    );
    // Pictures of the character itself stay open: they are the material of the next look.
    await writer.client.call(api.addReference, {
      params,
      body: { assetId: await file(), kind: 'FACE_FRONT' },
    });
  });
});
