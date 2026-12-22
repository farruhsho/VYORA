import { routes } from '@platform/contracts';
import { TestApp } from '../../../test/harness';
import { DAY } from '../../kernel/util/time';

/** What the admin screens of the legal texts and the tester list rely on (A32). */
const { admin, users } = routes;
let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

const text = (locale: 'ru' | 'en-US', version: string) => ({
  docType: 'CREATOR_TERMS' as const,
  version,
  locale,
  title: locale === 'ru' ? 'Условия для авторов' : 'Creator terms',
  bodyMarkdown: '# Terms\n\nText.',
  effectiveAt: app.clock.now().toISOString(),
});

describe('legal documents for staff', () => {
  it('filters, counts acceptances from the database and audits every change of a draft', async () => {
    const { client: owner, user } = await app.make.staff('owner');
    const ru = await owner.call(admin.createLegalDocument, { body: text('ru', '7.0') });
    const en = await owner.call(admin.createLegalDocument, { body: text('en-US', '7.0') });
    expect(ru).toMatchObject({
      publishedAt: null,
      isMajorChange: true,
      acceptances: 0,
      createdBy: { id: user.id },
    });
    expect((await owner.fail(admin.createLegalDocument, { body: text('ru', '7.0') })).code).toBe(
      'UNIQUE_CONSTRAINT',
    );

    const edited = await owner.call(admin.updateLegalDocument, {
      params: { documentId: ru.id },
      body: { title: 'Условия для авторов, ред.' },
    });
    expect(edited.title).toBe('Условия для авторов, ред.');
    const audit = await app.prisma.auditLog.findMany({
      where: { entityType: 'legal_document', entityId: ru.id },
      orderBy: { seq: 'asc' },
    });
    expect(audit.map(({ action }) => action)).toEqual(['legal.document.create', 'legal.document.update']);
    expect(audit[1]).toMatchObject({
      actorUserId: user.id,
      before: { title: 'Условия для авторов' },
      after: { title: 'Условия для авторов, ред.' },
    });

    const drafts = await owner.call(admin.listLegalDocuments, {
      query: { docType: 'CREATOR_TERMS', isPublished: false },
    });
    expect(drafts.items.map(({ id }) => id).sort()).toEqual([ru.id, en.id].sort());
    const russian = await owner.call(admin.listLegalDocuments, {
      query: { docType: 'CREATOR_TERMS', locale: 'ru' },
    });
    expect(russian.items.map(({ id }) => id)).toEqual([ru.id]);

    const published = await owner.call(admin.publishLegalVersion, {
      body: { docType: 'CREATOR_TERMS', version: '7.0', confirmIrreversible: true },
    });
    expect(published.documents.map(({ locale }) => locale)).toEqual(['en-US', 'ru']);
    expect(published.missingLocales).not.toContain('ru');
    expect(published.missingLocales).toContain('ky');
    expect(published.usersToAccept).toBe(
      await app.prisma.user.count({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] } } }),
    );
    expect(
      await app.prisma.auditLog.count({
        where: { action: 'legal.version.publish', entityType: 'legal_document' },
      }),
    ).toBeGreaterThan(0);

    // A published text no longer changes and is not deleted.
    expect(
      (await owner.fail(admin.updateLegalDocument, { params: { documentId: ru.id }, body: { title: 'x' } }))
        .code,
    ).toBe('INVALID_STATE');
    expect((await owner.fail(admin.deleteLegalDocument, { params: { documentId: en.id } })).code).toBe(
      'INVALID_STATE',
    );

    // The count of acceptances is the number of rows in `legal_acceptances`. A major change of a text in force waits for
    // the notice period first.
    app.clock.advance(31 * DAY);
    const { client: ownerLater } = await app.make.signIn(user, {}, true);
    const reader = await app.make.signedIn();
    await reader.client.call(users.acceptLegalDocuments, {
      body: { locale: 'ru', documents: [{ docType: 'CREATOR_TERMS', version: '7.0' }] },
    });
    const accepted = await app.prisma.legalAcceptance.count({ where: { legalDocumentId: ru.id } });
    expect(accepted).toBeGreaterThan(0);
    expect(
      (await ownerLater.call(admin.getLegalDocument, { params: { documentId: ru.id } })).acceptances,
    ).toBe(accepted);
  });

  it('deletes a draft with an audit record', async () => {
    const { client: owner } = await app.make.staff('owner');
    const draft = await owner.call(admin.createLegalDocument, { body: text('ru', '9.0') });
    await owner.call(admin.deleteLegalDocument, { params: { documentId: draft.id } });
    expect((await owner.fail(admin.getLegalDocument, { params: { documentId: draft.id } })).code).toBe(
      'NOT_FOUND',
    );
    expect(
      await app.prisma.auditLog.count({ where: { action: 'legal.document.delete', entityId: draft.id } }),
    ).toBe(1);
  });

  it('is closed to staff without the permission', async () => {
    for (const role of ['finance', 'content_manager', 'support_agent', 'tech_admin'] as const) {
      const { client } = await app.make.staff(role);
      expect((await client.fail(admin.listLegalDocuments)).status).toBe(403);
      expect((await client.fail(admin.createLegalDocument, { body: text('ru', '8.0') })).status).toBe(403);
    }
  });
});

describe('tester list for staff', () => {
  it('can be read by finance but changed only with testing.account.manage, with an audit record', async () => {
    const { client: owner } = await app.make.staff('owner');
    const { client: finance } = await app.make.staff('finance');
    const added = await owner.call(admin.addTester, {
      body: { email: 'sandbox-qa@example.test', store: 'APPLE' },
    });
    expect(added).toMatchObject({ user: null, email: 'sandbox-qa@example.test', store: 'APPLE' });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'testing.tester.add', entityId: added.id } }),
    ).toBe(1);
    expect((await finance.call(admin.listTesters)).items.map(({ id }) => id)).toContain(added.id);
    expect((await finance.fail(admin.addTester, { body: { email: 'x@example.test' } })).status).toBe(403);
    expect((await finance.fail(admin.removeTester, { params: { testerId: added.id } })).status).toBe(403);
    await owner.call(admin.removeTester, { params: { testerId: added.id } });
    expect(
      await app.prisma.auditLog.count({ where: { action: 'testing.tester.remove', entityId: added.id } }),
    ).toBe(1);
  });
});
