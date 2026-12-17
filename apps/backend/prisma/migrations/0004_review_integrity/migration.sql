-- 0004_review_integrity: what changed in prisma/sql/001 to 003, and the new 004, copied on 2026-12-17 (docs/DATABASE.md section 6.1).
-- prisma/sql stays the readable source. Never edit this file after it was applied: copy later changes into a new migration.
SET lock_timeout = '5s';

-- >>>>> changed statements of prisma/sql/001_integrity.sql
-- Approval decisions are final.
CREATE OR REPLACE FUNCTION app_approvals_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.action, NEW.payload, NEW.payload_hash, NEW.requested_by_id, NEW.target_user_id, NEW.required_permission,
      NEW.expires_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.action, OLD.payload, OLD.payload_hash, OLD.requested_by_id, OLD.target_user_id, OLD.required_permission,
      OLD.expires_at, OLD.created_at) THEN
    RAISE EXCEPTION 'approvals: the approved command is immutable' USING ERRCODE = 'VY001';
  END IF;
  IF OLD.decided_by_id IS NOT NULL
     AND (NEW.decided_by_id, NEW.decided_at, NEW.is_owner_decision) IS DISTINCT FROM (OLD.decided_by_id, OLD.decided_at, OLD.is_owner_decision) THEN
    RAISE EXCEPTION 'approvals: decision is final' USING ERRCODE = 'VY006';
  END IF;
  -- FAILED straight from PENDING: the executor refused, its transaction was rolled back and a second one wrote this down.
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING'  AND NEW.status IN ('APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'FAILED'))
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('EXECUTED', 'FAILED'))) THEN
    RAISE EXCEPTION 'approvals: % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'VY006';
  END IF;
  IF OLD.status = 'PENDING' AND NEW.status IN ('APPROVED', 'REJECTED') AND NEW.decided_at > OLD.expires_at THEN
    RAISE EXCEPTION 'approvals: the request expired before it was decided' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_mfa;
-- Enabled without an authenticator: an owner reset it for a staff member, and a one-time recovery code is the second step (BR-860).
ALTER TABLE users ADD CONSTRAINT ck_users_mfa CHECK (mfa_enrolled_at IS NULL OR (mfa_enabled AND mfa_secret_ciphertext IS NOT NULL));
ALTER TABLE coin_operations DROP CONSTRAINT IF EXISTS ck_coin_operations_four_eyes;
ALTER TABLE coin_operations ADD CONSTRAINT ck_coin_operations_four_eyes CHECK (
  (operation_type <> 'LEDGER_REVERSAL' OR approval_id IS NOT NULL)                                        -- BR-359
  -- the granted coins count, also those that repaid a debt at once                                         -- BR-853
  AND credited_amount >= 0
  AND (operation_type NOT IN ('ADMIN_GRANT', 'COMPENSATION')
       OR (credited_amount > 0 AND net_amount <= credited_amount AND (credited_amount <= 5000 OR approval_id IS NOT NULL))));
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refunds_amounts;
ALTER TABLE refunds ADD CONSTRAINT ck_refunds_amounts CHECK (
  amount_minor > 0 AND fee_minor >= 0 AND app_is_currency(currency)
  AND num_nonnulls(provider_refund_id, refund_reference) >= 1
  AND CASE WHEN kind IN ('REFUND_REVERSAL', 'DISPUTE_WON') THEN coins_clawed_back <= 0 ELSE coins_clawed_back >= 0 END);
-- <<<<<

-- >>>>> changed statements of prisma/sql/002_growth_identity.sql
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_mfa_enrolment;
ALTER TABLE users ADD CONSTRAINT ck_users_mfa_enrolment CHECK (mfa_key_version >= 1);
-- <<<<<

