import { API_PREFIX, routes } from '@platform/contracts';
import type { Product } from '@prisma/client';
import { TestApp, type SignedIn } from '../../../../test/harness';
import { DAY, addMs } from '../../../kernel/util/time';
import { FakeBank, PROVIDER_KEY, coinPack, connectFakeBank } from '../fake-bank.fixture-spec';
import { GatewayHttp } from '../gateway-http';
import { RefundRequestsModule } from './refund-requests.module';

const { monetization: shop, finance, engagement } = routes;
const REASON = { reasonCode: 'SUPPORT_COMPENSATION' as const, reasonText: 'The buyer asked for his money back' };

const bank = new FakeBank();
let app: TestApp;
let pack: Product;
let financeStaff: SignedIn;
beforeAll(async () => {
  app = await TestApp.start({
    imports: [RefundRequestsModule],
    override: (builder) => builder.overrideProvider(GatewayHttp).useValue(bank),
  });
  bank.clock = () => app.clock.now();
  await app.prisma.fxRate.create({
    data: { rateDate: addMs(app.clock.now(), -2 * DAY), currency: 'KGS', usdPerUnit: '0.0115', source: 'test' },
  });
  await connectFakeBank(app);
  pack = await coinPack(app, 500, 35_000);
  financeStaff = await app.make.staff('finance');
});
afterAll(() => app.close());

async function paid(person: SignedIn): Promise<string> {
  const page = await person.client.call(shop.createCoinCheckout, { body: { productId: pack.id } });
  const order = await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: page.id } });
  bank.pay(order.merchantReference);
  const reply = await app.client().request('POST', `${API_PREFIX}/webhooks/payments/${PROVIDER_KEY}`, {
    raw: bank.callback(order.merchantReference),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  expect(reply.status).toBe(200);
  await app.jobs.drain(['webhooks.process']);
  return (await app.prisma.checkoutSession.findUniqueOrThrow({ where: { id: page.id } })).paymentId!;
}

async function request(person: SignedIn, paymentId: string) {
  return person.client.call(engagement.createTicket, {
    body: {
      category: 'PAYMENT',
      subject: 'Refund please',
      body: 'I bought the coins by mistake and want my money back.',
      relatedTo: { type: 'PAYMENT', id: paymentId },
      attachmentIds: [],
    },
  });
}

describe('refund requests', () => {
  it('lists a request with the figures of the refund preview, and a refund takes it off the list', async () => {
    const person = await app.make.signedIn({ platform: 'WEB', countryCode: 'KG' });
    const paymentId = await paid(person);
    const ticket = await request(person, paymentId);
    const page = await financeStaff.client.call(finance.listRefundRequests, { query: {} });
    const item = page.items.find(({ id }) => id === ticket.id)!;
    const preview = await financeStaff.client.call(finance.getRefundPreview, { params: { paymentId } });
    expect(item).toMatchObject({
      reference: ticket.reference,
      user: { id: person.user.id },
      payment: { id: paymentId, gross: { amountMinor: 35_000, currency: 'KGS' } },
      reason: 'I bought the coins by mistake and want my money back.',
      coinsLeft: 500,
      eligibility: preview.eligibility,
    });
    await financeStaff.client.call(finance.refundPayment, {
      params: { paymentId },
      body: { previewToken: preview.previewToken!, ticketId: ticket.id, ...REASON },
    });
    const after = await financeStaff.client.call(finance.listRefundRequests, { query: {} });
    expect(after.items.map(({ id }) => id)).not.toContain(ticket.id);
    // A colleague's sheet from before the refund: the person is never told no while the money goes back.
    const stale = await financeStaff.client.fail(finance.declineRefundRequest, {
      params: { ticketId: ticket.id },
      body: { message: 'We cannot refund this purchase.', ...REASON },
    });
    expect(stale.code).toBe('INVALID_STATE');
    expect(await app.prisma.supportTicket.findUniqueOrThrow({ where: { id: ticket.id }, select: { status: true } })).toEqual({
      status: 'OPEN',
    });
  });

  it('pages the open requests oldest first', async () => {
    const person = await app.make.signedIn({ platform: 'WEB', countryCode: 'KG' });
    const first = await request(person, await paid(person));
    app.clock.advance(1000);
    const second = await request(person, await paid(person));
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await financeStaff.client.call(finance.listRefundRequests, { query: { limit: 1, ...(cursor ? { cursor } : {}) } });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen.filter((id) => id === first.id || id === second.id)).toEqual([first.id, second.id]);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('declines with a text to the person, an audit row, and never for the own payment', async () => {
    const person = await app.make.signedIn({ platform: 'WEB', countryCode: 'KG' });
    const ticket = await request(person, await paid(person));
    const params = { ticketId: ticket.id };
    const body = { message: 'The coins of this purchase were already spent.', ...REASON };
    const declined = await financeStaff.client.call(finance.declineRefundRequest, { params, body });
    expect(declined.id).toBe(ticket.id);
    const mine = await person.client.call(engagement.getTicket, { params });
    expect(mine.status).toBe('RESOLVED');
    expect(mine.messages.at(-1)).toMatchObject({ author: 'STAFF', body: body.message });
    const mail = await app.prisma.emailOutbox.findMany({ where: { templateKey: 'support.reply', userId: person.user.id } });
    expect(mail).toHaveLength(1);
    const audit = await app.prisma.auditLog.findMany({ where: { entityId: ticket.id }, select: { action: true, reasonCode: true } });
    expect(audit).toEqual([{ action: 'finance.refund-request.decline', reasonCode: 'SUPPORT_COMPENSATION' }]);
    expect((await financeStaff.client.fail(finance.declineRefundRequest, { params, body })).code).toBe('INVALID_STATE');

    const own = await app.make.signIn(financeStaff.user, { platform: 'WEB', countryCode: 'KG' }, true);
    const ownTicket = await request(own, await paid(own));
    const self = await financeStaff.client.fail(finance.declineRefundRequest, { params: { ticketId: ownTicket.id }, body });
    expect(self.code).toBe('SELF_TARGET_FORBIDDEN');
    const support = await app.make.staff('support_agent');
    expect((await support.client.fail(finance.listRefundRequests, { query: {} })).status).toBe(403);
  });
});
