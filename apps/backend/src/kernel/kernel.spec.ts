import {
  RATE_LIMITS,
  WEB_SERVER_TOKEN_HEADER,
  routes,
  type SettingKey,
  type SettingValue,
} from '@platform/contracts';
import { Injectable, Module } from '@nestjs/common';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { TestApp, type SignedIn, type TestClient } from '../../test/harness';
import { AppConfig } from '../config/app-config.service';
import { isUniqueViolation, sqlStateOf, SQLSTATE } from '../prisma/sqlstate';
import { AuditChainService } from './audit/audit-chain';
import { AuditService } from './audit/audit.service';
import { CryptoService } from './crypto/crypto.service';
import type { DomainEvents, EventMeta } from './events/domain-events';
import { OnDomainEvent, OutboxService } from './events/outbox.service';
import { SafeHttpClient } from './http-client/safe-http.client';
import { IntegrationVault } from './integrations/integration-vault';
import { JobsService } from './jobs/jobs.service';
import { MetricsService } from './metrics/metrics.service';
import { SettingsService } from './settings/settings.service';
import { StaffOperationsService } from './staff-operations/staff-operations.service';
import { StorageService } from './storage/storage.service';
import { DAY, MINUTE, addMs } from './util/time';

const { admin, auth, security, users, webhooks } = routes;
const heard: { subscriber: string; payload: DomainEvents['guest.merged']; meta: EventMeta }[] = [];
let subscriberFails = 0;

@Injectable()
class Subscribers {
  @OnDomainEvent('guest.merged', { id: 'test.first' })
  first(payload: DomainEvents['guest.merged'], meta: EventMeta): Promise<void> {
    heard.push({ subscriber: 'first', payload, meta });
    return Promise.resolve();
  }
  @OnDomainEvent('guest.merged', { id: 'test.second' })
  second(payload: DomainEvents['guest.merged'], meta: EventMeta): Promise<void> {
    if (subscriberFails-- > 0) return Promise.reject(new Error('not yet'));
    heard.push({ subscriber: 'second', payload, meta });
    return Promise.resolve();
  }
}
@Module({ providers: [Subscribers] })
class SubscribersModule {}

let app: TestApp;
let owner: SignedIn;
let finance: SignedIn;
beforeAll(async () => {
  app = await TestApp.start({ imports: [SubscribersModule] });
  owner = await app.make.staff('owner');
  finance = await app.make.staff('finance');
});
afterAll(() => app.close());

const event = () => ({ guestSessionId: crypto.randomUUID(), userId: crypto.randomUUID() });

describe('transactions', () => {
  it('runs the work again after a serialization failure and a deadlock, and forgets the hooks of the failed run', async () => {
    let runs = 0;
    const after: number[] = [];
    const value = await app.prisma.inTransaction(async (tx) => {
      runs += 1;
      const run = runs;
      app.prisma.afterCommit(tx, () => void after.push(run));
      if (runs === 1) await tx.$executeRaw`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40001'; END $$`;
      if (runs === 2) await tx.$executeRaw`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40P01'; END $$`;
      return 'done';
    });
    expect([value, runs, after]).toEqual(['done', 3, [3]]);
  });

  it('does not repeat other errors and rolls back', async () => {
    let runs = 0;
    const key = 'registrations';
    const broken = app.prisma.inTransaction(async (tx) => {
      runs += 1;
      await tx.featureFlag.update({ where: { key }, data: { enabled: false } });
      await tx.$executeRaw`INSERT INTO feature_flags (key, enabled, updated_at) VALUES (${key}, true, now())`;
    });
    const error = await broken.catch((reason: unknown) => reason);
    expect(isUniqueViolation(error)).toBe(true);
    expect(runs).toBe(1);
    expect((await app.prisma.featureFlag.findUniqueOrThrow({ where: { key } })).enabled).toBe(true);
  });

  it('knows the error codes of our triggers', async () => {
    const { id } = await app.prisma.auditLog.findFirstOrThrow();
    const error = await app.prisma.auditLog
      .update({ where: { id }, data: { action: 'changed' } })
      .catch((reason: unknown) => reason);
    expect(sqlStateOf(error)).toBe(SQLSTATE.IMMUTABLE_ROW);
  });

  it('stores every script of the 16 languages', async () => {
    const text = 'Ўзбекча · Кыргызча · हिन्दी · العربية · 中文 · Türkçe · Português · ไทย';
    const [row] = await app.prisma.$queryRaw<{ text: string }[]>`SELECT ${text}::text AS text`;
    expect(row?.text).toBe(text);
  });
});