-- >>>>> changed statements of prisma/sql/003_monetization.sql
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

  IF NEW.status = 'UNLOCKED' AND OLD.status <> 'UNLOCKED' THEN
    SELECT user_id, used INTO c FROM daily_reward_counters WHERE id = NEW.counter_id FOR UPDATE;
    IF NOT FOUND OR c.user_id <> NEW.user_id OR c.used <> NEW.counter_after THEN
      RAISE EXCEPTION 'rewarded_unlocks: the slot does not match the counter' USING ERRCODE = 'VY002';
    END IF;
    SELECT user_id, purpose, network, verification_state, provider_transaction_id, is_test INTO a
      FROM ad_sessions WHERE id = NEW.ad_session_id;
    IF NOT FOUND OR a.user_id <> NEW.user_id OR a.purpose <> 'CONTENT_UNLOCK' OR a.network <> NEW.network
       OR a.verification_state IS DISTINCT FROM 'VERIFIED' OR a.provider_transaction_id IS DISTINCT FROM NEW.provider_event_id
       OR a.is_test <> NEW.is_test THEN
      RAISE EXCEPTION 'rewarded_unlocks: no verified ad session of this user backs the unlock' USING ERRCODE = 'VY002';
    END IF;
  END IF;
  RETURN NEW;
END $$;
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
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_gateway;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_gateway CHECK (
  charge_attempts >= 0 AND (provider = 'GATEWAY' OR (saved_payment_method_id IS NULL AND next_charge_at IS NULL))
  -- this server charges the card itself, so the accepted price has to be known while it renews (BR-626)
  AND (provider <> 'GATEWAY' OR NOT auto_renew
       OR num_nulls(renewal_amount_minor, renewal_currency, renewal_terms_version) = 0)
  AND (renewal_amount_minor IS NULL OR renewal_amount_minor > 0) AND (renewal_currency IS NULL OR app_is_currency(renewal_currency))
  AND (period_value_minor IS NULL OR (period_value_minor >= 0 AND renewal_currency IS NOT NULL))
  AND (next_plan_id IS NULL OR (next_plan_id <> plan_id AND auto_renew)));
-- one starting attempt per account: a tap on a second device replaces it (SUPERSEDED), so the quota needs no guess about it
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_starting ON rewarded_unlocks (user_id) WHERE status IN ('PENDING', 'AD_REQUESTED');
-- one open order with the first purchase offer. A late payment of an older one is checked again when it is credited (BR-408).
CREATE UNIQUE INDEX IF NOT EXISTS ux_checkout_sessions_first_offer ON checkout_sessions (user_id)
  WHERE is_first_purchase_offer AND status IN ('CREATED', 'REDIRECTED');
-- Production hardening, run by the DBA (see 001 section 9):
-- REVOKE UPDATE, DELETE, TRUNCATE ON payment_events FROM app_runtime;

COMMENT ON SCHEMA public IS 'prisma schema + prisma/sql/001_integrity.sql + 002_growth_identity.sql + 003_monetization.sql + 004_money_guards.sql';
-- <<<<<

-- >>>>> prisma/sql/004_money_guards.sql
-- =============================================================================
-- DASTOVIA 004_money_guards.sql  (PostgreSQL 17, architecture review of 2026-12-17)
-- -----------------------------------------------------------------------------
--   1. accounts: store binding, reward country and zone      4. approvals: every use names an approved request
--   2. payments: frozen identity, one credit per payment     5. owners: the last one stays
--   3. refunds: never more than was paid or credited         6. staff commands, fiscal receipts, plans
--
-- Runs after 001 to 003, uses their helpers and SQLSTATEs, and is idempotent like them. Services check the same rules first
-- and answer with a proper error code; a violation that reaches this file is a defect in the code above it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ACCOUNTS
-- -----------------------------------------------------------------------------
-- Google obfuscatedAccountId = SHA-256 of the billing uuid in lower case with hyphens (BR-404). The app sends the same value.
CREATE OR REPLACE FUNCTION app_users_play_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.play_obfuscated_account_id := encode(sha256(convert_to(NEW.billing_uuid::text, 'UTF8')), 'hex');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_users_play_account ON users;
CREATE TRIGGER trg_users_play_account BEFORE INSERT OR UPDATE OF billing_uuid, play_obfuscated_account_id ON users
  FOR EACH ROW EXECUTE FUNCTION app_users_play_account();
UPDATE users SET play_obfuscated_account_id = NULL
 WHERE play_obfuscated_account_id IS DISTINCT FROM encode(sha256(convert_to(billing_uuid::text, 'UTF8')), 'hex');

ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_rewards;
ALTER TABLE users ADD CONSTRAINT ck_users_rewards CHECK (
  (reward_country_code IS NULL OR app_is_country(reward_country_code))
  AND (reward_country_code IS NULL) = (reward_country_changed_at IS NULL)
  AND (reward_timezone_next IS NULL) = (reward_timezone_next_from IS NULL)
  AND (reward_timezone_next IS NULL OR reward_timezone IS NOT NULL));

