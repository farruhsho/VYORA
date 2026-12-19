-- =============================================================================
-- DASTOVIA 001_integrity.sql  (PostgreSQL 17)
-- -----------------------------------------------------------------------------
-- Database-level invariants that Prisma schema language cannot express:
--   1. helper functions                     6. CHECK constraints (per domain)
--   2. append-only / immutability triggers  7. partial unique + partial query indexes
--   3. TRUNCATE guard                       8. audit hash chain (+ verifier)
--   4. coin ledger continuity triggers      9. optional least-privilege grants (commented)
--   5. deferred wallet reconciliation
--
-- How it is applied: this file is the readable source. Migration 0002 holds its first version; a later change is copied
--   statement by statement into a new migration (DATABASE.md section 6.1).
--   Every statement is idempotent (CREATE OR REPLACE / IF NOT EXISTS / DROP ... IF EXISTS + ADD), so a second run gives the
--   same schema. It is NOT harmless on a running database: the file takes an ACCESS EXCLUSIVE lock on about a hundred
--   tables and keeps them to the end of its transaction. Run it as a whole only on an empty or scratch database.
--
-- NULL passes a CHECK: "coins > 0" is unknown for NULL, and unknown is not refused. A rule over a nullable column is written
--   CHECK ((...) IS TRUE), or tests IS NOT NULL in the same branch.
--
-- Custom SQLSTATEs (mapped by AllExceptionsFilter -> 500 INTERNAL_ERROR with an alert; the client never sees them):
--   VY001 append-only / immutable row mutation      VY004 episode sequence locked (BR-100)
--   VY002 ledger continuity violation (BR-351/352)  VY005 TRUNCATE blocked
--   VY003 wallet reconciliation mismatch (BR-358)   VY006 forbidden state transition
--
-- Session switches (GUCs, default off):
--   app.allow_purge    = 'on'  -> retention jobs may DELETE rows older than the table's retention
--   app.allow_truncate = 'on'  -> TRUNCATE allowed, and only in a database whose name ends in _test
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. HELPERS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_is_country(p text) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT p ~ '^[A-Z]{2}$' $$;

CREATE OR REPLACE FUNCTION app_is_currency(p text) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT p ~ '^[A-Z]{3}$' $$;

CREATE OR REPLACE FUNCTION app_is_lang(p text) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT p ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' $$;

CREATE OR REPLACE FUNCTION app_all_countries(p text[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(bool_and(c ~ '^[A-Z]{2}$'), true) FROM unnest(p) AS c $$;

CREATE OR REPLACE FUNCTION app_all_langs(p text[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT coalesce(bool_and(c ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'), true) FROM unnest(p) AS c $$;

CREATE OR REPLACE FUNCTION app_is_hex64(p text) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT p ~ '^[0-9a-f]{64}$' $$;

-- -----------------------------------------------------------------------------
-- 2. APPEND-ONLY / IMMUTABILITY TRIGGERS
-- -----------------------------------------------------------------------------

-- 2a. Strictly append-only: no UPDATE, no DELETE, ever.
CREATE OR REPLACE FUNCTION app_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'VY001', HINT = 'Write a compensating row (e.g. REVERSAL) instead.';
END $$;

-- 2b. Append-only with retention purge. TG_ARGV[0] = retention interval, TG_ARGV[1] = timestamp column.
--     DELETE passes only when app.allow_purge = 'on' AND the row is older than the retention.
CREATE OR REPLACE FUNCTION app_append_only_with_purge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_ts timestamptz;
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('app.allow_purge', true), 'off') = 'on' THEN
    EXECUTE format('SELECT ($1).%I', TG_ARGV[1]) INTO v_ts USING OLD;
    IF v_ts < now() - TG_ARGV[0]::interval THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'table % is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'VY001', HINT = 'Retention purge requires app.allow_purge=on and rows older than ' || TG_ARGV[0];
END $$;

-- 2c. Insert-only: UPDATE forbidden, DELETE allowed (owner cascade, e.g. expired guest sessions).
CREATE OR REPLACE FUNCTION app_forbid_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is insert-only: UPDATE is not allowed', TG_TABLE_NAME USING ERRCODE = 'VY001';
END $$;

-- 2d. No DELETE (financial / entitlement state rows are closed by status, never removed).
CREATE OR REPLACE FUNCTION app_forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows of % are never deleted', TG_TABLE_NAME USING ERRCODE = 'VY001';
END $$;

-- strictly append-only ledgers
DROP TRIGGER IF EXISTS trg_coin_transactions_append_only ON coin_transactions;
CREATE TRIGGER trg_coin_transactions_append_only BEFORE UPDATE OR DELETE ON coin_transactions
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

DROP TRIGGER IF EXISTS trg_coin_operations_append_only ON coin_operations;
CREATE TRIGGER trg_coin_operations_append_only BEFORE UPDATE OR DELETE ON coin_operations
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

DROP TRIGGER IF EXISTS trg_wallet_debt_ledger_append_only ON wallet_debt_ledger;
CREATE TRIGGER trg_wallet_debt_ledger_append_only BEFORE UPDATE OR DELETE ON wallet_debt_ledger
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

DROP TRIGGER IF EXISTS trg_entitlement_events_append_only ON entitlement_events;
CREATE TRIGGER trg_entitlement_events_append_only BEFORE UPDATE OR DELETE ON entitlement_events
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

DROP TRIGGER IF EXISTS trg_generation_cost_lines_append_only ON generation_cost_lines;
CREATE TRIGGER trg_generation_cost_lines_append_only BEFORE UPDATE OR DELETE ON generation_cost_lines
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

DROP TRIGGER IF EXISTS trg_expense_records_append_only ON expense_records;
CREATE TRIGGER trg_expense_records_append_only BEFORE UPDATE OR DELETE ON expense_records
  FOR EACH ROW EXECUTE FUNCTION app_forbid_mutation();

-- append-only with retention purge (PRD 9.4: analytics 13 months, audit 7 years; webhooks kept 7 years)
DROP TRIGGER IF EXISTS trg_analytics_events_append_only ON analytics_events;
CREATE TRIGGER trg_analytics_events_append_only BEFORE UPDATE OR DELETE ON analytics_events
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('13 months', 'occurred_at');

DROP TRIGGER IF EXISTS trg_advertising_events_append_only ON advertising_events;
CREATE TRIGGER trg_advertising_events_append_only BEFORE UPDATE OR DELETE ON advertising_events
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('13 months', 'occurred_at');

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('7 years', 'occurred_at');

DROP TRIGGER IF EXISTS trg_webhook_events_append_only ON webhook_events;
CREATE TRIGGER trg_webhook_events_append_only BEFORE UPDATE OR DELETE ON webhook_events
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('7 years', 'received_at');

-- insert-only evidence
DROP TRIGGER IF EXISTS trg_consent_records_insert_only ON consent_records;
CREATE TRIGGER trg_consent_records_insert_only BEFORE UPDATE ON consent_records
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DROP TRIGGER IF EXISTS trg_legal_acceptances_insert_only ON legal_acceptances;
CREATE TRIGGER trg_legal_acceptances_insert_only BEFORE UPDATE ON legal_acceptances
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DROP TRIGGER IF EXISTS trg_story_bible_versions_insert_only ON story_bible_versions;
CREATE TRIGGER trg_story_bible_versions_insert_only BEFORE UPDATE ON story_bible_versions
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

-- never-deleted state rows
DROP TRIGGER IF EXISTS trg_coin_wallets_no_delete ON coin_wallets;
CREATE TRIGGER trg_coin_wallets_no_delete BEFORE DELETE ON coin_wallets
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_coin_lots_no_delete ON coin_lots;
CREATE TRIGGER trg_coin_lots_no_delete BEFORE DELETE ON coin_lots
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_episode_unlocks_no_delete ON episode_unlocks;
CREATE TRIGGER trg_episode_unlocks_no_delete BEFORE DELETE ON episode_unlocks
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_payments_no_delete ON payments;
CREATE TRIGGER trg_payments_no_delete BEFORE DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_refunds_no_delete ON refunds;
CREATE TRIGGER trg_refunds_no_delete BEFORE DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_subscriptions_no_delete ON subscriptions;
CREATE TRIGGER trg_subscriptions_no_delete BEFORE DELETE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_entitlements_no_delete ON entitlements;
CREATE TRIGGER trg_entitlements_no_delete BEFORE DELETE ON entitlements
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_approvals_no_delete ON approvals;
CREATE TRIGGER trg_approvals_no_delete BEFORE DELETE ON approvals
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

DROP TRIGGER IF EXISTS trg_users_no_delete ON users;
CREATE TRIGGER trg_users_no_delete BEFORE DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

-- 2e. Column-level immutability for mutable-state tables
CREATE OR REPLACE FUNCTION app_coin_lots_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.wallet_id, NEW.user_id, NEW.bucket, NEW.source, NEW.original_amount, NEW.unit_value_micros,
      NEW.unit_currency, NEW.usd_unit_value_micros, NEW.expires_at, NEW.is_test, NEW.payment_id,
      NEW.origin_lot_id, NEW.created_by_operation_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.wallet_id, OLD.user_id, OLD.bucket, OLD.source, OLD.original_amount, OLD.unit_value_micros,
      OLD.unit_currency, OLD.usd_unit_value_micros, OLD.expires_at, OLD.is_test, OLD.payment_id,
      OLD.origin_lot_id, OLD.created_by_operation_id, OLD.created_at) THEN
    RAISE EXCEPTION 'coin_lots: only "remaining" may change (lot %)', OLD.id USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_coin_lots_guard_update ON coin_lots;
CREATE TRIGGER trg_coin_lots_guard_update BEFORE UPDATE ON coin_lots
  FOR EACH ROW EXECUTE FUNCTION app_coin_lots_guard_update();

CREATE OR REPLACE FUNCTION app_coin_wallets_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'coin_wallets: id/user_id/created_at are immutable' USING ERRCODE = 'VY001';
  END IF;
  IF NEW.last_seq < OLD.last_seq THEN
    RAISE EXCEPTION 'coin_wallets: last_seq cannot decrease' USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_coin_wallets_guard_update ON coin_wallets;
CREATE TRIGGER trg_coin_wallets_guard_update BEFORE UPDATE ON coin_wallets
  FOR EACH ROW EXECUTE FUNCTION app_coin_wallets_guard_update();

-- Unlocks are permanent (BR-250); only the revocation columns may be set, once (BR-253).
CREATE OR REPLACE FUNCTION app_episode_unlocks_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.user_id, NEW.episode_id, NEW.series_id, NEW.source, NEW.coins_spent, NEW.price_snapshot,
      NEW.operation_id, NEW.promo_redemption_id, NEW.granted_by_id, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.episode_id, OLD.series_id, OLD.source, OLD.coins_spent, OLD.price_snapshot,
      OLD.operation_id, OLD.promo_redemption_id, OLD.granted_by_id, OLD.is_test, OLD.created_at) THEN
    RAISE EXCEPTION 'episode_unlocks: only revocation columns may change' USING ERRCODE = 'VY001';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'episode_unlocks: revocation is final' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_episode_unlocks_guard_update ON episode_unlocks;
CREATE TRIGGER trg_episode_unlocks_guard_update BEFORE UPDATE ON episode_unlocks
  FOR EACH ROW EXECUTE FUNCTION app_episode_unlocks_guard_update();

-- QC evidence: measured values are immutable (FK columns may still be nulled by ON DELETE SET NULL).
CREATE OR REPLACE FUNCTION app_qc_reports_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.subject_type, NEW.result, NEW.blocking_failures, NEW.warnings, NEW.checks, NEW.thresholds_version, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.subject_type, OLD.result, OLD.blocking_failures, OLD.warnings, OLD.checks, OLD.thresholds_version, OLD.created_at) THEN
    RAISE EXCEPTION 'qc_reports: QC evidence is immutable' USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_qc_reports_guard_update ON qc_reports;
CREATE TRIGGER trg_qc_reports_guard_update BEFORE UPDATE ON qc_reports
  FOR EACH ROW EXECUTE FUNCTION app_qc_reports_guard_update();

-- Gate approvals bind to a hash: only invalidation may be recorded, once (BR-1001..1004).
CREATE OR REPLACE FUNCTION app_gate_approvals_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.project_id, NEW.gate, NEW.artifact_type, NEW.artifact_id, NEW.artifact_hash, NEW.language_code,
      NEW.decision, NEW.decided_by_id, NEW.decided_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.project_id, OLD.gate, OLD.artifact_type, OLD.artifact_id, OLD.artifact_hash, OLD.language_code,
      OLD.decision, OLD.decided_by_id, OLD.decided_at, OLD.created_at)
     OR (OLD.invalidated_at IS NOT NULL AND NEW.invalidated_at IS DISTINCT FROM OLD.invalidated_at) THEN
    RAISE EXCEPTION 'gate_approvals: decisions are immutable; only invalidated_at may be set once' USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_gate_approvals_guard_update ON gate_approvals;
CREATE TRIGGER trg_gate_approvals_guard_update BEFORE UPDATE ON gate_approvals
  FOR EACH ROW EXECUTE FUNCTION app_gate_approvals_guard_update();

-- Approval decisions are final.
-- The list names what may change, so a new column is protected from the start.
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
DROP TRIGGER IF EXISTS trg_approvals_guard_update ON approvals;
CREATE TRIGGER trg_approvals_guard_update BEFORE UPDATE ON approvals
  FOR EACH ROW EXECUTE FUNCTION app_approvals_guard_update();

-- Episodes: sequence_index frozen after first publication (BR-100); REMOVED is terminal (PRD 7).
CREATE OR REPLACE FUNCTION app_episodes_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.first_published_at IS NOT NULL THEN
    IF NEW.sequence_index IS DISTINCT FROM OLD.sequence_index THEN
      RAISE EXCEPTION 'SEQUENCE_LOCKED: episode % was published; sequence_index is frozen', OLD.id USING ERRCODE = 'VY004';
    END IF;
    IF NEW.first_published_at IS DISTINCT FROM OLD.first_published_at THEN
      RAISE EXCEPTION 'episodes.first_published_at is write-once' USING ERRCODE = 'VY004';
    END IF;
  END IF;
  IF OLD.status = 'REMOVED' AND NEW.status <> 'REMOVED' THEN
    RAISE EXCEPTION 'episode % is REMOVED (terminal)', OLD.id USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_episodes_guard_update ON episodes;
CREATE TRIGGER trg_episodes_guard_update BEFORE UPDATE ON episodes
  FOR EACH ROW EXECUTE FUNCTION app_episodes_guard_update();

-- Test accounts are irreversible (BR-804).
CREATE OR REPLACE FUNCTION app_users_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_test_account AND NOT NEW.is_test_account THEN
    RAISE EXCEPTION 'users.is_test_account is irreversible' USING ERRCODE = 'VY006';
  END IF;
  IF NEW.billing_uuid IS DISTINCT FROM OLD.billing_uuid THEN
    RAISE EXCEPTION 'users.billing_uuid is immutable (store account binding)' USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_users_guard_update ON users;
CREATE TRIGGER trg_users_guard_update BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION app_users_guard_update();

-- -----------------------------------------------------------------------------
-- 3. TRUNCATE GUARD (statement level)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_guard_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('app.allow_truncate', true), 'off') = 'on' AND current_database() LIKE '%\_test' THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'TRUNCATE of % is blocked (only test databases with app.allow_truncate=on)', TG_TABLE_NAME
    USING ERRCODE = 'VY005';
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coin_transactions','coin_operations','wallet_debt_ledger','coin_lots','coin_wallets',
    'episode_unlocks','entitlement_events','entitlements','subscriptions','payments','refunds','webhook_events',
    'generation_cost_lines','expense_records','analytics_events','advertising_events','audit_logs','approvals',
    'consent_records','legal_acceptances','users']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_no_truncate ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app_guard_truncate()', t, t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. COIN LEDGER CONTINUITY (BR-351/352/357)
