import { routes } from '@platform/contracts';
import { TestApp, type SignedIn } from '../../../test/harness';
import { publishSeries, type SeriesRows } from '../engagement/catalog-rows.fixture-spec';
import { MailTemplates } from '../../kernel/mail/mail.templates';
import { ModerationModule } from './moderation.module';

const { auth, engagement, moderation, admin } = routes;
const UNKNOWN = '01890000-0000-7000-8000-000000000000';
const FACTS = 'The episode shows a scene that breaks the rules of the platform.';

let app: TestApp;
let title: SeriesRows;
let producer: SignedIn;
let moderator: SignedIn;
let colleague: SignedIn;
let agent: SignedIn;
beforeAll(async () => {
  app = await TestApp.start({ imports: [ModerationModule] });
  title = await publishSeries(app, { titles: { 'en-US': 'Ash Rank' }, episodes: 6 });
  producer = await app.make.signedIn({ displayName: 'Producer' });
  await app.prisma.series.update({ where: { id: title.id }, data: { ownerUserId: producer.user.id } });
  moderator = await app.make.staff('moderator');
  colleague = await app.make.staff('moderator');
  agent = await app.make.staff('support_agent');
});
afterAll(() => app.close());

async function guest() {
  const client = app.client();
  client.guestToken = (await client.call(auth.createGuestSession, { body: {} })).token;
  return client;
}

const auditOf = (entityId: string) =>
  app.prisma.auditLog.findMany({ where: { entityId }, orderBy: { seq: 'asc' }, select: { action: true, actorUserId: true } });
const mails = (template: string) => app.prisma.emailOutbox.findMany({ where: { templateKey: template } });

