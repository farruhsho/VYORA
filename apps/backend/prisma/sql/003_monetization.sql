-- =============================================================================
-- DASTOVIA 003_monetization.sql  (PostgreSQL 17, founder brief 6)
-- -----------------------------------------------------------------------------
--   1. rewarded unlocks: daily counter, slot function, state machine   4. CHECK constraints
--   2. films                                                           5. unique and partial indexes
--   3. payments, settlements, bank lines, owner decisions              6. default policy, reconciliation helper
--
-- Runs after 001 and 002, uses their helpers and SQLSTATEs, and is idempotent like them.
--
-- The daily limit (default 10 since D-036; it was 15) is held by four independent locks:
--   a. app_take_reward_slot serializes all slot changes of one user with an advisory lock;
--   b. its UPDATE is conditional: ... SET used = used + 1 WHERE used < limit;
--   c. CHECK (used <= daily_limit) on daily_reward_counters;
--   d. UNIQUE (counter_id, counter_after) and CHECK (counter_after <= daily_limit) on rewarded_unlocks: each successful
--      unlock holds one numbered slot, so a 16th unlocked row cannot exist even if code bypasses the function.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. REWARDED UNLOCKS (BR-214..219)
-- -----------------------------------------------------------------------------

-- Calendar day of an instant in a time zone, with its real start and end (23 or 25 hours on a clock change).
CREATE OR REPLACE FUNCTION app_reward_window(p_at timestamptz, p_time_zone text)
RETURNS TABLE (reward_day date, window_start timestamptz, window_end timestamptz) LANGUAGE sql STABLE AS $$
  SELECT d, d::timestamp AT TIME ZONE p_time_zone, (d + 1)::timestamp AT TIME ZONE p_time_zone
    FROM (SELECT (p_at AT TIME ZONE p_time_zone)::date AS d) AS x
$$;

-- Serializes everything that reads or changes the reward counter of one user, until the transaction ends.
-- Lock order: this lock first, then ad session and unlock rows, then the wallet.
CREATE OR REPLACE FUNCTION app_lock_reward_counter(p_user_id uuid) RETURNS void LANGUAGE sql VOLATILE AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('reward-counter:' || p_user_id::text, 0))
$$;

