import { routes } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { HOUR, addMs } from '../../../kernel/util/time';
import { CatalogReadService } from '../../catalog/catalog-read.service';
import { GatesService } from '../../studio-core/gates.service';
import { UploadedEpisodes } from './uploaded-episode.fixture-spec';

const { admin, studio } = routes;

let uploads: UploadedEpisodes;
beforeAll(async () => {
  uploads = await UploadedEpisodes.start();
});
afterAll(() => uploads.app.close());

const gatesOf = async (episodeId: string) =>
  Object.fromEntries((await uploads.review(episodeId)).gates.map(({ gate, state }) => [gate, state]));

describe('the way of an uploaded episode', () => {
  it('stays closed while gate G6 is missing (TV-32)', async () => {
    const { creator, manager } = uploads;
    const episodeId = await uploads.episode();
    await uploads.settle();
    await creator.client.call(admin.submitEpisode, { params: { episodeId } });
    const review = await uploads.review(episodeId);
    expect(review.blockers).toEqual([{ gate: 'G6_RIGHTS', message: expect.any(String) }]);

    const error = await manager.client.fail(admin.publishEpisode, {
      params: { episodeId },
      body: { contentHash: review.contentHash, trackIds: [] },
    });
    expect(error).toMatchObject({
      status: 409,
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G6_RIGHTS' },
    });
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'READY_FOR_REVIEW', publishedAt: null });
    expect(await uploads.approvals(episodeId)).toEqual(['G5_AUTOMATED_QC']);
  });

  it('becomes visible after G5, G6 and G8, and a new master voids G5 and G8', async () => {
    const { app, creator, manager } = uploads;
    const series = await uploads.series({ posterAssetId: await uploads.poster() });
    const params = { seriesId: series.id };
    const episodeId = await uploads.ready({ seriesId: series.id });
    expect(await manager.client.fail(admin.publishSeries, { params })).toMatchObject({
      code: 'GATE_NOT_PASSED',
    });
    expect(await gatesOf(episodeId)).toMatchObject({
      G1_SCRIPT: 'NOT_REQUIRED',
      G5_AUTOMATED_QC: 'APPROVED',
      G6_RIGHTS: 'APPROVED',
      G8_PUBLICATION: 'MISSING',
    });

    const published = await uploads.publish(episodeId);
    expect(published.episode).toMatchObject({ status: 'PUBLISHED', audioLanguages: ['en-US'] });
    expect(published.gates.at(-1)).toMatchObject({
      state: 'APPROVED',
      decidedBy: { id: manager.user.id },
    });
    const isVisible = async () =>
      (await app.get(CatalogReadService).episodesByIds([episodeId], 'en-US')).has(episodeId);
    // Viewers reach an episode through its series.
    expect(await isVisible()).toBe(false);
    expect(await manager.client.call(admin.publishSeries, { params })).toMatchObject({
      status: 'PUBLISHED',
      publishedEpisodeCount: 1,
      languages: ['en-US'],
    });
    expect(await isVisible()).toBe(true);

    await uploads.cut(episodeId);
    expect(await uploads.approvals(episodeId)).toEqual(['G6_RIGHTS']);
    // Nobody approved what viewers would get now.
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'UNPUBLISHED' });
    expect(await isVisible()).toBe(false);

    const { contentHash } = await uploads.review(episodeId);
    const body = { contentHash, trackIds: [] };
    expect(await manager.client.fail(admin.publishEpisode, { params: { episodeId }, body })).toMatchObject({
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G5_AUTOMATED_QC' },
    });
    await uploads.settle();
    await creator.client.call(admin.submitEpisode, { params: { episodeId } });
    expect((await uploads.publish(episodeId)).episode.status).toBe('PUBLISHED');
  });

  it('keeps every approval when the same cut is packaged again', async () => {
    const episodeId = await uploads.ready({ content: 'the same file' });
    await uploads.publish(episodeId);
    await uploads.cut(episodeId, { content: 'the same file' });
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'PUBLISHED' });
    expect(await uploads.approvals(episodeId)).toEqual(['G5_AUTOMATED_QC', 'G6_RIGHTS', 'G8_PUBLICATION']);
  });

  it('does not enter the queue with a failed check or without captions', async () => {
    const { client } = uploads.creator;
    for (const options of [{ qc: 'FAIL' as const }, { hasCaptions: false }]) {
      const episodeId = await uploads.episode(options);
      await uploads.settle();
      expect(await client.fail(admin.submitEpisode, { params: { episodeId } })).toMatchObject({
        code: 'GATE_NOT_PASSED',
        details: { gate: 'G5_AUTOMATED_QC' },
      });
      expect(await uploads.row(episodeId)).toMatchObject({ status: 'DRAFT' });
    }
  });

  it('refuses to publish a draft that nobody submitted', async () => {
    const episodeId = await uploads.episode();
    await uploads.settle();
    await uploads.verifyRights(episodeId);
    const { contentHash } = await uploads.review(episodeId);
    const body = { contentHash, trackIds: [] };
    expect(
      await uploads.manager.client.fail(admin.publishEpisode, { params: { episodeId }, body }),
    ).toMatchObject({ code: 'INVALID_STATE', details: { currentState: 'DRAFT' } });
  });

  it('publishes once when two reviewers press at the same moment', async () => {
    const { app, manager, owner } = uploads;
    const episodeId = await uploads.ready();
    const { contentHash } = await uploads.review(episodeId);
    const input = { params: { episodeId }, body: { contentHash, trackIds: [] } };
    const answers = await Promise.all([
      manager.client.send(admin.publishEpisode, input),
      owner.client.send(admin.publishEpisode, input),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const entries = await app.prisma.auditLog.count({
      where: { entityId: episodeId, action: 'content.episode.publish' },
    });
    expect(entries).toBe(1);
  });
});

