import { COOKIES, routes } from '@platform/contracts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { TestApp } from '../../../test/harness';
import { DAY, HOUR, MINUTE, addMs, addWorkingDays, dateInZone } from '../../kernel/util/time';
import { ContextService } from '../../kernel/context/request-context';
import { AccountsService } from '../auth/accounts.service';
import { GuestMergeContributors } from '../auth/auth.types';
import { ProfilesService } from './profiles.service';
import { UsersService } from './users.service';
import { UserDataContributors } from './users.types';

const { admin, auth, users } = routes;
let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(() => app.close());

describe('profile and preferences', () => {
  it('shows the account and changes only what was sent', async () => {
    const { client, user } = await app.make.signedIn({ displayName: 'Aigerim', countryCode: 'KG' });
    expect(await client.call(users.getMe)).toMatchObject({
      id: user.id,
      displayName: 'Aigerim',
      countryCode: 'KG',
      ageBand: 'ADULT',
      roles: [],
      permissions: [],
      pendingDocuments: [],
      premium: { isActive: false },
    });
    await client.call(users.updatePreferences, {
      body: { contentLanguages: ['ru', 'ky'], autoplayEnabled: false },
    });
    const changed = await client.call(users.updatePreferences, { body: { subtitleLanguage: 'hi' } });
    expect(changed).toMatchObject({
      contentLanguages: ['ru', 'ky'],
      autoplayEnabled: false,
      subtitleLanguage: 'hi',
    });
  });

  it('keeps names in every launch alphabet', async () => {
    const { client } = await app.make.signedIn();
    for (const displayName of ['Айгерим Өмүрбек', 'दीपिका', 'ليلى', '林小雨', "O'g'iloy"]) {
      expect((await client.call(users.updateMe, { body: { displayName } })).displayName).toBe(displayName);
    }
  });

  it('never lets a minor switch automatic unlocks on', async () => {
    const teen = await app.make.signedIn({ ageYears: 15 });
    expect(
      (await teen.client.fail(users.updatePreferences, { body: { autoUnlockEnabled: true } })).code,
    ).toBe('ADULT_REQUIRED');
    const adult = await app.make.signedIn();
    expect(
      await adult.client.call(users.updatePreferences, { body: { autoUnlockEnabled: true } }),
    ).toMatchObject({ autoUnlockEnabled: true });
  });

  it('changes the reward time zone once in 30 days', async () => {
    const { client } = await app.make.signedIn();
    const first = await client.call(users.changeRewardTimeZone, { body: { timeZone: 'Asia/Bishkek' } });
    expect(first.timeZone).toBe('Asia/Bishkek');
    const again = await client.fail(users.changeRewardTimeZone, { body: { timeZone: 'America/New_York' } });
    expect(again.status).toBe(409);
    // PostgreSQL would read it as a fixed offset without summer time.
    expect((await client.fail(users.changeRewardTimeZone, { body: { timeZone: 'EST' } })).status).toBe(422);
  });

  it('starts a new reward time zone at its next midnight (BR-453)', async () => {
    const { client, user } = await app.make.signedIn();
    const service = app.get(UsersService);
    await app.prisma.inTransaction((tx) => service.initRewardTimeZone(tx, user.id, 'Pacific/Honolulu'));
    const now = app.clock.now();
    const { startsAt } = await client.call(users.changeRewardTimeZone, {
      body: { timeZone: 'Pacific/Auckland' },
    });
    const start = new Date(startsAt);
    expect(start.getTime()).toBeGreaterThan(now.getTime());
    expect(start.getTime() - now.getTime()).toBeLessThanOrEqual(DAY);
    expect(dateInZone(new Date(start.getTime() - 1), 'Pacific/Auckland')).not.toBe(
      dateInZone(start, 'Pacific/Auckland'),
    );
    expect(await service.rewardDay(user.id, now)).toBe(dateInZone(now, 'Pacific/Honolulu'));
    expect(await service.rewardDay(user.id, start)).toBe(dateInZone(start, 'Pacific/Auckland'));
  });

  it('keeps the preferences of a guest and hands them to the account', async () => {
    const client = app.client();
    client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
    await client.call(users.updatePreferences, { body: { dataSaverEnabled: true } });
    expect(
      await client.call(users.updatePreferences, {
        body: { contentLanguages: ['ru'], autoplayEnabled: false },
      }),
    ).toMatchObject({ contentLanguages: ['ru'], autoplayEnabled: false, dataSaverEnabled: true });
    expect((await client.fail(users.updatePreferences, { body: { autoUnlockEnabled: true } })).status).toBe(
      422,
    );
    const { user } = await app.make.signedIn();
    const guest = await app.prisma.guestSession.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(ProfilesService).copyFromGuest(tx, guest, user.id)),
    );
    expect(await app.prisma.profile.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({
      contentLanguages: ['ru'],
      autoplayEnabled: false,
      dataSaverEnabled: true,
    });
  });
});