describe('audit', () => {
  it('links entries in one chain, also when they are written in parallel', async () => {
    const write = (n: number) =>
      app.asSystem(() =>
        app.prisma.inTransaction((tx) => {
          app.get(AuditService).record(tx, { action: 'test.write', entityType: 'test', entityId: String(n) });
          return Promise.resolve();
        }),
      );
    await Promise.all(Array.from({ length: 12 }, (_, n) => write(n)));
    const { checked, breaks } = await app.get(AuditChainService).verify();
    expect(checked).toBeGreaterThanOrEqual(12);
    expect(breaks).toEqual([]);
  });

  it('finds an entry that somebody changed around the trigger, and raises an alarm', async () => {
    const { seq, action } = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'test.write' },
      orderBy: { seq: 'asc' },
    });
    const change = (text: string) =>
      app.prisma.$transaction([
        app.prisma.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_append_only`,
        app.prisma.$executeRaw`UPDATE audit_logs SET action = ${text} WHERE seq = ${seq}`,
        app.prisma.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_append_only`,
      ]);
    await change('test.forged');
    const alarm = jest.spyOn(app.get(MetricsService), 'alert');
    await app.jobs.runCron('audit.verify-chain');
    expect(alarm).toHaveBeenCalledWith(
      'audit.chain-broken',
      expect.objectContaining({ breaks: [{ seq: String(seq), problem: 'HASH_MISMATCH' }] }),
    );
    // With `admin` in the app, the nightly check is recorded for A31 and the owners are mailed (BR-857, BR-858).
    const recorded = await app.prisma.auditLog.findFirst({
      where: { action: 'audit.chain.verify' },
      orderBy: { seq: 'desc' },
    });
    expect(recorded?.after).toMatchObject({ state: 'BROKEN', brokenAtSeq: Number(seq) });
    await app.jobs.drain(['mail.send']);
    await change(action);
    expect((await app.get(AuditChainService).verify()).breaks).toEqual([]);
  });

  it('writes nothing when the transaction fails', async () => {
    const before = await app.prisma.auditLog.count();
    const broken = app.asSystem(() =>
      app.prisma.inTransaction((tx) => {
        app.get(AuditService).record(tx, { action: 'test.lost', entityType: 'test', entityId: null });
        return Promise.reject(new Error('rolled back'));
      }),
    );
    await expect(broken).rejects.toThrow('rolled back');
    expect(await app.prisma.auditLog.count()).toBe(before);
  });
});