describe('the decision of the reviewer', () => {
  it('is about the version that the reviewer saw', async () => {
    const { creator, manager } = uploads;
    const episodeId = await uploads.ready();
    const { contentHash } = await uploads.review(episodeId);
    await creator.client.call(admin.putEpisodeTranslation, {
      params: { episodeId, languageCode: 'en-US' },
      body: { title: 'Another title', synopsis: '', reviewState: 'DRAFT' },
    });
    const error = await manager.client.fail(admin.publishEpisode, {
      params: { episodeId },
      body: { contentHash, trackIds: [] },
    });
    expect(error).toMatchObject({ status: 409, code: 'APPROVAL_VOID' });
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'READY_FOR_REVIEW' });
  });

  it('is not for the person who produced the episode, unless the platform allows and marks it', async () => {
    const { app, owner } = uploads;
    const series = await uploads.series();
    await owner.client.call(admin.updateSeries, {
      params: { seriesId: series.id },
      body: { ownerUserId: owner.user.id },
    });
    const episodeId = await uploads.ownEpisodeOf(owner, series.id);
    const review = await uploads.review(episodeId, owner);
    expect(review.selfApproval).toBe('FORBIDDEN');
    const input = {
      params: { episodeId },
      body: { contentHash: review.contentHash, trackIds: [] },
    };
    expect(await owner.client.fail(admin.publishEpisode, input)).toMatchObject({
      status: 403,
      code: 'SELF_APPROVAL_FORBIDDEN',
    });
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'READY_FOR_REVIEW' });

    await uploads.allowSelfApproval(true);
    try {
      expect((await uploads.review(episodeId, owner)).selfApproval).toBe('FLAGGED');
      await owner.client.call(admin.publishEpisode, input);
      const entry = await app.prisma.auditLog.findFirstOrThrow({
        where: { action: 'studio.gate.decide', actorUserId: owner.user.id },
        orderBy: { seq: 'desc' },
      });
      expect(entry.flagged).toBe(true);
    } finally {
      await uploads.allowSelfApproval(false);
    }
  });

  it('can send the episode back with a comment', async () => {
    const { app, creator, manager } = uploads;
    const episodeId = await uploads.ready();
    const { contentHash } = await uploads.review(episodeId);
    const params = { episodeId };
    const body = { contentHash, comment: 'The music is louder than the voices at 00:41.' };
    const review = await manager.client.call(admin.requestEpisodeChanges, { params, body });
    expect(review.episode.status).toBe('DRAFT');
    expect(review.gates.find(({ gate }) => gate === 'G8_PUBLICATION')).toMatchObject({ state: 'REJECTED' });
    const decision = await app.prisma.gateApproval.findFirstOrThrow({
      where: { episodeId, gate: 'G8_PUBLICATION' },
    });
    expect(decision).toMatchObject({ decision: 'CHANGES_REQUESTED', comment: body.comment });
    expect(await manager.client.fail(admin.requestEpisodeChanges, { params, body })).toMatchObject({
      code: 'INVALID_STATE',
    });
    // The producer may send it again, and the same cut can be approved now.
    await creator.client.call(admin.submitEpisode, { params });
    expect((await uploads.publish(episodeId)).episode.status).toBe('PUBLISHED');
  });

  it('stores what was approved (BR-1008)', async () => {
    const { app } = uploads;
    const episodeId = await uploads.ready();
    const russian = await uploads.subtitles(episodeId, 'ru');
    const { contentHash } = await uploads.review(episodeId);
    await uploads.publish(episodeId, [russian]);
    const { after, actorUserId } = await app.prisma.auditLog.findFirstOrThrow({
      where: { entityId: episodeId, action: 'studio.publication.approve' },
    });
    expect(actorUserId).toBe(uploads.manager.user.id);
    expect(after).toEqual({
      contentHash,
      videoAssetId: expect.any(String),
      languages: ['en-US', 'ru'],
      qcReportId: expect.any(String),
      rightsChecklistId: expect.any(String),
      cost: null,
    });
  });
});