describe('guest merge', () => {
  const contributed: string[] = [];
  let saved = 3;
  beforeAll(() => {
    // What `playback` will do with its watch progress. The registry is sealed after the start, so this one is put in by hand.
    const registry = app.get(GuestMergeContributors) as unknown as { items: Map<string, unknown> };
    registry.items.set('favorites', {
      key: 'favorites',
      preview: () => Promise.resolve(saved),
      merge: (_tx: unknown, guestSessionId: string, userId: string) => {
        contributed.push(`${guestSessionId}>${userId}`);
        return Promise.resolve();
      },
    });
  });

  async function guestThenUser() {
    const client = app.client({ locale: 'ky' });
    const guest = await client.call(auth.createGuestSession, { body: {} });
    const { user, client: signedIn, sessionId } = await app.make.signedIn();
    signedIn.guestToken = guest.token;
    return { guest, user, client: signedIn, sessionId };
  }

  it('moves the data once, with the languages of the guest', async () => {
    const { guest, user, client } = await guestThenUser();
    expect(await client.call(users.previewGuestMerge)).toEqual({
      offer: {
        guestSessionId: guest.id,
        counts: { episodesInProgress: 0, historyItems: 0, favorites: 3, likes: 0 },
      },
    });
    const body = { guestSessionId: guest.id, accept: true };
    const results = await Promise.all([
      client.call(users.mergeGuest, { body }),
      client.call(users.mergeGuest, { body }),
    ]);
    expect(results.map(({ merged }) => merged.favorites).sort()).toEqual([0, 3]);
    expect(contributed.filter((item) => item === `${guest.id}>${user.id}`)).toHaveLength(1);
    expect(await client.call(users.getPreferences)).toMatchObject({
      uiLocale: 'ky',
      contentLanguages: ['ky'],
    });
    expect(await client.call(users.previewGuestMerge)).toEqual({ offer: null });
  });

  it('needs the token of the guest, not only the id', async () => {
    const { guest } = await guestThenUser();
    const { client: thief } = await app.make.signedIn();
    const body = { guestSessionId: guest.id, accept: true };
    expect((await thief.fail(users.mergeGuest, { body })).code).toBe('MERGE_NOT_AVAILABLE');
  });

  it('asks twice at most', async () => {
    const { guest, client } = await guestThenUser();
    const body = { guestSessionId: guest.id, accept: false };
    for (let i = 0; i < 2; i++)
      expect((await client.call(users.mergeGuest, { body })).status).toBe('DECLINED');
    expect(await client.call(users.previewGuestMerge)).toEqual({ offer: null });
    expect((await client.fail(users.mergeGuest, { body: { ...body, accept: true } })).code).toBe(
      'MERGE_NOT_AVAILABLE',
    );
  });

  it('asks nothing when the guest did nothing', async () => {
    saved = 0;
    const { client } = await guestThenUser();
    expect(await client.call(users.previewGuestMerge)).toEqual({ offer: null });
    saved = 3;
  });
});

