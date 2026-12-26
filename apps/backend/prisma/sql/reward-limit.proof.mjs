// Proof of the limits of rewarded unlocks on a real PostgreSQL, from many connections at once (BR-216, BR-217).
// Uses only test rows in a scratch database that `npm run db:check -- --keep --db app_<name>_test` has prepared.
// Usage (repository root): node apps/backend/prisma/sql/reward-limit.proof.mjs --db app_<name>_test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const arg = process.argv.indexOf('--db');
const db = arg >= 0 ? process.argv[arg + 1] : '';
if (!/^[a-z0-9_]+_test$/.test(db)) {
  console.error('Give a scratch database: --db app_<name>_test');
  process.exit(2);
}
// The server of DATABASE_URL (CI), or the local development server. Only the host and the account are taken from it.
const server = new URL(
  process.env.DATABASE_URL ?? `postgres://app:app_dev_only@localhost:${process.env.APP_DEV_PG_PORT ?? 54329}`,
);
const urlOf = (name) => Object.assign(new URL(server), { pathname: `/${name}`, search: '' }).href;
const open = async () => {
  const c = new pg.Client({ connectionString: urlOf(db) });
  await c.connect();
  return c;
};

const LIMIT = 10; // founder decision D-036 (it was 15 in brief 6)
const CONNECTIONS = 40;
const db0 = await open();
const q = async (sql, params) => (await db0.query(sql, params)).rows;
const refused = async (sql, params, code) => {
  await assert.rejects(db0.query(sql, params), (e) => {
    assert.equal(e.code, code, `${e.code}: ${e.message}`);
    return true;
  });
};

// ---- test rows ---------------------------------------------------------------
const id = () => randomUUID();
await q(
  `insert into languages (code, english_name, native_name, updated_at) values ('en', 'English', 'English', now()) on conflict do nothing`,
);
const [policy] = await q(
  `select * from rewarded_unlock_policies where country_code = 'ZZ' and platform is null and retired_at is null`,
);
assert.equal(policy.daily_limit, LIMIT, `the default policy allows ${LIMIT} (D-036)`);
const series = id();
const season = id();
const placement = id();
await q(`insert into series (id, slug, original_language_code, updated_at) values ($1, $2, 'en', now())`, [
  series,
  `proof-${series}`,
]);
await q(`insert into seasons (id, series_id, season_number, updated_at) values ($1, $2, 1, now())`, [
  season,
  series,
]);
await q(
  `insert into ad_placements (id, key, format, platform, network, ad_unit_id, updated_at) values ($1, $2, 'REWARDED', 'ANDROID', 'ADMOB', $2, now())`,
  [placement, `proof-${placement}`],
);
const episodes = [];
for (let n = 1; n <= CONNECTIONS; n++) {
  const e = id();
  await q(
    `insert into episodes (id, series_id, season_id, season_number, episode_number, original_language_code, updated_at)
     values ($1, $2, $3, 1, $4, 'en', now())`,
    [e, series, season, n],
  );
  episodes.push(e);
}
const newUser = async () => {
  const u = id();
  await q(`insert into users (id, billing_uuid, updated_at) values ($1, $2, now())`, [u, id()]);
  return u;
};
// An attempt with a provider-verified ad, through the allowed steps. Only the provider callback itself is replaced.
const verifiedAttempt = async (
  user,
  episode,
  { rules = policy, event = `evt-${id()}`, at = new Date(), eventAt = at, status = 'VERIFIED' } = {},
) => {
  const unlock = id();
  const ad = id();
  const expires = new Date(at.getTime() + 30 * 60_000);
  await q(
    `insert into ad_sessions (id, user_id, platform, placement_id, network, ad_unit_id, purpose, episode_id, series_id, reward_amount,
       verification_state, provider_transaction_id, created_at, expires_at, is_test, updated_at)
     values ($1, $2, 'ANDROID', $3, 'ADMOB', 'proof', 'CONTENT_UNLOCK', $4, $5, 1, 'VERIFIED', $6, $7, $8, true, now())`,
    [ad, user, placement, episode, series, event, at, expires],
  );
  await q(
    `insert into rewarded_unlocks (id, user_id, scope, series_id, episode_id, requested_episode_id, platform, network, policy_id,
       daily_limit, weekly_limit, title_daily_limit, cooldown_seconds, duration_mode, duration_hours, idempotency_key, created_at,
       expires_at, is_test)
     values ($1, $2, 'EPISODE', $3, $4, $4, 'ANDROID', 'ADMOB', $5, $6, $10, $11, $12, 'PERIOD', $13, $9, $7, $8, true)`,
    [
      unlock,
      user,
      series,
      episode,
      rules.id,
      rules.daily_limit,
      at,
      expires,
      unlock,
      rules.weekly_limit,
      rules.title_daily_limit,
      rules.cooldown_seconds,
      rules.duration_hours,
    ],
  );
  await q(
    `update rewarded_unlocks set status = 'AD_REQUESTED', ad_session_id = $2, ad_requested_at = now() where id = $1`,
    [unlock, ad],
  );
  if (status !== 'VERIFIED')
    await q('update rewarded_unlocks set status = $2, failure_code = $3 where id = $1', [unlock, ...status]);
  await q(VERIFY, [unlock, at, event, eventAt]);
  return unlock;
};
const VERIFY = `update rewarded_unlocks set status = 'VERIFIED', verification_state = 'VERIFIED', verified_at = $2,
  provider_event_id = $3, provider_event_at = $4 where id = $1`;