-- -----------------------------------------------------------------------------
-- Every ledger row: wallet locked; user/lot/bucket consistent; seq gapless from 1; balance_before equals the
-- previous row's balance_after; bucket_balance_after continues the bucket's running balance.
CREATE OR REPLACE FUNCTION app_coin_transactions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_wallet_user uuid;
  v_lot record;
  v_prev record;
  v_prev_bucket integer;
BEGIN
  SELECT user_id INTO v_wallet_user FROM coin_wallets WHERE id = NEW.wallet_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ledger: wallet % not found', NEW.wallet_id USING ERRCODE = 'VY002';
  END IF;
  IF v_wallet_user <> NEW.user_id THEN
    RAISE EXCEPTION 'ledger: user_id does not own wallet %', NEW.wallet_id USING ERRCODE = 'VY002';
  END IF;

  SELECT wallet_id, bucket, is_test INTO v_lot FROM coin_lots WHERE id = NEW.lot_id;
  IF NOT FOUND OR v_lot.wallet_id <> NEW.wallet_id OR v_lot.bucket <> NEW.bucket OR v_lot.is_test <> NEW.is_test THEN
    RAISE EXCEPTION 'ledger: lot % does not match wallet/bucket/is_test', NEW.lot_id USING ERRCODE = 'VY002';
  END IF;

  SELECT seq, balance_after INTO v_prev FROM coin_transactions
   WHERE wallet_id = NEW.wallet_id ORDER BY seq DESC LIMIT 1;
  IF NOT FOUND THEN
    IF NEW.seq <> 1 OR NEW.balance_before <> 0 THEN
      RAISE EXCEPTION 'ledger: first row of wallet % must have seq=1 and balance_before=0', NEW.wallet_id USING ERRCODE = 'VY002';
    END IF;
  ELSIF NEW.seq <> v_prev.seq + 1 OR NEW.balance_before <> v_prev.balance_after THEN
    RAISE EXCEPTION 'ledger: discontinuity on wallet % (expected seq % balance_before %, got % / %)',
      NEW.wallet_id, v_prev.seq + 1, v_prev.balance_after, NEW.seq, NEW.balance_before USING ERRCODE = 'VY002';
  END IF;

  SELECT bucket_balance_after INTO v_prev_bucket FROM coin_transactions
   WHERE wallet_id = NEW.wallet_id AND bucket = NEW.bucket ORDER BY seq DESC LIMIT 1;
  IF NEW.bucket_balance_after <> coalesce(v_prev_bucket, 0) + NEW.amount THEN
    RAISE EXCEPTION 'ledger: bucket balance discontinuity on wallet % bucket %', NEW.wallet_id, NEW.bucket USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_coin_transactions_before_insert ON coin_transactions;
CREATE TRIGGER trg_coin_transactions_before_insert BEFORE INSERT ON coin_transactions
  FOR EACH ROW EXECUTE FUNCTION app_coin_transactions_before_insert();

-- Debt journal continuity: debt_before equals the running debt (sum of deltas) of the wallet (BR-710).
CREATE OR REPLACE FUNCTION app_wallet_debt_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_wallet_user uuid;
  v_running bigint;
BEGIN
  SELECT user_id INTO v_wallet_user FROM coin_wallets WHERE id = NEW.wallet_id FOR UPDATE;
  IF NOT FOUND OR v_wallet_user <> NEW.user_id THEN
    RAISE EXCEPTION 'debt ledger: wallet/user mismatch' USING ERRCODE = 'VY002';
  END IF;
  SELECT coalesce(sum(debt_after - debt_before), 0) INTO v_running FROM wallet_debt_ledger WHERE wallet_id = NEW.wallet_id;
  IF NEW.debt_before <> v_running THEN
    RAISE EXCEPTION 'debt ledger: discontinuity on wallet % (running %, debt_before %)', NEW.wallet_id, v_running, NEW.debt_before
      USING ERRCODE = 'VY002';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_wallet_debt_before_insert ON wallet_debt_ledger;
CREATE TRIGGER trg_wallet_debt_before_insert BEFORE INSERT ON wallet_debt_ledger
  FOR EACH ROW EXECUTE FUNCTION app_wallet_debt_before_insert();

-- -----------------------------------------------------------------------------
-- 5. DEFERRED WALLET RECONCILIATION AT COMMIT (BR-358)
-- -----------------------------------------------------------------------------
-- At COMMIT, for every wallet touched in the transaction:
--   cached bucket balances = sum(lot.remaining) per bucket
--   total cached balance   = last ledger balance_after (0 if no rows)
--   wallet.last_seq        = last ledger seq
--   wallet.coin_debt       = running debt from wallet_debt_ledger
-- A mismatch aborts the whole transaction (no partial money movement can commit).
CREATE OR REPLACE FUNCTION app_wallet_reconcile() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_wallet uuid;
  w record;
  s_p bigint; s_b bigint; s_t bigint;
  v_last record;
  v_debt bigint;