describe('languages of a public episode', () => {
  it('wait in the queue and go live with one decision', async () => {
    const { manager } = uploads;
    const episodeId = await uploads.ready();
    await uploads.publish(episodeId);
    const [russian, draft] = [
      await uploads.subtitles(episodeId, 'ru'),
      await uploads.subtitles(episodeId, 'ky', 'IN_REVIEW'),
    ];
    const queue = async () => {
      const { items } = await manager.client.call(admin.listPublishingQueue, { query: { limit: 100 } });
      return items.find(({ episode }) => episode.id === episodeId);
    };
    expect(await queue()).toMatchObject({ kind: 'LANGUAGE_TRACKS', languages: ['ru'], blockers: 0 });

    const { contentHash, gates } = await uploads.review(episodeId);
    expect(gates.filter(({ gate }) => gate === 'G7_LANGUAGE_VERSION')).toEqual([
      expect.objectContaining({ languageCode: 'ky', state: 'MISSING' }),
      expect.objectContaining({ languageCode: 'ru', state: 'APPROVED' }),
    ]);
    const send = (trackIds: string[]) => ({ params: { episodeId }, body: { contentHash, trackIds } });
    expect(await manager.client.fail(admin.publishEpisode, send([draft]))).toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'IN_REVIEW' },
    });
    expect(await manager.client.fail(admin.publishEpisode, send([randomUUID()]))).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const review = await manager.client.call(admin.publishEpisode, send([russian]));
    expect(review.episode.subtitleLanguages).toEqual(['en-US', 'ru']);
    expect(await queue()).toBeUndefined();
    // Nothing is left to approve.
    expect(await manager.client.fail(admin.publishEpisode, send([russian]))).toMatchObject({
      code: 'INVALID_STATE',
      details: { currentState: 'PUBLISHED' },
    });
  });
});