-- Sandbox money gives something only to accounts that the owner marked as test accounts (BR-802, BR-804).
CREATE OR REPLACE FUNCTION app_test_value_needs_test_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.is_test_account) THEN
    RAISE EXCEPTION '%: test value for an account that is not a test account', TG_TABLE_NAME USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coin_lots','entitlements']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_test_account ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_test_account BEFORE INSERT ON %I FOR EACH ROW WHEN (NEW.is_test)
                    EXECUTE FUNCTION app_test_value_needs_test_account()', t, t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. PAYMENTS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_payments_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.user_id, NEW.provider, NEW.provider_key, NEW.kind, NEW.environment, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.user_id, OLD.provider, OLD.provider_key, OLD.kind, OLD.environment, OLD.is_test, OLD.created_at) THEN
    RAISE EXCEPTION 'payments: owner, provider and environment are immutable' USING ERRCODE = 'VY001';
  END IF;
  -- A pending purchase can still learn its order number and amount (Google). Afterwards they are facts.
  IF OLD.status <> 'PENDING'
     AND (NEW.provider_transaction_id, NEW.product_id, NEW.gross_minor, NEW.currency, NEW.quantity)
         IS DISTINCT FROM (OLD.provider_transaction_id, OLD.product_id, OLD.gross_minor, OLD.currency, OLD.quantity) THEN
    RAISE EXCEPTION 'payments: product and amount are immutable' USING ERRCODE = 'VY001';
  END IF;
  IF (OLD.captured_at IS NOT NULL AND NEW.captured_at IS DISTINCT FROM OLD.captured_at)
     OR (OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at)
     OR (OLD.coins_credited <> 0 AND NEW.coins_credited <> OLD.coins_credited) THEN
    RAISE EXCEPTION 'payments: capture, verification and credit are written once' USING ERRCODE = 'VY001';
  END IF;
  -- FAILED and CANCELLED may still become COMPLETED: the provider is right about money that did arrive.
  IF (OLD.status NOT IN ('PENDING', 'AUTHORIZED', 'FAILED', 'CANCELLED') AND NEW.status IN ('PENDING', 'AUTHORIZED', 'FAILED', 'CANCELLED'))
     OR (OLD.status <> 'PENDING' AND NEW.status = 'PENDING') THEN
    RAISE EXCEPTION 'payments: % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_payments_guard_update ON payments;
CREATE TRIGGER trg_payments_guard_update BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION app_payments_guard_update();

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_waiver;
ALTER TABLE payments ADD CONSTRAINT ck_payments_waiver CHECK ((withdrawal_waiver_at IS NULL) = (withdrawal_waiver_version IS NULL));

-- What a payment gives belongs to the person who paid, has the same test flag, and needs captured and verified money.
CREATE OR REPLACE FUNCTION app_needs_captured_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  SELECT user_id, is_test, status, captured_at, verified_at INTO p FROM payments WHERE id = NEW.payment_id FOR SHARE;
  IF p.user_id <> NEW.user_id OR p.is_test <> NEW.is_test THEN
    RAISE EXCEPTION '%: the payment belongs to another account or environment', TG_TABLE_NAME USING ERRCODE = 'VY006';
  END IF;
  IF p.captured_at IS NULL OR p.verified_at IS NULL OR p.status IN ('PENDING', 'AUTHORIZED', 'FAILED', 'CANCELLED') THEN
    RAISE EXCEPTION '%: the payment is not captured and verified', TG_TABLE_NAME USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coin_lots','entitlements']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_payment ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_payment BEFORE INSERT ON %I FOR EACH ROW WHEN (NEW.payment_id IS NOT NULL)
                    EXECUTE FUNCTION app_needs_captured_payment()', t, t);
  END LOOP;
END $$;
-- One payment, one purchase, whatever idempotency key the caller used (BR-403). Coins given back after a refund have an origin.
CREATE UNIQUE INDEX IF NOT EXISTS ux_coin_lots_payment ON coin_lots (payment_id) WHERE source = 'PURCHASE' AND origin_lot_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_entitlements_pass_payment ON entitlements (payment_id) WHERE source = 'PREMIUM_PASS';