-- Read side for the offer and for the start of an attempt. `in_flight` = shown or verified ads that may still take a
-- slot: an attempt may start only while used + in_flight < limit, also for the week and the title, so nobody watches an
-- ad for nothing. An attempt that only starts (PENDING, AD_REQUESTED) is not counted: there is one per account at most,
-- and a new one replaces it. `used_for_title` = unlocks of the day that cover the given titles, the highest of them.
DROP FUNCTION IF EXISTS app_reward_quota(uuid, timestamptz, text);
CREATE OR REPLACE FUNCTION app_reward_quota(p_user_id uuid, p_at timestamptz, p_time_zone text, p_series_ids uuid[] DEFAULT '{}')
RETURNS TABLE (used integer, in_flight integer, used_this_week integer, used_for_title integer, reward_day date,
               resets_at timestamptz, week_resets_at timestamptz, last_unlocked_at timestamptz) LANGUAGE sql STABLE AS $$
  WITH w AS (SELECT * FROM app_reward_window(p_at, p_time_zone)),
  open_window AS (
    SELECT c.* FROM daily_reward_counters c
     WHERE c.user_id = p_user_id AND c.window_start <= p_at AND c.window_end > p_at
     ORDER BY c.window_end DESC LIMIT 1),
  today AS (SELECT c.* FROM daily_reward_counters c, w WHERE c.user_id = p_user_id AND c.reward_day = w.reward_day)
  SELECT coalesce((SELECT o.used FROM open_window o), (SELECT t.used FROM today t), 0),
         (SELECT count(*)::integer FROM rewarded_unlocks r
           WHERE r.user_id = p_user_id AND r.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED') AND r.expires_at > p_at),
         (SELECT coalesce(sum(c.used), 0)::integer FROM daily_reward_counters c
           WHERE c.user_id = p_user_id AND c.reward_day >= date_trunc('week', w.reward_day::timestamp)::date
             AND c.reward_day < date_trunc('week', w.reward_day::timestamp)::date + 7),
         (SELECT coalesce(max(x.n), 0)::integer FROM (
            SELECT count(r.id) AS n FROM unnest(p_series_ids) AS t(series_id)
              LEFT JOIN rewarded_unlocks r ON r.user_id = p_user_id AND (r.series_id = t.series_id OR t.series_id = ANY (r.covered_series_ids))
                   AND r.counter_id = coalesce((SELECT o.id FROM open_window o), (SELECT d.id FROM today d))
             GROUP BY t.series_id) AS x),
         coalesce((SELECT o.reward_day FROM open_window o), w.reward_day),
         coalesce((SELECT o.window_end FROM open_window o), w.window_end),
         (date_trunc('week', w.reward_day::timestamp) + interval '7 days') AT TIME ZONE p_time_zone,
         (SELECT max(r.unlocked_at) FROM rewarded_unlocks r WHERE r.user_id = p_user_id)
    FROM w
$$;

-- Takes one slot of the day, or refuses. Callable by concurrent transactions of the same user.
-- A window that is still open is always used to its end: changing the reset time zone therefore never opens a second
-- allowance in the middle of a day. If the new zone is still on the same calendar date afterwards, the same row goes on.
CREATE OR REPLACE FUNCTION app_take_reward_slot(p_user_id uuid, p_at timestamptz, p_time_zone text, p_daily_limit integer)
RETURNS TABLE (granted boolean, counter_id uuid, reward_day date, counter_before integer, counter_after integer, resets_at timestamptz)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_row daily_reward_counters%ROWTYPE;
  v_win record;
  v_used integer;
BEGIN
  PERFORM app_lock_reward_counter(p_user_id);

  SELECT * INTO v_row FROM daily_reward_counters c
   WHERE c.user_id = p_user_id AND c.window_start <= p_at AND c.window_end > p_at
   ORDER BY c.window_end DESC LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO v_win FROM app_reward_window(p_at, p_time_zone);
    INSERT INTO daily_reward_counters (id, user_id, reward_day, time_zone, window_start, window_end, used, daily_limit)
    VALUES (gen_random_uuid(), p_user_id, v_win.reward_day, p_time_zone,
            greatest(v_win.window_start, (SELECT max(c.window_end) FROM daily_reward_counters c WHERE c.user_id = p_user_id
                                           AND c.window_end <= p_at)),
            v_win.window_end, 0, greatest(p_daily_limit, 0))
    ON CONFLICT (user_id, reward_day) DO UPDATE
      SET window_end = greatest(daily_reward_counters.window_end, EXCLUDED.window_end),
          time_zone = EXCLUDED.time_zone, updated_at = now()
    RETURNING * INTO v_row;
  END IF;

  UPDATE daily_reward_counters c
     SET used = c.used + 1, daily_limit = p_daily_limit, last_granted_at = p_at, updated_at = now()
   WHERE c.id = v_row.id AND c.used < p_daily_limit
  RETURNING c.used INTO v_used;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, v_row.id, v_row.reward_day, v_row.used, v_row.used, v_row.window_end;
  ELSE
    RETURN QUERY SELECT true, v_row.id, v_row.reward_day, v_used - 1, v_used, v_row.window_end;
  END IF;
END $$;

-- VERIFIED -> UNLOCKED: takes the slot and opens the access in one step. Safe to repeat and to run concurrently.
-- outcome: UNLOCKED | ALREADY_DONE (this attempt was completed before) | ALREADY_UNLOCKED (another valid unlock of the
-- same target; no slot is used) | LIMIT_REACHED (day) | WEEKLY_LIMIT_REACHED | TITLE_LIMIT_REACHED | COOLDOWN (the attempt
-- started before the pause after the last unlock was over) | OFFER_ENDED. All but the first two leave the row VERIFIED; the
-- caller moves it to REJECTED with the failure code. All limits are those the attempt started with, and all are checked here
-- under the lock: start() alone cannot hold them, because two devices can start at the same moment.
CREATE OR REPLACE FUNCTION app_complete_rewarded_unlock(p_unlock_id uuid, p_at timestamptz, p_time_zone text)
RETURNS TABLE (outcome text, counter_before integer, counter_after integer, daily_limit integer, reward_day date,
               resets_at timestamptz, access_expires_at timestamptz)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_user uuid;
  u rewarded_unlocks%ROWTYPE;
  q record;
  s record;
  v_until timestamptz;
  v_refusal text;
BEGIN
  SELECT r.user_id INTO v_user FROM rewarded_unlocks r WHERE r.id = p_unlock_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'rewarded unlock % not found', p_unlock_id USING ERRCODE = 'VY006';
  END IF;
  PERFORM app_lock_reward_counter(v_user);
  SELECT * INTO u FROM rewarded_unlocks r WHERE r.id = p_unlock_id FOR UPDATE;

  IF u.status IN ('UNLOCKED', 'REVERSED') THEN
    RETURN QUERY SELECT 'ALREADY_DONE'::text, u.counter_before, u.counter_after, u.daily_limit, c.reward_day, c.window_end, u.access_expires_at
                   FROM daily_reward_counters c WHERE c.id = u.counter_id;
    RETURN;
  END IF;
  IF u.status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'rewarded unlock % is %, not VERIFIED', p_unlock_id, u.status USING ERRCODE = 'VY006';
  END IF;

  IF EXISTS (SELECT 1 FROM rewarded_unlocks o
              WHERE o.user_id = u.user_id AND o.id <> u.id AND o.status = 'UNLOCKED'
                AND (o.access_expires_at IS NULL OR o.access_expires_at > p_at)
                AND o.scope = u.scope
                AND (o.series_id, o.season_id, o.episode_id, o.bundle_id) IS NOT DISTINCT FROM
                    (u.series_id, u.season_id, u.episode_id, u.bundle_id)) THEN
    RETURN QUERY SELECT 'ALREADY_UNLOCKED'::text, NULL::integer, NULL::integer, u.daily_limit, NULL::date, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;

  v_until := CASE u.duration_mode
               WHEN 'PERIOD' THEN p_at + make_interval(hours => u.duration_hours)
               WHEN 'FIXED_END' THEN u.fixed_end_at
             END;
  IF v_until <= p_at THEN
    RETURN QUERY SELECT 'OFFER_ENDED'::text, NULL::integer, NULL::integer, u.daily_limit, NULL::date, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;

  SELECT * INTO q FROM app_reward_quota(u.user_id, p_at, p_time_zone,
    CASE WHEN u.series_id IS NULL THEN u.covered_series_ids ELSE ARRAY[u.series_id] END);
  v_refusal := CASE WHEN q.used >= u.daily_limit THEN NULL  -- the slot function answers, with the numbers of the day
                    WHEN q.used_this_week >= u.weekly_limit THEN 'WEEKLY_LIMIT_REACHED'
                    WHEN q.used_for_title >= u.title_daily_limit THEN 'TITLE_LIMIT_REACHED'
                    WHEN u.cooldown_seconds > 0 AND u.created_at < q.last_unlocked_at + make_interval(secs => u.cooldown_seconds) THEN 'COOLDOWN'
               END;
  IF v_refusal IS NOT NULL THEN
    RETURN QUERY SELECT v_refusal, q.used, q.used, u.daily_limit, q.reward_day,
      CASE v_refusal WHEN 'WEEKLY_LIMIT_REACHED' THEN q.week_resets_at
                     WHEN 'COOLDOWN' THEN q.last_unlocked_at + make_interval(secs => u.cooldown_seconds)
                     ELSE q.resets_at END, NULL::timestamptz;
    RETURN;
  END IF;

  SELECT * INTO s FROM app_take_reward_slot(u.user_id, p_at, p_time_zone, u.daily_limit);
  IF NOT s.granted THEN
    RETURN QUERY SELECT 'LIMIT_REACHED'::text, s.counter_before, s.counter_after, u.daily_limit, s.reward_day, s.resets_at, NULL::timestamptz;
    RETURN;
  END IF;

  UPDATE rewarded_unlocks r
     SET status = 'UNLOCKED', counter_id = s.counter_id, counter_before = s.counter_before, counter_after = s.counter_after,
         unlocked_at = p_at, access_expires_at = v_until, failure_code = NULL, updated_at = now()
   WHERE r.id = u.id;
  RETURN QUERY SELECT 'UNLOCKED'::text, s.counter_before, s.counter_after, u.daily_limit, s.reward_day, s.resets_at, v_until;
END $$;

-- The counter starts at 0, moves by exactly 1 and never goes down. Its window may only grow.
CREATE OR REPLACE FUNCTION app_daily_reward_counters_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used <> 0 THEN
      RAISE EXCEPTION 'daily_reward_counters: a counter starts at 0' USING ERRCODE = 'VY002';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.user_id, NEW.reward_day, NEW.window_start, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.user_id, OLD.reward_day, OLD.window_start, OLD.created_at)
     OR NEW.window_end < OLD.window_end THEN
    RAISE EXCEPTION 'daily_reward_counters: user and day are immutable' USING ERRCODE = 'VY001';
  END IF;
  IF NEW.used NOT IN (OLD.used, OLD.used + 1) THEN
    RAISE EXCEPTION 'daily_reward_counters: used may only grow by 1 (% -> %)', OLD.used, NEW.used USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_daily_reward_counters_guard ON daily_reward_counters;