BEGIN
  IF TG_TABLE_NAME = 'coin_wallets' THEN
    v_wallet := NEW.id;
  ELSE
    v_wallet := NEW.wallet_id;
  END IF;

  SELECT purchased_balance, bonus_balance, test_balance, coin_debt, last_seq INTO w FROM coin_wallets WHERE id = v_wallet;

  SELECT coalesce(sum(remaining) FILTER (WHERE bucket = 'PURCHASED'), 0),
         coalesce(sum(remaining) FILTER (WHERE bucket = 'BONUS'), 0),
         coalesce(sum(remaining) FILTER (WHERE bucket = 'TEST'), 0)
    INTO s_p, s_b, s_t
    FROM coin_lots WHERE wallet_id = v_wallet AND remaining > 0;
  IF w.purchased_balance <> s_p OR w.bonus_balance <> s_b OR w.test_balance <> s_t THEN
    RAISE EXCEPTION 'WALLET_MISMATCH wallet %: cached (%,%,%) vs lots (%,%,%)', v_wallet,
      w.purchased_balance, w.bonus_balance, w.test_balance, s_p, s_b, s_t USING ERRCODE = 'VY003';
  END IF;

  SELECT seq, balance_after INTO v_last FROM coin_transactions WHERE wallet_id = v_wallet ORDER BY seq DESC LIMIT 1;
  IF coalesce(v_last.balance_after, 0) <> w.purchased_balance + w.bonus_balance + w.test_balance
     OR coalesce(v_last.seq, 0) <> w.last_seq THEN
    RAISE EXCEPTION 'WALLET_MISMATCH wallet %: ledger (seq %, balance %) vs wallet (seq %, balance %)', v_wallet,
      v_last.seq, v_last.balance_after, w.last_seq, w.purchased_balance + w.bonus_balance + w.test_balance USING ERRCODE = 'VY003';
  END IF;

  SELECT coalesce(sum(debt_after - debt_before), 0) INTO v_debt FROM wallet_debt_ledger WHERE wallet_id = v_wallet;
  IF v_debt <> w.coin_debt THEN
    RAISE EXCEPTION 'WALLET_MISMATCH wallet %: debt ledger % vs wallet %', v_wallet, v_debt, w.coin_debt USING ERRCODE = 'VY003';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_coin_wallets_reconcile ON coin_wallets;
CREATE CONSTRAINT TRIGGER trg_coin_wallets_reconcile AFTER INSERT OR UPDATE ON coin_wallets
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_wallet_reconcile();

DROP TRIGGER IF EXISTS trg_coin_lots_reconcile ON coin_lots;
CREATE CONSTRAINT TRIGGER trg_coin_lots_reconcile AFTER INSERT OR UPDATE ON coin_lots
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_wallet_reconcile();

DROP TRIGGER IF EXISTS trg_coin_transactions_reconcile ON coin_transactions;
CREATE CONSTRAINT TRIGGER trg_coin_transactions_reconcile AFTER INSERT ON coin_transactions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_wallet_reconcile();

DROP TRIGGER IF EXISTS trg_wallet_debt_reconcile ON wallet_debt_ledger;
CREATE CONSTRAINT TRIGGER trg_wallet_debt_reconcile AFTER INSERT ON wallet_debt_ledger
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_wallet_reconcile();

-- -----------------------------------------------------------------------------
-- 6. CHECK CONSTRAINTS
-- -----------------------------------------------------------------------------

-- 6.1 identity ----------------------------------------------------------------
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_country;
ALTER TABLE users ADD CONSTRAINT ck_users_country CHECK (country_code IS NULL OR app_is_country(country_code));
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_counters;
ALTER TABLE users ADD CONSTRAINT ck_users_counters CHECK (failed_login_count >= 0);
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_pii_scrubbed;
ALTER TABLE users ADD CONSTRAINT ck_users_pii_scrubbed CHECK (
  pii_scrubbed_at IS NULL OR (email IS NULL AND password_hash IS NULL AND birth_date IS NULL AND mfa_secret_ciphertext IS NULL));
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_deleted_scrubbed;
ALTER TABLE users ADD CONSTRAINT ck_users_deleted_scrubbed CHECK (status <> 'DELETED' OR pii_scrubbed_at IS NOT NULL);
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_referral_code;
ALTER TABLE users ADD CONSTRAINT ck_users_referral_code CHECK (referral_code IS NULL OR referral_code ~ '^[0-9A-Z]{8,16}$');
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_mfa;
-- Enabled without an authenticator: an owner reset it for a staff member, and a one-time recovery code is the second step (BR-860).
ALTER TABLE users ADD CONSTRAINT ck_users_mfa CHECK (mfa_enrolled_at IS NULL OR (mfa_enabled AND mfa_secret_ciphertext IS NOT NULL));
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_play_account;
ALTER TABLE users ADD CONSTRAINT ck_users_play_account CHECK (play_obfuscated_account_id IS NULL OR app_is_hex64(play_obfuscated_account_id));

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS ck_profiles_quiet_hours;
ALTER TABLE profiles ADD CONSTRAINT ck_profiles_quiet_hours CHECK (
  quiet_hours_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND quiet_hours_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS ck_profiles_langs;
ALTER TABLE profiles ADD CONSTRAINT ck_profiles_langs CHECK (
  app_all_langs(content_languages) AND (subtitle_language_code IS NULL OR app_is_lang(subtitle_language_code)));
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS ck_profiles_display_name;
ALTER TABLE profiles ADD CONSTRAINT ck_profiles_display_name CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 50);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS ck_devices_risk;
ALTER TABLE devices ADD CONSTRAINT ck_devices_risk CHECK (risk_score BETWEEN 0 AND 100);

ALTER TABLE sessions DROP CONSTRAINT IF EXISTS ck_sessions_expiry;
ALTER TABLE sessions ADD CONSTRAINT ck_sessions_expiry CHECK (absolute_expires_at > created_at);
ALTER TABLE sessions DROP CONSTRAINT IF EXISTS ck_sessions_revoke;
ALTER TABLE sessions ADD CONSTRAINT ck_sessions_revoke CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL));

ALTER TABLE refresh_tokens DROP CONSTRAINT IF EXISTS ck_refresh_tokens_rotation;
ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_rotation CHECK (
  expires_at > issued_at AND (replaced_by_token_id IS NULL OR (rotated_at IS NOT NULL AND replaced_by_token_id <> id)));

ALTER TABLE guest_sessions DROP CONSTRAINT IF EXISTS ck_guest_sessions_merge;
ALTER TABLE guest_sessions ADD CONSTRAINT ck_guest_sessions_merge CHECK (
  status <> 'MERGED' OR (merged_into_user_id IS NOT NULL AND merged_at IS NOT NULL));
ALTER TABLE guest_sessions DROP CONSTRAINT IF EXISTS ck_guest_sessions_offers;
ALTER TABLE guest_sessions ADD CONSTRAINT ck_guest_sessions_offers CHECK (merge_offer_count BETWEEN 0 AND 2);
ALTER TABLE guest_sessions DROP CONSTRAINT IF EXISTS ck_guest_sessions_country;
ALTER TABLE guest_sessions ADD CONSTRAINT ck_guest_sessions_country CHECK (
  (country_code IS NULL OR app_is_country(country_code)) AND app_all_langs(content_languages));

ALTER TABLE email_tokens DROP CONSTRAINT IF EXISTS ck_email_tokens_expiry;
ALTER TABLE email_tokens ADD CONSTRAINT ck_email_tokens_expiry CHECK (expires_at > created_at);

ALTER TABLE consent_records DROP CONSTRAINT IF EXISTS ck_consent_records_owner;
ALTER TABLE consent_records ADD CONSTRAINT ck_consent_records_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);

ALTER TABLE legal_documents DROP CONSTRAINT IF EXISTS ck_legal_documents_version;
ALTER TABLE legal_documents ADD CONSTRAINT ck_legal_documents_version CHECK (
  version = version_major::text || '.' || version_minor::text AND version_major >= 1 AND version_minor >= 0);

ALTER TABLE tester_allowlist DROP CONSTRAINT IF EXISTS ck_tester_allowlist_target;
ALTER TABLE tester_allowlist ADD CONSTRAINT ck_tester_allowlist_target CHECK (num_nonnulls(user_id, email) >= 1);

-- 6.2 catalog -----------------------------------------------------------------
ALTER TABLE languages DROP CONSTRAINT IF EXISTS ck_languages_code;
ALTER TABLE languages ADD CONSTRAINT ck_languages_code CHECK (app_is_lang(code) AND max_reading_cps BETWEEN 5 AND 40);

ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_access;
ALTER TABLE series ADD CONSTRAINT ck_series_access CHECK (
  free_episode_count BETWEEN 0 AND 10000
  AND (coin_price_default IS NULL OR coin_price_default BETWEEN 1 AND 5000)
  AND (access_tier <> 'PREMIUM_ONLY' OR premium_eligible));
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_geo;
ALTER TABLE series ADD CONSTRAINT ck_series_geo CHECK (
  app_all_countries(geo_country_codes) AND (geo_mode = 'WORLDWIDE' OR cardinality(geo_country_codes) > 0));
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_counters;
ALTER TABLE series ADD CONSTRAINT ck_series_counters CHECK (
  published_episode_count >= 0 AND like_count >= 0 AND favorite_count >= 0 AND follow_count >= 0);
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_slug;
ALTER TABLE series ADD CONSTRAINT ck_series_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_published;
ALTER TABLE series ADD CONSTRAINT ck_series_published CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL);

ALTER TABLE series_country_ratings DROP CONSTRAINT IF EXISTS ck_series_country_ratings_country;
ALTER TABLE series_country_ratings ADD CONSTRAINT ck_series_country_ratings_country CHECK (app_is_country(country_code));

ALTER TABLE collections DROP CONSTRAINT IF EXISTS ck_collections_window;
ALTER TABLE collections ADD CONSTRAINT ck_collections_window CHECK (
  (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at) AND app_all_countries(country_codes));

ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_price;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_price CHECK (coin_price IS NULL OR coin_price BETWEEN 1 AND 5000);
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_numbers;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_numbers CHECK (
  season_number >= 1 AND episode_number >= 0 AND (sequence_index IS NULL OR sequence_index >= 1));
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_trailer;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_trailer CHECK (
  kind <> 'TRAILER' OR (sequence_index IS NULL AND access_override IN ('INHERIT', 'FREE')));
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_sequence_when_published;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_sequence_when_published CHECK (
  kind <> 'EPISODE' OR first_published_at IS NULL OR sequence_index IS NOT NULL);
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_published;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_published CHECK (
  status <> 'PUBLISHED' OR (published_at IS NOT NULL AND first_published_at IS NOT NULL AND current_video_asset_id IS NOT NULL));
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_scheduled;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_scheduled CHECK (status <> 'SCHEDULED' OR publish_at IS NOT NULL);
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_removed;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_removed CHECK (status <> 'REMOVED' OR removed_at IS NOT NULL);
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_durations;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_durations CHECK (
  (duration_ms IS NULL OR duration_ms > 0)
  AND (credits_start_ms IS NULL OR (credits_start_ms >= 0 AND (duration_ms IS NULL OR credits_start_ms <= duration_ms))));