describe('settings', () => {
  const reason = { reasonCode: 'OTHER' as const, reasonText: 'Change for the test' };
  const set = <K extends SettingKey>(person: SignedIn, key: K, value: SettingValue<K>) =>
    app.asPerson(person, () =>
      app.prisma.inTransaction((tx) => app.get(SettingsService).set(tx, key, value, reason)),
    );

  it('lets only the owner change them', async () => {
    const key = 'guest.session_ttl_days';
    await expect(set(finance, key, 30)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await set(owner, key, 30);
    const entry = await app.prisma.auditLog.findFirstOrThrow({
      where: { action: 'platform.settings.update' },
      orderBy: { seq: 'desc' },
    });
    expect(entry).toMatchObject({
      entityId: key,
      actorUserId: owner.user.id,
      before: { value: 90 },
      after: { value: 30 },
      reasonText: reason.reasonText,
    });
  });

  it('refuses a value outside its bounds and shows a new one at once', async () => {
    const key = 'guest.session_ttl_days';
    await expect(set(owner, key, 100_000)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await set(owner, key, 60);
    expect(await app.get(SettingsService).get(key)).toBe(60);
    await set(owner, key, 90);
  });

  it('stores a time zone only when PostgreSQL knows it too', async () => {
    const key = 'rewards.unlock.reset_time_zone';
    await expect(set(owner, key, 'US/Pacific-New')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await set(owner, key, 'Asia/Bishkek');
    await set(owner, key, null);
  });

  it('opens a flag for a share of the people, always the same ones', async () => {
    const key = 'viewer_mfa';
    await app.prisma.featureFlag.update({
      where: { key },
      data: { enabled: true, rules: { percentage: 30 } },
    });
    await app.get(SettingsService).forgetFlags();
    const people = Array.from({ length: 400 }, () => crypto.randomUUID());
    const ask = () => Promise.all(people.map((userId) => app.get(SettingsService).flag(key, { userId })));
    const first = await ask();
    expect(await ask()).toEqual(first);
    const share = first.filter(Boolean).length / people.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.4);
  });
  it('reads a flag and its rules through the transaction of the caller, uncached', async () => {
    const key = 'viewer_mfa';
    const settings = app.get(SettingsService);
    await app.prisma.featureFlag.update({ where: { key }, data: { enabled: true, rules: {} } });
    await settings.forgetFlags();
    expect(await settings.flag(key)).toBe(true);
    await app.asSystem(() =>
      app.prisma.inTransaction(async (tx) => {
        await tx.featureFlag.update({
          where: { key },
          data: { rules: { countries: ['KG'], platforms: ['ANDROID'] } },
        });
        // What the transaction wrote, before the commit: the cache of 10 seconds still says yes for everybody.
        expect(await settings.flagInTx(tx, key, { countryCode: 'KG', platform: 'ANDROID' })).toBe(true);
        expect(await settings.flagInTx(tx, key, { countryCode: 'DE', platform: 'ANDROID' })).toBe(false);
        expect(await settings.flagInTx(tx, key, { countryCode: 'KG', platform: 'IOS' })).toBe(false);
        expect(await settings.flag(key)).toBe(true);
      }),
    );
    await app.prisma.featureFlag.update({ where: { key }, data: { enabled: false, rules: {} } });
    await settings.forgetFlags();
  });
});

describe('jobs and events', () => {
  it('delivers an event to every subscriber once, only after the commit', async () => {
    const lost = app.asSystem(() =>
      app.prisma.inTransaction(async (tx) => {
        await app.get(OutboxService).publish(tx, 'guest.merged', event());
        throw new Error('rolled back');
      }),
    );
    await expect(lost).rejects.toThrow('rolled back');
    expect(await app.jobs.waiting('events.handle')).toEqual([]);

    subscriberFails = 2;
    const payload = event();
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(OutboxService).publish(tx, 'guest.merged', payload)),
    );
    const { failed } = await app.jobs.drain(['events.handle']);
    expect(failed).toHaveLength(2);
    expect(heard.map(({ subscriber }) => subscriber).sort()).toEqual(['first', 'second']);
    expect(new Set(heard.map(({ meta }) => meta.eventId)).size).toBe(1);
    expect(heard[0]!.payload).toEqual(payload);
  });

  it('inserts the same logical job once', async () => {
    const data = { webhookEventId: crypto.randomUUID() };
    const enqueue = () => app.get(JobsService).enqueue('webhooks.process', data, { dedupeKey: 'same' });
    const results = await Promise.all([enqueue(), enqueue(), enqueue()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await app.jobs.waiting('webhooks.process')).toEqual([data]);
    await app.prisma.$executeRaw`DELETE FROM pgboss.job WHERE name = 'webhooks.process'`;
  });

  it('runs a job that starts later when its time has come', async () => {
    const emailId = crypto.randomUUID();
    await app
      .get(JobsService)
      .enqueue('mail.send', { emailId }, { startAfter: addMs(app.clock.now(), 10 * MINUTE) });
    expect((await app.jobs.drain(['mail.send'])).completed).toEqual({});
    app.clock.advance(11 * MINUTE);
    const { completed, failed } = await app.jobs.drain(['mail.send']);
    expect((completed['mail.send'] ?? 0) + failed.length).toBeGreaterThan(0);
  });
});

describe('retention', () => {
  it('deletes what is too old and nothing else', async () => {
    const old = addMs(app.clock.now(), -100 * DAY);
    const row = (occurredAt: Date) => ({
      type: 'LOGIN_FAILED' as const,
      severity: 'INFO' as const,
      occurredAt,
    });
    await app.prisma.securityEvent.createMany({
      data: [row(old), row(old), row(addMs(app.clock.now(), -80 * DAY))],
    });
    const guest = app.client();
    const { id } = await guest.call(auth.createGuestSession, { body: {} });
    await app.prisma.guestSession.update({
      where: { id },
      data: { expiresAt: addMs(app.clock.now(), -DAY), createdAt: old },
    });
    const { failed } = await app.jobs.runCron('retention.purge');
    expect(failed).toEqual([]);
    expect(
      await app.prisma.securityEvent.count({
        where: { occurredAt: { lt: addMs(app.clock.now(), -90 * DAY) } },
      }),
    ).toBe(0);
    expect(
      await app.prisma.securityEvent.count({
        where: { occurredAt: { lt: addMs(app.clock.now(), -79 * DAY) } },
      }),
    ).toBe(1);
    expect(await app.prisma.guestSession.count({ where: { id } })).toBe(0);
    // Without the switch of the purge the table stays append-only.
    await expect(app.prisma.securityEvent.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe('secrets and files', () => {
  it('seals credentials, so the database never shows them', async () => {
    const secret = 'made-up-value-for-this-test';
    const vault = app.get(IntegrationVault);
    const reason = { reasonCode: 'TEST' as const, reasonText: 'Vault test' };
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => vault.set(tx, 'test-provider', { api_key: secret }, reason)),
    );
    expect(await vault.get('test-provider')).toEqual({ api_key: secret });
    const row = await app.prisma.integrationCredential.findFirstOrThrow({
      where: { integrationKey: 'test-provider' },
    });
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(Buffer.from(row.ciphertext).toString('latin1')).not.toContain(secret);
    const entry = await app.prisma.auditLog.findFirstOrThrow({ where: { entityId: 'test-provider' } });
    expect(JSON.stringify(entry.after)).not.toContain(secret);
    const sealed = app.get(CryptoService).seal('value', 'place-a');
    expect(app.get(CryptoService).open(sealed, 'place-a')).toBe('value');
    expect(() => app.get(CryptoService).open(sealed, 'place-b')).toThrow();
  });

  it('counts a value sealed with another master key as not set, so it can be entered again', async () => {
    const vault = app.get(IntegrationVault);
    const reason = { reasonCode: 'TEST' as const, reasonText: 'Vault test' };
    const save = (fields: Record<string, string>) =>
      app.asSystem(() => app.prisma.inTransaction((tx) => vault.set(tx, 'test-lost-key', fields, reason)));
    await save({ api_key: 'first', region: 'eu' });
    await app.prisma.integrationCredential.updateMany({
      where: { integrationKey: 'test-lost-key', name: 'api_key' },
      data: { authTag: new Uint8Array(16) },
    });
    expect(await vault.get('test-lost-key')).toEqual({ region: 'eu' });
    await save({ api_key: 'second' });
    expect(await vault.get('test-lost-key')).toEqual({ api_key: 'second', region: 'eu' });
  });

  it('keeps files inside their bucket', async () => {
    const storage = app.get(StorageService);
    const ref = { bucket: 'private' as const, key: 'tests/a.txt' };
    const stored = await storage.put(ref, Readable.from(['one', 'two']), { contentType: 'text/plain' });
    expect(stored.sizeBytes).toBe(6);
    const { body } = await storage.get(ref, { start: 3 });
    expect((await body.toArray()).join('')).toBe('two');
    for (const key of ['../a.txt', 'a/../../b', '/etc/passwd', 'a\\b', 'C:/x', '.hidden', '']) {
      await expect(
        storage.put({ bucket: 'private', key }, Buffer.from('x'), { contentType: 'text/plain' }),
      ).rejects.toThrow();
    }
    await storage.delete(ref);
    expect(await storage.head(ref)).toBeNull();
  });

  it('calls no private address, whatever the name says', async () => {
    const http = app.get(SafeHttpClient);
    const server = createServer((_req, res) => res.end('secret')).listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
    const { port } = server.address() as AddressInfo;
    const urls = [
      `https://127.0.0.1:${port}/`,
      `https://localhost:${port}/`,
      'https://169.254.169.254/latest/meta-data',
      'http://example.com/',
      'file:///etc/passwd',
      'https://[::1]/',
    ];
    for (const url of urls) {
      const allowedHosts = ['127.0.0.1', 'localhost', '169.254.169.254', 'example.com', '[::1]', '::1'];
      await expect(http.request(url, { allowedHosts, timeoutMs: 2_000 })).rejects.toThrow(/not allowed/);
    }
    server.close();
    expect((await app.securityEvents({ type: 'SSRF_BLOCKED' })).length).toBeGreaterThan(0);
  });
});

describe('idempotency keys of staff actions', () => {
  it('runs one command once, also for two clicks at the same time, and gives both the same answer', async () => {
    let runs = 0;
    const once = (key: string, requestHash: string) =>
      app.as(
        {
          kind: 'user',
          userId: finance.user.id,
          sessionId: finance.sessionId,
          deviceId: null,
          status: 'ACTIVE',
          isTestAccount: false,
          emailVerified: true,
          authenticatedAt: app.clock.now(),
          isStaffSession: true,
          mfaVerifiedAt: app.clock.now(),
          roles: ['finance'],
          permissions: [],
        },
        () =>
          app.prisma.inTransaction((tx) =>
            app.get(StaffOperationsService).once(tx, () => Promise.resolve({ refundId: `r-${++runs}` })),
          ),
        { routeId: 'finance.refundPayment', idempotency: { key, requestHash } },
      );
    const key = app.get(CryptoService).newId();
    const answers = await Promise.all([once(key, 'a'.repeat(64)), once(key, 'a'.repeat(64))]);
    expect(answers).toEqual([{ refundId: 'r-1' }, { refundId: 'r-1' }]);
    await expect(once(key, 'b'.repeat(64))).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(await once(app.get(CryptoService).newId(), 'b'.repeat(64))).toEqual({ refundId: 'r-2' });
  });
});

describe('HTTP', () => {
  it('limits requests per address and says when to come back', async () => {
    const { limit } = RATE_LIMITS.outbound;
    const ask = (client: TestClient, name: string) =>
      client.send(auth.forgotPassword, { body: { email: `${name}@example.test` } });
    const client = app.client();
    const answers = [];
    for (let i = 0; i <= limit; i++) answers.push(await ask(client, `nobody-${i}`));
    expect(answers.slice(0, limit).filter(({ status }) => status === 429)).toEqual([]);
    expect(answers[limit]).toMatchObject({ status: 429, body: { error: { code: 'RATE_LIMITED' } } });
    expect(Number(answers[limit]!.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await ask(app.client(), 'other')).status).toBeLessThan(300);
  });

  it('counts viewers behind one mobile address apart, and does not slow down callbacks', async () => {
    const config = app.get(AppConfig);
    const original = config.get.bind(config) as (name: never) => unknown;
    const spy = jest
      .spyOn(config, 'get')
      .mockImplementation(((name: never) => (name === 'THROTTLE_LIMIT' ? 5 : original(name))) as never);
    const ip = '10.99.99.99';
    const people = [await app.make.signedIn({ ip }), await app.make.signedIn({ ip })];
    for (const { client } of people) {
      for (let i = 0; i < 5; i++) expect((await client.send(users.getMe)).status).toBe(200);
    }
    expect((await people[0]!.client.send(users.getMe)).status).toBe(429);
    const unknown = app.client({ ip });
    for (let i = 0; i < 5; i++) expect((await unknown.send(auth.config)).status).toBe(200);
    expect((await unknown.send(auth.config)).status).toBe(429);
    // Our web server renders public pages for everybody from one address.
    const askWith = (token: string) =>
      unknown.send(auth.config, { headers: { [WEB_SERVER_TOKEN_HEADER]: token } });
    expect((await askWith(process.env.WEB_SERVER_TOKEN!)).status).toBe(200);
    expect((await askWith('0'.repeat(64))).status).toBe(429);
    for (let i = 0; i < 10; i++) {
      expect((await unknown.send(webhooks.receiveStripe, { rawBody: '{}' })).status).toBe(503);
    }
    spy.mockRestore();
  });

  it('answers malformed requests with the error envelope', async () => {
    const client = app.client();
    const path = '/api/v1/auth/login';
    const codeOf = async (headers: Record<string, string>, raw: string) => {
      const { status, body } = await client.request('POST', path, { headers, raw });
      return [status, (body as { error: { code: string } }).error.code];
    };
    const json = { 'Content-Type': 'application/json' };
    expect(await codeOf(json, '{"email": ')).toEqual([400, expect.any(String)]);
    expect(await codeOf({ 'Content-Type': 'text/plain' }, 'hello')).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
    expect((await codeOf(json, JSON.stringify({ email: 'x'.repeat(2 * 1024 * 1024) })))[0]).toBe(413);
    expect((await client.request('GET', '/api/v1/admin/approvals/%E0%A4%A')).status).toBe(400);
  });

  it('never shows an internal error', async () => {
    const { client } = await app.make.signedIn();
    const spy = jest
      .spyOn(app.prisma.profile, 'update')
      .mockRejectedValueOnce(new Error('password=hunter2 at db.internal'));
    const answer = await client.send(users.updateMe, { body: { displayName: 'x' } });
    spy.mockRestore();
    expect(answer.status).toBe(500);
    expect(JSON.stringify(answer.body)).not.toMatch(/hunter2|internal\b.*db/);
  });

  it('asks for an idempotency key where a request must not run twice', async () => {
    const { client } = await app.make.staff('owner');
    const params = { approvalId: crypto.randomUUID() };
    const body = { decision: 'REJECT' as const, note: 'Not needed any more' };
    expect((await client.fail(admin.decideApproval, { params, body, idempotencyKey: null })).status).toBe(
      400,
    );
    expect(
      (await client.fail(admin.decideApproval, { params, body, idempotencyKey: 'not-a-uuid' })).status,
    ).toBe(400);
  });

  it('sends security headers and the request id, and allows only our own site', async () => {
    const { headers } = await app.client().send(auth.config);
    expect(headers.get('x-request-id')).toBeTruthy();
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-powered-by')).toBeNull();
    const cors = async (origin: string) =>
      (await app.client().send(auth.config, { headers: { Origin: origin } })).headers.get(
        'access-control-allow-origin',
      );
    expect(await cors('http://web.test')).toBe('http://web.test');
    expect(await cors('http://evil.test')).toBeNull();
  });

  it('reports health', async () => {
    expect(await app.client().call(security.getLiveness)).toEqual({ status: 'ok' });
    expect(await app.client().call(security.getReadiness)).toEqual({ status: 'ok', database: 'ok' });
  });
});