CREATE TRIGGER trg_daily_reward_counters_guard BEFORE INSERT OR UPDATE ON daily_reward_counters
  FOR EACH ROW EXECUTE FUNCTION app_daily_reward_counters_guard();

-- State machine and evidence of an unlock.
CREATE OR REPLACE FUNCTION app_rewarded_unlocks_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c record;
  a record;
  p record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'rewarded_unlocks: an attempt starts as PENDING' USING ERRCODE = 'VY006';
    END IF;
    -- A forgotten copy would mean "no limit", so the copy is compared with the policy.
    SELECT * INTO p FROM rewarded_unlock_policies WHERE id = NEW.policy_id;
    IF (NEW.daily_limit, NEW.weekly_limit, NEW.title_daily_limit, NEW.cooldown_seconds, NEW.duration_mode, NEW.duration_hours, NEW.fixed_end_at)
       IS DISTINCT FROM
       (p.daily_limit, p.weekly_limit, p.title_daily_limit, p.cooldown_seconds, p.duration_mode, p.duration_hours, p.fixed_end_at) THEN
      RAISE EXCEPTION 'rewarded_unlocks: the rules of the attempt differ from its policy' USING ERRCODE = 'VY006';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.user_id, NEW.scope, NEW.series_id, NEW.season_id, NEW.episode_id, NEW.bundle_id, NEW.covered_series_ids,
      NEW.requested_episode_id, NEW.platform, NEW.network, NEW.policy_id, NEW.daily_limit, NEW.weekly_limit, NEW.title_daily_limit,
      NEW.cooldown_seconds, NEW.duration_mode, NEW.duration_hours, NEW.fixed_end_at, NEW.country_code, NEW.idempotency_key,
      NEW.expires_at, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.scope, OLD.series_id, OLD.season_id, OLD.episode_id, OLD.bundle_id, OLD.covered_series_ids,
      OLD.requested_episode_id, OLD.platform, OLD.network, OLD.policy_id, OLD.daily_limit, OLD.weekly_limit, OLD.title_daily_limit,
      OLD.cooldown_seconds, OLD.duration_mode, OLD.duration_hours, OLD.fixed_end_at, OLD.country_code, OLD.idempotency_key,
      OLD.expires_at, OLD.is_test, OLD.created_at)
     OR (OLD.ad_session_id IS NOT NULL AND NEW.ad_session_id IS DISTINCT FROM OLD.ad_session_id)
     OR (OLD.provider_event_id IS NOT NULL
         AND (NEW.provider_event_id, NEW.provider_event_at) IS DISTINCT FROM (OLD.provider_event_id, OLD.provider_event_at)) THEN
    RAISE EXCEPTION 'rewarded_unlocks: the attempt and its evidence are immutable' USING ERRCODE = 'VY001';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING'              AND NEW.status IN ('AD_REQUESTED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'AD_REQUESTED'         AND NEW.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'AD_SHOWN'             AND NEW.status IN ('VERIFICATION_PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'VERIFICATION_PENDING' AND NEW.status IN ('VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    -- the client reported a failure, but the provider proves in time that the ad was watched
    OR (OLD.status = 'FAILED'               AND NEW.status = 'VERIFIED')
    -- the proof was signed in time and only delivered late, for example after an outage here (BR-507)
    OR (OLD.status = 'EXPIRED'              AND NEW.status = 'VERIFIED'
        AND coalesce(NEW.provider_event_at <= OLD.expires_at, false))
    OR (OLD.status = 'VERIFIED'             AND NEW.status IN ('UNLOCKED', 'REJECTED'))
    OR (OLD.status = 'UNLOCKED'             AND NEW.status = 'REVERSED')) THEN
    RAISE EXCEPTION 'rewarded_unlocks: % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'VY006';
  END IF;

  IF OLD.status IN ('UNLOCKED', 'REVERSED')
     AND (NEW.counter_id, NEW.counter_before, NEW.counter_after, NEW.unlocked_at, NEW.access_expires_at, NEW.verified_at, NEW.verification_state)
         IS DISTINCT FROM
         (OLD.counter_id, OLD.counter_before, OLD.counter_after, OLD.unlocked_at, OLD.access_expires_at, OLD.verified_at, OLD.verification_state) THEN
    RAISE EXCEPTION 'rewarded_unlocks: an unlock can only be reversed, not changed' USING ERRCODE = 'VY001';
  END IF;

  -- Without a proof of the network (BR-521): only while the owner allows it for this network and platform, only for an ad
  -- that was shown and ended in time, and never under the name VERIFIED.
  IF NEW.status = 'VERIFIED' AND OLD.status <> 'VERIFIED' AND NEW.verification_state = 'CLIENT_ATTESTED' THEN
    PERFORM 1 FROM ad_providers ap
      WHERE ap.platform = NEW.platform AND ap.network = NEW.network AND ap.client_attested_allowed FOR SHARE;
    IF NOT FOUND OR OLD.status NOT IN ('AD_SHOWN', 'VERIFICATION_PENDING')
       OR coalesce(NEW.client_completed_at > OLD.expires_at, true) THEN
      RAISE EXCEPTION 'rewarded_unlocks: an ad without a proof of the network opens nothing here' USING ERRCODE = 'VY006';
    END IF;
  END IF;

  IF NEW.status = 'UNLOCKED' AND OLD.status <> 'UNLOCKED' THEN
    SELECT user_id, used INTO c FROM daily_reward_counters WHERE id = NEW.counter_id FOR UPDATE;
    IF NOT FOUND OR c.user_id <> NEW.user_id OR c.used <> NEW.counter_after THEN
      RAISE EXCEPTION 'rewarded_unlocks: the slot does not match the counter' USING ERRCODE = 'VY002';
    END IF;
    SELECT user_id, purpose, network, verification_state, provider_transaction_id, is_test INTO a
      FROM ad_sessions WHERE id = NEW.ad_session_id;
    IF NOT FOUND OR a.user_id <> NEW.user_id OR a.purpose <> 'CONTENT_UNLOCK' OR a.network <> NEW.network
       OR a.verification_state IS DISTINCT FROM NEW.verification_state OR a.provider_transaction_id IS DISTINCT FROM NEW.provider_event_id
       OR a.is_test <> NEW.is_test THEN
      RAISE EXCEPTION 'rewarded_unlocks: no ad session of this user with the same proof backs the unlock' USING ERRCODE = 'VY002';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_rewarded_unlocks_guard ON rewarded_unlocks;
CREATE TRIGGER trg_rewarded_unlocks_guard BEFORE INSERT OR UPDATE ON rewarded_unlocks
  FOR EACH ROW EXECUTE FUNCTION app_rewarded_unlocks_guard();