describe('reports from the player menu', () => {
  it('answers a guest with a number, and a second press is the same report', async () => {
    const client = await guest();
    const body = { targetType: 'EPISODE' as const, targetId: title.episodeIds[0]!, category: 'QUALITY' as const };
    const first = await client.call(engagement.createReport, { body });
    expect(first).toMatchObject({ targetType: 'EPISODE', category: 'QUALITY', state: 'RECEIVED', outcome: null });
    expect(first.reference).toMatch(/^R-[0-9A-F]{6}$/);
    expect(first.targetTitle).toContain('Ash Rank');
    const again = await client.call(engagement.createReport, { body: { ...body, description: 'Still blurry' } });
    expect(again.id).toBe(first.id);
    expect(await app.prisma.report.count({ where: { episodeId: body.targetId } })).toBe(1);
    expect((await client.call(engagement.listReports, { query: {} })).items.map(({ id }) => id)).toEqual([first.id]);
  });

  it('puts reports on one target into one case, as urgent as the worst', async () => {
    const targetId = title.episodeIds[1]!;
    await (await guest()).call(engagement.createReport, { body: { targetType: 'EPISODE', targetId, category: 'SPAM' } });
    const { client } = await app.make.signedIn();
    await client.call(engagement.createReport, { body: { targetType: 'EPISODE', targetId, category: 'COPYRIGHT' } });
    const cases = await app.prisma.moderationCase.findMany({ where: { episodeId: targetId } });
    expect(cases).toHaveLength(1);
    expect(cases[0]!.priority).toBe('P1');
    const reports = await app.prisma.report.findMany({ where: { episodeId: targetId } });
    expect(reports.every((report) => report.moderationCaseId === cases[0]!.id && report.status === 'LINKED')).toBe(true);
    // P1: 24 hours, earlier than five working days.
    expect(cases[0]!.slaDueAt.getTime() - app.clock.now().getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('refuses an unknown target and an eleventh report of the day', async () => {
    const client = app.client();
    const session = await client.call(auth.createGuestSession, { body: {} });
    client.guestToken = session.token;
    const unknown = await client.fail(engagement.createReport, {
      body: { targetType: 'EPISODE', targetId: UNKNOWN, category: 'SPAM' },
    });
    expect(unknown.status).toBe(404);
    // Ten reports of the last day, written directly: the form rate limit of the route would stop a loop of requests first.
    const others = await Promise.all(Array.from({ length: 10 }, () => app.make.user()));
    await app.prisma.report.createMany({
      data: others.map((person) => ({
        reporterGuestSessionId: session.id,
        targetType: 'USER' as const,
        targetUserId: person.id,
        category: 'SPAM' as const,
        priority: 'P3' as const,
        slaDueAt: app.clock.now(),
        createdAt: app.clock.now(),
      })),
    });
    const limit = await client.fail(engagement.createReport, {
      body: { targetType: 'SERIES', targetId: title.id, category: 'SPAM' },
    });
    expect(limit.code).toBe('REPORT_LIMIT');
    expect(limit.details).toEqual({ retryAfterSeconds: 24 * 60 * 60 });
  });
});

describe('moderation queue', () => {
  let caseId: string;
  let reporter: SignedIn;
  beforeAll(async () => {
    reporter = await app.make.signedIn();
    await reporter.client.call(engagement.createReport, {
      body: { targetType: 'EPISODE', targetId: title.episodeIds[2]!, category: 'HATE', description: 'Insults' },
    });
    await (await guest()).call(engagement.createReport, {
      body: { targetType: 'EPISODE', targetId: title.episodeIds[2]!, category: 'HARASSMENT' },
    });
    caseId = (await app.prisma.moderationCase.findFirstOrThrow({ where: { episodeId: title.episodeIds[2]! } })).id;
  });

  it('lists the most urgent first with counts from the reports, for moderators only', async () => {
    const page = await moderator.client.call(moderation.listCases, { query: { status: ['OPEN', 'IN_REVIEW'] } });
    const priorities = page.items.map(({ priority }) => priority);
    expect(priorities).toEqual([...priorities].sort());
    const item = page.items.find(({ id }) => id === caseId)!;
    expect(item).toMatchObject({ priority: 'P2', status: 'OPEN', reportCount: 2, assignedTo: null, isOverdue: false });
    expect(item.categories.map(({ category }) => category).sort()).toEqual(['HARASSMENT', 'HATE']);
    const hate = await moderator.client.call(moderation.listCases, { query: { category: ['HATE'] } });
    expect(hate.items.map(({ id }) => id)).toEqual([caseId]);
    expect((await agent.client.fail(moderation.listCases, { query: {} })).status).toBe(403);
    expect((await reporter.client.fail(moderation.listCases, { query: {} })).status).toBe(403);
  });

  it('shows the owner and the reports, without naming the reporters', async () => {
    const detail = await moderator.client.call(moderation.getCase, { params: { caseId } });
    expect(detail.owner).toMatchObject({ user: { id: producer.user.id }, priorDecisions: 0, activeStrikes: 0 });
    expect(detail.reports).toHaveLength(2);
    expect(detail.reports.map(({ reporter }) => reporter.kind).sort()).toEqual(['GUEST', 'USER']);
    expect(detail.isProtected).toBe(false);
    const reports = await moderator.client.call(moderation.listReports, { query: { caseId } });
    expect(reports.items).toHaveLength(2);
  });

  it('assigns, decides a warning with reasons and reverses it, each with an audit row', async () => {
    const taken = await moderator.client.call(moderation.assignCase, {
      params: { caseId },
      body: { assigneeId: moderator.user.id },
    });
    expect(taken).toMatchObject({ status: 'IN_REVIEW', assignedTo: { id: moderator.user.id } });
    const bad = await moderator.client.fail(moderation.assignCase, {
      params: { caseId },
      body: { assigneeId: agent.user.id },
    });
    expect(bad.status).toBe(422);
    const removal = await moderator.client.fail(moderation.decideCase, {
      params: { caseId },
      body: { action: 'REMOVE', confirmIrreversible: true, ground: 'Guidelines 4.2', facts: FACTS },
    });
    expect(removal.code).toBe('FEATURE_DISABLED');
    const decided = await moderator.client.call(moderation.decideCase, {
      params: { caseId },
      body: { action: 'WARN', ground: 'Guidelines 4.2: hate', facts: FACTS },
    });
    expect(decided).toMatchObject({
      status: 'DECIDED',
      decisionAction: 'WARN',
      statement: { action: 'WARN', ground: 'Guidelines 4.2: hate', facts: FACTS, automated: false },
      decidedBy: { id: moderator.user.id },
    });
    expect(decided.statement!.appealDeadlineAt).not.toBeNull();
    // BR-1313: the producer is told, with the rule, the facts and the deadline to object.
    const render = app.nest.get(MailTemplates).get('moderation.decision')!;
    const toOwner = async () =>
      (await mails('moderation.decision')).filter(({ userId }) => userId === producer.user.id);
    const [warned] = await toOwner();
    expect(warned!.params).toEqual({ actionId: decided.actions.find(({ action }) => action === 'WARN')!.id });
    const asSent = (row: NonNullable<typeof warned>) =>
      render({ id: row.id, userId: row.userId, toEmail: row.toEmail, locale: 'ru', params: row.params as Record<string, unknown> });
    const warningMail = await asSent(warned!);
    expect(warningMail!.text).toContain('Guidelines 4.2: hate');
    expect(warningMail!.text).toContain(FACTS);
    expect(warningMail!.text).toContain('Ash Rank');
    expect((await reporter.client.call(engagement.listReports, { query: {} })).items[0]).toMatchObject({
      state: 'DECIDED',
      outcome: 'ACTION_TAKEN',
    });
    const twice = await moderator.client.fail(moderation.decideCase, {
      params: { caseId },
      body: { action: 'NONE', ground: 'No breach', facts: FACTS },
    });
    expect(twice.code).toBe('INVALID_STATE');
    const warning = decided.actions.find(({ action }) => action === 'WARN')!;
    const reversed = await colleague.client.call(moderation.reverseAction, {
      params: { caseId },
      body: { actionId: warning.id, facts: 'The warning was given by mistake, the scene is allowed.' },
    });
    expect(reversed.decisionAction).toBe('RESTORE');
    const sent = await toOwner();
    expect(sent).toHaveLength(2);
    // A warning withdrawn before its mail went out is not sent; the withdrawal is.
    expect(await asSent(warned!)).toBeNull();
    expect((await asSent(sent.find(({ id }) => id !== warned!.id)!))!.text).toContain('The warning was given by mistake');
    expect(reversed.actions.map(({ action, reversedAt }) => [action, reversedAt !== null])).toEqual([
      ['WARN', true],
      ['RESTORE', false],
    ]);
    expect((await auditOf(caseId)).map(({ action }) => action)).toEqual([
      'moderation.case.assign',
      'moderation.case.decide.warn',
      'moderation.case.reverse',
    ]);
    const owner = await moderator.client.call(moderation.getCase, { params: { caseId } });
    expect(owner.owner!.priorDecisions).toBe(0);
  });

  it('closes a case without a breach and tells the reporter of P0 to P2', async () => {
    const person = await app.make.signedIn();
    await person.client.call(engagement.createReport, {
      body: { targetType: 'EPISODE', targetId: title.episodeIds[3]!, category: 'VIOLENCE' },
    });
    const { id } = await app.prisma.moderationCase.findFirstOrThrow({ where: { episodeId: title.episodeIds[3]! } });
    const closed = await moderator.client.call(moderation.decideCase, {
      params: { caseId: id },
      body: { action: 'NONE', ground: 'No breach', facts: 'The scene is within the rating of the series.' },
    });
    expect(closed).toMatchObject({ status: 'CLOSED', decisionAction: 'NONE' });
    expect(closed.closedAt).not.toBeNull();
    expect(await app.prisma.report.findMany({ where: { moderationCaseId: id }, select: { status: true } })).toEqual([
      { status: 'REJECTED' },
    ]);
    expect((await person.client.call(engagement.listReports, { query: {} })).items[0]!.outcome).toBe('NO_VIOLATION');
  });

  it('never lets a moderator decide about their own content', async () => {
    await app.prisma.series.update({ where: { id: title.id }, data: { ownerUserId: moderator.user.id } });
    try {
      await (await guest()).call(engagement.createReport, {
        body: { targetType: 'EPISODE', targetId: title.episodeIds[4]!, category: 'SPAM' },
      });
      const { id } = await app.prisma.moderationCase.findFirstOrThrow({ where: { episodeId: title.episodeIds[4]! } });
      const own = await moderator.client.fail(moderation.decideCase, {
        params: { caseId: id },
        body: { action: 'WARN', ground: 'Spam', facts: FACTS },
      });
      expect(own.code).toBe('SELF_TARGET_FORBIDDEN');
    } finally {
      await app.prisma.series.update({ where: { id: title.id }, data: { ownerUserId: producer.user.id } });
    }
  });
});

describe('support tickets', () => {
  const ticket = { category: 'TECHNICAL' as const, subject: 'Video stops', body: 'The video stops after ten seconds.' };

  it('needs an address without an account and confirms by e-mail', async () => {
    const client = app.client();
    expect((await client.fail(engagement.createTicket, { body: ticket })).status).toBe(422);
    const created = await client.call(engagement.createTicket, { body: { ...ticket, contactEmail: 'viewer@example.test' } });
    expect(created).toMatchObject({ status: 'OPEN', category: 'TECHNICAL' });
    expect(created.reference).toMatch(/^T-[2-9A-Z]{6}$/);
    const sent = (await mails('support.ticket-received')).filter(({ toEmail }) => toEmail === 'viewer@example.test');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.params).toEqual({ ticketId: created.id });
    // The public form takes any address: the receipt names only the number, never the text the sender typed.
    const receipt = app.nest.get(MailTemplates).get('support.ticket-received')!;
    const mail = { id: sent[0]!.id, toEmail: 'viewer@example.test', params: { ticketId: created.id } };
    const anonymous = await receipt({ ...mail, userId: null, locale: 'ru' });
    expect(anonymous!.text).toContain(created.reference);
    expect(anonymous!.text).not.toContain(ticket.subject);
    const person = await app.make.signedIn();
    const own = await person.client.call(engagement.createTicket, { body: ticket });
    const signedIn = await receipt({ ...mail, params: { ticketId: own.id }, userId: person.user.id, locale: 'en' });
    expect(signedIn!.text).toContain(ticket.subject);
  });

  it('keeps a ticket private to its person and shows no internal notes', async () => {
    const person = await app.make.signedIn();
    const other = await app.make.signedIn();
    const created = await person.client.call(engagement.createTicket, { body: ticket });
    const params = { ticketId: created.id };
    expect((await other.client.fail(engagement.getTicket, { params })).status).toBe(404);

    const found = await agent.client.call(admin.listTickets, { query: { q: created.reference } });
    expect(found.items.map(({ id }) => id)).toEqual([created.id]);
    expect(found.items[0]!.user!.id).toBe(person.user.id);
    await agent.client.call(admin.replyTicket, { params, body: { body: 'Checked the logs: CDN issue.', isInternal: true } });
    const answered = await agent.client.call(admin.replyTicket, {
      params,
      body: { body: 'Please update the app and try again.', isInternal: false },
    });
    expect(answered.status).toBe('PENDING_USER');
    expect(answered.assignee).toMatchObject({ id: agent.user.id });
    expect(answered.messages.map(({ isInternal }) => isInternal)).toEqual([true, false]);
    const mine = await person.client.call(engagement.getTicket, { params });
    expect(mine.messages.map(({ author, body }) => [author, body])).toEqual([
      ['USER', ticket.body],
      ['STAFF', 'Please update the app and try again.'],
    ]);
    const replies = await mails('support.reply');
    expect(replies.filter(({ userId }) => userId === person.user.id)).toHaveLength(1);
    expect((await auditOf(created.id)).map(({ action }) => action)).toEqual(['support.ticket.note', 'support.ticket.reply']);

    await person.client.call(engagement.replyToTicket, { params, body: { body: 'It works now.', attachmentIds: [] } });
    expect((await agent.client.call(admin.getTicket, { params })).status).toBe('OPEN');
    const closed = await agent.client.call(admin.updateTicket, { params, body: { status: 'CLOSED' } });
    expect(closed.closedAt).not.toBeNull();
    const late = await person.client.fail(engagement.replyToTicket, { params, body: { body: 'Hello?', attachmentIds: [] } });
    expect(late.code).toBe('INVALID_STATE');
    expect((await moderator.client.fail(admin.listTickets, { query: {} })).status).toBe(403);
  });

  it('accepts a payment only of the sender as the subject', async () => {
    const person = await app.make.signedIn();
    const foreign = await person.client.fail(engagement.createTicket, {
      body: { ...ticket, category: 'PAYMENT', relatedTo: { type: 'PAYMENT', id: UNKNOWN } },
    });
    expect(foreign.status).toBe(404);
  });
});

describe('copyright notices', () => {
  const notice = {
    claimantName: 'Studio Rights LLC',
    claimantEmail: 'rights@example.test',
    claimantContact: 'Bishkek, Chui 1, +996 555 000 000',
    workDescription: 'Our film "Mountain" is copied in this episode.',
    targetUrls: ['https://example.test/watch/1'],
    signature: 'Aida Bekova',
    goodFaithStatement: true as const,
    accuracyStatement: true as const,
  };

  it('takes a notice without an account and shows it to copyright staff with its deadline', async () => {
    const receipt = await app.client().call(moderation.submitNotice, { body: notice });
    expect(receipt.reference).toMatch(/^C-[0-9A-F]{6}$/);
    expect(await mails('moderation.notice-received')).toHaveLength(1);
    const incomplete = await app.client().fail(moderation.submitNotice, {
      body: { ...notice, accuracyStatement: false as never },
    });
    expect(incomplete.status).toBe(422);
    const page = await moderator.client.call(moderation.listNotices, { query: {} });
    const item = page.items.find(({ reference }) => reference === receipt.reference)!;
    expect(item).toMatchObject({ kind: 'NOTICE', status: 'RECEIVED', missing: [], claimantName: notice.claimantName });
    expect(Date.parse(item.actionDueAt!) - Date.parse(receipt.receivedAt)).toBe(24 * 60 * 60 * 1000);
    const detail = await moderator.client.call(moderation.getNotice, { params: { noticeId: item.id } });
    expect(detail).toMatchObject({ claimantEmail: notice.claimantEmail, signature: notice.signature, strike: null });
    expect(new Date(detail.retainUntil).getUTCFullYear()).toBe(new Date(receipt.receivedAt).getUTCFullYear() + 3);
    expect((await agent.client.fail(moderation.listNotices, { query: {} })).status).toBe(403);
  });
});