describe('consents and legal documents', () => {
  it('records each answer and keeps the history', async () => {
    const { client, user } = await app.make.signedIn({ countryCode: 'DE' });
    const granted = {
      source: 'SETTINGS' as const,
      consents: [{ purpose: 'ANALYTICS' as const, granted: true }],
    };
    await client.call(users.recordConsents, { body: granted });
    await client.call(users.recordConsents, {
      body: { ...granted, consents: [{ purpose: 'ANALYTICS', granted: false }] },
    });
    const state = await client.call(users.getConsents);
    expect(JSON.stringify(state)).toContain('"ANALYTICS"');
    const rows = await app.prisma.consentRecord.findMany({
      where: { userId: user.id, purpose: 'ANALYTICS' },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((row) => row.granted)).toEqual([true, false]);
  });

  it('asks everybody to accept a new major version 30 days after its publication, and only the owner of the text publishes it', async () => {
    const { client: before, user } = await app.make.signedIn();
    const { client: staff, user: owner } = await app.make.staff('owner');
    const document = {
      docType: 'TERMS' as const,
      version: '2.0',
      locale: 'en-US' as const,
      title: 'Terms',
      bodyMarkdown: '# Terms\n\nNew text.',
      effectiveAt: app.clock.now().toISOString(),
    };
    const created = await staff.call(admin.createLegalDocument, { body: document });
    expect((await before.fail(admin.listLegalDocuments)).status).toBe(403);
    expect((await before.call(users.getMe)).pendingDocuments).toEqual([]);
    const published = await staff.call(admin.publishLegalVersion, {
      body: { docType: 'TERMS', version: '2.0', confirmIrreversible: true },
    });
    const starts = addMs(app.clock.now(), 30 * DAY).toISOString();
    expect(published.documents).toMatchObject([{ version: '2.0', effectiveAt: starts }]);
    app.clock.advance(MINUTE);
    expect((await before.call(users.getMe)).pendingDocuments).toEqual([]);
    app.clock.advance(30 * DAY);
    const { client } = await app.make.signIn(user);
    const { client: staffLater } = await app.make.signIn(owner, {}, true);
    const { pendingDocuments } = await client.call(users.getMe);
    expect(pendingDocuments).toEqual([{ docType: 'TERMS', version: '2.0', blocking: true }]);
    await client.call(users.acceptLegalDocuments, {
      body: {
        locale: 'en-US',
        documents: pendingDocuments.map(({ docType, version }) => ({ docType, version })),
      },
    });
    expect((await client.call(users.getMe)).pendingDocuments).toEqual([]);
    expect(await app.client().call(users.getLegalDocument, { params: { document: 'terms' } })).toMatchObject({
      version: '2.0',
    });
    expect(
      (await staffLater.fail(admin.deleteLegalDocument, { params: { documentId: created.id } })).status,
    ).toBe(409);
  });
});

describe('data export', () => {
  it('builds an archive that only its owner can download for a week', async () => {
    const { client, user } = await app.make.signedIn({ displayName: 'Нурбек' });
    const requested = await client.call(users.requestExport);
    expect(requested.status).toBe('PENDING');
    expect((await client.fail(users.requestExport)).code).toBe('DATA_EXPORT_TOO_SOON');
    const { requestedAt, dueAt } = await app.prisma.dataRequest.findUniqueOrThrow({
      where: { id: requested.id },
    });
    expect(dueAt).toEqual(addWorkingDays(requestedAt, 7));
    const params = { exportId: requested.id };
    expect((await client.fail(users.getExportDownload, { params })).code).toBe('INVALID_STATE');

    const { failed } = await app.jobs.drain();
    expect(failed).toEqual([]);
    expect((await client.call(users.listExports)).items).toMatchObject([
      { id: requested.id, status: 'COMPLETED' },
    ]);
    expect((await app.mail(user.email!))?.text).not.toMatch(/https?:\/\/[^\s]*exports/);

    const { url } = await client.call(users.getExportDownload, { params });
    const archive = Buffer.from(
      await (await fetch(url.replace('http://localhost:4000', app.url))).arrayBuffer(),
    );
    const files = unzip(archive);
    expect([...files.keys()]).toEqual(
      expect.arrayContaining(['about.json', 'account/account.json', 'account/sessions.json']),
    );
    expect(files.get('account/profile.json')).toContain('Нурбек');
    const everything = [...files.values()].join('');
    expect(everything).not.toMatch(/passwordHash|tokenHash|mfaSecret|ipHash/);
    expect(isReadable(archive)).toBe(true);

    const other = await app.make.signedIn();
    expect((await other.client.fail(users.getExportDownload, { params })).code).toBe('NOT_FOUND');
    app.clock.advance(6 * DAY);
    const again = await app.make.signIn(user);
    await again.client.call(users.getExportDownload, { params });
    app.clock.advance(DAY + MINUTE);
    const late = await app.make.signIn(user);
    expect((await late.client.fail(users.getExportDownload, { params })).code).toBe('GONE');
    expect((await late.client.call(users.requestExport)).status).toBe('PENDING');
  });
});

describe('account deletion', () => {
  it('waits 30 days, ends the other sessions and can be undone', async () => {
    const { client, user } = await app.make.signedIn();
    const other = await app.make.signIn(user);
    const { deletionScheduledFor } = await client.call(users.requestDeletion, {
      body: { acknowledgeConsequences: true },
    });
    expect(Date.parse(deletionScheduledFor) - app.clock.now().getTime()).toBe(30 * DAY);
    expect((await other.client.fail(users.getMe)).status).toBe(401);
    expect(await client.call(users.getMe)).toMatchObject({
      status: 'PENDING_DELETION',
      deletionScheduledFor,
    });
    expect(
      (await client.fail(users.requestDeletion, { body: { acknowledgeConsequences: true } })).status,
    ).toBeGreaterThanOrEqual(403);
    await client.call(users.restoreAccount);
    expect(await client.call(users.getMe)).toMatchObject({ status: 'ACTIVE', deletionScheduledFor: null });
    app.clock.advance(31 * DAY);
    await app.jobs.runCron('users.delete-due');
    await app.jobs.drain();
    expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('ACTIVE');
  });

  it('erases everything together and leaves an account without a person', async () => {
    const { client, user } = await app.make.signedIn({ displayName: 'Forget Me' });
    await client.call(users.recordConsents, {
      body: { source: 'SETTINGS', consents: [{ purpose: 'ANALYTICS', granted: true }] },
    });
    await client.call(users.requestExport);
    await app.jobs.drain();
    await client.call(users.requestDeletion, { body: { acknowledgeConsequences: true } });
    app.clock.advance(30 * DAY + HOUR);

    // A module that fails must not leave a person half deleted.
    const registry = app.get(UserDataContributors) as unknown as { items: Map<string, unknown> };
    registry.items.set('broken', {
      key: 'broken',
      export: async function* () {},
      erase: () => Promise.reject(new Error('broken')),
    });
    const { failed } = await app.jobs.runCron('users.delete-due').then(() => app.jobs.drain(['users.erase']));
    expect(failed.length).toBeGreaterThan(0);
    expect(await app.prisma.profile.count({ where: { userId: user.id } })).toBe(1);
    registry.items.delete('broken');

    app.clock.advance(DAY);
    await app.jobs.runCron('users.delete-due');
    const { client: staff } = await app.make.staff('owner');
    const list = await staff.call(admin.listDataRequests, { query: { userId: user.id, type: 'DELETION' } });
    if (list.items[0]!.status !== 'COMPLETED') {
      const body = { decision: 'RETRY' as const, notes: 'The job failed and is fixed now' };
      await staff.call(admin.resolveDataRequest, { params: { requestId: list.items[0]!.id }, body });
    }
    expect((await app.jobs.drain()).failed).toEqual([]);

    const row = await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row).toMatchObject({ status: 'DELETED', email: null, birthDate: null, passwordHash: null });
    expect(row.piiScrubbedAt).not.toBeNull();
    expect(await app.prisma.profile.count({ where: { userId: user.id } })).toBe(0);
    expect(await app.prisma.consentRecord.count({ where: { userId: user.id } })).toBe(0);
    expect(await app.prisma.legalAcceptance.count({ where: { userId: user.id } })).toBe(2);
    const left = await app.prisma.$queryRaw<{ found: bigint }[]>`
      SELECT count(*) AS found FROM users u WHERE to_jsonb(u)::text ILIKE ${`%${user.email}%`}`;
    expect(Number(left[0]!.found)).toBe(0);
    // The address is free again.
    await app.make.user({ email: user.email! });
  });
});