describe('scheduled episodes', () => {
  const at = () => addMs(uploads.app.clock.now(), 2 * HOUR);

  it('go live at their moment and not earlier', async () => {
    const { app } = uploads;
    const episodeId = await uploads.ready();
    const publishAt = at();
    const review = await uploads.schedule(episodeId, publishAt, [await uploads.subtitles(episodeId, 'ru')]);
    expect(review.episode).toMatchObject({ status: 'SCHEDULED', publishAt: publishAt.toISOString() });
    await uploads.wait(2 * HOUR - 1000);
    await app.jobs.runCron('catalog.publish-due');
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'SCHEDULED' });
    await uploads.wait(1000);
    expect((await app.jobs.runCron('catalog.publish-due')).failed).toEqual([]);
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'PUBLISHED', publishedAt: publishAt });
    const { episode, ...after } = await uploads.review(episodeId);
    expect(episode).toMatchObject({ audioLanguages: ['en-US'], subtitleLanguages: ['en-US', 'ru'] });
    expect(after.blockers).toEqual([]);
  });

  it('fail at their moment when an approval was lost', async () => {
    const { app, creator, manager } = uploads;
    const episodeId = await uploads.ready();
    await uploads.schedule(episodeId, at());
    await creator.client.call(admin.updateEpisode, {
      params: { episodeId },
      body: { ratingOverride: 'ALL' },
    });
    expect(await uploads.approvals(episodeId)).toEqual(['G5_AUTOMATED_QC', 'G6_RIGHTS']);
    await uploads.wait(2 * HOUR);
    await app.jobs.runCron('catalog.publish-due');
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'SCHEDULE_FAILED', publishedAt: null });

    const { items } = await manager.client.call(admin.listPublishingQueue, {
      query: { state: 'SCHEDULE_FAILED' },
    });
    expect(items).toEqual([
      expect.objectContaining({
        episode: expect.objectContaining({ id: episodeId }),
        failure: 'Nobody has approved the publication of this version.',
        producer: expect.objectContaining({ id: creator.user.id }),
      }),
    ]);
    // Looking at the new version and approving it is enough.
    expect((await uploads.publish(episodeId)).episode.status).toBe('PUBLISHED');
  });

  it('fail when a licence ends before their moment', async () => {
    const { app, manager } = uploads;
    const episodeId = await uploads.ready({ licenceEndsAt: addMs(app.clock.now(), HOUR) });
    const { contentHash } = await uploads.review(episodeId);
    const error = await manager.client.fail(admin.scheduleEpisode, {
      params: { episodeId },
      body: { contentHash, trackIds: [], publishAt: at().toISOString() },
    });
    expect(error).toMatchObject({ code: 'GATE_NOT_PASSED', details: { gate: 'G6_RIGHTS' } });
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'READY_FOR_REVIEW', publishAt: null });
  });

  it('can be cancelled and published later with the same approval (BR-1016)', async () => {
    const { app, manager } = uploads;
    const episodeId = await uploads.ready();
    await uploads.schedule(episodeId, at());
    const params = { episodeId };
    const review = await manager.client.call(admin.unscheduleEpisode, { params });
    expect(review.episode).toMatchObject({ status: 'APPROVED', publishAt: null });
    expect(await manager.client.fail(admin.unscheduleEpisode, { params })).toMatchObject({
      code: 'INVALID_STATE',
    });
    await uploads.publish(episodeId);
    const decisions = await app.prisma.gateApproval.count({ where: { episodeId, gate: 'G8_PUBLICATION' } });
    expect(decisions).toBe(1);
  });

  it('need a moment in the future', async () => {
    const episodeId = await uploads.ready();
    const { contentHash } = await uploads.review(episodeId);
    const error = await uploads.manager.client.fail(admin.scheduleEpisode, {
      params: { episodeId },
      body: { contentHash, trackIds: [], publishAt: uploads.app.clock.now().toISOString() },
    });
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(await uploads.approvals(episodeId)).not.toContain('G8_PUBLICATION');
  });
});

describe('a published episode', () => {
  it('can be taken offline and back without a new approval', async () => {
    const { manager } = uploads;
    const episodeId = await uploads.ready();
    await uploads.publish(episodeId);
    const params = { episodeId };
    const body = { reasonCode: 'OTHER' as const, reasonText: 'A viewer reported a wrong scene' };
    const offline = await manager.client.call(admin.unpublishEpisode, { params, body });
    expect(offline).toMatchObject({ status: 'UNPUBLISHED' });
    expect((await uploads.publish(episodeId)).episode.status).toBe('PUBLISHED');
  });
});