ALTER TABLE episodes DROP CONSTRAINT IF EXISTS ck_episodes_geo;
ALTER TABLE episodes ADD CONSTRAINT ck_episodes_geo CHECK (
  app_all_countries(geo_country_codes) AND (geo_mode IS NULL OR geo_mode = 'WORLDWIDE' OR cardinality(geo_country_codes) > 0));

-- 6.3 media -------------------------------------------------------------------
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS ck_media_assets_facts;
ALTER TABLE media_assets ADD CONSTRAINT ck_media_assets_facts CHECK (
  (size_bytes IS NULL OR size_bytes >= 0) AND (duration_ms IS NULL OR duration_ms >= 0)
  AND (width IS NULL OR width > 0) AND (height IS NULL OR height > 0)
  AND (content_sha256 IS NULL OR app_is_hex64(content_sha256)));
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS ck_media_assets_ready;
ALTER TABLE media_assets ADD CONSTRAINT ck_media_assets_ready CHECK (
  status <> 'READY' OR (content_sha256 IS NOT NULL AND size_bytes IS NOT NULL));

ALTER TABLE video_assets DROP CONSTRAINT IF EXISTS ck_video_assets_ready;
ALTER TABLE video_assets ADD CONSTRAINT ck_video_assets_ready CHECK (
  encode_version >= 1 AND (status <> 'READY' OR (duration_ms IS NOT NULL AND ready_at IS NOT NULL
    AND (storage_prefix IS NOT NULL OR provider_video_uid IS NOT NULL))));

ALTER TABLE video_renditions DROP CONSTRAINT IF EXISTS ck_video_renditions_positive;
ALTER TABLE video_renditions ADD CONSTRAINT ck_video_renditions_positive CHECK (
  height > 0 AND width > 0 AND bitrate_kbps > 0 AND max_bitrate_kbps >= bitrate_kbps AND bandwidth > 0 AND average_bandwidth > 0);

ALTER TABLE audio_tracks DROP CONSTRAINT IF EXISTS ck_audio_tracks_published;
ALTER TABLE audio_tracks ADD CONSTRAINT ck_audio_tracks_published CHECK (
  version >= 1 AND (state <> 'PUBLISHED' OR (published_at IS NOT NULL AND approved_at IS NOT NULL
    AND (playlist_path IS NOT NULL OR provider_track_id IS NOT NULL))));
ALTER TABLE audio_tracks DROP CONSTRAINT IF EXISTS ck_audio_tracks_loudness;
ALTER TABLE audio_tracks ADD CONSTRAINT ck_audio_tracks_loudness CHECK (
  (loudness_lufs IS NULL OR loudness_lufs BETWEEN -70 AND 0) AND (true_peak_dbtp IS NULL OR true_peak_dbtp <= 3));

ALTER TABLE subtitle_tracks DROP CONSTRAINT IF EXISTS ck_subtitle_tracks_published;
ALTER TABLE subtitle_tracks ADD CONSTRAINT ck_subtitle_tracks_published CHECK (
  version >= 1 AND (state <> 'PUBLISHED' OR (published_at IS NOT NULL AND approved_at IS NOT NULL
    AND (asset_id IS NOT NULL OR playlist_path IS NOT NULL))));

ALTER TABLE render_jobs DROP CONSTRAINT IF EXISTS ck_render_jobs_bounds;
ALTER TABLE render_jobs ADD CONSTRAINT ck_render_jobs_bounds CHECK (
  progress_pct BETWEEN 0 AND 100 AND attempts >= 0 AND max_attempts BETWEEN 1 AND 5 AND attempts <= max_attempts
  AND app_is_hex64(input_hash));

ALTER TABLE qc_reports DROP CONSTRAINT IF EXISTS ck_qc_reports_counts;
ALTER TABLE qc_reports ADD CONSTRAINT ck_qc_reports_counts CHECK (
  blocking_failures >= 0 AND warnings >= 0 AND (result <> 'PASS' OR blocking_failures = 0)
  AND (result <> 'FAIL' OR blocking_failures > 0));

-- 6.4 engagement: owner = user XOR guest -----------------------------------------
ALTER TABLE watch_progress DROP CONSTRAINT IF EXISTS ck_watch_progress_owner;
ALTER TABLE watch_progress ADD CONSTRAINT ck_watch_progress_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE watch_progress DROP CONSTRAINT IF EXISTS ck_watch_progress_positions;
ALTER TABLE watch_progress ADD CONSTRAINT ck_watch_progress_positions CHECK (
  duration_ms > 0 AND position_ms >= 0 AND position_ms <= max_position_ms AND max_position_ms <= duration_ms
  AND (NOT completed OR completed_at IS NOT NULL));

ALTER TABLE watch_history DROP CONSTRAINT IF EXISTS ck_watch_history_owner;
ALTER TABLE watch_history ADD CONSTRAINT ck_watch_history_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE watch_history DROP CONSTRAINT IF EXISTS ck_watch_history_values;
ALTER TABLE watch_history ADD CONSTRAINT ck_watch_history_values CHECK (
  (valid_view_at IS NULL OR suspicion_reason IS NULL) AND (country_code IS NULL OR app_is_country(country_code))  -- BR-765
  AND watched_ms >= 0 AND start_position_ms >= 0 AND (ended_at IS NULL OR ended_at >= started_at));

ALTER TABLE playback_sessions DROP CONSTRAINT IF EXISTS ck_playback_sessions_owner;
ALTER TABLE playback_sessions ADD CONSTRAINT ck_playback_sessions_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE playback_sessions DROP CONSTRAINT IF EXISTS ck_playback_sessions_times;
ALTER TABLE playback_sessions ADD CONSTRAINT ck_playback_sessions_times CHECK (
  token_expires_at > issued_at AND token_expires_at <= issued_at + interval '10 minutes'
  AND max_height IN (360, 540, 720, 1080));

ALTER TABLE favorites DROP CONSTRAINT IF EXISTS ck_favorites_owner;
ALTER TABLE favorites ADD CONSTRAINT ck_favorites_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE likes DROP CONSTRAINT IF EXISTS ck_likes_owner;
ALTER TABLE likes ADD CONSTRAINT ck_likes_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE feed_feedback DROP CONSTRAINT IF EXISTS ck_feed_feedback_owner;
ALTER TABLE feed_feedback ADD CONSTRAINT ck_feed_feedback_owner CHECK (num_nonnulls(user_id, guest_session_id) = 1);
ALTER TABLE user_genre_affinities DROP CONSTRAINT IF EXISTS ck_user_genre_affinities_owner;
ALTER TABLE user_genre_affinities ADD CONSTRAINT ck_user_genre_affinities_owner CHECK (
  num_nonnulls(user_id, guest_session_id) = 1 AND watch_seconds_30d >= 0);

-- 6.5 wallet & ledger -----------------------------------------------------------
ALTER TABLE coin_wallets DROP CONSTRAINT IF EXISTS ck_coin_wallets_nonneg;
ALTER TABLE coin_wallets ADD CONSTRAINT ck_coin_wallets_nonneg CHECK (
  purchased_balance >= 0 AND bonus_balance >= 0 AND test_balance >= 0 AND coin_debt >= 0 AND last_seq >= 0);
ALTER TABLE coin_wallets DROP CONSTRAINT IF EXISTS ck_coin_wallets_frozen;
ALTER TABLE coin_wallets ADD CONSTRAINT ck_coin_wallets_frozen CHECK (status <> 'FROZEN' OR frozen_at IS NOT NULL);

ALTER TABLE coin_lots DROP CONSTRAINT IF EXISTS ck_coin_lots_amounts;
ALTER TABLE coin_lots ADD CONSTRAINT ck_coin_lots_amounts CHECK (
  original_amount > 0 AND remaining >= 0 AND remaining <= original_amount
  AND unit_value_micros >= 0 AND usd_unit_value_micros >= 0);
ALTER TABLE coin_lots DROP CONSTRAINT IF EXISTS ck_coin_lots_bucket_rules;
ALTER TABLE coin_lots ADD CONSTRAINT ck_coin_lots_bucket_rules CHECK (
  (bucket = 'BONUS') = (expires_at IS NOT NULL)                                  -- BR-320/321
  AND is_test = (bucket = 'TEST')                                                -- BR-801
  AND (bucket = 'PURCHASED' OR (unit_value_micros = 0 AND usd_unit_value_micros = 0)) -- BR-304
  AND (unit_currency IS NULL OR app_is_currency(unit_currency))
  AND (source <> 'PURCHASE' OR bucket = 'TEST' OR (payment_id IS NOT NULL AND unit_currency IS NOT NULL)));

ALTER TABLE coin_operations DROP CONSTRAINT IF EXISTS ck_coin_operations_keys;
ALTER TABLE coin_operations ADD CONSTRAINT ck_coin_operations_keys CHECK (
  char_length(idempotency_key) BETWEEN 1 AND 200 AND app_is_hex64(request_hash));
ALTER TABLE coin_operations DROP CONSTRAINT IF EXISTS ck_coin_operations_staff;
ALTER TABLE coin_operations ADD CONSTRAINT ck_coin_operations_staff CHECK (
  operation_type NOT IN ('ADMIN_GRANT', 'COMPENSATION', 'LEDGER_REVERSAL')
  OR (actor_type = 'STAFF' AND actor_id IS NOT NULL AND reason_code IS NOT NULL));
ALTER TABLE coin_operations DROP CONSTRAINT IF EXISTS ck_coin_operations_four_eyes;
ALTER TABLE coin_operations ADD CONSTRAINT ck_coin_operations_four_eyes CHECK (
  (operation_type <> 'LEDGER_REVERSAL' OR approval_id IS NOT NULL)                                        -- BR-359
  -- the granted coins count, also those that repaid a debt at once                                         -- BR-853
  AND credited_amount >= 0
  AND (operation_type NOT IN ('ADMIN_GRANT', 'COMPENSATION')
       OR (credited_amount > 0 AND net_amount <= credited_amount AND (credited_amount <= 5000 OR approval_id IS NOT NULL))));

ALTER TABLE coin_transactions DROP CONSTRAINT IF EXISTS ck_coin_transactions_arithmetic;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transactions_arithmetic CHECK (
  amount <> 0 AND seq >= 1
  AND balance_after = balance_before + amount
  AND balance_before >= 0 AND balance_after >= 0 AND bucket_balance_after >= 0);
ALTER TABLE coin_transactions DROP CONSTRAINT IF EXISTS ck_coin_transactions_currency;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transactions_currency CHECK (
  currency IN ('VYC', 'VYT') AND (currency = 'VYT') = (bucket = 'TEST') AND is_test = (bucket = 'TEST'));
