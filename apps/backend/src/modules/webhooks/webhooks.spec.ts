import { routes } from '@platform/contracts';
import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { TestApp } from '../../../test/harness';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../kernel/clock/clock';
import { PermanentJobError } from '../../kernel/jobs/job-handler';
import { WebhooksModule } from './webhooks.module';
import { WebhooksService } from './webhooks.service';
import {
  WebhookHandlers,
  type StoredWebhookEvent,
  type VerifiedWebhook,
  type WebhookHandler,
  type WebhookRequest,
} from './webhooks.types';

const api = routes.webhooks;
const SECRET = 'whsec_made_up_for_this_test';
const processed: StoredWebhookEvent[] = [];
let failures: Error[] = [];

/** The signature scheme of Stripe, with a test key. `billing` brings the real handler. */
@Injectable()
class SignedHandler implements WebhookHandler, OnModuleInit {
  readonly source = 'STRIPE';
  constructor(
    private readonly handlers: WebhookHandlers,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }
  status() {
    return 'SANDBOX' as const;
  }
  verify({ rawBody, headers }: WebhookRequest): Promise<VerifiedWebhook> {
    const fields = new Map(
      String(headers['stripe-signature'])
        .split(',')
        .map((item) => item.split('=') as [string, string]),
    );
    const age = Math.abs(this.clock.now().getTime() / 1000 - Number(fields.get('t')));
    const expected = createHmac('sha256', SECRET)
      .update(`${fields.get('t')}.`)
      .update(rawBody)
      .digest();
    const sent = Buffer.from(fields.get('v1') ?? '', 'hex');
    if (!(age <= 300) || sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
      return Promise.reject(new AppError('WEBHOOK_SIGNATURE_INVALID'));
    }
    const { id, type } = JSON.parse(rawBody.toString()) as { id: string; type: string };
    return Promise.resolve({
      providerKey: '',
      providerEventId: id,
      eventType: type,
      environment: 'SANDBOX',
      isTest: true,
    });
  }
  process(event: StoredWebhookEvent) {
    const failure = failures.shift();
    if (failure) return Promise.reject(failure);
    processed.push(event);
    return Promise.resolve(event.eventType === 'ping' ? ('IGNORED' as const) : ('PROCESSED' as const));
  }
}
/** An AI provider that does not sign its callbacks, so they are only hints. */
@Injectable()
class HintHandler implements WebhookHandler, OnModuleInit {
  readonly source = 'AI_PROVIDER';
  readonly hints: (string | null)[] = [];
  constructor(private readonly handlers: WebhookHandlers) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }
  status(providerKey?: string | null) {
    return providerKey === 'hints' ? ('ACTIVE' as const) : ('AWAITING_CONFIGURATION' as const);
  }
  acknowledge({ rawBody, query }: WebhookRequest) {
    this.hints.push(query.get('token'));
    const { challenge } = JSON.parse(rawBody.toString()) as { challenge?: string };
    return Promise.resolve(challenge ? { challenge } : {});
  }
  verify(): Promise<VerifiedWebhook> {
    return Promise.reject(new Error('Never called'));
  }
  process(): Promise<'IGNORED'> {
    return Promise.reject(new Error('Never called'));
  }
}
@Module({ imports: [WebhooksModule], providers: [SignedHandler, HintHandler] })
class FakeProvidersModule {}

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start({ imports: [FakeProvidersModule] });
});
afterAll(() => app.close());
beforeEach(() => {
  processed.length = 0;
  failures = [];
});

let count = 0;
function callback(type = 'checkout.session.completed', at = app.clock.now()) {
  // Spaces and the order of the fields must survive: the signature covers the exact bytes.
  const rawBody = `{ "id": "evt_${++count}",  "type": "${type}", "text": "Оплата прошла" }`;
  const time = Math.floor(at.getTime() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${time}.${rawBody}`).digest('hex');
  return {
    rawBody,
    id: `evt_${count}`,
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${time},v1=${signature}` },
  };
}
const stateOf = async (id: string) =>
  (
    await app.prisma.webhookEvent.findFirstOrThrow({
      where: { providerEventId: id },
      include: { state: true },
    })
  ).state!;

