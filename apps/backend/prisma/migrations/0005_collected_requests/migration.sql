-- 0005_collected_requests: the collected requests of research, law, finance and tool tests of 2026-12-17 (docs/DECISIONS.md D-022 to
-- D-029, docs/ARCHITECTURE.md section 28). Only additions: new columns with a default or NULL, two new functions, stricter rules.
-- The readable sources are schema.prisma and prisma/sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- >>>>> schema.prisma
-- AlterTable
ALTER TABLE "series" ADD COLUMN     "free_episode_count_auto" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "focus" JSONB;

-- AlterTable
ALTER TABLE "rewarded_unlock_policies" ALTER COLUMN "duration_hours" SET DEFAULT 72;

-- AlterTable
ALTER TABLE "ad_providers" ADD COLUMN     "client_attested_allowed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "client_attested_allowed_at" TIMESTAMPTZ(3),
ADD COLUMN     "client_attested_allowed_by_id" UUID;

-- AlterTable
ALTER TABLE "payment_providers" ADD COLUMN     "notes" VARCHAR(2000);
-- <<<<<

-- >>>>> changed statements of prisma/sql/001_integrity.sql
CREATE OR REPLACE FUNCTION app_approvals_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_open CONSTANT text[] := ARRAY['status', 'decided_by_id', 'is_owner_decision', 'decided_at', 'decision_note', 'executed_at', 'result_ref', 'updated_at'];
BEGIN
  IF to_jsonb(NEW) - v_open IS DISTINCT FROM to_jsonb(OLD) - v_open THEN
    RAISE EXCEPTION 'approvals: the approved command is immutable' USING ERRCODE = 'VY001';
  END IF;
  IF OLD.decided_by_id IS NOT NULL
     AND (NEW.decided_by_id, NEW.decided_at, NEW.is_owner_decision, NEW.decision_note)
         IS DISTINCT FROM (OLD.decided_by_id, OLD.decided_at, OLD.is_owner_decision, OLD.decision_note) THEN
    RAISE EXCEPTION 'approvals: decision is final' USING ERRCODE = 'VY006';
  END IF;
  -- REJECTED, EXPIRED, CANCELLED, EXECUTED and FAILED are the end. A new try is a new request.
  IF OLD.status NOT IN ('PENDING', 'APPROVED') AND to_jsonb(NEW) - 'updated_at' IS DISTINCT FROM to_jsonb(OLD) - 'updated_at' THEN
    RAISE EXCEPTION 'approvals: a request that is % is closed', OLD.status USING ERRCODE = 'VY006';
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
ALTER TABLE episode_unlocks DROP CONSTRAINT IF EXISTS ck_episode_unlocks_source;
ALTER TABLE episode_unlocks ADD CONSTRAINT ck_episode_unlocks_source CHECK ((
  (source = 'COINS' AND coins_spent > 0 AND price_snapshot BETWEEN 1 AND 5000 AND coins_spent = price_snapshot AND operation_id IS NOT NULL)
  OR (source <> 'COINS' AND coins_spent = 0)) IS TRUE);
ALTER TABLE promotions DROP CONSTRAINT IF EXISTS ck_promotions_type;
ALTER TABLE promotions ADD CONSTRAINT ck_promotions_type CHECK ((
  (type <> 'CODE_COINS' OR (coins_per_redemption > 0 AND bonus_expiry_days BETWEEN 7 AND 365))
  AND (type <> 'CODE_PREMIUM' OR (premium_days > 0 AND plan_id IS NOT NULL))) IS TRUE);
ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_type;
ALTER TABLE products ADD CONSTRAINT ck_products_type CHECK ((
  (type = 'COIN_PACK' AND coins > 0 AND plan_id IS NULL)
  OR (type IN ('SUBSCRIPTION', 'PREMIUM_PASS') AND plan_id IS NOT NULL AND coins IS NULL)) IS TRUE);
ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_misc;
ALTER TABLE products ADD CONSTRAINT ck_products_misc CHECK (
  (display_bonus_coins IS NULL OR (coins IS NOT NULL AND display_bonus_coins >= 0 AND display_bonus_coins < coins))
  AND app_all_countries(country_codes));
-- <<<<<

-- >>>>> changed statements of prisma/sql/002_growth_identity.sql
ALTER TABLE marketing_links DROP CONSTRAINT IF EXISTS ck_marketing_links_target;
ALTER TABLE marketing_links ADD CONSTRAINT ck_marketing_links_target CHECK (
  -- No open redirect. A browser drops tabs and line breaks from an address, so "/<tab>/other.example" would leave our site.
  code ~ '^[A-Za-z0-9_-]{4,32}$' AND destination_path ~ '^/($|[^/\\])' AND destination_path !~ '[[:space:][:cntrl:]\\]');
-- <<<<<