-- A policy version is never edited: it is retired once and replaced.
CREATE OR REPLACE FUNCTION app_rewarded_unlock_policies_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.retired_at IS NOT NULL OR to_jsonb(NEW) - 'retired_at' IS DISTINCT FROM to_jsonb(OLD) - 'retired_at' THEN
    RAISE EXCEPTION 'rewarded_unlock_policies: only retired_at may be set, once' USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_rewarded_unlock_policies_guard ON rewarded_unlock_policies;
CREATE TRIGGER trg_rewarded_unlock_policies_guard BEFORE UPDATE ON rewarded_unlock_policies
  FOR EACH ROW EXECUTE FUNCTION app_rewarded_unlock_policies_guard();

-- -----------------------------------------------------------------------------
-- 2. FILMS (BR-113)
-- -----------------------------------------------------------------------------
-- A film's only EPISODE row is season 1, episode 1; the unique key (series, kind, season, episode) then allows one.
CREATE OR REPLACE FUNCTION app_episodes_film_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_type content_type;
BEGIN
  IF NEW.kind = 'EPISODE' THEN
    SELECT content_type INTO v_type FROM series WHERE id = NEW.series_id FOR SHARE;
    IF v_type = 'FILM' AND (NEW.season_number <> 1 OR NEW.episode_number <> 1) THEN
      RAISE EXCEPTION 'a film has exactly one episode (season 1, episode 1)' USING ERRCODE = 'VY006';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_episodes_film_rules ON episodes;
CREATE TRIGGER trg_episodes_film_rules BEFORE INSERT OR UPDATE OF series_id, kind, season_number, episode_number ON episodes
  FOR EACH ROW EXECUTE FUNCTION app_episodes_film_rules();

CREATE OR REPLACE FUNCTION app_series_content_type_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.content_type IS DISTINCT FROM OLD.content_type THEN
    IF OLD.first_published_at IS NOT NULL THEN
      RAISE EXCEPTION 'series.content_type is frozen after the first publication' USING ERRCODE = 'VY006';
    END IF;
    IF NEW.content_type = 'FILM' AND EXISTS (SELECT 1 FROM episodes e WHERE e.series_id = NEW.id AND e.kind = 'EPISODE'
                                               AND (e.season_number, e.episode_number) <> (1, 1)) THEN
      RAISE EXCEPTION 'a title with several episodes cannot become a film' USING ERRCODE = 'VY006';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_series_content_type_guard ON series;
CREATE TRIGGER trg_series_content_type_guard BEFORE UPDATE OF content_type ON series
  FOR EACH ROW EXECUTE FUNCTION app_series_content_type_guard();

-- -----------------------------------------------------------------------------
-- 3. PAYMENTS, SETTLEMENTS, OWNER DECISIONS
-- -----------------------------------------------------------------------------
-- Inside a mobile app only the store may sell, unless a store programme allows another provider (BR-400, BR-417).
CREATE OR REPLACE FUNCTION app_payment_routes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_store billing_store;
BEGIN
  SELECT store INTO v_store FROM payment_providers WHERE id = NEW.provider_id;
  IF (v_store = 'APPLE' AND NEW.platform <> 'IOS') OR (v_store = 'GOOGLE' AND NEW.platform <> 'ANDROID') THEN
    RAISE EXCEPTION 'payment_routes: % sells only in its own app', v_store USING ERRCODE = 'VY006';
  END IF;
  IF NEW.is_enabled AND NEW.platform <> 'WEB' AND v_store NOT IN ('APPLE', 'GOOGLE') AND NEW.store_policy_ref IS NULL THEN
    RAISE EXCEPTION 'payment_routes: another provider in a mobile app needs store_policy_ref' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_payment_routes_guard ON payment_routes;
CREATE TRIGGER trg_payment_routes_guard BEFORE INSERT OR UPDATE ON payment_routes
  FOR EACH ROW EXECUTE FUNCTION app_payment_routes_guard();

-- What the buyer agreed to, with its consents, does not change after the order was made.
CREATE OR REPLACE FUNCTION app_checkout_sessions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.user_id, NEW.product_id, NEW.purpose, NEW.provider, NEW.provider_key, NEW.merchant_reference, NEW.amount_minor,
      NEW.currency, NEW.coins, NEW.is_first_purchase_offer, NEW.recurring_consent_at, NEW.recurring_consent_version,
      NEW.renewal_amount_minor, NEW.withdrawal_waiver_at, NEW.withdrawal_waiver_version, NEW.replaces_subscription_id, NEW.extra_days,
      NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.product_id, OLD.purpose, OLD.provider, OLD.provider_key, OLD.merchant_reference, OLD.amount_minor,
      OLD.currency, OLD.coins, OLD.is_first_purchase_offer, OLD.recurring_consent_at, OLD.recurring_consent_version,
      OLD.renewal_amount_minor, OLD.withdrawal_waiver_at, OLD.withdrawal_waiver_version, OLD.replaces_subscription_id, OLD.extra_days,
      OLD.is_test, OLD.created_at)
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id) THEN
    RAISE EXCEPTION 'checkout_sessions: the order is immutable' USING ERRCODE = 'VY001';
  END IF;
  -- FAILED, CANCELLED and EXPIRED may still become COMPLETED: the money arrived after all (BR-416).
  IF OLD.status = 'COMPLETED' AND NEW.status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'checkout_sessions: a paid order stays COMPLETED' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_checkout_sessions_guard ON checkout_sessions;
CREATE TRIGGER trg_checkout_sessions_guard BEFORE UPDATE ON checkout_sessions
  FOR EACH ROW EXECUTE FUNCTION app_checkout_sessions_guard();

-- Facts of a bank statement never change; only the match and the category are worked on.
CREATE OR REPLACE FUNCTION app_bank_statement_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.import_id, NEW.account_label, NEW.bank_reference, NEW.booked_on, NEW.amount_minor, NEW.currency,
      NEW.balance_after_minor, NEW.counterparty, NEW.description, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.import_id, OLD.account_label, OLD.bank_reference, OLD.booked_on, OLD.amount_minor, OLD.currency,
      OLD.balance_after_minor, OLD.counterparty, OLD.description, OLD.is_test, OLD.created_at) THEN
    RAISE EXCEPTION 'bank_statement_lines: the booking is immutable' USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_bank_statement_lines_guard ON bank_statement_lines;
CREATE TRIGGER trg_bank_statement_lines_guard BEFORE UPDATE ON bank_statement_lines
  FOR EACH ROW EXECUTE FUNCTION app_bank_statement_lines_guard();