const policyFor = async (country, rules) =>
  (
    await q(
      `insert into rewarded_unlock_policies (id, country_code, daily_limit, weekly_limit, title_daily_limit, cooldown_seconds, reason_text)
       values ($1, $2, $3, $4, $5, $6, 'Rules of the proof script') returning *`,
      [id(), country, rules.day ?? LIMIT, rules.week ?? null, rules.title ?? null, rules.cooldown ?? 0],
    )
  )[0];
const complete = (c, unlock, at = new Date(), zone = 'UTC') =>
  c
    .query('select * from app_complete_rewarded_unlock($1, $2, $3)', [unlock, at, zone])
    .then((r) => r.rows[0]);
const counter = async (user) =>
  q(
    'select reward_day::text, used, daily_limit from daily_reward_counters where user_id = $1 order by reward_day',
    [user],
  );
const tally = (rows) => rows.reduce((m, r) => ({ ...m, [r.outcome]: (m[r.outcome] ?? 0) + 1 }), {});
const pass = (text) => console.log(`pass  ${text}`);

// A fixed noon keeps the runs away from a real midnight.
const noon = new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
const pool = await Promise.all(Array.from({ length: CONNECTIONS }, open));
try {
  // 1. one after the other: 1st, 15th, 16th
  {
    const user = await newUser();
    const results = [];
    for (let n = 0; n < LIMIT + 1; n++)
      results.push(await complete(db0, await verifiedAttempt(user, episodes[n], { at: noon }), noon));
    assert.deepEqual(
      [results[0].counter_before, results[0].counter_after, results[0].outcome],
      [0, 1, 'UNLOCKED'],
    );
    assert.deepEqual(
      [results[LIMIT - 1].counter_before, results[LIMIT - 1].counter_after, results[LIMIT - 1].outcome],
      [LIMIT - 1, LIMIT, 'UNLOCKED'],
    );
    assert.deepEqual(
      [results[LIMIT].counter_before, results[LIMIT].counter_after, results[LIMIT].outcome],
      [LIMIT, LIMIT, 'LIMIT_REACHED'],
    );
    pass(`1st unlock 0 -> 1, unlock ${LIMIT} ${LIMIT - 1} -> ${LIMIT}, unlock ${LIMIT + 1} LIMIT_REACHED at ${LIMIT}`);
  }
  // 2. 40 different verified ads of one account at the same moment on 40 connections, five rounds
  for (let round = 1; round <= 5; round++) {
    const user = await newUser();
    const attempts = [];
    for (const e of episodes) attempts.push(await verifiedAttempt(user, e, { at: noon }));
    const results = await Promise.all(attempts.map((u, i) => complete(pool[i], u, noon)));
    assert.deepEqual(tally(results), { UNLOCKED: LIMIT, LIMIT_REACHED: CONNECTIONS - LIMIT });
    const slots = await q(
      `select counter_after from rewarded_unlocks where user_id = $1 and status = 'UNLOCKED' order by 1`,
      [user],
    );
    assert.deepEqual(
      slots.map((s) => s.counter_after),
      Array.from({ length: LIMIT }, (_, i) => i + 1),
    );
    assert.equal((await counter(user))[0].used, LIMIT);
    pass(
      `round ${round}: ${CONNECTIONS} connections, ${CONNECTIONS} verified ads -> ${JSON.stringify(tally(results))}, slots 1..${LIMIT} once each`,
    );
  }
  // 3. the same callback delivered 40 times at once
  {
    const user = await newUser();
    const unlock = await verifiedAttempt(user, episodes[0], { at: noon });
    const results = await Promise.all(pool.map((c) => complete(c, unlock, noon)));
    assert.deepEqual(tally(results), { UNLOCKED: 1, ALREADY_DONE: CONNECTIONS - 1 });
    assert.equal((await counter(user))[0].used, 1);
    pass(
      `one attempt completed by ${CONNECTIONS} connections -> ${JSON.stringify(tally(results))}, counter 1`,
    );
  }
  // 4. the slot function alone (also used by coin ads), 80 calls on 40 connections
  {
    const user = await newUser();
    const take = (c) =>
      c
        .query(`select granted from app_take_reward_slot($1, $2, 'UTC', $3)`, [user, noon, LIMIT])
        .then((r) => r.rows[0].granted);
    const granted = (await Promise.all([...pool, ...pool].map(take))).filter(Boolean).length;
    assert.equal(granted, LIMIT);
    pass(`80 direct slot requests -> ${granted} granted`);
  }
  // 5. code that forgets the function: the constraints hold
  {
    const user = await newUser();
    await q(`select * from app_take_reward_slot($1, $2, 'UTC', $3)`, [user, noon, LIMIT]);
    const raw = await Promise.allSettled(
      pool.map((c) => c.query('update daily_reward_counters set used = used + 1 where user_id = $1', [user])),
    );
    const done = raw.filter((r) => r.status === 'fulfilled').length;
    assert.equal(done, LIMIT - 1);
    assert.ok(raw.filter((r) => r.status === 'rejected').every((r) => r.reason.code === '23514'));
    assert.equal((await counter(user))[0].used, LIMIT);
    await refused('update daily_reward_counters set used = used - 1 where user_id = $1', [user], 'VY002');
    await refused('delete from daily_reward_counters where user_id = $1', [user], 'VY001');
    const forged = await verifiedAttempt(user, episodes[1], { at: noon });
    const [c] = await q('select id from daily_reward_counters where user_id = $1', [user]);
    await refused(
      `update rewarded_unlocks set status = 'UNLOCKED', unlocked_at = $2, access_expires_at = $2::timestamptz + interval '48 hours',
         counter_id = $3, counter_before = ${LIMIT}, counter_after = ${LIMIT + 1} where id = $1`,
      [forged, noon, c.id],
      'VY002',
    );
    pass(
      `${CONNECTIONS} raw increments stop at ${LIMIT} (check constraint); decrease, delete and a forged unlock ${LIMIT + 1} are refused`,
    );
  }
  // 6. an ad that the provider did not verify can not unlock
  {
    const user = await newUser();
    const unlock = id();
    await q(
      `insert into rewarded_unlocks (id, user_id, scope, series_id, episode_id, platform, network, policy_id, daily_limit, duration_mode,
         duration_hours, idempotency_key, expires_at) values ($1, $2, 'EPISODE', $3, $4, 'WEB', 'GAM_WEB', $5, ${LIMIT}, 'PERIOD', $6, 'k', now() + interval '30 minutes')`,
      [unlock, user, series, episodes[0], policy.id, policy.duration_hours],
    );
    await assert.rejects(complete(db0, unlock), (e) => e.code === 'VY006');
    await refused(`update rewarded_unlocks set status = 'UNLOCKED' where id = $1`, [unlock], 'VY006');
    pass('an unverified attempt is refused');
  }
  // 7. one provider event, one unlock; a still valid unlock costs no second slot
  {
    const user = await newUser();
    const event = `evt-${id()}`;
    const first = await verifiedAttempt(user, episodes[0], { event, at: noon });
    await assert.rejects(
      verifiedAttempt(await newUser(), episodes[1], { event, at: noon }),
      (e) => e.code === '23505',
    );
    const second = await verifiedAttempt(user, episodes[0], { at: noon });
    const results = await Promise.all([complete(pool[0], first, noon), complete(pool[1], second, noon)]);
    assert.deepEqual(tally(results), { UNLOCKED: 1, ALREADY_UNLOCKED: 1 });
    assert.equal((await counter(user))[0].used, 1);
    pass('a duplicate provider event is refused; two verified ads for one episode -> 1 unlock, counter 1');
  }
  // 8. midnight in the reset zone, and a change of the zone
  {
    const user = await newUser();
    const fill = async (at, zone, n) => {
      const out = [];
      for (let i = 0; i < n; i++)
        out.push(
          await complete(db0, await verifiedAttempt(user, episodes[i % CONNECTIONS], { at }), at, zone),
        );
      return out;
    };
    const t = (s) => new Date(s);
    await fill(t('2026-06-10T17:59:59.999Z'), 'Asia/Bishkek', 1); // 23:59:59.999 in Bishkek
    const next = await fill(t('2026-06-10T18:00:00Z'), 'Asia/Bishkek', 1); // midnight in Bishkek
    assert.deepEqual([next[0].outcome, next[0].counter_before], ['ALREADY_UNLOCKED', null]);
    const two = await newUser();
    const at = async (when, zone, e) =>
      complete(db0, await verifiedAttempt(two, episodes[e], { at: t(when) }), t(when), zone);
    assert.equal((await at('2026-06-10T17:59:59.999Z', 'Asia/Bishkek', 0)).counter_after, 1);
    assert.equal((await at('2026-06-10T18:00:00Z', 'Asia/Bishkek', 1)).counter_after, 1);
    assert.deepEqual(
      (await counter(two)).map((c) => [c.reward_day, c.used]),
      [
        ['2026-06-10', 1],
        ['2026-06-11', 1],
      ],
    );
    pass('the counter starts again at 00:00 Asia/Bishkek (18:00 UTC), not at 00:00 UTC');

    const three = await newUser();
    const slot = async (when, zone) =>
      (
        await q(
          'select granted, reward_day::text, counter_after, resets_at from app_take_reward_slot($1, $2, $3, 15)',
          [three, t(when), zone],
        )
      )[0];
    for (let n = 1; n <= 15; n++) assert.equal((await slot('2026-06-10T10:00:00Z', 'UTC')).counter_after, n);
    // the owner changes UTC -> Asia/Bishkek at 19:00 UTC, which is already 11 June in Bishkek
    assert.equal((await slot('2026-06-10T19:00:00Z', 'Asia/Bishkek')).granted, false);
    assert.equal((await slot('2026-06-11T00:00:00Z', 'Asia/Bishkek')).counter_after, 1);
    for (let n = 2; n <= 15; n++) await slot('2026-06-11T01:00:00Z', 'Asia/Bishkek');
    // and back to UTC: at 18:00 UTC the Bishkek day is over, but it is still 11 June in UTC
    assert.equal((await slot('2026-06-11T18:30:00Z', 'UTC')).granted, false);
    assert.equal((await slot('2026-06-12T00:00:00Z', 'UTC')).counter_after, 1);
    pass('changing the reset zone there and back gives no second allowance');
  }
  // 9. a reversal keeps the slot used
  {
    const user = await newUser();
    const unlock = await verifiedAttempt(user, episodes[0], { at: noon });
    await complete(db0, unlock, noon);
    const [staff, decider, approval] = [await newUser(), await newUser(), id()];
    const reverse = `update rewarded_unlocks set status = 'REVERSED', reversed_at = now(), reversed_by_id = $2, reverse_reason = 'FRAUD',
      approval_id = $3 where id = $1`;
    await q(
      `insert into approvals (id, action, payload, payload_hash, required_permission, target_user_id, requested_by_id, request_reason,
         expires_at, updated_at) values ($1, 'UNLOCK_REVOKE', '{}', repeat('a', 64), 'finance.approval.decide', $2, $3,
         'Reversal of the proof', now() + interval '1 hour', now())`,
      [approval, user, staff],
    );
    await refused(reverse, [unlock, staff, approval], 'VY006'); // nobody has decided yet
    await q(
      `update approvals set status = 'APPROVED', decided_by_id = $2, decided_at = now() where id = $1`,
      [approval, decider],
    );
    await q(reverse, [unlock, staff, approval]);
    assert.equal((await counter(user))[0].used, 1);
    pass('a reversal needs an approved request, and the unlock keeps its slot');
  }
  // 10. limits of the week and of one title, and the pause: many devices at once get exactly the allowance
  {
    const cases = [
      ['KG', { week: 3 }, 'WEEKLY_LIMIT_REACHED', 3],
      ['KZ', { title: 2 }, 'TITLE_LIMIT_REACHED', 2],
      ['UZ', { cooldown: 600 }, 'COOLDOWN', 1],
    ];
    for (const [country, wanted, outcome, allowed] of cases) {
      const rules = await policyFor(country, wanted);
      const user = await newUser();
      const attempts = [];
      for (const e of episodes.slice(0, 12))
        attempts.push(await verifiedAttempt(user, e, { at: noon, rules }));
      const results = await Promise.all(attempts.map((u, i) => complete(pool[i], u, noon)));
      assert.deepEqual(tally(results), { UNLOCKED: allowed, [outcome]: 12 - allowed });
      assert.equal((await counter(user))[0].used, allowed);
    }
    const forgotten = await policyFor('TJ', { week: 3 });
    await assert.rejects(
      verifiedAttempt(await newUser(), episodes[0], { rules: { ...forgotten, weekly_limit: null } }),
      (e) => e.code === 'VY006',
    );
    pass(
      '12 verified ads at once: 3 of 3 a week, 2 of 2 a title, 1 in the pause; an attempt without its limit is refused',
    );
  }
  // 11. a proof that was signed in time but delivered after the end of the attempt still counts; a late ad does not
  {
    const user = await newUser();
    const after = (minutes) => new Date(noon.getTime() + minutes * 60_000);
    const expired = ['EXPIRED', 'VERIFICATION_TIMEOUT'];
    const inTime = await verifiedAttempt(user, episodes[0], {
      at: noon,
      eventAt: after(29),
      status: expired,
    });
    assert.equal((await complete(db0, inTime, after(90))).outcome, 'UNLOCKED');
    for (const eventAt of [after(31), null])
      await assert.rejects(
        verifiedAttempt(user, episodes[1], { at: noon, eventAt, status: expired }),
        (e) => e.code === 'VY006',
      );
    pass('an expired attempt opens only with an ad that ended in time');
  }
  // 12. one starting attempt per account
  {
    const user = await newUser();
    const start = (e) =>
      q(
        `insert into rewarded_unlocks (id, user_id, scope, series_id, episode_id, platform, network, policy_id, daily_limit,
           duration_mode, duration_hours, idempotency_key, expires_at)
         values ($1::uuid, $2, 'EPISODE', $3, $4, 'ANDROID', 'ADMOB', $5, ${LIMIT}, 'PERIOD', $6, $1::uuid::text, now() + interval '1 hour')`,
        [id(), user, series, e, policy.id, policy.duration_hours],
      );
    await start(episodes[0]);
    await assert.rejects(start(episodes[1]), (e) => e.code === '23505');
    pass('a second attempt cannot start before the first one is replaced');
  }
  const breaks = await q(
    `select * from app_reward_counter_breaks('2000-01-01') where user_id in (select user_id from rewarded_unlocks)`,
  );
  const raw = breaks.filter((b) => b.slots_found !== 0);
  assert.equal(raw.length, 0);
  pass(
    `reconciliation: every counter that was used through unlocks matches its rows (${breaks.length} tampered on purpose in step 5)`,
  );
} finally {
  await Promise.all(pool.map((c) => c.end()));
  await db0.end();
}