-- >>>>> changed statements of prisma/sql/003_monetization.sql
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
CREATE OR REPLACE FUNCTION app_all_currencies(p text[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(bool_and(c ~ '^[A-Z]{3}$'), true) FROM unnest(p) AS c $$;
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
  (platform = 'WEB') = (network IN ('GAM_WEB', 'YANDEX_WEB', 'APPLIXIR_WEB')) AND jsonb_typeof(config) = 'object'
  AND (NOT content_unlock_approved
       OR ((verification_method <> 'NONE' OR client_attested_allowed) AND policy_checked_at IS NOT NULL AND policy_source_url IS NOT NULL))
  -- The owner took the risk by name. A network that proves its views does not need this (BR-521).
  AND client_attested_allowed = (client_attested_allowed_at IS NOT NULL)
  AND client_attested_allowed = (client_attested_allowed_by_id IS NOT NULL)
  AND (NOT client_attested_allowed OR verification_method = 'NONE'));
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_content_type;
ALTER TABLE series ADD CONSTRAINT ck_series_content_type CHECK (
  (content_type = 'FILM') = (ad_unlock_scope = 'FILM') AND ad_unlock_scope <> 'BUNDLE'
  AND (content_type <> 'FILM' OR (free_episode_count = 0 AND NOT free_episode_count_auto)));
ALTER TABLE payment_providers DROP CONSTRAINT IF EXISTS ck_payment_providers_values;
ALTER TABLE payment_providers ADD CONSTRAINT ck_payment_providers_values CHECK (
  key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND adapter_key ~ '^[a-z0-9_-]+$' AND jsonb_typeof(config) = 'object'
  AND app_all_countries(countries) AND NOT 'ZZ' = ANY (countries) AND app_all_currencies(currencies)
  AND (settlement_currency IS NULL OR app_is_currency(settlement_currency))
  AND (settlement_days IS NULL OR settlement_days BETWEEN 0 AND 120)
  AND (fee_bps IS NULL OR fee_bps BETWEEN 0 AND 10000) AND (fee_fixed_minor IS NULL OR fee_fixed_minor >= 0)
  AND (NOT supports_partial_refunds OR supports_refunds));
-- <<<<<

-- >>>>> changed statements of prisma/sql/004_money_guards.sql
CREATE OR REPLACE FUNCTION app_refunds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p record;
  v_paid_back bigint;
  v_disputed bigint;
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

  SELECT gross_minor, currency, coins_credited, is_test, captured_at INTO p FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  IF p.is_test <> NEW.is_test THEN
    RAISE EXCEPTION 'refunds: test flag differs from the payment' USING ERRCODE = 'VY006';
  END IF;
  SELECT coalesce(sum(r.amount_minor) FILTER (WHERE r.status IN ('PENDING', 'SUCCEEDED') AND r.kind IN ('REFUND', 'VOIDED_PURCHASE')), 0),
         coalesce(sum(r.amount_minor) FILTER (WHERE r.status IN ('PENDING', 'SUCCEEDED') AND r.kind = 'CHARGEBACK'), 0),
         coalesce(sum(r.coins_clawed_back), 0)
    INTO v_paid_back, v_disputed, v_coins FROM refunds r WHERE r.payment_id = NEW.payment_id AND r.id <> NEW.id;
  -- All refunds of a payment together never exceed the captured money, whoever reports them: we, a store or a bank. A refund
  -- that we start also counts the disputes. Only a dispute may come on top of a refund: the bank does take that money twice,
  -- and it must be recorded, so that finance can contest it.
  IF TG_OP = 'INSERT' AND NEW.kind IN ('REFUND', 'VOIDED_PURCHASE') AND NEW.status <> 'FAILED'
     AND (NEW.currency <> p.currency OR v_paid_back + NEW.amount_minor + CASE WHEN NEW.refund_reference IS NULL THEN 0 ELSE v_disputed END
                                        > CASE WHEN p.captured_at IS NULL THEN 0 ELSE p.gross_minor END) THEN
    RAISE EXCEPTION 'refunds: more than was paid' USING ERRCODE = 'VY006';
  END IF;
  IF v_coins + NEW.coins_clawed_back NOT BETWEEN 0 AND p.coins_credited THEN
    RAISE EXCEPTION 'refunds: % coins clawed back of % credited', v_coins + NEW.coins_clawed_back, p.coins_credited USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
-- <<<<<

-- The default rule that 0002 wrote lasts 48 hours. Nobody has changed it, so version 2 with the new default replaces it. A rule
-- that a person wrote stays as it is.
WITH retired AS (
  UPDATE rewarded_unlock_policies SET retired_at = greatest(now(), effective_from)
   WHERE country_code = 'ZZ' AND platform IS NULL AND retired_at IS NULL AND created_by_id IS NULL
     AND duration_mode = 'PERIOD' AND duration_hours = 48
     AND (SELECT count(*) FROM rewarded_unlock_policies) = 1
  RETURNING id)
INSERT INTO rewarded_unlock_policies (id, reason_text)
SELECT gen_random_uuid(), 'Founder brief 6: one ad, 15 a day. 72 hours: D-023' FROM retired;