-- BR-859: requester and decider may be one person only when that person holds the owner role now.
CREATE OR REPLACE FUNCTION app_approvals_owner_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status <> 'PENDING' THEN
    RAISE EXCEPTION 'approvals: a request starts as PENDING' USING ERRCODE = 'VY006';
  END IF;
  IF NEW.is_owner_decision AND (NEW.decided_by_id IS NULL OR NOT EXISTS (
       SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
        WHERE a.user_id = NEW.decided_by_id AND r.key = 'owner' AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at > now()))) THEN
    RAISE EXCEPTION 'approvals: only the owner may decide alone' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_approvals_owner_decision ON approvals;
CREATE TRIGGER trg_approvals_owner_decision BEFORE INSERT OR UPDATE OF decided_by_id, is_owner_decision ON approvals
  FOR EACH ROW EXECUTE FUNCTION app_approvals_owner_decision();

DROP TRIGGER IF EXISTS trg_payment_events_append_only ON payment_events;
CREATE TRIGGER trg_payment_events_append_only BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();
DROP TRIGGER IF EXISTS trg_support_ticket_messages_insert_only ON support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_insert_only BEFORE UPDATE ON support_ticket_messages
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rewarded_unlocks','daily_reward_counters','rewarded_unlock_policies','checkout_sessions',
    'payment_providers','provider_settlements','provider_settlement_lines','bank_statement_lines','tax_rates']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_no_delete ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_delete()', t, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['rewarded_unlocks','daily_reward_counters','rewarded_unlock_policies','checkout_sessions',
    'payment_events','provider_settlements','provider_settlement_lines','bank_statement_lines']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_no_truncate ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app_guard_truncate()', t, t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. CHECK CONSTRAINTS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_all_currencies(p text[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(bool_and(c ~ '^[A-Z]{3}$'), true) FROM unnest(p) AS c $$;

