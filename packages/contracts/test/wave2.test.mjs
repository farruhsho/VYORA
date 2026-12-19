// Contract changes of the wave 2 integration: K-011 (edit versions), K-015 (likes on the episode list, free episodes on the
// feed) and W2-4 (plan and gateway of the entitlement).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import c from '../dist/index.js';

test('a series or episode save names the version it was loaded from, and a stale one is a VERSION_CONFLICT', () => {
  for (const schema of [c.AdminUpdateSeriesRequestSchema, c.AdminUpdateEpisodeRequestSchema]) {
    assert.ok(schema.safeParse({ expectedVersion: 0 }).success);
    assert.ok(!schema.safeParse({}).success, 'expectedVersion is required');
    assert.ok(!schema.safeParse({ expectedVersion: -1 }).success);
  }
  for (const name of ['updateSeries', 'updateEpisode'])
    assert.ok(c.routes.admin[name].errors.includes('VERSION_CONFLICT'), name);
  for (const schema of [c.AdminSeriesDetailSchema, c.AdminEpisodeDetailSchema])
    assert.ok('version' in schema.shape);
});

test('the episode list says likes, the feed says how many episodes are free', () => {
  for (const field of ['likeCount', 'isLiked']) assert.ok(field in c.EpisodeListItemSchema.shape, field);
  assert.ok('freeEpisodeCount' in c.FeedItemSchema.shape);
  assert.ok(!c.FeedItemSchema.shape.freeEpisodeCount.safeParse(-1).success);
});

test('the premium entitlement names its plan and its gateway', () => {
  const shape = c.PremiumEntitlementSchema.shape;
  assert.ok(shape.planId.safeParse(null).success);
  assert.ok(shape.providerKey.safeParse(null).success);
  assert.ok(shape.providerKey.safeParse('freedom-pay').success);
  assert.ok(
    !shape.providerKey.safeParse(undefined).success,
    'providerKey is required, null when there is none',
  );
});