describe('the rights checklist', () => {
  it('starts empty, with what the system knows by itself', async () => {
    const episodeId = await uploads.episode({ territories: ['KG', 'KZ'] });
    const params = { episodeId };
    const { client } = uploads.creator;
    const first = await client.call(studio.getRightsChecklist, { params });
    expect(first).toMatchObject({ version: 1, status: 'DRAFT', submittedBy: null });
    expect(first.items).toHaveLength(8);
    const automatic = Object.fromEntries(first.items.map((item) => [item.key, item.automatic.result]));
    expect(automatic).toMatchObject({ assetRights: 'PASS', territories: 'FAIL', noUnlicensedMusic: 'WARN' });

    // The episode would be shown in countries that the licence does not cover.
    await client.call(studio.setRightsChecklist, {
      params,
      body: { items: first.items.map(({ key }) => ({ key, confirmed: true })) },
    });
    const refused = await client.fail(studio.submitRightsChecklist, { params });
    expect(refused).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(refused.details).toEqual([expect.objectContaining({ path: 'items.territories' })]);
    await client.call(admin.updateEpisode, {
      params,
      body: { geo: { mode: 'ALLOW_LIST', countryCodes: ['KG'] } },
    });
    const sent = await client.call(studio.submitRightsChecklist, { params });
    expect(sent).toMatchObject({
      id: first.id,
      status: 'SUBMITTED',
      submittedBy: { id: uploads.creator.user.id },
    });
  });

  it('needs a person behind every item', async () => {
    const episodeId = await uploads.episode();
    const params = { episodeId };
    const { client } = uploads.creator;
    expect(await client.fail(studio.submitRightsChecklist, { params })).toMatchObject({
      code: 'INVALID_STATE',
    });
    const items = [{ key: 'assetRights' as const, confirmed: true, note: 'Contract 12' }];
    const saved = await client.call(studio.setRightsChecklist, { params, body: { items } });
    expect(saved.items[0]).toMatchObject({ key: 'assetRights', confirmed: true, note: 'Contract 12' });
    const { details } = await client.fail(studio.submitRightsChecklist, { params });
    expect(details).toHaveLength(7);
  });

  it('loses its approval with every change', async () => {
    const { creator, owner, manager } = uploads;
    const episodeId = await uploads.ready();
    const params = { episodeId };
    const items = [{ key: 'trademarkCheck' as const, confirmed: true, note: 'A logo is visible' }];
    const next = await creator.client.call(studio.setRightsChecklist, { params, body: { items } });
    expect(next).toMatchObject({ version: 2, status: 'DRAFT' });
    expect(await uploads.approvals(episodeId)).toEqual(['G5_AUTOMATED_QC']);

    // A reviewer who still has the old version open cannot verify the new one by accident.
    const old = await uploads.app.prisma.rightsChecklist.findFirstOrThrow({
      where: { episodeId, version: 1 },
    });
    const verify = (checklistId: string, decision: 'VERIFY' | 'REJECT') => ({
      params,
      body: { decision, checklistId, comment: 'Checked against the contracts' },
    });
    expect(await owner.client.fail(admin.verifyRightsChecklist, verify(old.id, 'VERIFY'))).toMatchObject({
      code: 'APPROVAL_VOID',
    });
    const submitted = await creator.client.call(studio.submitRightsChecklist, { params });
    const review = await owner.client.call(admin.verifyRightsChecklist, verify(submitted.id, 'REJECT'));
    expect(review.rightsChecklist).toMatchObject({ version: 2, status: 'REJECTED' });
    const { contentHash } = await uploads.review(episodeId);
    expect(
      await manager.client.fail(admin.publishEpisode, { params, body: { contentHash, trackIds: [] } }),
    ).toMatchObject({ code: 'GATE_NOT_PASSED', details: { gate: 'G6_RIGHTS' } });
    expect(await creator.client.call(studio.getRightsChecklist, { params })).toMatchObject({
      status: 'REJECTED',
      comment: 'Checked against the contracts',
      verifiedBy: { id: owner.user.id },
    });
  });

  it('is not verified by the person who sent it', async () => {
    const { owner } = uploads;
    const episodeId = await uploads.episode();
    const checklistId = await uploads.submitRights(episodeId, owner);
    expect(
      await owner.client.fail(admin.verifyRightsChecklist, {
        params: { episodeId },
        body: { decision: 'VERIFY', checklistId, comment: 'My own work is fine' },
      }),
    ).toMatchObject({ code: 'SELF_APPROVAL_FORBIDDEN' });
  });
});