describe('testers', () => {
  it('are listed once and removed', async () => {
    const { client } = await app.make.staff('owner');
    const { user } = await app.make.signedIn();
    const added = await client.call(admin.addTester, {
      body: { userId: user.id, store: 'GOOGLE', note: 'Closed test' },
    });
    expect(added).toMatchObject({ user: { id: user.id }, email: null, store: 'GOOGLE' });
    expect((await client.fail(admin.addTester, { body: { userId: user.id, store: 'GOOGLE' } })).code).toBe(
      'UNIQUE_CONSTRAINT',
    );
    await client.call(admin.removeTester, { params: { testerId: added.id } });
    expect((await client.call(admin.listTesters)).items).toEqual([]);
    expect((await client.fail(admin.removeTester, { params: { testerId: added.id } })).code).toBe(
      'NOT_FOUND',
    );
    // The list does not turn anybody into a test account (BR-804).
    expect((await app.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isTestAccount).toBe(false);
  });
});

describe('the cached facts about a viewer (W2-4 CR7)', () => {
  it('sees an account marked as a test account at once, not after the 30 s of the cache (BR-804)', async () => {
    const { client, user } = await app.make.signedIn({ countryCode: 'KG' });
    const service = app.get(UsersService);
    const actorNow = () => app.asPerson({ client }, () => Promise.resolve(app.get(ContextService).user()));
    const before = await actorNow();
    expect(before.isTestAccount).toBe(false);
    expect((await service.viewerContext(before, 'KG')).isTest).toBe(false);
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(AccountsService).markAsTest(tx, user.id)),
    );
    // The same clock instant: only the invalidation after the commit can make these fresh.
    const after = await actorNow();
    expect(after.isTestAccount).toBe(true);
    expect((await service.viewerContext(after, 'KG')).isTest).toBe(true);
    expect((await service.viewerContext(before, 'KG')).isTest).toBe(true);
  });
});