-- -----------------------------------------------------------------------------
-- 3. REFUNDS (BR-700..726)
-- -----------------------------------------------------------------------------
-- Takes the row lock of the payment, so refund, dispute and credit of one payment run one after the other.
CREATE OR REPLACE FUNCTION app_refunds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p record;
  v_paid_back bigint;
  v_coins bigint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.payment_id, NEW.provider, NEW.provider_key, NEW.refund_reference, NEW.kind, NEW.amount_minor, NEW.currency,
        NEW.is_test, NEW.approval_id, NEW.created_at)
       IS DISTINCT FROM
       (OLD.id, OLD.payment_id, OLD.provider, OLD.provider_key, OLD.refund_reference, OLD.kind, OLD.amount_minor, OLD.currency,
        OLD.is_test, OLD.approval_id, OLD.created_at)
       OR (OLD.provider_refund_id IS NOT NULL AND NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id) THEN
      RAISE EXCEPTION 'refunds: payment, amount and references are immutable' USING ERRCODE = 'VY001';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
         (OLD.status = 'PENDING' AND NEW.status IN ('SUCCEEDED', 'FAILED')) OR (OLD.status = 'SUCCEEDED' AND NEW.status = 'REVERSED')) THEN
      RAISE EXCEPTION 'refunds: % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'VY006';
    END IF;
  END IF;

  SELECT gross_minor, currency, coins_credited, is_test INTO p FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  IF p.is_test <> NEW.is_test THEN
    RAISE EXCEPTION 'refunds: test flag differs from the payment' USING ERRCODE = 'VY006';
  END IF;
  SELECT coalesce(sum(r.amount_minor) FILTER (WHERE r.status IN ('PENDING', 'SUCCEEDED')
                                                AND r.kind IN ('REFUND', 'CHARGEBACK', 'VOIDED_PURCHASE')), 0),
         coalesce(sum(r.coins_clawed_back), 0)
    INTO v_paid_back, v_coins FROM refunds r WHERE r.payment_id = NEW.payment_id AND r.id <> NEW.id;
  -- Only refunds that we start are limited. What a store or a bank has already taken is a fact and must be recorded.
  IF TG_OP = 'INSERT' AND NEW.refund_reference IS NOT NULL
     AND (NEW.currency <> p.currency OR v_paid_back + NEW.amount_minor > p.gross_minor) THEN
    RAISE EXCEPTION 'refunds: more than was paid' USING ERRCODE = 'VY006';
  END IF;
  IF v_coins + NEW.coins_clawed_back NOT BETWEEN 0 AND p.coins_credited THEN
    RAISE EXCEPTION 'refunds: % coins clawed back of % credited', v_coins + NEW.coins_clawed_back, p.coins_credited USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_refunds_guard ON refunds;
CREATE TRIGGER trg_refunds_guard BEFORE INSERT OR UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION app_refunds_guard();

-- -----------------------------------------------------------------------------
-- 4. APPROVALS (BR-853)
-- -----------------------------------------------------------------------------
-- A row that names an approval was made while that approval was being executed: right action, right person, approved now.
CREATE OR REPLACE FUNCTION app_needs_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a record;
  v_user uuid := (to_jsonb(NEW) ->> 'user_id')::uuid;
BEGIN
  SELECT action::text AS action, status, target_user_id INTO a FROM approvals WHERE id = NEW.approval_id;
  IF TG_TABLE_NAME = 'refunds' THEN
    SELECT user_id INTO v_user FROM payments WHERE id = (to_jsonb(NEW) ->> 'payment_id')::uuid;
  END IF;
  IF a.status IS DISTINCT FROM 'APPROVED' OR NOT a.action = ANY (TG_ARGV) THEN
    RAISE EXCEPTION '%: approval % is % for %', TG_TABLE_NAME, NEW.approval_id, a.status, a.action USING ERRCODE = 'VY006';
  END IF;
  IF a.target_user_id IS DISTINCT FROM v_user AND NOT (a.target_user_id IS NULL AND a.action = 'BULK_COIN_ACTION') THEN
    RAISE EXCEPTION '%: approval % is about another account', TG_TABLE_NAME, NEW.approval_id USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_coin_operations_grant_approval ON coin_operations;