ALTER TABLE coin_transactions DROP CONSTRAINT IF EXISTS ck_coin_transactions_sign;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transactions_sign CHECK (
  (type IN ('PURCHASE_CREDIT', 'BONUS_CREDIT', 'TEST_CREDIT', 'REFUND_REVERSAL_CREDIT', 'CONTENT_REMOVAL_REFUND') AND amount > 0)
  OR (type IN ('SPEND_UNLOCK', 'EXPIRY', 'REFUND_CLAWBACK', 'CHARGEBACK_CLAWBACK', 'DEBT_REPAYMENT', 'FORFEIT') AND amount < 0)
  OR type = 'REVERSAL');
ALTER TABLE coin_transactions DROP CONSTRAINT IF EXISTS ck_coin_transactions_type_bucket;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transactions_type_bucket CHECK (
  (type <> 'PURCHASE_CREDIT' OR (bucket = 'PURCHASED' AND verification_state = 'VERIFIED' AND payment_id IS NOT NULL))
  AND (type <> 'BONUS_CREDIT' OR bucket = 'BONUS')
  AND (type <> 'TEST_CREDIT' OR bucket = 'TEST')
  AND (type <> 'EXPIRY' OR bucket = 'BONUS')
  AND (type <> 'SPEND_UNLOCK' OR episode_unlock_id IS NOT NULL)
  AND ((type = 'REVERSAL') = (reversed_entry_id IS NOT NULL))
  AND (reversed_entry_id IS NULL OR reversed_entry_id <> id));

ALTER TABLE wallet_debt_ledger DROP CONSTRAINT IF EXISTS ck_wallet_debt_ledger_arithmetic;
ALTER TABLE wallet_debt_ledger ADD CONSTRAINT ck_wallet_debt_ledger_arithmetic CHECK (
  amount > 0 AND debt_before >= 0 AND debt_after >= 0
  AND ((type = 'DEBT_CREATED' AND debt_after = debt_before + amount)
    OR (type IN ('DEBT_REPAID', 'DEBT_CANCELLED') AND debt_after = debt_before - amount)));

ALTER TABLE episode_unlocks DROP CONSTRAINT IF EXISTS ck_episode_unlocks_source;
ALTER TABLE episode_unlocks ADD CONSTRAINT ck_episode_unlocks_source CHECK ((
  (source = 'COINS' AND coins_spent > 0 AND price_snapshot BETWEEN 1 AND 5000 AND coins_spent = price_snapshot AND operation_id IS NOT NULL)
  OR (source <> 'COINS' AND coins_spent = 0)) IS TRUE);
ALTER TABLE episode_unlocks DROP CONSTRAINT IF EXISTS ck_episode_unlocks_links;
ALTER TABLE episode_unlocks ADD CONSTRAINT ck_episode_unlocks_links CHECK (
  source <> 'ADMIN' OR granted_by_id IS NOT NULL);
ALTER TABLE episode_unlocks DROP CONSTRAINT IF EXISTS ck_episode_unlocks_revoke;
ALTER TABLE episode_unlocks ADD CONSTRAINT ck_episode_unlocks_revoke CHECK (
  (revoked_at IS NULL) = (revoke_reason IS NULL) AND (revoked_at IS NULL OR revoked_by_id IS NOT NULL));

ALTER TABLE access_grants DROP CONSTRAINT IF EXISTS ck_access_grants_scope;
ALTER TABLE access_grants ADD CONSTRAINT ck_access_grants_scope CHECK (
  (scope = 'EPISODE' AND episode_id IS NOT NULL AND series_id IS NULL)
  OR (scope = 'SERIES' AND series_id IS NOT NULL AND episode_id IS NULL));
ALTER TABLE access_grants DROP CONSTRAINT IF EXISTS ck_access_grants_expiry;
ALTER TABLE access_grants ADD CONSTRAINT ck_access_grants_expiry CHECK (expires_at IS NULL OR expires_at > created_at);

ALTER TABLE promotions DROP CONSTRAINT IF EXISTS ck_promotions_window;
ALTER TABLE promotions ADD CONSTRAINT ck_promotions_window CHECK (ends_at > starts_at AND app_all_countries(country_codes));
ALTER TABLE promotions DROP CONSTRAINT IF EXISTS ck_promotions_type;
ALTER TABLE promotions ADD CONSTRAINT ck_promotions_type CHECK ((
  (type <> 'CODE_COINS' OR (coins_per_redemption > 0 AND bonus_expiry_days BETWEEN 7 AND 365))
  AND (type <> 'CODE_PREMIUM' OR (premium_days > 0 AND plan_id IS NOT NULL))) IS TRUE);
ALTER TABLE promotions DROP CONSTRAINT IF EXISTS ck_promotions_budget;
ALTER TABLE promotions ADD CONSTRAINT ck_promotions_budget CHECK (
  redemption_count >= 0 AND issued_coins >= 0
  AND (max_redemptions IS NULL OR redemption_count <= max_redemptions)
  AND (coin_budget_cap IS NULL OR issued_coins <= coin_budget_cap));                                 -- BR-225

ALTER TABLE promotion_targets DROP CONSTRAINT IF EXISTS ck_promotion_targets_one;
ALTER TABLE promotion_targets ADD CONSTRAINT ck_promotion_targets_one CHECK (num_nonnulls(series_id, episode_id) = 1);

ALTER TABLE promo_codes DROP CONSTRAINT IF EXISTS ck_promo_codes_counts;
ALTER TABLE promo_codes ADD CONSTRAINT ck_promo_codes_counts CHECK (
  redemption_count >= 0 AND (max_redemptions IS NULL OR redemption_count <= max_redemptions)
  AND char_length(code::text) BETWEEN 4 AND 32);

ALTER TABLE referrals DROP CONSTRAINT IF EXISTS ck_referrals_self;
ALTER TABLE referrals ADD CONSTRAINT ck_referrals_self CHECK (referrer_user_id <> referee_user_id);

ALTER TABLE daily_check_ins DROP CONSTRAINT IF EXISTS ck_daily_check_ins_values;
ALTER TABLE daily_check_ins ADD CONSTRAINT ck_daily_check_ins_values CHECK (streak_day BETWEEN 1 AND 7 AND amount > 0);

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS ck_tasks_values;
ALTER TABLE tasks ADD CONSTRAINT ck_tasks_values CHECK (
  target > 0 AND reward_coins > 0 AND (active_to IS NULL OR active_to > active_from) AND app_all_countries(country_codes));

ALTER TABLE task_completions DROP CONSTRAINT IF EXISTS ck_task_completions_values;
ALTER TABLE task_completions ADD CONSTRAINT ck_task_completions_values CHECK (
  progress >= 0 AND target > 0
  AND (status NOT IN ('COMPLETED', 'CLAIMED') OR completed_at IS NOT NULL)
  AND (status <> 'CLAIMED' OR (claimed_at IS NOT NULL AND operation_id IS NOT NULL)));

ALTER TABLE rewards DROP CONSTRAINT IF EXISTS ck_rewards_values;
ALTER TABLE rewards ADD CONSTRAINT ck_rewards_values CHECK (
  amount > 0 AND (risk_score IS NULL OR risk_score BETWEEN 0 AND 100)
  AND (status <> 'CREDITED' OR operation_id IS NOT NULL));

-- 6.6 ads ---------------------------------------------------------------------
ALTER TABLE ad_policy_rules DROP CONSTRAINT IF EXISTS ck_ad_policy_rules_values;
ALTER TABLE ad_policy_rules ADD CONSTRAINT ck_ad_policy_rules_values CHECK (app_is_country(country_code) AND value >= 0);

ALTER TABLE ad_placements DROP CONSTRAINT IF EXISTS ck_ad_placements_reward;
ALTER TABLE ad_placements ADD CONSTRAINT ck_ad_placements_reward CHECK (reward_amount IS NULL OR reward_amount > 0);

ALTER TABLE ad_sessions DROP CONSTRAINT IF EXISTS ck_ad_sessions_purpose;
ALTER TABLE ad_sessions ADD CONSTRAINT ck_ad_sessions_purpose CHECK (
  purpose <> 'COINS' OR (episode_id IS NULL AND series_id IS NULL));
ALTER TABLE ad_sessions DROP CONSTRAINT IF EXISTS ck_ad_sessions_values;
ALTER TABLE ad_sessions ADD CONSTRAINT ck_ad_sessions_values CHECK (
  reward_amount >= 0 AND risk_score BETWEEN 0 AND 100 AND expires_at > created_at
  AND (status <> 'CREDITED' OR (credited_at IS NOT NULL AND verification_state IS NOT NULL))
  AND (country_code IS NULL OR app_is_country(country_code)));

ALTER TABLE ad_revenue_daily DROP CONSTRAINT IF EXISTS ck_ad_revenue_daily_values;
ALTER TABLE ad_revenue_daily ADD CONSTRAINT ck_ad_revenue_daily_values CHECK (
  app_is_currency(currency) AND app_is_country(country_code) AND requests >= 0 AND impressions >= 0 AND clicks >= 0
  AND (confirmed_earnings_micros IS NULL) = (confirmed_at IS NULL));

-- 6.7 monetization ------------------------------------------------------------
ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS ck_subscription_plans_values;
ALTER TABLE subscription_plans ADD CONSTRAINT ck_subscription_plans_values CHECK (
  (period_days IS NULL OR period_days > 0) AND (period <> 'CUSTOM' OR period_days IS NOT NULL)
  AND trial_days BETWEEN 0 AND 90 AND grace_days BETWEEN 0 AND 30 AND monthly_bonus_coins >= 0
  AND max_quality_height IN (360, 540, 720, 1080) AND max_streams BETWEEN 1 AND 10 AND max_devices BETWEEN 1 AND 50
  AND (tier = 'FREE') = (period = 'NONE')
  AND (tier <> 'FREE' OR (content_access = 'FREE_ONLY' AND NOT is_auto_renewing AND trial_days = 0 AND monthly_bonus_coins = 0)));

ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_type;
ALTER TABLE products ADD CONSTRAINT ck_products_type CHECK ((
  (type = 'COIN_PACK' AND coins > 0 AND plan_id IS NULL)
  OR (type IN ('SUBSCRIPTION', 'PREMIUM_PASS') AND plan_id IS NOT NULL AND coins IS NULL)) IS TRUE);
ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_misc;
ALTER TABLE products ADD CONSTRAINT ck_products_misc CHECK (
  (display_bonus_coins IS NULL OR (coins IS NOT NULL AND display_bonus_coins >= 0 AND display_bonus_coins < coins))
  AND app_all_countries(country_codes));

ALTER TABLE price_points DROP CONSTRAINT IF EXISTS ck_price_points_values;
ALTER TABLE price_points ADD CONSTRAINT ck_price_points_values CHECK (
  amount_minor > 0 AND app_is_currency(currency) AND app_is_country(country_code)
  AND (compare_at_minor IS NULL OR compare_at_minor > amount_minor)
  AND (effective_to IS NULL OR effective_to > effective_from));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_amounts;