describe('web sign-in after being a guest', () => {
  it('keeps one CSRF token that fits both', async () => {
    const client = app.client({ platform: 'WEB' });
    await client.call(auth.createGuestSession, { body: {} });
    await client.call(users.updatePreferences, { body: { uiLocale: 'ru' } });
    expect(client.cookies.has(COOKIES.guestToken)).toBe(true);
    const { requiredDocuments } = await client.call(auth.config);
    const email = 'guest-to-user@example.test';
    const form = { birthMonth: '1990-05', acceptedDocuments: requiredDocuments, marketingEmailOptIn: true };
    const registered = await client.call(auth.register, {
      body: { email, password: 'a long enough phrase', ...form },
    });
    expect(registered.status).toBe('AUTHENTICATED');
    expect((await client.call(users.updateMe, { body: { displayName: 'Both' } })).displayName).toBe('Both');
  });
});

/** Reads the archive from its central directory, like every ZIP program. */
function unzip(archive: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let at = archive.readUInt32LE(end + 16);
  for (let i = archive.readUInt16LE(end + 10); i > 0; i--) {
    const [size, nameLength, offset] = [
      archive.readUInt32LE(at + 20),
      archive.readUInt16LE(at + 28),
      archive.readUInt32LE(at + 42),
    ];
    const name = archive.toString('utf8', at + 46, at + 46 + nameLength);
    const start = offset + 30 + nameLength;
    files.set(name, inflateRawSync(archive.subarray(start, start + size)).toString('utf8'));
    at += 46 + nameLength;
  }
  return files;
}

/** A second opinion: the ZIP reader of Python checks structure and checksums. Skipped where Python is missing. */
function isReadable(archive: Buffer): boolean {
  const file = join(mkdtempSync(join(tmpdir(), 'app-zip-')), 'export.zip');
  writeFileSync(file, archive);
  try {
    const script = 'import sys,zipfile; sys.exit(0 if zipfile.ZipFile(sys.argv[1]).testzip() is None else 1)';
    execFileSync('python', ['-I', '-c', script, file], { stdio: 'pipe' });
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}