describe('gates', () => {
  it('refuse a decision about a version that is gone', async () => {
    const { app, manager } = uploads;
    const episodeId = await uploads.ready();
    const { currentVideoAssetId } = await uploads.row(episodeId);
    const artifact = {
      type: 'VIDEO_ASSET' as const,
      id: currentVideoAssetId!,
      hash: 'a'.repeat(64),
      projectId: null,
      episodeId,
      languageCode: null,
    };
    const { kind, ...actor } = { kind: 'user' as const, userId: manager.user.id };
    const decide = app.asPerson(manager, () =>
      app.prisma.inTransaction((tx) =>
        app.get(GatesService).decide(tx, {
          gate: 'G8_PUBLICATION',
          artifact,
          decision: 'APPROVED',
          comment: null,
          actor: { kind, ...actor } as never,
        }),
      ),
    );
    await expect(decide).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(app.get(GatesService).require(null, 'G8_PUBLICATION', artifact)).rejects.toMatchObject({
      code: 'GATE_NOT_PASSED',
    });
  });

  it('count the same quality report once', async () => {
    const { app } = uploads;
    const episodeId = await uploads.episode();
    await uploads.settle();
    const video = (await uploads.row(episodeId)).currentVideoAssetId!;
    const { contentHash: hash } = await app.prisma.videoAsset.findUniqueOrThrow({ where: { id: video } });
    const report = await app.prisma.qcReport.findFirstOrThrow({ where: { videoAssetId: video } });
    const artifact = {
      type: 'VIDEO_ASSET' as const,
      id: video,
      hash: hash!,
      projectId: null,
      episodeId,
      languageCode: null,
    };
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(GatesService).recordSystem(tx, {
          gate: 'G5_AUTOMATED_QC',
          artifact,
          passed: true,
          evidenceId: report.id,
        }),
      ),
    );
    const decisions = await app.prisma.gateApproval.findMany({ where: { episodeId } });
    expect(decisions).toHaveLength(1);
    expect(
      (await uploads.review(episodeId)).gates.find(({ gate }) => gate === 'G5_AUTOMATED_QC'),
    ).toMatchObject({
      state: 'APPROVED',
      decidedBy: null,
    });
  });
});

describe('permissions', () => {
  it('keep the producer away from the decisions', async () => {
    const { creator, manager } = uploads;
    const episodeId = await uploads.ready();
    const params = { episodeId };
    const { contentHash } = await uploads.review(episodeId);
    const publish = { contentHash, trackIds: [] };
    const publishAt = addMs(uploads.app.clock.now(), HOUR).toISOString();
    const body = { decision: 'VERIFY' as const, checklistId: randomUUID(), comment: 'I say it is fine' };
    const refused = [
      creator.client.fail(admin.publishEpisode, { params, body: publish }),
      creator.client.fail(admin.scheduleEpisode, { params, body: { ...publish, publishAt } }),
      creator.client.fail(admin.unscheduleEpisode, { params }),
      creator.client.fail(admin.requestEpisodeChanges, {
        params,
        body: { contentHash, comment: 'Not good enough' },
      }),
      creator.client.fail(admin.getPublicationReview, { params }),
      creator.client.fail(admin.listPublishingQueue),
      creator.client.fail(admin.verifyRightsChecklist, { params, body }),
      // A content manager decides about publication, not about rights.
      manager.client.fail(admin.verifyRightsChecklist, { params, body }),
      uploads.app.client().fail(admin.getPublicationReview, { params }),
    ];
    const answers = await Promise.all(refused);
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403, 403, 403, 403, 401]);
    expect(await uploads.row(episodeId)).toMatchObject({ status: 'READY_FOR_REVIEW' });
  });

  it('hide the checklist of other people', async () => {
    const episodeId = await uploads.episode();
    const params = { episodeId };
    const other = await uploads.app.make.staff('creator');
    const items = [{ key: 'assetRights' as const, confirmed: true }];
    expect(await other.client.fail(studio.getRightsChecklist, { params })).toMatchObject({ status: 404 });
    expect(await other.client.fail(studio.setRightsChecklist, { params, body: { items } })).toMatchObject({
      status: 404,
    });
    expect(await other.client.fail(studio.submitRightsChecklist, { params })).toMatchObject({ status: 404 });
    expect(await other.client.fail(admin.submitEpisode, { params })).toMatchObject({ status: 404 });
  });
});