ALTER TABLE payments ADD CONSTRAINT ck_payments_amounts CHECK (
  gross_minor >= 0 AND tax_minor >= 0 AND fee_minor >= 0 AND net_minor <= gross_minor
  AND quantity >= 1 AND coins_credited >= 0 AND app_is_currency(currency)
  AND (fx_rate_usd IS NULL OR fx_rate_usd > 0)
  AND (storefront_country IS NULL OR app_is_country(storefront_country)));
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_sandbox;
ALTER TABLE payments ADD CONSTRAINT ck_payments_sandbox CHECK (environment <> 'SANDBOX' OR is_test);
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_completed;
ALTER TABLE payments ADD CONSTRAINT ck_payments_completed CHECK (status IN ('PENDING', 'FAILED', 'CANCELLED') OR verified_at IS NOT NULL);

ALTER TABLE refunds DROP CONSTRAINT IF EXISTS ck_refunds_amounts;
ALTER TABLE refunds ADD CONSTRAINT ck_refunds_amounts CHECK (
  amount_minor > 0 AND fee_minor >= 0 AND app_is_currency(currency)
  AND num_nonnulls(provider_refund_id, refund_reference) >= 1
  AND CASE WHEN kind IN ('REFUND_REVERSAL', 'DISPUTE_WON') THEN coins_clawed_back <= 0 ELSE coins_clawed_back >= 0 END);

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_values;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_values CHECK (
  current_period_end > current_period_start
  AND (environment <> 'SANDBOX' OR is_test)
  AND (superseded_by_id IS NULL OR superseded_by_id <> id)
  AND (status <> 'SUPERSEDED' OR superseded_by_id IS NOT NULL)
  AND (status <> 'IN_GRACE' OR grace_until IS NOT NULL));

ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS ck_entitlements_source;
ALTER TABLE entitlements ADD CONSTRAINT ck_entitlements_source CHECK (
  (source <> 'SUBSCRIPTION' OR subscription_id IS NOT NULL)
  AND (source <> 'PREMIUM_PASS' OR payment_id IS NOT NULL)
  AND (source <> 'PROMO' OR promotion_id IS NOT NULL)
  AND (source <> 'ADMIN_COMP' OR (granted_by_id IS NOT NULL AND reason_code IS NOT NULL)));
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS ck_entitlements_period;
ALTER TABLE entitlements ADD CONSTRAINT ck_entitlements_period CHECK (
  period_end > starts_at
  AND (state NOT IN ('ACTIVE', 'GRACE') OR access_until IS NOT NULL)
  AND (state <> 'GRACE' OR (grace_ends_at IS NOT NULL AND access_until = grace_ends_at))
  AND max_quality_height IN (360, 540, 720, 1080) AND max_streams BETWEEN 1 AND 10 AND max_devices BETWEEN 1 AND 50);

ALTER TABLE webhook_events DROP CONSTRAINT IF EXISTS ck_webhook_events_id;
ALTER TABLE webhook_events ADD CONSTRAINT ck_webhook_events_id CHECK (char_length(provider_event_id) >= 1);

ALTER TABLE fx_rates DROP CONSTRAINT IF EXISTS ck_fx_rates_values;
ALTER TABLE fx_rates ADD CONSTRAINT ck_fx_rates_values CHECK (app_is_currency(currency) AND usd_per_unit > 0);

-- 6.8 trust & safety ------------------------------------------------------------
ALTER TABLE reports DROP CONSTRAINT IF EXISTS ck_reports_reporter;
ALTER TABLE reports ADD CONSTRAINT ck_reports_reporter CHECK (num_nonnulls(reporter_user_id, reporter_guest_session_id) <= 1);
ALTER TABLE reports DROP CONSTRAINT IF EXISTS ck_reports_target;
ALTER TABLE reports ADD CONSTRAINT ck_reports_target CHECK (
  (target_type = 'SERIES' AND series_id IS NOT NULL) OR (target_type = 'EPISODE' AND episode_id IS NOT NULL)
  OR (target_type = 'COMMENT' AND comment_id IS NOT NULL) OR (target_type = 'USER' AND target_user_id IS NOT NULL));

ALTER TABLE moderation_cases DROP CONSTRAINT IF EXISTS ck_moderation_cases_target;
ALTER TABLE moderation_cases ADD CONSTRAINT ck_moderation_cases_target CHECK (
  (target_type = 'SERIES' AND series_id IS NOT NULL) OR (target_type = 'EPISODE' AND episode_id IS NOT NULL)
  OR (target_type = 'COMMENT' AND comment_id IS NOT NULL) OR (target_type = 'USER' AND target_user_id IS NOT NULL));
ALTER TABLE moderation_cases DROP CONSTRAINT IF EXISTS ck_moderation_cases_decision;
ALTER TABLE moderation_cases ADD CONSTRAINT ck_moderation_cases_decision CHECK (
  status NOT IN ('DECIDED', 'APPEALED', 'CLOSED') OR (decision_action IS NOT NULL AND decided_at IS NOT NULL));

ALTER TABLE copyright_records DROP CONSTRAINT IF EXISTS ck_copyright_records_subject;
ALTER TABLE copyright_records ADD CONSTRAINT ck_copyright_records_subject CHECK (
  num_nonnulls(media_asset_id, episode_id, series_id) >= 1 AND app_all_countries(territories)
  AND (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at));

ALTER TABLE copyright_notices DROP CONSTRAINT IF EXISTS ck_copyright_notices_kind;
ALTER TABLE copyright_notices ADD CONSTRAINT ck_copyright_notices_kind CHECK (
  (kind = 'COUNTER_NOTICE') = (parent_notice_id IS NOT NULL) AND (parent_notice_id IS NULL OR parent_notice_id <> id));

ALTER TABLE copyright_strikes DROP CONSTRAINT IF EXISTS ck_copyright_strikes_expiry;
ALTER TABLE copyright_strikes ADD CONSTRAINT ck_copyright_strikes_expiry CHECK (expires_at > issued_at);

ALTER TABLE voice_consents DROP CONSTRAINT IF EXISTS ck_voice_consents_scope;
ALTER TABLE voice_consents ADD CONSTRAINT ck_voice_consents_scope CHECK (
  (scope_all_projects OR cardinality(scope_project_ids) > 0)
  AND (term_end IS NULL OR term_end > term_start)
  AND (status <> 'REVOKED' OR revoked_at IS NOT NULL)
  AND app_all_langs(scope_languages));

ALTER TABLE likeness_releases DROP CONSTRAINT IF EXISTS ck_likeness_releases_scope;
ALTER TABLE likeness_releases ADD CONSTRAINT ck_likeness_releases_scope CHECK (
  (scope_all_projects OR cardinality(scope_project_ids) > 0)
  AND (term_end IS NULL OR term_end > term_start)
  AND (status <> 'REVOKED' OR revoked_at IS NOT NULL)
  AND app_all_countries(territories));

ALTER TABLE voice_profiles DROP CONSTRAINT IF EXISTS ck_voice_profiles_consent;
ALTER TABLE voice_profiles ADD CONSTRAINT ck_voice_profiles_consent CHECK (
  origin NOT IN ('INSTANT_CLONE', 'PROFESSIONAL_CLONE', 'RECORDED_ACTOR') OR consent_id IS NOT NULL);          -- BR-1335

ALTER TABLE characters DROP CONSTRAINT IF EXISTS ck_characters_likeness;
ALTER TABLE characters ADD CONSTRAINT ck_characters_likeness CHECK (
  version >= 1 AND (NOT is_real_person OR likeness_release_id IS NOT NULL));                                -- BR-1331

ALTER TABLE risk_flags DROP CONSTRAINT IF EXISTS ck_risk_flags_score;
ALTER TABLE risk_flags ADD CONSTRAINT ck_risk_flags_score CHECK (
  (score IS NULL OR score BETWEEN 0 AND 100) AND num_nonnulls(user_id, device_id) >= 1);

-- 6.9 governance ----------------------------------------------------------------
ALTER TABLE approvals DROP CONSTRAINT IF EXISTS ck_approvals_four_eyes;
ALTER TABLE approvals ADD CONSTRAINT ck_approvals_four_eyes CHECK (
  (decided_by_id IS NULL OR decided_by_id <> requested_by_id OR is_owner_decision)                          -- BR-853, BR-859
  AND (target_user_id IS NULL OR (target_user_id <> requested_by_id
    AND (decided_by_id IS NULL OR target_user_id <> decided_by_id)))                                        -- BR-854
  AND (status NOT IN ('APPROVED', 'REJECTED', 'EXECUTED', 'FAILED') OR (decided_by_id IS NOT NULL AND decided_at IS NOT NULL))
  AND (status <> 'EXECUTED' OR executed_at IS NOT NULL)
  AND expires_at > created_at AND expires_at <= created_at + interval '72 hours'
  AND app_is_hex64(payload_hash));