CREATE TRIGGER trg_coin_operations_grant_approval BEFORE INSERT ON coin_operations FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL AND NEW.operation_type IN ('ADMIN_GRANT', 'COMPENSATION'))
  EXECUTE FUNCTION app_needs_approval('COIN_GRANT', 'BULK_COIN_ACTION');
DROP TRIGGER IF EXISTS trg_coin_operations_reversal_approval ON coin_operations;
CREATE TRIGGER trg_coin_operations_reversal_approval BEFORE INSERT ON coin_operations FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL AND NEW.operation_type = 'LEDGER_REVERSAL')
  EXECUTE FUNCTION app_needs_approval('LEDGER_REVERSAL');
DROP TRIGGER IF EXISTS trg_coin_operations_other_approval ON coin_operations;
CREATE TRIGGER trg_coin_operations_other_approval BEFORE INSERT ON coin_operations FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL AND NEW.operation_type NOT IN ('ADMIN_GRANT', 'COMPENSATION', 'LEDGER_REVERSAL'))
  EXECUTE FUNCTION app_needs_approval('WEB_REFUND', 'UNLOCK_REVOKE');
DROP TRIGGER IF EXISTS trg_access_grants_approval ON access_grants;
CREATE TRIGGER trg_access_grants_approval BEFORE INSERT OR UPDATE OF approval_id ON access_grants FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL) EXECUTE FUNCTION app_needs_approval('ACCESS_GRANT');
DROP TRIGGER IF EXISTS trg_entitlements_approval ON entitlements;
CREATE TRIGGER trg_entitlements_approval BEFORE INSERT OR UPDATE OF approval_id ON entitlements FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL) EXECUTE FUNCTION app_needs_approval('COMP_PREMIUM');
DROP TRIGGER IF EXISTS trg_refunds_approval ON refunds;
CREATE TRIGGER trg_refunds_approval BEFORE INSERT ON refunds FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL) EXECUTE FUNCTION app_needs_approval('WEB_REFUND');
DROP TRIGGER IF EXISTS trg_rewarded_unlocks_approval ON rewarded_unlocks;
CREATE TRIGGER trg_rewarded_unlocks_approval BEFORE INSERT OR UPDATE OF approval_id ON rewarded_unlocks FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL) EXECUTE FUNCTION app_needs_approval('UNLOCK_REVOKE');
DROP TRIGGER IF EXISTS trg_user_role_assignments_approval ON user_role_assignments;
CREATE TRIGGER trg_user_role_assignments_approval BEFORE INSERT OR UPDATE OF approval_id ON user_role_assignments FOR EACH ROW
  WHEN (NEW.approval_id IS NOT NULL) EXECUTE FUNCTION app_needs_approval('ROLE_GRANT_OWNER');
DROP TRIGGER IF EXISTS trg_loc_auto_publish_approval ON localization_auto_publish_policies;
CREATE TRIGGER trg_loc_auto_publish_approval BEFORE INSERT OR UPDATE OF approval_id ON localization_auto_publish_policies FOR EACH ROW
  EXECUTE FUNCTION app_needs_approval('LOC_AUTO_PUBLISH');

-- One approval, one effect. coin_operations has UNIQUE (approval_id, user_id) because a bulk grant covers many accounts.
CREATE UNIQUE INDEX IF NOT EXISTS ux_access_grants_approval ON access_grants (approval_id) WHERE approval_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_entitlements_approval ON entitlements (approval_id) WHERE approval_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_refunds_approval ON refunds (approval_id) WHERE approval_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_rewarded_unlocks_approval ON rewarded_unlocks (approval_id) WHERE approval_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_user_role_assignments_approval ON user_role_assignments (approval_id) WHERE approval_id IS NOT NULL;

-- The limits of BR-853 add up over a rolling window. Two requests of one person, or two people for one account, must not read
-- the same sum: whoever grants takes these locks first, the one of the staff member before the one of the account.
CREATE OR REPLACE FUNCTION app_lock_four_eyes(p_staff_id uuid, p_user_id uuid) RETURNS void LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('four-eyes:staff:' || p_staff_id::text, 0));
  IF p_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('four-eyes:user:' || p_user_id::text, 0));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. OWNERS (BR-860)