describe('webhook intake', () => {
  it('stores the exact bytes, answers at once and processes in a job', async () => {
    const { id, ...request } = callback();
    expect(await app.client().call(api.receiveStripe, request)).toEqual({ received: true });
    expect(processed).toEqual([]);
    expect((await stateOf(id)).status).toBe('RECEIVED');
    await app.jobs.drain();
    expect(processed.map(({ rawBody }) => rawBody)).toEqual([request.rawBody]);
    expect(await stateOf(id)).toMatchObject({ status: 'PROCESSED', attempts: 1, lastError: null });
    const { headers, isTest } = await app.prisma.webhookEvent.findFirstOrThrow({
      where: { providerEventId: id },
    });
    expect(Object.keys(headers as object).sort()).toEqual(['content-type', 'stripe-signature', 'user-agent']);
    expect(isTest).toBe(true);
  });

  it('processes an event once, however often and however parallel it arrives', async () => {
    const { id, ...request } = callback();
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => app.client().send(api.receiveStripe, request)),
    );
    expect(answers.map(({ status }) => status)).toEqual(Array(8).fill(200));
    await app.jobs.drain();
    expect(await app.client().call(api.receiveStripe, request)).toEqual({ received: true });
    await app.jobs.drain();
    expect(processed.map(({ providerEventId }) => providerEventId)).toEqual([id]);
  });

  it('refuses and does not store a forged, changed or old callback', async () => {
    const { id, rawBody, headers } = callback();
    const forged = await app
      .client()
      .fail(api.receiveStripe, { rawBody: rawBody.replace('completed', 'expired'), headers });
    expect(forged).toMatchObject({ status: 400, code: 'WEBHOOK_SIGNATURE_INVALID' });
    expect((await app.client().fail(api.receiveStripe, { rawBody })).code).toBe('WEBHOOK_SIGNATURE_INVALID');
    const old = callback('x', new Date(app.clock.now().getTime() - 301_000));
    expect(
      (await app.client().fail(api.receiveStripe, { rawBody: old.rawBody, headers: old.headers })).code,
    ).toBe('WEBHOOK_SIGNATURE_INVALID');
    expect(await app.prisma.webhookEvent.count({ where: { providerEventId: { in: [id, old.id] } } })).toBe(0);
    expect(await app.securityEvents({ type: 'WEBHOOK_REJECTED' })).toHaveLength(3);
    // The forged copy did not block the real one.
    expect(await app.client().call(api.receiveStripe, { rawBody, headers })).toEqual({ received: true });
    await app.jobs.drain();
    expect((await stateOf(id)).status).toBe('PROCESSED');
  });

  it('tries again after a failure', async () => {
    const { id, ...request } = callback();
    failures = [new Error('provider API timed out'), new Error('provider API timed out')];
    await app.client().call(api.receiveStripe, request);
    const { failed } = await app.jobs.drain();
    expect(failed).toHaveLength(2);
    expect(await stateOf(id)).toMatchObject({ status: 'PROCESSED', attempts: 3 });
  });

  it('gives up after the last attempt, raises a dead letter and can be replayed', async () => {
    const { id, ...request } = callback();
    failures = Array.from({ length: 20 }, () => new Error('still broken'));
    await app.client().call(api.receiveStripe, request);
    await app.jobs.drain();
    const state = await stateOf(id);
    expect(state).toMatchObject({
      status: 'DEAD',
      attempts: 9,
      lastError: 'still broken',
      nextAttemptAt: null,
    });
    const dead = await app.prisma.deadLetterJob.findFirstOrThrow({
      where: { entityId: state.webhookEventId },
    });
    expect(dead).toMatchObject({
      queue: 'webhooks.process',
      entityType: 'webhook_event',
      status: 'OPEN',
      errorMessage: 'still broken',
    });

    failures = [];
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(WebhooksService).replay(tx, state.webhookEventId)),
    );
    await app.jobs.drain();
    expect((await stateOf(id)).status).toBe('PROCESSED');
    const again = app.asSystem(() =>
      app.prisma.inTransaction((tx) => app.get(WebhooksService).replay(tx, state.webhookEventId)),
    );
    await expect(again).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('does not repeat what can never work', async () => {
    const { id, ...request } = callback();
    failures = [new PermanentJobError('ORDER_UNKNOWN', 'This order does not exist')];
    await app.client().call(api.receiveStripe, request);
    await app.jobs.drain();
    expect(await stateOf(id)).toMatchObject({ status: 'DEAD', attempts: 1 });
  });

  it('marks events that mean nothing to us', async () => {
    const { id, ...request } = callback('ping');
    await app.client().call(api.receiveStripe, request);
    await app.jobs.drain();
    expect((await stateOf(id)).status).toBe('IGNORED');
  });

  it('only acknowledges a hint and the check of an address', async () => {
    const token = 'a'.repeat(24);
    const params = { providerKey: 'hints' };
    const before = await app.prisma.webhookEvent.count();
    expect(
      await app.client().call(api.receiveAiProvider, { params, query: { token }, rawBody: '{}' }),
    ).toEqual({ received: true });
    expect(
      await app.client().call(api.receiveAiProvider, { params, rawBody: '{"challenge":"abc"}' }),
    ).toEqual({ received: true, challenge: 'abc' });
    expect(app.get(HintHandler).hints).toEqual([token, null]);
    expect(await app.prisma.webhookEvent.count()).toBe(before);
  });

  it('says which integration is not configured', async () => {
    const waiting = async (call: Promise<{ code: string; status: number; details: unknown }>) => {
      const { code, status, details } = await call;
      return [status, code, (details as { integration: string }).integration];
    };
    const client = app.client();
    const code = 'INTEGRATION_AWAITING_CONFIGURATION';
    expect(await waiting(client.fail(api.receiveGooglePlay, { rawBody: '{}' }))).toEqual([
      503,
      code,
      'google_play_rtdn',
    ]);
    expect(
      await waiting(
        client.fail(api.receivePaymentGateway, { params: { providerKey: 'some-bank' }, rawBody: 'x=1' }),
      ),
    ).toEqual([503, code, 'some-bank']);
    expect(
      await waiting(client.fail(api.receiveAiProvider, { params: { providerKey: 'kling' }, rawBody: '{}' })),
    ).toEqual([503, code, 'kling']);
    for (const network of ['admob', 'gam-web', 'applixir'] as const) {
      expect(
        (await waiting(client.fail(api.receiveAdVerification, { params: { network } }))).slice(0, 2),
      ).toEqual([503, code]);
    }
  });
});