ALTER TABLE platform_settings DROP CONSTRAINT IF EXISTS ck_platform_settings_key;
ALTER TABLE platform_settings ADD CONSTRAINT ck_platform_settings_key CHECK (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$' AND version >= 1);
ALTER TABLE feature_flags DROP CONSTRAINT IF EXISTS ck_feature_flags_key;
ALTER TABLE feature_flags ADD CONSTRAINT ck_feature_flags_key CHECK (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$');

ALTER TABLE reconciliation_runs DROP CONSTRAINT IF EXISTS ck_reconciliation_runs_counts;
ALTER TABLE reconciliation_runs ADD CONSTRAINT ck_reconciliation_runs_counts CHECK (checked_count >= 0 AND mismatch_count >= 0);

ALTER TABLE expense_records DROP CONSTRAINT IF EXISTS ck_expense_records_values;
ALTER TABLE expense_records ADD CONSTRAINT ck_expense_records_values CHECK (
  amount_minor <> 0 AND app_is_currency(currency) AND (amount_minor > 0 OR reverses_id IS NOT NULL)
  AND (period_end IS NULL OR period_start IS NULL OR period_end >= period_start));

ALTER TABLE analytics_daily_metrics DROP CONSTRAINT IF EXISTS ck_analytics_daily_metrics_key;
ALTER TABLE analytics_daily_metrics ADD CONSTRAINT ck_analytics_daily_metrics_key CHECK (app_is_hex64(dimensions_key));

-- 6.10 AI gateway ---------------------------------------------------------------
ALTER TABLE ai_providers DROP CONSTRAINT IF EXISTS ck_ai_providers_key;
ALTER TABLE ai_providers ADD CONSTRAINT ck_ai_providers_key CHECK (key ~ '^[a-z0-9_-]+$' AND adapter_key ~ '^[a-z0-9_-]+$');

ALTER TABLE provider_credentials DROP CONSTRAINT IF EXISTS ck_provider_credentials_crypto;
ALTER TABLE provider_credentials ADD CONSTRAINT ck_provider_credentials_crypto CHECK (
  octet_length(iv) = 12 AND octet_length(auth_tag) = 16 AND octet_length(ciphertext) > 0
  AND key_version >= 1 AND app_is_hex64(fingerprint)
  AND (status <> 'REVOKED' OR revoked_at IS NOT NULL));

ALTER TABLE ai_models DROP CONSTRAINT IF EXISTS ck_ai_models_values;
ALTER TABLE ai_models ADD CONSTRAINT ck_ai_models_values CHECK (
  jsonb_typeof(capabilities) = 'object'
  AND (max_concurrency IS NULL OR max_concurrency > 0) AND (rpm IS NULL OR rpm > 0)
  AND (wall_timeout_sec IS NULL OR wall_timeout_sec > 0)
  AND (quality_rating_avg IS NULL OR quality_rating_avg BETWEEN 1 AND 5)
  AND quality_rating_count >= 0
  AND (lifecycle <> 'RETIRED' OR NOT is_enabled));

ALTER TABLE ai_model_prices DROP CONSTRAINT IF EXISTS ck_ai_model_prices_values;
ALTER TABLE ai_model_prices ADD CONSTRAINT ck_ai_model_prices_values CHECK (
  amount_micros_usd >= 0 AND price_version >= 1 AND jsonb_typeof(conditions) = 'object'
  AND (effective_to IS NULL OR effective_to > effective_from));

ALTER TABLE ai_model_circuits DROP CONSTRAINT IF EXISTS ck_ai_model_circuits_counts;
ALTER TABLE ai_model_circuits ADD CONSTRAINT ck_ai_model_circuits_counts CHECK (
  window_calls >= 0 AND window_failures BETWEEN 0 AND window_calls);

ALTER TABLE ai_configurations DROP CONSTRAINT IF EXISTS ck_ai_configurations_scope;
ALTER TABLE ai_configurations ADD CONSTRAINT ck_ai_configurations_scope CHECK (
  (scope = 'PROJECT') = (project_id IS NOT NULL)
  AND (max_attempts IS NULL OR max_attempts BETWEEN 1 AND 5)
  AND (routing_mode <> 'PINNED' OR default_model_id IS NOT NULL)
  AND (job_cost_cap_micros_usd IS NULL OR job_cost_cap_micros_usd > 0)
  AND jsonb_typeof(settings) = 'object' AND version >= 1);

ALTER TABLE ai_configuration_fallbacks DROP CONSTRAINT IF EXISTS ck_ai_configuration_fallbacks_position;
ALTER TABLE ai_configuration_fallbacks ADD CONSTRAINT ck_ai_configuration_fallbacks_position CHECK (position BETWEEN 1 AND 5);

ALTER TABLE prompt_template_versions DROP CONSTRAINT IF EXISTS ck_prompt_template_versions_values;
ALTER TABLE prompt_template_versions ADD CONSTRAINT ck_prompt_template_versions_values CHECK (
  version >= 1 AND app_is_hex64(content_hash) AND (status <> 'ACTIVE' OR activated_at IS NOT NULL));

ALTER TABLE ai_budgets DROP CONSTRAINT IF EXISTS ck_ai_budgets_values;
ALTER TABLE ai_budgets ADD CONSTRAINT ck_ai_budgets_values CHECK (
  limit_micros_usd >= 0 AND reserved_micros_usd >= 0 AND spent_micros_usd >= 0
  AND (scope <> 'PROJECT' OR project_id IS NOT NULL)
  AND (scope <> 'EPISODE' OR episode_id IS NOT NULL)
  AND (scope <> 'PROVIDER_MONTHLY' OR provider_id IS NOT NULL)
  AND (scope NOT IN ('PLATFORM_MONTHLY', 'NONPROD_MONTHLY', 'PROVIDER_MONTHLY') OR period_start IS NOT NULL));

ALTER TABLE ai_budget_reservations DROP CONSTRAINT IF EXISTS ck_ai_budget_reservations_values;
ALTER TABLE ai_budget_reservations ADD CONSTRAINT ck_ai_budget_reservations_values CHECK (
  amount_micros_usd >= 0 AND attempt_no >= 1 AND (settled_micros_usd IS NULL OR settled_micros_usd >= 0)
  AND (status <> 'SETTLED' OR (settled_micros_usd IS NOT NULL AND settled_at IS NOT NULL)));

ALTER TABLE generation_jobs DROP CONSTRAINT IF EXISTS ck_generation_jobs_bounds;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_jobs_bounds CHECK (
  max_attempts BETWEEN 1 AND 5 AND max_fallbacks BETWEEN 0 AND 2                                          -- BR-1221/1223
  AND attempt_count >= 0 AND attempt_count <= max_attempts + max_fallbacks + manual_retry_count
  AND fallback_count BETWEEN 0 AND max_fallbacks AND manual_retry_count >= 0
  AND priority BETWEEN 0 AND 9
  AND (estimate_micros_usd IS NULL OR estimate_micros_usd >= 0)
  AND reserved_micros_usd >= 0 AND actual_cost_micros_usd >= 0
  AND (cost_cap_micros_usd IS NULL OR estimate_micros_usd IS NULL OR cost_cap_micros_usd <= 2 * estimate_micros_usd) -- BR-1224
  AND app_is_hex64(input_hash));
ALTER TABLE generation_jobs DROP CONSTRAINT IF EXISTS ck_generation_jobs_terminal;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_jobs_terminal CHECK (
  status NOT IN ('SUCCEEDED', 'FAILED_NEEDS_REVIEW', 'CANCELLED', 'REJECTED_SAFETY') OR finished_at IS NOT NULL);

ALTER TABLE generation_attempts DROP CONSTRAINT IF EXISTS ck_generation_attempts_key;
ALTER TABLE generation_attempts ADD CONSTRAINT ck_generation_attempts_key CHECK (
  attempt_no >= 1 AND provider_idempotency_key = job_id::text || ':' || attempt_no::text                     -- BR-1227
  AND status_checks >= 0);

ALTER TABLE generation_cost_lines DROP CONSTRAINT IF EXISTS ck_generation_cost_lines_values;
ALTER TABLE generation_cost_lines ADD CONSTRAINT ck_generation_cost_lines_values CHECK (
  units >= 0 AND estimated_micros_usd >= 0 AND (actual_micros_usd >= 0 OR source = 'MANUAL_ADJUSTMENT') AND attempt_no >= 1);

ALTER TABLE generation_results DROP CONSTRAINT IF EXISTS ck_generation_results_rating;
ALTER TABLE generation_results ADD CONSTRAINT ck_generation_results_rating CHECK (
  (quality_rating IS NULL OR quality_rating BETWEEN 1 AND 5)
  AND (kind NOT IN ('IMAGE', 'VIDEO', 'AUDIO', 'SUBTITLE') OR asset_id IS NOT NULL));

-- 6.11 studio & localization -----------------------------------------------------
ALTER TABLE production_projects DROP CONSTRAINT IF EXISTS ck_production_projects_targets;
ALTER TABLE production_projects ADD CONSTRAINT ck_production_projects_targets CHECK (
  (target_episode_count IS NULL OR target_episode_count > 0)
  AND (target_episode_duration_sec IS NULL OR target_episode_duration_sec BETWEEN 10 AND 14400));

ALTER TABLE character_relationships DROP CONSTRAINT IF EXISTS ck_character_relationships_self;
ALTER TABLE character_relationships ADD CONSTRAINT ck_character_relationships_self CHECK (from_id <> to_id);

ALTER TABLE script_versions DROP CONSTRAINT IF EXISTS ck_script_versions_hash;
ALTER TABLE script_versions ADD CONSTRAINT ck_script_versions_hash CHECK (version >= 1 AND app_is_hex64(content_hash));

ALTER TABLE dialogue_lines DROP CONSTRAINT IF EXISTS ck_dialogue_lines_timing;
ALTER TABLE dialogue_lines ADD CONSTRAINT ck_dialogue_lines_timing CHECK (
  line_no >= 1 AND (start_ms IS NULL OR end_ms IS NULL OR end_ms > start_ms));

ALTER TABLE shots DROP CONSTRAINT IF EXISTS ck_shots_duration;
ALTER TABLE shots ADD CONSTRAINT ck_shots_duration CHECK (duration_ms > 0 AND shot_number >= 1);

ALTER TABLE production_stage_runs DROP CONSTRAINT IF EXISTS ck_production_stage_runs_state;
ALTER TABLE production_stage_runs ADD CONSTRAINT ck_production_stage_runs_state CHECK (
  attempt >= 1
  AND (state <> 'RUNNING' OR started_at IS NOT NULL)
  AND (state NOT IN ('SUCCEEDED', 'FAILED') OR finished_at IS NOT NULL)
  AND (state <> 'STALE' OR stale_at IS NOT NULL));

ALTER TABLE gate_approvals DROP CONSTRAINT IF EXISTS ck_gate_approvals_hash;
ALTER TABLE gate_approvals ADD CONSTRAINT ck_gate_approvals_hash CHECK (
  app_is_hex64(artifact_hash)
  AND (gate <> 'G7_LANGUAGE_VERSION' OR language_code IS NOT NULL)
  AND (decision = 'APPROVED' OR comment IS NOT NULL));

ALTER TABLE localization_jobs DROP CONSTRAINT IF EXISTS ck_localization_jobs_langs;
ALTER TABLE localization_jobs ADD CONSTRAINT ck_localization_jobs_langs CHECK (
  source_language_code <> target_language_code AND (want_audio OR want_subtitles)
  AND (NOT want_lip_sync OR want_audio) AND actual_micros_usd >= 0);

ALTER TABLE translations DROP CONSTRAINT IF EXISTS ck_translations_timing;
ALTER TABLE translations ADD CONSTRAINT ck_translations_timing CHECK (
  version >= 1 AND (start_ms IS NULL OR end_ms IS NULL OR end_ms > start_ms));

ALTER TABLE localization_auto_publish_policies DROP CONSTRAINT IF EXISTS ck_loc_auto_publish_expiry;
ALTER TABLE localization_auto_publish_policies ADD CONSTRAINT ck_loc_auto_publish_expiry CHECK (
  expires_at > enabled_at AND expires_at <= enabled_at + interval '90 days');                               -- BR-1103

-- -----------------------------------------------------------------------------
-- 7. PARTIAL UNIQUE INDEXES AND PARTIAL QUERY INDEXES
--    (named ux_* / ix_*_p so a migration review can tell them from Prisma-managed indexes)
-- -----------------------------------------------------------------------------
-- identity / RBAC
CREATE UNIQUE INDEX IF NOT EXISTS ux_user_role_assignments_active ON user_role_assignments (user_id, role_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_sessions_active_p ON sessions (user_id, last_seen_at) WHERE revoked_at IS NULL;
-- The hourly statistics read rewarded unlocks by the time they opened (S-7).
CREATE INDEX IF NOT EXISTS ix_rewarded_unlocks_unlocked_at ON rewarded_unlocks (unlocked_at) WHERE unlocked_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_tester_allowlist_active_user ON tester_allowlist (user_id) WHERE removed_at IS NULL AND user_id IS NOT NULL;

-- catalog
CREATE UNIQUE INDEX IF NOT EXISTS ux_series_genres_primary ON series_genres (series_id) WHERE is_primary;
CREATE UNIQUE INDEX IF NOT EXISTS ux_episodes_series_sequence ON episodes (series_id, sequence_index)
  WHERE sequence_index IS NOT NULL AND deleted_at IS NULL;                                                     -- BR-100
CREATE INDEX IF NOT EXISTS ix_episodes_scheduled_p ON episodes (publish_at) WHERE status = 'SCHEDULED';

-- media: one PUBLISHED version per (episode, language, kind); one default audio per episode
CREATE UNIQUE INDEX IF NOT EXISTS ux_audio_tracks_published ON audio_tracks (episode_id, language_code, kind) WHERE state = 'PUBLISHED';
CREATE UNIQUE INDEX IF NOT EXISTS ux_audio_tracks_default ON audio_tracks (episode_id) WHERE is_default AND state = 'PUBLISHED';
CREATE UNIQUE INDEX IF NOT EXISTS ux_subtitle_tracks_published ON subtitle_tracks (episode_id, language_code, kind) WHERE state = 'PUBLISHED';
CREATE INDEX IF NOT EXISTS ix_render_jobs_queue_p ON render_jobs (queued_at) WHERE status = 'QUEUED';

-- engagement
CREATE INDEX IF NOT EXISTS ix_playback_sessions_live_p ON playback_sessions (user_id, lease_expires_at) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_playback_sessions_live_guest_p ON playback_sessions (guest_session_id, lease_expires_at)
  WHERE ended_at IS NULL AND guest_session_id IS NOT NULL;

-- wallet
CREATE UNIQUE INDEX IF NOT EXISTS ux_coin_transactions_expiry_per_lot ON coin_transactions (lot_id) WHERE type = 'EXPIRY'; -- BR-322
CREATE INDEX IF NOT EXISTS ix_coin_lots_spendable_p ON coin_lots (wallet_id, bucket, expires_at, created_at) WHERE remaining > 0; -- BR-310
CREATE INDEX IF NOT EXISTS ix_coin_lots_expiry_job_p ON coin_lots (expires_at) WHERE bucket = 'BONUS' AND remaining > 0;      -- BR-322
CREATE INDEX IF NOT EXISTS ix_ad_sessions_open_p ON ad_sessions (expires_at) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS ix_access_grants_active_p ON access_grants (user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_rewards_held_p ON rewards (created_at) WHERE status = 'HELD';

-- monetization: one live store subscription per (user, plan group, provider) (BR-610 allows iOS + web in parallel)
CREATE UNIQUE INDEX IF NOT EXISTS ux_subscriptions_live_per_group ON subscriptions (user_id, plan_group, provider, provider_key)
  WHERE status IN ('PENDING', 'ACTIVE', 'IN_GRACE', 'ON_HOLD', 'PAUSED');
CREATE UNIQUE INDEX IF NOT EXISTS ux_entitlements_live_per_subscription ON entitlements (subscription_id)
  WHERE subscription_id IS NOT NULL AND state IN ('PENDING', 'ACTIVE', 'GRACE', 'ON_HOLD', 'PAUSED');
CREATE INDEX IF NOT EXISTS ix_entitlements_access_p ON entitlements (user_id, access_until) WHERE state IN ('ACTIVE', 'GRACE');
CREATE UNIQUE INDEX IF NOT EXISTS ux_price_points_open ON price_points (product_id, store, country_code, currency)
  WHERE effective_to IS NULL AND is_active;
CREATE INDEX IF NOT EXISTS ix_webhook_event_states_retry_p ON webhook_event_states (next_attempt_at) WHERE status IN ('RECEIVED', 'FAILED');

-- notifications
CREATE INDEX IF NOT EXISTS ix_notification_deliveries_due_p ON notification_deliveries (scheduled_for) WHERE status IN ('QUEUED', 'DEFERRED');
CREATE INDEX IF NOT EXISTS ix_notifications_unread_p ON notifications (user_id, created_at) WHERE read_at IS NULL;

-- governance
CREATE UNIQUE INDEX IF NOT EXISTS ux_ranking_configs_single_active ON ranking_configs ((is_active)) WHERE is_active;
CREATE INDEX IF NOT EXISTS ix_approvals_pending_p ON approvals (expires_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ix_reports_open_p ON reports (priority, sla_due_at) WHERE status = 'RECEIVED';

-- AI gateway: "one default model per task type" = one active PLATFORM configuration per task type
CREATE UNIQUE INDEX IF NOT EXISTS ux_ai_configurations_platform ON ai_configurations (task_type) WHERE scope = 'PLATFORM' AND is_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ai_configurations_project ON ai_configurations (task_type, project_id) WHERE scope = 'PROJECT' AND is_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_prompt_template_versions_active ON prompt_template_versions (template_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS ux_provider_credentials_active ON provider_credentials (provider_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS ux_ai_model_prices_open ON ai_model_prices (model_id, unit, conditions_key) WHERE effective_to IS NULL;
CREATE INDEX IF NOT EXISTS ix_generation_jobs_dispatch_p ON generation_jobs (priority, queued_at) WHERE status = 'QUEUED';
CREATE INDEX IF NOT EXISTS ix_generation_jobs_dlq_p ON generation_jobs (dead_lettered_at) WHERE dead_lettered_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_generation_attempts_inflight_p ON generation_attempts (last_status_check_at)
  WHERE status IN ('SUBMITTING', 'SUBMITTED', 'RUNNING', 'UNKNOWN');

-- studio & localization
CREATE UNIQUE INDEX IF NOT EXISTS ux_characters_slug_live ON characters (project_id, slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_production_stage_runs_running ON production_stage_runs (stage, subject_key) WHERE state = 'RUNNING';
CREATE UNIQUE INDEX IF NOT EXISTS ux_gate_approvals_valid ON gate_approvals (gate, artifact_type, artifact_id, artifact_hash, (coalesce(language_code, '')))
  WHERE decision = 'APPROVED' AND invalidated_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_localization_jobs_active ON localization_jobs (episode_id, target_language_code)
  WHERE status NOT IN ('APPROVED', 'FAILED', 'CANCELLED');
CREATE UNIQUE INDEX IF NOT EXISTS ux_loc_auto_publish_active ON localization_auto_publish_policies (series_id, language_code, track_type)
  WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_translations_current ON translations (dialogue_line_id, language_code)
  WHERE status IN ('MACHINE', 'EDITED', 'APPROVED');

-- -----------------------------------------------------------------------------
-- 8. AUDIT HASH CHAIN (BR-857)
-- -----------------------------------------------------------------------------
-- seq is re-drawn under a global advisory lock so that chain order = seq order (gaps are allowed).
-- hash = sha256( coalesce(prev_hash,'') || canonical_json(row) ) as lowercase hex.
CREATE OR REPLACE FUNCTION app_audit_canonical(r audit_logs) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', r.id, 'seq', r.seq,
    'occurred_at', to_char(r.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'actor_user_id', r.actor_user_id, 'actor_type', r.actor_type, 'actor_roles', to_jsonb(r.actor_roles),
    'action', r.action, 'entity_type', r.entity_type, 'entity_id', r.entity_id,
    'before', r.before, 'after', r.after, 'reason_code', r.reason_code, 'reason_text', r.reason_text,
    'approval_id', r.approval_id, 'request_id', r.request_id, 'ip_hash', r.ip_hash, 'user_agent', r.user_agent,
    'result', r.result, 'flagged', r.flagged)::text
$$;

CREATE OR REPLACE FUNCTION app_audit_logs_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(8575001);  -- 'BR-857' chain lock
  NEW.seq := nextval(pg_get_serial_sequence('audit_logs', 'seq'));
  NEW.occurred_at := coalesce(NEW.occurred_at, clock_timestamp());
  SELECT hash INTO v_prev FROM audit_logs ORDER BY seq DESC LIMIT 1;
  NEW.prev_hash := v_prev;
  NEW.hash := encode(sha256(convert_to(coalesce(v_prev, '') || app_audit_canonical(NEW), 'UTF8')), 'hex');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_audit_logs_chain ON audit_logs;
CREATE TRIGGER trg_audit_logs_chain BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_audit_logs_chain();

-- Verifier used by the nightly `audit.verify-chain` job: returns every broken link (empty = intact).
CREATE OR REPLACE FUNCTION app_audit_chain_breaks(p_from_seq bigint DEFAULT 0)
RETURNS TABLE (seq bigint, problem text) LANGUAGE sql STABLE AS $$
  WITH ordered AS (
    SELECT a.seq, a.prev_hash, a.hash,
           lag(a.hash) OVER (ORDER BY a.seq) AS expected_prev,
           row_number() OVER (ORDER BY a.seq) AS rn,
           encode(sha256(convert_to(coalesce(a.prev_hash, '') || app_audit_canonical(a), 'UTF8')), 'hex') AS recomputed
      FROM audit_logs a
     WHERE a.seq >= p_from_seq
  )
  SELECT o.seq, CASE WHEN o.recomputed <> o.hash THEN 'HASH_MISMATCH' ELSE 'PREV_LINK_BROKEN' END
    FROM ordered o
   WHERE o.recomputed <> o.hash OR (o.rn > 1 AND o.prev_hash IS DISTINCT FROM o.expected_prev)
$$;

-- -----------------------------------------------------------------------------
-- 9. OPTIONAL LEAST-PRIVILEGE ROLES (production hardening; run by the DBA, not by prisma migrate)
-- -----------------------------------------------------------------------------
-- CREATE ROLE app_runtime LOGIN;                      -- runtime role used by the API and workers
-- GRANT USAGE ON SCHEMA public TO app_runtime;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
-- REVOKE UPDATE, DELETE, TRUNCATE ON coin_transactions, coin_operations, wallet_debt_ledger, entitlement_events,
--   generation_cost_lines, expense_records, audit_logs, webhook_events, analytics_events, advertising_events FROM app_runtime;
-- GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_runtime;
-- CREATE ROLE app_retention LOGIN;                -- only role allowed to purge by retention (sets app.allow_purge)
-- GRANT SELECT, DELETE ON analytics_events, advertising_events, audit_logs, webhook_events TO app_retention;

COMMENT ON SCHEMA public IS 'prisma schema + prisma/sql/001_integrity.sql';