-- -----------------------------------------------------------------------------
-- The first owner comes from the command line. Every later one needs the approval of an owner, and the role never runs out.
CREATE OR REPLACE FUNCTION app_owner_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = NEW.role_id AND r.key = 'owner') THEN
    RETURN NEW;
  END IF;
  IF NEW.expires_at IS NOT NULL THEN
    RAISE EXCEPTION 'user_role_assignments: the role owner has no end date' USING ERRCODE = 'VY006';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.approval_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('owner-role', 0));
    IF EXISTS (SELECT 1 FROM user_role_assignments a WHERE a.role_id = NEW.role_id AND a.revoked_at IS NULL) THEN
      RAISE EXCEPTION 'user_role_assignments: another owner needs an approval' USING ERRCODE = 'VY006';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_user_role_assignments_owner ON user_role_assignments;
CREATE TRIGGER trg_user_role_assignments_owner BEFORE INSERT OR UPDATE OF role_id, expires_at ON user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION app_owner_assignment_guard();

-- Checked at the commit and under one lock, so two owners who remove each other at the same moment cannot both succeed.
CREATE OR REPLACE FUNCTION app_keep_an_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_user uuid;
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    v_user := OLD.id;
  ELSE
    v_user := OLD.user_id;
    IF OLD.revoked_at IS NOT NULL THEN RETURN NULL; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.user_id = v_user AND r.key = 'owner') THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner-role', 0));
  IF NOT EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
                  WHERE r.key = 'owner' AND a.revoked_at IS NULL AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'the platform must keep an active owner' USING ERRCODE = 'VY006';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_user_role_assignments_keep_owner ON user_role_assignments;
CREATE CONSTRAINT TRIGGER trg_user_role_assignments_keep_owner AFTER UPDATE ON user_role_assignments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_keep_an_owner();
DROP TRIGGER IF EXISTS trg_users_keep_owner ON users;
CREATE CONSTRAINT TRIGGER trg_users_keep_owner AFTER UPDATE OF status ON users
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE') EXECUTE FUNCTION app_keep_an_owner();

-- -----------------------------------------------------------------------------
-- 6. STAFF COMMANDS, FISCAL RECEIPTS, PLANS
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_staff_operations_append_only ON staff_operations;
CREATE TRIGGER trg_staff_operations_append_only BEFORE UPDATE OR DELETE ON staff_operations
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('30 days', 'created_at');
ALTER TABLE staff_operations DROP CONSTRAINT IF EXISTS ck_staff_operations_keys;
ALTER TABLE staff_operations ADD CONSTRAINT ck_staff_operations_keys CHECK (
  char_length(idempotency_key) BETWEEN 1 AND 200 AND app_is_hex64(request_hash));

ALTER TABLE fiscal_receipts DROP CONSTRAINT IF EXISTS ck_fiscal_receipts_values;
ALTER TABLE fiscal_receipts ADD CONSTRAINT ck_fiscal_receipts_values CHECK (
  (kind = 'REFUND') = (refund_id IS NOT NULL) AND amount_minor > 0 AND app_is_currency(currency) AND attempts >= 0
  AND (status <> 'ISSUED' OR (number IS NOT NULL AND issued_at IS NOT NULL))
  AND (status <> 'FAILED' OR error_message IS NOT NULL) AND (url IS NULL OR url LIKE 'https://%'));
CREATE UNIQUE INDEX IF NOT EXISTS ux_fiscal_receipts_sale ON fiscal_receipts (payment_id) WHERE kind = 'SALE';
DROP TRIGGER IF EXISTS trg_fiscal_receipts_no_delete ON fiscal_receipts;
CREATE TRIGGER trg_fiscal_receipts_no_delete BEFORE DELETE ON fiscal_receipts
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

-- Plans with hand-picked titles wait for a versioned list: today a change of the list would take content from people who paid.
ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS ck_subscription_plans_content;
ALTER TABLE subscription_plans ADD CONSTRAINT ck_subscription_plans_content CHECK (content_access <> 'SELECTED');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['staff_operations','fiscal_receipts']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_no_truncate ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app_guard_truncate()', t, t);
  END LOOP;
END $$;
-- <<<<<