-- Where the main face stands in a picture (QUALITY_BAR 4): fractions of the height from the top, each optional, in this order.
CREATE OR REPLACE FUNCTION app_is_focus(p jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_typeof(p) = 'object' AND p - ARRAY['head', 'brows', 'lips', 'chin'] = '{}'::jsonb AND p <> '{}'::jsonb
     AND coalesce((SELECT bool_and(CASE WHEN jsonb_typeof(v.value) = 'number' THEN (v.value #>> '{}')::numeric BETWEEN 0 AND 1 ELSE false END)
                     FROM jsonb_each(p) AS v), false)
     AND NOT EXISTS (SELECT 1 FROM (SELECT (p ->> k)::numeric AS y, lag((p ->> k)::numeric) OVER (ORDER BY n) AS above
                                      FROM unnest(ARRAY['head', 'brows', 'lips', 'chin']) WITH ORDINALITY AS o(k, n)
                                     WHERE jsonb_typeof(p -> k) = 'number') AS x WHERE x.above >= x.y)
$$;
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS ck_media_assets_focus;
ALTER TABLE media_assets ADD CONSTRAINT ck_media_assets_focus CHECK (focus IS NULL OR (kind = 'IMAGE' AND app_is_focus(focus)));

-- 4.1 rewarded unlocks ----------------------------------------------------------
ALTER TABLE rewarded_unlock_policies DROP CONSTRAINT IF EXISTS ck_rewarded_unlock_policies_values;
ALTER TABLE rewarded_unlock_policies ADD CONSTRAINT ck_rewarded_unlock_policies_values CHECK (
  app_is_country(country_code) AND daily_limit BETWEEN 0 AND 200
  AND (weekly_limit IS NULL OR weekly_limit BETWEEN 0 AND 1400)
  AND (title_daily_limit IS NULL OR title_daily_limit BETWEEN 1 AND 200)
  AND cooldown_seconds BETWEEN 0 AND 86400 AND min_account_age_hours BETWEEN 0 AND 8760
  AND max_risk_score BETWEEN 0 AND 100 AND cardinality(allowed_scopes) > 0
  AND (retired_at IS NULL OR retired_at >= effective_from) AND char_length(reason_text) >= 10);
ALTER TABLE rewarded_unlock_policies DROP CONSTRAINT IF EXISTS ck_rewarded_unlock_policies_duration;
ALTER TABLE rewarded_unlock_policies ADD CONSTRAINT ck_rewarded_unlock_policies_duration CHECK (
  (duration_mode = 'PERIOD') = (duration_hours IS NOT NULL) AND (duration_hours IS NULL OR duration_hours BETWEEN 1 AND 8760)
  AND (duration_mode = 'FIXED_END') = (fixed_end_at IS NOT NULL));

ALTER TABLE daily_reward_counters DROP CONSTRAINT IF EXISTS ck_daily_reward_counters_limit;
ALTER TABLE daily_reward_counters ADD CONSTRAINT ck_daily_reward_counters_limit CHECK (
  used >= 0 AND used <= daily_limit AND window_end > window_start);

ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_target;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_target CHECK (
  (scope = 'EPISODE' AND series_id IS NOT NULL AND episode_id IS NOT NULL AND season_id IS NULL AND bundle_id IS NULL)
  OR (scope = 'FILM' AND series_id IS NOT NULL AND episode_id IS NULL AND season_id IS NULL AND bundle_id IS NULL)
  OR (scope = 'SEASON' AND series_id IS NOT NULL AND season_id IS NOT NULL AND episode_id IS NULL AND bundle_id IS NULL)
  OR (scope = 'BUNDLE' AND bundle_id IS NOT NULL AND series_id IS NULL AND episode_id IS NULL AND season_id IS NULL
      AND cardinality(covered_series_ids) > 0));
ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_duration;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_duration CHECK (
  (duration_mode = 'PERIOD') = (duration_hours IS NOT NULL) AND (duration_mode = 'FIXED_END') = (fixed_end_at IS NOT NULL));
-- Unlocked means: a proof, an ad session, one numbered slot within the limit. Nothing else has these fields. The proof is the
-- event of the network (VERIFIED), or, where the owner allows it, the report of the app or browser (CLIENT_ATTESTED, BR-521).
ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_unlocked;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_unlocked CHECK (
  CASE WHEN status IN ('UNLOCKED', 'REVERSED') THEN
    coalesce(((verification_state = 'VERIFIED' AND provider_event_id IS NOT NULL)
        OR (verification_state = 'CLIENT_ATTESTED' AND provider_event_id IS NULL AND client_completed_at IS NOT NULL))
      AND verified_at IS NOT NULL AND ad_session_id IS NOT NULL AND unlocked_at IS NOT NULL AND counter_id IS NOT NULL AND counter_after = counter_before + 1
      AND counter_after BETWEEN 1 AND daily_limit
      AND (duration_mode = 'PERMANENT') = (access_expires_at IS NULL)
      AND (access_expires_at IS NULL OR access_expires_at > unlocked_at), false)
  ELSE num_nonnulls(unlocked_at, counter_id, counter_before, counter_after, access_expires_at) = 0 END);
ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_states;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_states CHECK (
  (status <> 'VERIFIED' OR coalesce(verified_at IS NOT NULL AND ((verification_state = 'VERIFIED' AND provider_event_id IS NOT NULL)
      OR (verification_state = 'CLIENT_ATTESTED' AND provider_event_id IS NULL AND client_completed_at IS NOT NULL)), false))
  AND (status NOT IN ('FAILED', 'REJECTED', 'EXPIRED') OR failure_code IS NOT NULL)
  AND (status = 'REVERSED') = (reversed_at IS NOT NULL)
  AND (status <> 'REVERSED' OR (reverse_reason IS NOT NULL AND approval_id IS NOT NULL AND reversed_by_id IS NOT NULL))
  AND risk_score BETWEEN 0 AND 100 AND expires_at > created_at
  AND (country_code IS NULL OR app_is_country(country_code)));

ALTER TABLE ad_sessions DROP CONSTRAINT IF EXISTS ck_ad_sessions_slot;
ALTER TABLE ad_sessions ADD CONSTRAINT ck_ad_sessions_slot CHECK (
  (counter_id IS NULL) = (counter_after IS NULL)
  AND (purpose <> 'CONTENT_UNLOCK' OR counter_id IS NULL)
  -- coins are credited only for a verified ad that used a slot of the daily limit (BR-517)
  AND (purpose <> 'COINS' OR status <> 'CREDITED' OR (counter_id IS NOT NULL AND verification_state IS NOT DISTINCT FROM 'VERIFIED')));

ALTER TABLE ad_providers DROP CONSTRAINT IF EXISTS ck_ad_providers_values;
ALTER TABLE ad_providers ADD CONSTRAINT ck_ad_providers_values CHECK (
  (platform = 'WEB') = (network IN ('GAM_WEB', 'YANDEX_WEB', 'APPLIXIR_WEB', 'TEST_WEB')) AND jsonb_typeof(config) = 'object'
  AND (NOT content_unlock_approved
       OR ((verification_method <> 'NONE' OR client_attested_allowed) AND policy_checked_at IS NOT NULL AND policy_source_url IS NOT NULL))
  -- The owner took the risk by name. A network that proves its views does not need this (BR-521).
  AND client_attested_allowed = (client_attested_allowed_at IS NOT NULL)
  AND client_attested_allowed = (client_attested_allowed_by_id IS NOT NULL)
  AND (NOT client_attested_allowed OR verification_method = 'NONE'));

-- 4.2 titles and bundles ----------------------------------------------------------
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_content_type;
ALTER TABLE series ADD CONSTRAINT ck_series_content_type CHECK (
  (content_type = 'FILM') = (ad_unlock_scope = 'FILM') AND ad_unlock_scope <> 'BUNDLE'
  AND (content_type <> 'FILM' OR (free_episode_count = 0 AND NOT free_episode_count_auto)));
ALTER TABLE content_bundles DROP CONSTRAINT IF EXISTS ck_content_bundles_values;
ALTER TABLE content_bundles ADD CONSTRAINT ck_content_bundles_values CHECK (
  key ~ '^[a-z0-9-]+$' AND (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at));
ALTER TABLE plan_content_items DROP CONSTRAINT IF EXISTS ck_plan_content_items_one;
ALTER TABLE plan_content_items ADD CONSTRAINT ck_plan_content_items_one CHECK (num_nonnulls(series_id, genre_id, collection_id) = 1);

-- 4.3 payments --------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payments','refunds','subscriptions','checkout_sessions','saved_payment_methods']
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS ck_%s_provider_key', t, t);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT ck_%s_provider_key CHECK ((provider = ''GATEWAY'') = (provider_key <> ''''))', t, t);
  END LOOP;
END $$;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_lifecycle;
ALTER TABLE payments ADD CONSTRAINT ck_payments_lifecycle CHECK (
  (status <> 'AUTHORIZED' OR authorized_at IS NOT NULL)
  AND (status IN ('PENDING', 'AUTHORIZED', 'FAILED', 'CANCELLED') OR captured_at IS NOT NULL)
  AND ((settlement_status = 'SETTLED') = (settled_at IS NOT NULL))
  AND (settled_at IS NULL OR captured_at IS NOT NULL)
  AND (NOT is_test OR settlement_status = 'NOT_EXPECTED')                                                  -- sandbox money never arrives
  AND (status IN ('PENDING', 'AUTHORIZED', 'FAILED', 'CANCELLED') OR coins_credited = 0 OR verified_at IS NOT NULL));
ALTER TABLE payment_events DROP CONSTRAINT IF EXISTS ck_payment_events_values;
ALTER TABLE payment_events ADD CONSTRAINT ck_payment_events_values CHECK (
  (amount_minor IS NULL) = (currency IS NULL) AND (amount_minor IS NULL OR amount_minor >= 0)
  AND (currency IS NULL OR app_is_currency(currency)));
ALTER TABLE payment_providers DROP CONSTRAINT IF EXISTS ck_payment_providers_values;
ALTER TABLE payment_providers ADD CONSTRAINT ck_payment_providers_values CHECK (
  key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND adapter_key ~ '^[a-z0-9_-]+$' AND jsonb_typeof(config) = 'object'
  AND app_all_countries(countries) AND NOT 'ZZ' = ANY (countries) AND app_all_currencies(currencies)
  AND (settlement_currency IS NULL OR app_is_currency(settlement_currency))
  AND (settlement_days IS NULL OR settlement_days BETWEEN 0 AND 120)
  AND (fee_bps IS NULL OR fee_bps BETWEEN 0 AND 10000) AND (fee_fixed_minor IS NULL OR fee_fixed_minor >= 0)
  AND (NOT supports_partial_refunds OR supports_refunds));
ALTER TABLE payment_routes DROP CONSTRAINT IF EXISTS ck_payment_routes_country;
ALTER TABLE payment_routes ADD CONSTRAINT ck_payment_routes_country CHECK (app_is_country(country_code) AND priority >= 0);
ALTER TABLE integration_credentials DROP CONSTRAINT IF EXISTS ck_integration_credentials_values;
ALTER TABLE integration_credentials ADD CONSTRAINT ck_integration_credentials_values CHECK (
  integration_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND name ~ '^[a-z0-9_]+$'
  AND octet_length(iv) = 12 AND octet_length(auth_tag) = 16 AND octet_length(ciphertext) > 0 AND key_version >= 1
  AND (status <> 'REVOKED' OR revoked_at IS NOT NULL));
ALTER TABLE checkout_sessions DROP CONSTRAINT IF EXISTS ck_checkout_sessions_values;
ALTER TABLE checkout_sessions ADD CONSTRAINT ck_checkout_sessions_values CHECK (
  amount_minor > 0 AND app_is_currency(currency) AND (coins IS NULL OR coins > 0) AND expires_at > created_at
  AND (status = 'COMPLETED') = (payment_id IS NOT NULL) AND (status <> 'COMPLETED' OR completed_at IS NOT NULL)
  AND (recurring_consent_at IS NULL) = (recurring_consent_version IS NULL)
  AND (recurring_consent_at IS NULL) = (renewal_amount_minor IS NULL) AND (renewal_amount_minor IS NULL OR renewal_amount_minor > 0)
  AND (withdrawal_waiver_at IS NULL) = (withdrawal_waiver_version IS NULL)
  -- the address of the payment page lives only as long as the order is open
  AND (status IN ('CREATED', 'REDIRECTED') OR (redirect_url IS NULL AND form_fields IS NULL))
  AND (form_fields IS NULL OR (redirect_url IS NOT NULL AND jsonb_typeof(form_fields) = 'object'))
  AND (NOT is_first_purchase_offer OR purpose = 'COIN_PACK')
  AND extra_days >= 0 AND (extra_days = 0 OR replaces_subscription_id IS NOT NULL)
  AND (replaces_subscription_id IS NULL OR purpose = 'SUBSCRIPTION_INITIAL')
  AND (country_code IS NULL OR app_is_country(country_code)) AND app_is_hex64(request_hash));
ALTER TABLE saved_payment_methods DROP CONSTRAINT IF EXISTS ck_saved_payment_methods_values;
ALTER TABLE saved_payment_methods ADD CONSTRAINT ck_saved_payment_methods_values CHECK (
  (last4 IS NULL OR last4 ~ '^[0-9]{4}$') AND (expiry_month IS NULL OR expiry_month BETWEEN 1 AND 12)
  AND (expiry_year IS NULL OR expiry_year BETWEEN 2020 AND 2100)
  AND octet_length(token_iv) = 12 AND octet_length(token_auth_tag) = 16 AND octet_length(token_ciphertext) > 0 AND key_version >= 1);
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_gateway;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_gateway CHECK (
  charge_attempts >= 0 AND (provider = 'GATEWAY' OR (saved_payment_method_id IS NULL AND next_charge_at IS NULL))
  -- this server charges the card itself, so the accepted price has to be known while it renews (BR-626)
  AND (provider <> 'GATEWAY' OR NOT auto_renew
       OR num_nulls(renewal_amount_minor, renewal_currency, renewal_terms_version) = 0)
  AND (renewal_amount_minor IS NULL OR renewal_amount_minor > 0) AND (renewal_currency IS NULL OR app_is_currency(renewal_currency))
  AND (period_value_minor IS NULL OR (period_value_minor >= 0 AND renewal_currency IS NOT NULL))
  AND (next_plan_id IS NULL OR (next_plan_id <> plan_id AND auto_renew)));
-- BR-613: the extra days of an upgrade and the time taken back are never negative; the payment goes with the days
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_upgrade_credit;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_upgrade_credit CHECK (
  upgrade_credit_days >= 0 AND upgrade_credit_taken_ms >= 0
  AND (upgrade_credit_payment_id IS NOT NULL OR (upgrade_credit_days = 0 AND upgrade_credit_taken_ms = 0)));

-- 4.4 finance ---------------------------------------------------------------------
ALTER TABLE finance_imports DROP CONSTRAINT IF EXISTS ck_finance_imports_values;
ALTER TABLE finance_imports ADD CONSTRAINT ck_finance_imports_values CHECK (
  app_is_hex64(content_sha256) AND row_count >= 0 AND accepted_count BETWEEN 0 AND row_count
  AND (kind = 'BANK_STATEMENT') = (source_type IS NULL)
  AND (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)
  AND (status NOT IN ('COMPLETED', 'PARTIAL', 'FAILED') OR finished_at IS NOT NULL));
ALTER TABLE provider_settlements DROP CONSTRAINT IF EXISTS ck_provider_settlements_arithmetic;
ALTER TABLE provider_settlements ADD CONSTRAINT ck_provider_settlements_arithmetic CHECK (
  net_minor = gross_minor - refunds_minor - chargebacks_minor - fees_minor - tax_withheld_minor + adjustments_minor
  AND gross_minor >= 0 AND refunds_minor >= 0 AND chargebacks_minor >= 0 AND fees_minor >= 0 AND tax_withheld_minor >= 0
  AND app_is_currency(currency) AND period_end >= period_start
  AND (status NOT IN ('PAID', 'MATCHED') OR paid_out_on IS NOT NULL));
ALTER TABLE provider_settlement_lines DROP CONSTRAINT IF EXISTS ck_provider_settlement_lines_values;
ALTER TABLE provider_settlement_lines ADD CONSTRAINT ck_provider_settlement_lines_values CHECK (
  line_no >= 1 AND app_is_currency(currency) AND num_nonnulls(payment_id, refund_id) <= 1
  AND (match_status NOT IN ('MATCHED', 'MISMATCH') OR type NOT IN ('CHARGE', 'REFUND', 'CHARGEBACK') OR num_nonnulls(payment_id, refund_id) = 1));
ALTER TABLE bank_statement_lines DROP CONSTRAINT IF EXISTS ck_bank_statement_lines_values;
ALTER TABLE bank_statement_lines ADD CONSTRAINT ck_bank_statement_lines_values CHECK (
  amount_minor <> 0 AND app_is_currency(currency) AND num_nonnulls(settlement_id, expense_id) <= 1
  AND (settlement_id IS NULL AND expense_id IS NULL OR match_status IN ('MATCHED', 'MISMATCH'))
  AND account_label !~ '[0-9]{8,}');                                                                      -- no account numbers
ALTER TABLE tax_rates DROP CONSTRAINT IF EXISTS ck_tax_rates_values;
ALTER TABLE tax_rates ADD CONSTRAINT ck_tax_rates_values CHECK (
  app_is_country(country_code) AND rate_bps BETWEEN 0 AND 10000 AND (effective_to IS NULL OR effective_to > effective_from));
ALTER TABLE staff_exports DROP CONSTRAINT IF EXISTS ck_staff_exports_ready;
ALTER TABLE staff_exports ADD CONSTRAINT ck_staff_exports_ready CHECK (
  jsonb_typeof(filters) = 'object'
  AND (status <> 'READY' OR (storage_key IS NOT NULL AND file_name IS NOT NULL AND completed_at IS NOT NULL AND expires_at IS NOT NULL))
  AND (status <> 'EXPIRED' OR storage_key IS NULL) AND (status <> 'FAILED' OR error_code IS NOT NULL));
ALTER TABLE report_schedules DROP CONSTRAINT IF EXISTS ck_report_schedules_values;
ALTER TABLE report_schedules ADD CONSTRAINT ck_report_schedules_values CHECK (
  jsonb_typeof(filters) = 'object' AND cardinality(recipient_ids) BETWEEN 1 AND 20 AND (NOT is_active OR next_run_at IS NOT NULL));

-- 4.5 statistics --------------------------------------------------------------------
ALTER TABLE episode_stats_daily DROP CONSTRAINT IF EXISTS ck_episode_stats_daily_values;
ALTER TABLE episode_stats_daily ADD CONSTRAINT ck_episode_stats_daily_values CHECK (
  valid_views = free_views + ad_unlock_views + coin_unlock_views + plan_views + grant_views
  AND least(plays, valid_views, suspicious_views, distinct_viewers, completes, free_views, ad_unlock_views, coin_unlock_views,
            plan_views, grant_views, ad_unlocks, coin_unlocks, coins_spent) >= 0
  AND valid_views + suspicious_views <= plays AND watch_seconds >= 0 AND cardinality(reached_buckets) IN (0, 20));

-- -----------------------------------------------------------------------------
-- 5. UNIQUE AND PARTIAL INDEXES
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlock_policies_live ON rewarded_unlock_policies (country_code, platform)
  NULLS NOT DISTINCT WHERE retired_at IS NULL;
-- one numbered slot, one unlock
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_slot ON rewarded_unlocks (counter_id, counter_after) WHERE counter_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ad_sessions_slot ON ad_sessions (counter_id, counter_after) WHERE counter_id IS NOT NULL;
-- one provider event, one unlock
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_provider_event ON rewarded_unlocks (network, provider_event_id)
  WHERE provider_event_id IS NOT NULL;
-- one starting attempt per account: a tap on a second device replaces it (SUPERSEDED), so the quota needs no guess about it
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_starting ON rewarded_unlocks (user_id) WHERE status IN ('PENDING', 'AD_REQUESTED');
-- one running attempt per target. VERIFIED is left out: the late callback of a failed attempt may arrive while a second
-- attempt for the same target runs; the first one to complete wins and the other ends as ALREADY_UNLOCKED.
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_open ON rewarded_unlocks (user_id, scope, (coalesce(bundle_id, season_id, episode_id, series_id)))
  WHERE status IN ('PENDING', 'AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING');
CREATE INDEX IF NOT EXISTS ix_rewarded_unlocks_live_p ON rewarded_unlocks (user_id, access_expires_at) WHERE status = 'UNLOCKED';  -- resolver
CREATE INDEX IF NOT EXISTS ix_rewarded_unlocks_expiry_p ON rewarded_unlocks (expires_at)
  WHERE status IN ('PENDING', 'AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING');                                                 -- expiry job
CREATE INDEX IF NOT EXISTS ix_daily_reward_counters_full_p ON daily_reward_counters (reward_day) WHERE used >= daily_limit;        -- "reached the limit"

CREATE UNIQUE INDEX IF NOT EXISTS ux_subscription_plans_free ON subscription_plans (plan_group) WHERE tier = 'FREE' AND is_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_integration_credentials_active ON integration_credentials (integration_key, name, is_test_mode)
  WHERE status = 'ACTIVE';
-- one open order with the first purchase offer. A late payment of an older one is checked again when it is credited (BR-408).
CREATE UNIQUE INDEX IF NOT EXISTS ux_checkout_sessions_first_offer ON checkout_sessions (user_id)
  WHERE is_first_purchase_offer AND status IN ('CREATED', 'REDIRECTED');
CREATE INDEX IF NOT EXISTS ix_checkout_sessions_open_p ON checkout_sessions (expires_at) WHERE status IN ('CREATED', 'REDIRECTED');
CREATE INDEX IF NOT EXISTS ix_subscriptions_charge_p ON subscriptions (next_charge_at) WHERE next_charge_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payments_unsettled_p ON payments (captured_at) WHERE settlement_status IN ('PENDING', 'HELD') AND captured_at IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. DEFAULT POLICY AND RECONCILIATION
-- -----------------------------------------------------------------------------
-- The platform always has a default: 10 unlocks per account and day since D-036 (brief 6 said 15; the owner changes it).
INSERT INTO rewarded_unlock_policies (id, reason_text)
SELECT gen_random_uuid(), 'Default: 10 successful unlocks per account and day (D-036)'
 WHERE NOT EXISTS (SELECT 1 FROM rewarded_unlock_policies WHERE country_code = 'ZZ' AND platform IS NULL AND retired_at IS NULL);

-- Nightly REWARD_COUNTERS reconciliation: counters whose number differs from the slots that rows really hold.
CREATE OR REPLACE FUNCTION app_reward_counter_breaks(p_from_day date)
RETURNS TABLE (counter_id uuid, user_id uuid, reward_day date, used integer, slots_found integer) LANGUAGE sql STABLE AS $$
  SELECT c.id, c.user_id, c.reward_day, c.used, x.n
    FROM daily_reward_counters c
    CROSS JOIN LATERAL (SELECT ((SELECT count(*) FROM rewarded_unlocks r WHERE r.counter_id = c.id)
                              + (SELECT count(*) FROM ad_sessions s WHERE s.counter_id = c.id))::integer AS n) AS x
   WHERE c.reward_day >= p_from_day AND c.used <> x.n
$$;

-- Production hardening, run by the DBA (see 001 section 9):
-- REVOKE UPDATE, DELETE, TRUNCATE ON payment_events FROM app_runtime;

COMMENT ON SCHEMA public IS 'prisma schema + prisma/sql/001_integrity.sql + 002_growth_identity.sql + 003_monetization.sql + 004_money_guards.sql';

-- Rewarded ads of guests (migration 0011, BR-757, D-035).
-- A TEST ad is always a test row; an open row has its slot day; one running attempt per guest session.
ALTER TABLE guest_ad_unlocks DROP CONSTRAINT IF EXISTS ck_guest_ad_unlocks_values;
ALTER TABLE guest_ad_unlocks ADD CONSTRAINT ck_guest_ad_unlocks_values CHECK (
  (network <> 'TEST_WEB' OR is_test)
  AND scope IN ('EPISODE', 'FILM')
  AND ((scope = 'EPISODE') = (episode_id IS NOT NULL))
  AND (status <> 'UNLOCKED' OR (unlocked_at IS NOT NULL AND reward_day IS NOT NULL))
  AND daily_limit BETWEEN 1 AND 1000);
CREATE UNIQUE INDEX IF NOT EXISTS ux_guest_ad_unlocks_starting ON guest_ad_unlocks (guest_session_id)
  WHERE status IN ('PENDING', 'AD_REQUESTED');
