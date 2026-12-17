-- 0002_integrity: prisma/sql/001, 002 and 003 in order, copied verbatim on 2026-12-17 (docs/DATABASE.md section 6.1).
-- prisma/sql stays the readable source. Never edit this file after it was applied: copy later changes into a new migration.
SET lock_timeout = '5s';

-- >>>>> prisma/sql/001_integrity.sql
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
-- How it is applied: appended verbatim to the init migration
--   (apps/backend/prisma/migrations/<ts>_init/migration.sql) by the orchestrator, and re-appended to any
--   later migration that recreates an affected table. Every statement is idempotent
--   (CREATE OR REPLACE / IF NOT EXISTS / DROP ... IF EXISTS + ADD), so re-running the file is safe.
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
CREATE OR REPLACE FUNCTION app_approvals_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.action, NEW.payload, NEW.payload_hash, NEW.requested_by_id, NEW.created_at)
     IS DISTINCT FROM (OLD.action, OLD.payload, OLD.payload_hash, OLD.requested_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'approvals: the approved command is immutable' USING ERRCODE = 'VY001';
  END IF;
  IF OLD.decided_by_id IS NOT NULL AND NEW.decided_by_id IS DISTINCT FROM OLD.decided_by_id THEN
    RAISE EXCEPTION 'approvals: decision is final' USING ERRCODE = 'VY006';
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
ALTER TABLE users ADD CONSTRAINT ck_users_mfa CHECK (NOT mfa_enabled OR mfa_secret_ciphertext IS NOT NULL);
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
  AND (operation_type NOT IN ('ADMIN_GRANT', 'COMPENSATION') OR net_amount <= 5000 OR approval_id IS NOT NULL)); -- BR-853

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
ALTER TABLE episode_unlocks ADD CONSTRAINT ck_episode_unlocks_source CHECK (
  (source = 'COINS' AND coins_spent > 0 AND price_snapshot BETWEEN 1 AND 5000 AND coins_spent = price_snapshot AND operation_id IS NOT NULL)
  OR (source <> 'COINS' AND coins_spent = 0));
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
ALTER TABLE promotions ADD CONSTRAINT ck_promotions_type CHECK (
  (type <> 'CODE_COINS' OR (coins_per_redemption > 0 AND bonus_expiry_days BETWEEN 7 AND 365))
  AND (type <> 'CODE_PREMIUM' OR (premium_days > 0 AND plan_id IS NOT NULL)));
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
ALTER TABLE products ADD CONSTRAINT ck_products_type CHECK (
  (type = 'COIN_PACK' AND coins > 0 AND plan_id IS NULL)
  OR (type IN ('SUBSCRIPTION', 'PREMIUM_PASS') AND plan_id IS NOT NULL AND coins IS NULL));
ALTER TABLE products DROP CONSTRAINT IF EXISTS ck_products_misc;
ALTER TABLE products ADD CONSTRAINT ck_products_misc CHECK (
  (display_bonus_coins IS NULL OR (display_bonus_coins >= 0 AND display_bonus_coins < coins))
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
ALTER TABLE refunds ADD CONSTRAINT ck_refunds_amounts CHECK (amount_minor > 0 AND fee_minor >= 0 AND app_is_currency(currency));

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

-- <<<<< prisma/sql/001_integrity.sql

-- >>>>> prisma/sql/002_growth_identity.sql
-- =============================================================================
-- DASTOVIA 002_growth_identity.sql  (PostgreSQL 17)
-- -----------------------------------------------------------------------------
-- Database-level invariants for founder briefs 3 (security, scale, SEO, growth), 4 (character identity)
-- and 5 (quality, branding, marketing):
--   1. generic freeze / delete guards       5. CHECK constraints (per domain)
--   2. append-only and insert-only tables   6. partial unique + partial query indexes
--   3. immutable versions and evidence      7. optional least-privilege grants (commented)
--   4. state and approval triggers
--
-- Applied after 001_integrity.sql, with the same conventions: idempotent statements, the same helper
-- functions, GUCs (app.allow_purge, app.allow_truncate) and SQLSTATEs. Used here:
--   VY001 append-only / immutable row mutation      VY005 TRUNCATE blocked
--   VY006 forbidden state transition                23505 retired public slug reused by another page
-- CHECK note: NULL makes a CHECK pass, so conditions on nullable columns test IS NOT NULL explicitly.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. GENERIC GUARDS
-- -----------------------------------------------------------------------------

-- 1a. Freeze a row once it reaches a state. Columns added later are frozen by default.
--     TG_ARGV[0] state column ('' = always frozen)
--     TG_ARGV[1] comma list of frozen states ('*' = frozen as soon as the column is not null)
--     TG_ARGV[2] comma list of columns that may still change
--     TG_ARGV[3] optional comma list of states a frozen row may move to
CREATE OR REPLACE FUNCTION app_freeze_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_old   jsonb := to_jsonb(OLD);
  v_new   jsonb := to_jsonb(NEW);
  v_open  text[] := string_to_array(TG_ARGV[2], ',');
  v_state text := CASE WHEN TG_ARGV[0] = '' THEN '*' ELSE to_jsonb(OLD) ->> TG_ARGV[0] END;
BEGIN
  IF v_state IS NULL OR NOT (TG_ARGV[0] = '' OR TG_ARGV[1] = '*' OR v_state = ANY (string_to_array(TG_ARGV[1], ','))) THEN
    RETURN NEW;
  END IF;
  IF (v_new - v_open) IS DISTINCT FROM (v_old - v_open) THEN
    RAISE EXCEPTION '%: row % is immutable (only % may change)', TG_TABLE_NAME, v_old ->> 'id', TG_ARGV[2]
      USING ERRCODE = 'VY001', HINT = 'Create a new version instead.';
  END IF;
  IF TG_NARGS > 3 AND (v_new ->> TG_ARGV[0]) IS DISTINCT FROM v_state
     AND (v_new ->> TG_ARGV[0]) <> ALL (string_to_array(TG_ARGV[3], ',')) THEN
    RAISE EXCEPTION '%: % -> % is not allowed', TG_TABLE_NAME, v_state, v_new ->> TG_ARGV[0] USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;

-- 1b. Freeze the children of a frozen parent (INSERT, UPDATE and DELETE).
--     TG_ARGV: [0] parent table, [1] FK column, [2] parent state column, [3] frozen states or '*', [4] open columns.
--     The parent row is locked FOR SHARE, so a child cannot slip in while the parent is being frozen.
--     A cascade from the deleted parent passes; so does a purge with app.allow_purge = 'on'.
CREATE OR REPLACE FUNCTION app_freeze_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_open   text[] := string_to_array(TG_ARGV[4], ',');
  v_parent uuid;
  v_state  text;
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('app.allow_purge', true), 'off') = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - v_open) IS NOT DISTINCT FROM (to_jsonb(OLD) - v_open) THEN
    RETURN NEW;
  END IF;
  FOR v_parent IN
    SELECT DISTINCT x FROM unnest(ARRAY[(to_jsonb(OLD) ->> TG_ARGV[1])::uuid, (to_jsonb(NEW) ->> TG_ARGV[1])::uuid]) AS x
     WHERE x IS NOT NULL ORDER BY x
  LOOP
    EXECUTE format('SELECT to_jsonb(p) ->> %L FROM %I p WHERE p.id = $1 FOR SHARE', TG_ARGV[2], TG_ARGV[0])
      INTO v_state USING v_parent;
    IF v_state IS NOT NULL AND (TG_ARGV[3] = '*' OR v_state = ANY (string_to_array(TG_ARGV[3], ','))) THEN
      RAISE EXCEPTION '%: % % is frozen (% = %), % is not allowed', TG_TABLE_NAME, TG_ARGV[0], v_parent, TG_ARGV[2], v_state, TG_OP
        USING ERRCODE = 'VY001', HINT = 'Create a new version of the parent instead.';
    END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

-- 1c. No DELETE once a row reached a state. TG_ARGV[0] state column, [1] states or '*'. Purge switch as in 001.
CREATE OR REPLACE FUNCTION app_guard_delete_in_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_state text := to_jsonb(OLD) ->> TG_ARGV[0];
BEGIN
  IF v_state IS NOT NULL AND (TG_ARGV[1] = '*' OR v_state = ANY (string_to_array(TG_ARGV[1], ',')))
     AND coalesce(current_setting('app.allow_purge', true), 'off') <> 'on' THEN
    RAISE EXCEPTION '%: row % cannot be deleted (% = %)', TG_TABLE_NAME, OLD.id, TG_ARGV[0], v_state USING ERRCODE = 'VY001';
  END IF;
  RETURN OLD;
END $$;

-- -----------------------------------------------------------------------------
-- 2. APPEND-ONLY AND INSERT-ONLY TABLES
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_security_events_append_only ON security_events;
CREATE TRIGGER trg_security_events_append_only BEFORE UPDATE OR DELETE ON security_events
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('90 days', 'occurred_at');                      -- NFR-RET

DROP TRIGGER IF EXISTS trg_metric_samples_append_only ON metric_samples;
CREATE TRIGGER trg_metric_samples_append_only BEFORE UPDATE OR DELETE ON metric_samples
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('90 days', 'sampled_at');

DROP TRIGGER IF EXISTS trg_attribution_touches_append_only ON attribution_touches;
CREATE TRIGGER trg_attribution_touches_append_only BEFORE UPDATE OR DELETE ON attribution_touches
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('13 months', 'occurred_at');

DROP TRIGGER IF EXISTS trg_attribution_conversions_append_only ON attribution_conversions;
CREATE TRIGGER trg_attribution_conversions_append_only BEFORE UPDATE OR DELETE ON attribution_conversions
  FOR EACH ROW EXECUTE FUNCTION app_append_only_with_purge('7 years', 'occurred_at');

DROP TRIGGER IF EXISTS trg_upload_scans_insert_only ON upload_scans;
CREATE TRIGGER trg_upload_scans_insert_only BEFORE UPDATE ON upload_scans
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DROP TRIGGER IF EXISTS trg_slug_redirects_insert_only ON slug_redirects;
CREATE TRIGGER trg_slug_redirects_insert_only BEFORE UPDATE ON slug_redirects
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DROP TRIGGER IF EXISTS trg_quality_review_scores_insert_only ON quality_review_scores;
CREATE TRIGGER trg_quality_review_scores_insert_only BEFORE UPDATE ON quality_review_scores
  FOR EACH ROW EXECUTE FUNCTION app_forbid_update();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['security_events','attribution_touches','attribution_conversions','marketing_automation_grants',
    'character_identity_versions','character_identity_checks','gate_approvals']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_no_truncate ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app_guard_truncate()', t, t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. IMMUTABLE VERSIONS AND EVIDENCE
--    Columns listed as open are workflow columns and FKs that ON DELETE SET NULL may clear.
-- -----------------------------------------------------------------------------

-- 3a. Character identity (brief 4): profile and reference set are frozen from APPROVED on.
DROP TRIGGER IF EXISTS trg_character_identity_versions_freeze ON character_identity_versions;
CREATE TRIGGER trg_character_identity_versions_freeze BEFORE UPDATE ON character_identity_versions
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('state', 'APPROVED,LOCKED,SUPERSEDED,REJECTED',
    'state,locked_by_id,locked_at,superseded_by_version_id,superseded_by_id,superseded_at,supersede_reason,updated_at');

DROP TRIGGER IF EXISTS trg_character_identity_versions_no_delete ON character_identity_versions;
CREATE TRIGGER trg_character_identity_versions_no_delete BEFORE DELETE ON character_identity_versions
  FOR EACH ROW EXECUTE FUNCTION app_guard_delete_in_state('state', 'APPROVED,LOCKED,SUPERSEDED');

DROP TRIGGER IF EXISTS trg_character_references_freeze ON character_references;
CREATE TRIGGER trg_character_references_freeze BEFORE INSERT OR UPDATE OR DELETE ON character_references
  FOR EACH ROW EXECUTE FUNCTION app_freeze_child('character_identity_versions', 'identity_version_id', 'state',
    'APPROVED,LOCKED,SUPERSEDED,REJECTED', 'generation_result_id,updated_at');

DROP TRIGGER IF EXISTS trg_character_outfits_freeze ON character_outfits;
CREATE TRIGGER trg_character_outfits_freeze BEFORE UPDATE ON character_outfits
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('status', 'APPROVED,SUPERSEDED', 'status,is_default,deleted_at,updated_at', 'SUPERSEDED');

-- Approved voice identity: only supersession may be recorded, once.
DROP TRIGGER IF EXISTS trg_character_voice_assignments_freeze ON character_voice_assignments;
CREATE TRIGGER trg_character_voice_assignments_freeze BEFORE UPDATE ON character_voice_assignments
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('approved_at', '*', 'superseded_at,supersede_reason,updated_at');
DROP TRIGGER IF EXISTS trg_character_voice_assignments_superseded ON character_voice_assignments;
CREATE TRIGGER trg_character_voice_assignments_superseded BEFORE UPDATE ON character_voice_assignments
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('superseded_at', '*', 'updated_at');
DROP TRIGGER IF EXISTS trg_character_voice_assignments_no_delete ON character_voice_assignments;
CREATE TRIGGER trg_character_voice_assignments_no_delete BEFORE DELETE ON character_voice_assignments
  FOR EACH ROW EXECUTE FUNCTION app_guard_delete_in_state('approved_at', '*');

DROP TRIGGER IF EXISTS trg_character_identity_checks_freeze ON character_identity_checks;
CREATE TRIGGER trg_character_identity_checks_freeze BEFORE UPDATE ON character_identity_checks
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('', '', 'scene_id,shot_id,generation_result_id');

-- 3b. Quality reviews: scores and verdict are final; the triggered regeneration is recorded once (brief 5).
DROP TRIGGER IF EXISTS trg_quality_reviews_freeze ON quality_reviews;
CREATE TRIGGER trg_quality_reviews_freeze BEFORE UPDATE ON quality_reviews
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('', '', 'generation_result_id,qc_report_id,regeneration_job_id');

CREATE OR REPLACE FUNCTION app_quality_reviews_regeneration_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.regeneration_job_id IS NOT NULL AND NEW.regeneration_job_id IS NOT NULL
     AND NEW.regeneration_job_id <> OLD.regeneration_job_id THEN
    RAISE EXCEPTION 'quality_reviews: the regeneration of review % is already recorded', OLD.id USING ERRCODE = 'VY001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_quality_reviews_regeneration_once ON quality_reviews;
CREATE TRIGGER trg_quality_reviews_regeneration_once BEFORE UPDATE ON quality_reviews
  FOR EACH ROW EXECUTE FUNCTION app_quality_reviews_regeneration_once();

-- 3c. Benchmark suites: identical prompts and references for every model (brief 5).
DROP TRIGGER IF EXISTS trg_benchmark_suites_freeze ON benchmark_suites;
CREATE TRIGGER trg_benchmark_suites_freeze BEFORE UPDATE ON benchmark_suites
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('published_at', '*', 'updated_at');
DROP TRIGGER IF EXISTS trg_benchmark_prompts_freeze ON benchmark_prompts;
CREATE TRIGGER trg_benchmark_prompts_freeze BEFORE INSERT OR UPDATE OR DELETE ON benchmark_prompts
  FOR EACH ROW EXECUTE FUNCTION app_freeze_child('benchmark_suites', 'suite_id', 'published_at', '*', 'updated_at');

-- 3d. Experiments: design and arms are frozen when the experiment starts; a finished one is not reopened (brief 5).
DROP TRIGGER IF EXISTS trg_experiments_freeze ON experiments;
CREATE TRIGGER trg_experiments_freeze BEFORE UPDATE ON experiments
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('status', 'RUNNING', 'status,ended_at,conclusion,campaign_id,name,updated_at', 'COMPLETED,STOPPED');
DROP TRIGGER IF EXISTS trg_experiments_finished ON experiments;
CREATE TRIGGER trg_experiments_finished BEFORE UPDATE ON experiments
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('status', 'COMPLETED,STOPPED', 'conclusion,campaign_id,name,updated_at');
DROP TRIGGER IF EXISTS trg_experiment_variants_freeze ON experiment_variants;
CREATE TRIGGER trg_experiment_variants_freeze BEFORE INSERT OR UPDATE OR DELETE ON experiment_variants
  FOR EACH ROW EXECUTE FUNCTION app_freeze_child('experiments', 'experiment_id', 'status', 'RUNNING,COMPLETED,STOPPED', 'is_winner,updated_at');

-- 3e. Branding (brief 5): approved kit versions and assets are immutable.
DROP TRIGGER IF EXISTS trg_brand_kit_versions_freeze ON brand_kit_versions;
CREATE TRIGGER trg_brand_kit_versions_freeze BEFORE UPDATE ON brand_kit_versions
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('status', 'APPROVED,SUPERSEDED', 'status,updated_at', 'SUPERSEDED');
DROP TRIGGER IF EXISTS trg_brand_kit_versions_no_delete ON brand_kit_versions;
CREATE TRIGGER trg_brand_kit_versions_no_delete BEFORE DELETE ON brand_kit_versions
  FOR EACH ROW EXECUTE FUNCTION app_guard_delete_in_state('status', 'APPROVED,SUPERSEDED');
DROP TRIGGER IF EXISTS trg_brand_assets_freeze ON brand_assets;
CREATE TRIGGER trg_brand_assets_freeze BEFORE UPDATE ON brand_assets
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('status', 'APPROVED,SUPERSEDED',
    'status,project_id,campaign_id,generation_result_id,updated_at', 'SUPERSEDED');
DROP TRIGGER IF EXISTS trg_brand_assets_no_delete ON brand_assets;
CREATE TRIGGER trg_brand_assets_no_delete BEFORE DELETE ON brand_assets
  FOR EACH ROW EXECUTE FUNCTION app_guard_delete_in_state('status', 'APPROVED,SUPERSEDED');

-- 3f. Automation grants (brief 3 section 4): can only be revoked, once.
DROP TRIGGER IF EXISTS trg_marketing_automation_grants_freeze ON marketing_automation_grants;
CREATE TRIGGER trg_marketing_automation_grants_freeze BEFORE UPDATE ON marketing_automation_grants
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('', '', 'revoked_at,revoked_by_id,updated_at');
DROP TRIGGER IF EXISTS trg_marketing_automation_grants_revoked ON marketing_automation_grants;
CREATE TRIGGER trg_marketing_automation_grants_revoked BEFORE UPDATE ON marketing_automation_grants
  FOR EACH ROW EXECUTE FUNCTION app_freeze_row('revoked_at', '*', 'updated_at');
DROP TRIGGER IF EXISTS trg_marketing_automation_grants_no_delete ON marketing_automation_grants;
CREATE TRIGGER trg_marketing_automation_grants_no_delete BEFORE DELETE ON marketing_automation_grants
  FOR EACH ROW EXECUTE FUNCTION app_forbid_delete();

-- -----------------------------------------------------------------------------
-- 4. STATE AND APPROVAL TRIGGERS
-- -----------------------------------------------------------------------------

-- 4a. Character identity state machine (brief 4: "Once approved, the canonical identity must not change silently").
--     Approval needs the canonical reference set. To replace a locked identity, in one transaction:
--       UPDATE old SET state='SUPERSEDED', superseded_by_version_id=<approved new>, supersede_reason=...;
--       UPDATE new SET state='LOCKED', ...;
--     The partial unique index ux_character_identity_versions_locked refuses the other order.
CREATE OR REPLACE FUNCTION app_character_identity_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_missing text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state NOT IN ('DRAFT', 'CANDIDATE') THEN
      RAISE EXCEPTION 'character_identity_versions: a version starts as DRAFT or CANDIDATE, not %', NEW.state USING ERRCODE = 'VY006';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.character_id, NEW.version) IS DISTINCT FROM (OLD.character_id, OLD.version) THEN
    RAISE EXCEPTION 'character_identity_versions: character_id and version are immutable' USING ERRCODE = 'VY001';
  END IF;

  IF NEW.state = OLD.state THEN
    IF OLD.state IN ('LOCKED', 'SUPERSEDED') AND
       (NEW.locked_by_id, NEW.locked_at, NEW.superseded_by_version_id, NEW.superseded_by_id, NEW.superseded_at, NEW.supersede_reason)
       IS DISTINCT FROM
       (OLD.locked_by_id, OLD.locked_at, OLD.superseded_by_version_id, OLD.superseded_by_id, OLD.superseded_at, OLD.supersede_reason) THEN
      RAISE EXCEPTION 'character_identity_versions: the % record of version % is immutable', OLD.state, OLD.version USING ERRCODE = 'VY001';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT ((OLD.state = 'DRAFT' AND NEW.state IN ('CANDIDATE', 'REJECTED'))
       OR (OLD.state = 'CANDIDATE' AND NEW.state IN ('DRAFT', 'APPROVED', 'REJECTED'))
       OR (OLD.state = 'APPROVED' AND NEW.state IN ('LOCKED', 'SUPERSEDED'))
       OR (OLD.state = 'LOCKED' AND NEW.state = 'SUPERSEDED')) THEN
    RAISE EXCEPTION 'character_identity_versions: % -> % is not allowed', OLD.state, NEW.state USING ERRCODE = 'VY006';
  END IF;

  IF NEW.state = 'APPROVED' THEN
    SELECT string_agg(k.kind, ', ') INTO v_missing
      FROM characters c
      CROSS JOIN LATERAL unnest(CASE WHEN c.role = 'LEAD'
             THEN ARRAY['FACE_FRONT', 'FACE_THREE_QUARTER', 'FACE_PROFILE', 'FULL_BODY'] ELSE ARRAY['FACE_FRONT'] END) AS k(kind)
     WHERE c.id = NEW.character_id
       AND NOT EXISTS (SELECT 1 FROM character_references r
                        WHERE r.identity_version_id = NEW.id AND r.kind::text = k.kind AND r.is_primary AND r.rejected_at IS NULL);
    IF v_missing IS NOT NULL THEN
      RAISE EXCEPTION 'character_identity_versions: canonical references missing: %', v_missing USING ERRCODE = 'VY006';
    END IF;
  END IF;

  IF OLD.state = 'LOCKED' AND NOT EXISTS (
       SELECT 1 FROM character_identity_versions n
        WHERE n.id = NEW.superseded_by_version_id AND n.character_id = OLD.character_id AND n.id <> OLD.id AND n.state = 'APPROVED') THEN
    RAISE EXCEPTION 'character_identity_versions: a locked identity can only be superseded by another APPROVED version of the same character'
      USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_character_identity_versions_state ON character_identity_versions;
CREATE TRIGGER trg_character_identity_versions_state BEFORE INSERT OR UPDATE ON character_identity_versions
  FOR EACH ROW EXECUTE FUNCTION app_character_identity_state();

-- 4b. No provider call after a cancellation request (brief 3 section 2): a cancelled job must not spend.
CREATE OR REPLACE FUNCTION app_generation_attempts_cancel_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_cancelled boolean;
BEGIN
  -- FOR SHARE: a concurrent cancellation waits, then sees this attempt and cancels it at the provider.
  SELECT j.cancel_requested_at IS NOT NULL OR j.status = 'CANCELLED' INTO v_cancelled FROM generation_jobs j WHERE j.id = NEW.job_id FOR SHARE;
  IF v_cancelled THEN
    RAISE EXCEPTION 'generation_attempts: job % is cancelled', NEW.job_id USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_generation_attempts_cancel_guard ON generation_attempts;
CREATE TRIGGER trg_generation_attempts_cancel_guard BEFORE INSERT ON generation_attempts
  FOR EACH ROW EXECUTE FUNCTION app_generation_attempts_cancel_guard();

-- 4c. Public slugs (brief 3 section 3): a slug that was public leaves a redirect and cannot move to another page.
CREATE OR REPLACE FUNCTION app_seo_pages_slug_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_owner uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.entity_type, NEW.entity_key, NEW.language_code) IS DISTINCT FROM (OLD.entity_type, OLD.entity_key, OLD.language_code) THEN
      RAISE EXCEPTION 'seo_pages: entity and language are immutable' USING ERRCODE = 'VY001';
    END IF;
    IF OLD.published_at IS NOT NULL AND NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'seo_pages.published_at is write-once' USING ERRCODE = 'VY001';
    END IF;
    IF NEW.slug IS NOT DISTINCT FROM OLD.slug THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.slug IS NOT NULL THEN
    SELECT seo_page_id INTO v_owner FROM slug_redirects
     WHERE entity_type = NEW.entity_type AND language_code = NEW.language_code AND old_slug = NEW.slug;
    IF v_owner IS NOT NULL AND v_owner <> NEW.id THEN
      RAISE EXCEPTION 'seo_pages: slug "%" redirects to another page', NEW.slug USING ERRCODE = '23505';
    END IF;
    DELETE FROM slug_redirects WHERE entity_type = NEW.entity_type AND language_code = NEW.language_code AND old_slug = NEW.slug;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.slug IS NOT NULL AND OLD.published_at IS NOT NULL THEN
    INSERT INTO slug_redirects (entity_type, language_code, old_slug, seo_page_id)
    VALUES (OLD.entity_type, OLD.language_code, OLD.slug, OLD.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_seo_pages_slug_history ON seo_pages;
CREATE TRIGGER trg_seo_pages_slug_history BEFORE INSERT OR UPDATE ON seo_pages
  FOR EACH ROW EXECUTE FUNCTION app_seo_pages_slug_history();

-- 4d. Publishing needs a valid M4 approval of exactly this content, or a live automation grant of the founder that
--     covers the campaign/account (brief 3 section 4), and only approved library assets (brief 5).
CREATE OR REPLACE FUNCTION app_marketing_post_variants_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_content text[] := ARRAY['platform','social_account_id','format','language_code','title','caption','hashtags','asset_ids','cover_asset_id','link_id'];
  v_changed boolean := false;
  v_at      timestamptz := CASE WHEN NEW.status = 'SCHEDULED' THEN coalesce(NEW.scheduled_at, now()) ELSE now() END;
  v_grant   marketing_automation_grants%ROWTYPE;
  v_account social_accounts%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT bool_or((to_jsonb(NEW) -> c) IS DISTINCT FROM (to_jsonb(OLD) -> c)) INTO v_changed FROM unnest(v_content) AS c;
    IF v_changed AND OLD.status IN ('PUBLISHING', 'PUBLISHED', 'REMOVED') THEN
      RAISE EXCEPTION 'marketing_post_variants: content of % is immutable once publishing started', OLD.id USING ERRCODE = 'VY001';
    END IF;
    IF v_changed AND OLD.content_hash IS NOT NULL AND NEW.content_hash IS NOT DISTINCT FROM OLD.content_hash THEN
      RAISE EXCEPTION 'marketing_post_variants: content changed without a new content_hash' USING ERRCODE = 'VY001';
    END IF;
    IF (OLD.status = 'PUBLISHED' AND NEW.status NOT IN ('PUBLISHED', 'REMOVED')) OR (OLD.status = 'REMOVED' AND NEW.status <> 'REMOVED') THEN
      RAISE EXCEPTION 'marketing_post_variants: % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'VY006';
    END IF;
  END IF;

  IF NEW.status NOT IN ('APPROVED', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.content_hash IS NOT DISTINCT FROM OLD.content_hash AND (
       (OLD.status IN ('PUBLISHING', 'PUBLISHED') AND NEW.status = 'PUBLISHED')       -- recording what already happened
       OR (NEW.status = OLD.status AND NEW.scheduled_at IS NOT DISTINCT FROM OLD.scheduled_at
           AND NEW.automation_grant_id IS NOT DISTINCT FROM OLD.automation_grant_id)) THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM gate_approvals g
                  WHERE g.gate = 'M4_POST' AND g.artifact_type = 'MARKETING_POST' AND g.artifact_id = NEW.id
                    AND g.artifact_hash = NEW.content_hash AND g.decision = 'APPROVED' AND g.invalidated_at IS NULL) THEN
    SELECT g.* INTO v_grant FROM marketing_automation_grants g
      JOIN marketing_posts p ON p.id = NEW.post_id
     WHERE g.id = NEW.automation_grant_id AND g.revoked_at IS NULL AND v_at >= g.starts_at AND v_at < g.expires_at
       AND (g.campaign_id IS NULL OR g.campaign_id = p.campaign_id)
       AND (g.social_account_id IS NULL OR g.social_account_id = NEW.social_account_id)
     FOR NO KEY UPDATE OF g;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'marketing_post_variants: % needs a valid approval of its current content or an active automation grant', NEW.id
        USING ERRCODE = 'VY006';
    END IF;
    IF (SELECT count(*) FROM marketing_post_variants v
         WHERE v.automation_grant_id = v_grant.id AND v.id <> NEW.id AND v.status IN ('SCHEDULED', 'PUBLISHING', 'PUBLISHED')
           AND (coalesce(v.published_at, v.scheduled_at, v.updated_at) AT TIME ZONE 'UTC')::date = (v_at AT TIME ZONE 'UTC')::date)
       >= v_grant.max_posts_per_day THEN
      RAISE EXCEPTION 'marketing_post_variants: the automation grant allows % posts per day', v_grant.max_posts_per_day USING ERRCODE = 'VY006';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM unnest(array_append(NEW.asset_ids, NEW.cover_asset_id)) AS a(id)
              LEFT JOIN brand_assets b ON b.id = a.id AND b.status = 'APPROVED'
              WHERE a.id IS NOT NULL AND b.id IS NULL) THEN
    RAISE EXCEPTION 'marketing_post_variants: every asset must be an APPROVED brand asset' USING ERRCODE = 'VY006';
  END IF;

  IF NEW.social_account_id IS NOT NULL THEN
    SELECT * INTO v_account FROM social_accounts WHERE id = NEW.social_account_id;
    IF v_account.platform <> NEW.platform THEN
      RAISE EXCEPTION 'marketing_post_variants: account % belongs to %', v_account.handle, v_account.platform USING ERRCODE = 'VY006';
    END IF;
    IF NEW.status = 'PUBLISHING' AND NOT NEW.is_manual_publish AND v_account.status <> 'CONNECTED' THEN
      RAISE EXCEPTION 'marketing_post_variants: account % is %', v_account.handle, v_account.status USING ERRCODE = 'VY006';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_marketing_post_variants_guard ON marketing_post_variants;
CREATE TRIGGER trg_marketing_post_variants_guard BEFORE INSERT OR UPDATE ON marketing_post_variants
  FOR EACH ROW EXECUTE FUNCTION app_marketing_post_variants_guard();

-- 4e. Brand asset approval (brief 5): a READY file with known dimensions, and a vector master for static logos.
CREATE OR REPLACE FUNCTION app_brand_assets_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  m media_assets%ROWTYPE;
BEGIN
  IF NEW.status <> 'APPROVED' OR (TG_OP = 'UPDATE' AND OLD.status = 'APPROVED') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO m FROM media_assets WHERE id = NEW.media_asset_id;
  IF m.status IS DISTINCT FROM 'READY' OR (m.kind IN ('IMAGE', 'VIDEO') AND (m.width IS NULL OR m.height IS NULL)) THEN
    RAISE EXCEPTION 'brand_assets: media % must be READY with known dimensions', NEW.media_asset_id USING ERRCODE = 'VY006';
  END IF;
  IF NEW.kind IN ('LOGO_PRIMARY', 'LOGO_SECONDARY', 'LOGO_SYMBOL', 'LOGO_WORDMARK', 'LOGO_MONOGRAM')
     AND m.mime_type NOT IN ('image/svg+xml', 'application/pdf')
     AND NOT EXISTS (SELECT 1 FROM brand_assets s JOIN media_assets sm ON sm.id = s.media_asset_id
                      WHERE s.id = NEW.source_asset_id AND sm.mime_type IN ('image/svg+xml', 'application/pdf')) THEN
    RAISE EXCEPTION 'brand_assets: a logo must be a vector file or an export of one' USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_brand_assets_approval ON brand_assets;
CREATE TRIGGER trg_brand_assets_approval BEFORE INSERT OR UPDATE ON brand_assets
  FOR EACH ROW EXECUTE FUNCTION app_brand_assets_approval();

-- 4f. Model evaluation (brief 5): runs use a published suite; a recommendation cites a finished, real run of that model and task.
CREATE OR REPLACE FUNCTION app_benchmark_runs_suite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM benchmark_suites s WHERE s.id = NEW.suite_id AND s.published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'benchmark_runs: suite % is not published', NEW.suite_id USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_benchmark_runs_suite ON benchmark_runs;
CREATE TRIGGER trg_benchmark_runs_suite BEFORE INSERT OR UPDATE OF suite_id ON benchmark_runs
  FOR EACH ROW EXECUTE FUNCTION app_benchmark_runs_suite();

CREATE OR REPLACE FUNCTION app_model_recommendations_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM benchmark_runs r JOIN benchmark_suites s ON s.id = r.suite_id
                  WHERE r.id = NEW.benchmark_run_id AND r.model_id = NEW.model_id AND s.task_type = NEW.task_type
                    AND r.status = 'SUCCEEDED' AND r.overall_score IS NOT NULL AND NOT r.is_test) THEN
    RAISE EXCEPTION 'model_recommendations: run % is not a finished, scored benchmark of this model and task', NEW.benchmark_run_id
      USING ERRCODE = 'VY006';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_model_recommendations_evidence ON model_recommendations;
CREATE TRIGGER trg_model_recommendations_evidence BEFORE INSERT OR UPDATE OF benchmark_run_id, model_id, task_type ON model_recommendations
  FOR EACH ROW EXECUTE FUNCTION app_model_recommendations_evidence();

-- -----------------------------------------------------------------------------
-- 5. CHECK CONSTRAINTS
-- -----------------------------------------------------------------------------

-- 5.1 security and operations -------------------------------------------------
ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_mfa_enrolment;
ALTER TABLE users ADD CONSTRAINT ck_users_mfa_enrolment CHECK (mfa_key_version >= 1 AND (NOT mfa_enabled OR mfa_enrolled_at IS NOT NULL));

ALTER TABLE security_events DROP CONSTRAINT IF EXISTS ck_security_events_values;
ALTER TABLE security_events ADD CONSTRAINT ck_security_events_values CHECK (
  (account_key_hash IS NULL OR app_is_hex64(account_key_hash)) AND (ip_hash IS NULL OR app_is_hex64(ip_hash))
  AND (country_code IS NULL OR app_is_country(country_code)));

-- Fail closed: infected files are never READY; uploads need a clean or explicitly skipped scan.
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS ck_media_assets_scan;
ALTER TABLE media_assets ADD CONSTRAINT ck_media_assets_scan CHECK (
  status <> 'READY' OR (scan_status <> 'INFECTED' AND (uploaded_by_id IS NULL OR scan_status IN ('CLEAN', 'SKIPPED'))));

ALTER TABLE upload_scans DROP CONSTRAINT IF EXISTS ck_upload_scans_verdict;
ALTER TABLE upload_scans ADD CONSTRAINT ck_upload_scans_verdict CHECK (
  verdict <> 'NOT_SCANNED' AND app_is_hex64(content_sha256)
  AND (verdict <> 'INFECTED' OR threat_name IS NOT NULL)
  AND (verdict NOT IN ('SKIPPED', 'ERROR') OR detail IS NOT NULL));

ALTER TABLE reconciliation_runs DROP CONSTRAINT IF EXISTS ck_reconciliation_runs_period;
ALTER TABLE reconciliation_runs ADD CONSTRAINT ck_reconciliation_runs_period CHECK (
  period_start IS NULL OR period_end IS NULL OR period_end > period_start);
ALTER TABLE reconciliation_items DROP CONSTRAINT IF EXISTS ck_reconciliation_items_state;
ALTER TABLE reconciliation_items ADD CONSTRAINT ck_reconciliation_items_state CHECK (
  num_nonnulls(entity_id, provider_reference) >= 1
  AND (currency IS NULL OR app_is_currency(currency))
  AND (status = 'OPEN') = (resolved_at IS NULL)
  AND (status = 'OPEN' OR resolution IS NOT NULL)
  AND (status <> 'ACCEPTED' OR resolved_by_id IS NOT NULL));

ALTER TABLE dead_letter_jobs DROP CONSTRAINT IF EXISTS ck_dead_letter_jobs_state;
ALTER TABLE dead_letter_jobs ADD CONSTRAINT ck_dead_letter_jobs_state CHECK (
  attempts >= 1
  AND (status = 'OPEN') = (resolved_at IS NULL)
  AND (status = 'OPEN' OR resolved_by_id IS NOT NULL)                                                       -- BR-1231
  AND (status <> 'REPLAYED' OR replayed_job_id IS NOT NULL));

ALTER TABLE metric_samples DROP CONSTRAINT IF EXISTS ck_metric_samples_key;
ALTER TABLE metric_samples ADD CONSTRAINT ck_metric_samples_key CHECK (app_is_hex64(dimensions_key) AND metric ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$');

-- 5.2 AI isolation ------------------------------------------------------------
ALTER TABLE ai_budgets DROP CONSTRAINT IF EXISTS ck_ai_budgets_quota;
ALTER TABLE ai_budgets ADD CONSTRAINT ck_ai_budgets_quota CHECK (
  (scope IN ('USER_DAILY', 'USER_MONTHLY')) = (user_id IS NOT NULL)
  AND (scope NOT IN ('PLATFORM_DAILY', 'USER_DAILY', 'USER_MONTHLY') OR period_start IS NOT NULL)
  AND (max_jobs IS NULL OR max_jobs >= 0) AND job_count >= 0);

ALTER TABLE generation_jobs DROP CONSTRAINT IF EXISTS ck_generation_jobs_cancel;
ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_jobs_cancel CHECK (
  cancel_requested_at IS NOT NULL OR (cancel_requested_by_id IS NULL AND cancel_reason IS NULL));
ALTER TABLE render_jobs DROP CONSTRAINT IF EXISTS ck_render_jobs_queue;
ALTER TABLE render_jobs ADD CONSTRAINT ck_render_jobs_queue CHECK (
  priority BETWEEN 0 AND 9 AND (cancel_requested_at IS NOT NULL OR cancel_requested_by_id IS NULL));

-- 5.3 SEO ---------------------------------------------------------------------
ALTER TABLE seo_pages DROP CONSTRAINT IF EXISTS ck_seo_pages_slug;
ALTER TABLE seo_pages ADD CONSTRAINT ck_seo_pages_slug CHECK (
  (slug IS NULL) = (entity_type IN ('EPISODE', 'STATIC_PAGE'))
  AND (slug IS NULL OR (slug = lower(slug) AND slug <> '' AND slug !~ '[[:space:]/?#%&"''<>\\]')));          -- localized letters allowed
ALTER TABLE seo_pages DROP CONSTRAINT IF EXISTS ck_seo_pages_index_gate;
ALTER TABLE seo_pages ADD CONSTRAINT ck_seo_pages_index_gate CHECK (
  NOT is_indexable OR (review_state IN ('APPROVED', 'PUBLISHED') AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL
    AND content_hash IS NOT NULL AND approved_content_hash IS NOT NULL AND approved_content_hash = content_hash
    AND published_at IS NOT NULL));
ALTER TABLE seo_pages DROP CONSTRAINT IF EXISTS ck_seo_pages_values;
ALTER TABLE seo_pages ADD CONSTRAINT ck_seo_pages_values CHECK (
  (quality_score IS NULL OR quality_score BETWEEN 0 AND 100)
  AND (content_hash IS NULL OR app_is_hex64(content_hash)) AND (approved_content_hash IS NULL OR app_is_hex64(approved_content_hash))
  AND btrim(meta_title) <> '');

ALTER TABLE editorial_pages DROP CONSTRAINT IF EXISTS ck_editorial_pages_published;
ALTER TABLE editorial_pages ADD CONSTRAINT ck_editorial_pages_published CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL);

ALTER TABLE search_performance_daily DROP CONSTRAINT IF EXISTS ck_search_performance_daily_values;
ALTER TABLE search_performance_daily ADD CONSTRAINT ck_search_performance_daily_values CHECK (
  clicks >= 0 AND impressions >= 0 AND (average_rank IS NULL OR average_rank >= 0) AND app_is_hex64(dimensions_key)
  AND (country_code IS NULL OR app_is_country(country_code)) AND (query_language IS NULL OR app_is_lang(query_language)));

-- 5.4 marketing ---------------------------------------------------------------
ALTER TABLE social_accounts DROP CONSTRAINT IF EXISTS ck_social_accounts_token;
ALTER TABLE social_accounts ADD CONSTRAINT ck_social_accounts_token CHECK (
  num_nonnulls(token_ciphertext, token_iv, token_auth_tag) IN (0, 3)
  AND (token_ciphertext IS NULL OR (octet_length(token_ciphertext) > 0 AND octet_length(token_iv) = 12 AND octet_length(token_auth_tag) = 16))
  AND token_key_version >= 1
  AND (status <> 'CONNECTED' OR (token_ciphertext IS NOT NULL AND external_account_id IS NOT NULL
    AND authorized_by_id IS NOT NULL AND authorized_at IS NOT NULL))
  AND (status NOT IN ('REVOKED', 'AWAITING_CONNECTION') OR token_ciphertext IS NULL));
ALTER TABLE social_accounts DROP CONSTRAINT IF EXISTS ck_social_accounts_langs;
ALTER TABLE social_accounts ADD CONSTRAINT ck_social_accounts_langs CHECK (app_all_langs(language_codes));

ALTER TABLE marketing_campaigns DROP CONSTRAINT IF EXISTS ck_marketing_campaigns_values;
ALTER TABLE marketing_campaigns ADD CONSTRAINT ck_marketing_campaigns_values CHECK (
  key ~ '^[a-z0-9]+([-_][a-z0-9]+)*$' AND app_all_countries(country_codes) AND app_all_langs(language_codes)
  AND (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
  AND (content_hash IS NULL OR app_is_hex64(content_hash)));
ALTER TABLE marketing_campaigns DROP CONSTRAINT IF EXISTS ck_marketing_campaigns_approval;
ALTER TABLE marketing_campaigns ADD CONSTRAINT ck_marketing_campaigns_approval CHECK (
  (status NOT IN ('ACTIVE', 'PAUSED', 'COMPLETED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL))
  AND spend_limit_micros_usd >= 0
  AND (spend_limit_micros_usd = 0 OR (spend_approved_by_id IS NOT NULL AND spend_approved_at IS NOT NULL)));

ALTER TABLE marketing_automation_grants DROP CONSTRAINT IF EXISTS ck_marketing_automation_grants_scope;
ALTER TABLE marketing_automation_grants ADD CONSTRAINT ck_marketing_automation_grants_scope CHECK (
  num_nonnulls(campaign_id, social_account_id) >= 1 AND max_posts_per_day BETWEEN 1 AND 50
  AND expires_at > starts_at AND expires_at <= starts_at + interval '90 days'
  AND (revoked_at IS NULL) = (revoked_by_id IS NULL));

ALTER TABLE marketing_post_variants DROP CONSTRAINT IF EXISTS ck_marketing_post_variants_state;
ALTER TABLE marketing_post_variants ADD CONSTRAINT ck_marketing_post_variants_state CHECK (
  (content_hash IS NULL OR app_is_hex64(content_hash))
  AND (status NOT IN ('APPROVED', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED') OR content_hash IS NOT NULL)
  AND (status <> 'SCHEDULED' OR scheduled_at IS NOT NULL)
  AND (status NOT IN ('SCHEDULED', 'PUBLISHING') OR is_manual_publish OR social_account_id IS NOT NULL)
  AND (status <> 'PUBLISHED' OR (published_at IS NOT NULL AND (external_post_id IS NOT NULL OR (is_manual_publish AND external_url IS NOT NULL)))));

ALTER TABLE marketing_links DROP CONSTRAINT IF EXISTS ck_marketing_links_target;
ALTER TABLE marketing_links ADD CONSTRAINT ck_marketing_links_target CHECK (
  code ~ '^[A-Za-z0-9_-]{4,32}$' AND destination_path ~ '^/($|[^/\\])');                                    -- no open redirect

ALTER TABLE attribution_touches DROP CONSTRAINT IF EXISTS ck_attribution_touches_values;
ALTER TABLE attribution_touches ADD CONSTRAINT ck_attribution_touches_values CHECK (
  (visitor_key IS NULL OR app_is_hex64(visitor_key)) AND (country_code IS NULL OR app_is_country(country_code)));
ALTER TABLE attribution_conversions DROP CONSTRAINT IF EXISTS ck_attribution_conversions_subject;
ALTER TABLE attribution_conversions ADD CONSTRAINT ck_attribution_conversions_subject CHECK (
  (user_id IS NOT NULL OR (type = 'FIRST_EPISODE_VIEW' AND guest_session_id IS NOT NULL))
  AND (type <> 'REGISTRATION' OR subject_id = user_id));

ALTER TABLE social_metrics_daily DROP CONSTRAINT IF EXISTS ck_social_metrics_daily_values;
ALTER TABLE social_metrics_daily ADD CONSTRAINT ck_social_metrics_daily_values CHECK (
  coalesce(least(followers, impressions, reach, views, watch_time_seconds, average_watch_ms, likes, comments, shares, saves,
    link_clicks, profile_visits), 0) >= 0
  AND (completion_rate IS NULL OR completion_rate BETWEEN 0 AND 1));

ALTER TABLE experiments DROP CONSTRAINT IF EXISTS ck_experiments_state;
ALTER TABLE experiments ADD CONSTRAINT ck_experiments_state CHECK (
  min_exposures_per_arm > 0 AND (status = 'DRAFT' OR started_at IS NOT NULL)
  AND (status NOT IN ('COMPLETED', 'STOPPED') OR ended_at IS NOT NULL));
ALTER TABLE experiment_variants DROP CONSTRAINT IF EXISTS ck_experiment_variants_weight;
ALTER TABLE experiment_variants ADD CONSTRAINT ck_experiment_variants_weight CHECK (weight BETWEEN 1 AND 100);
ALTER TABLE experiment_results DROP CONSTRAINT IF EXISTS ck_experiment_results_counts;
ALTER TABLE experiment_results ADD CONSTRAINT ck_experiment_results_counts CHECK (exposures >= 0 AND outcomes BETWEEN 0 AND exposures);

ALTER TABLE expense_records DROP CONSTRAINT IF EXISTS ck_expense_records_country;
ALTER TABLE expense_records ADD CONSTRAINT ck_expense_records_country CHECK (country_code IS NULL OR app_is_country(country_code));

-- Marketing gates: own artifact types; only they may have no project.
ALTER TABLE gate_approvals DROP CONSTRAINT IF EXISTS ck_gate_approvals_marketing;
ALTER TABLE gate_approvals ADD CONSTRAINT ck_gate_approvals_marketing CHECK (
  (project_id IS NOT NULL OR gate IN ('M1_BRAND_KIT', 'M2_BRAND_ASSET', 'M3_CAMPAIGN', 'M4_POST'))
  AND (gate = 'M1_BRAND_KIT') = (artifact_type = 'BRAND_KIT_VERSION')
  AND (gate = 'M2_BRAND_ASSET') = (artifact_type = 'BRAND_ASSET')
  AND (gate = 'M3_CAMPAIGN') = (artifact_type = 'MARKETING_CAMPAIGN')
  AND (gate = 'M4_POST') = (artifact_type = 'MARKETING_POST')
  AND (artifact_type <> 'CHARACTER_IDENTITY' OR gate = 'G2_CHARACTER'));

-- 5.5 character identity --------------------------------------------------------
ALTER TABLE character_identity_versions DROP CONSTRAINT IF EXISTS ck_character_identity_versions_age;
ALTER TABLE character_identity_versions ADD CONSTRAINT ck_character_identity_versions_age CHECK (
  (age_years IS NULL OR age_years BETWEEN 0 AND 120)
  AND (state IN ('DRAFT', 'REJECTED') OR age_years IS NOT NULL)
  AND (NOT allows_sensual_styling OR (age_years IS NOT NULL AND age_years >= 18)));                         -- brief 4, adult safety
ALTER TABLE character_identity_versions DROP CONSTRAINT IF EXISTS ck_character_identity_versions_state;
ALTER TABLE character_identity_versions ADD CONSTRAINT ck_character_identity_versions_state CHECK (
  version >= 1 AND (height_cm IS NULL OR height_cm BETWEEN 30 AND 300) AND jsonb_typeof(profile) = 'object'
  AND (content_hash IS NULL OR app_is_hex64(content_hash))
  AND (based_on_version_id IS NULL OR based_on_version_id <> id)
  AND (state NOT IN ('APPROVED', 'LOCKED', 'SUPERSEDED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL
    AND content_hash IS NOT NULL AND visual_description IS NOT NULL))
  AND (state <> 'LOCKED' OR (locked_by_id IS NOT NULL AND locked_at IS NOT NULL))
  AND (state <> 'SUPERSEDED' OR (superseded_at IS NOT NULL AND supersede_reason IS NOT NULL)));

ALTER TABLE character_outfits DROP CONSTRAINT IF EXISTS ck_character_outfits_approval;
ALTER TABLE character_outfits ADD CONSTRAINT ck_character_outfits_approval CHECK (
  status NOT IN ('APPROVED', 'SUPERSEDED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL));

ALTER TABLE character_voice_assignments DROP CONSTRAINT IF EXISTS ck_character_voice_assignments_version;
ALTER TABLE character_voice_assignments ADD CONSTRAINT ck_character_voice_assignments_version CHECK (
  version >= 1 AND (approved_at IS NULL) = (approved_by_id IS NULL)
  AND (superseded_at IS NULL) = (supersede_reason IS NULL));

-- A PASS must be backed by a score that reaches the threshold, or by a named person.
ALTER TABLE character_identity_checks DROP CONSTRAINT IF EXISTS ck_character_identity_checks_verdict;
ALTER TABLE character_identity_checks ADD CONSTRAINT ck_character_identity_checks_verdict CHECK (
  CASE WHEN method = 'HUMAN' THEN reviewer_id IS NOT NULL
       ELSE measured_by IS NOT NULL AND score IS NOT NULL AND threshold IS NOT NULL AND (verdict <> 'PASS' OR score >= threshold) END);

-- 5.6 quality and model evaluation ------------------------------------------------
ALTER TABLE quality_reviews DROP CONSTRAINT IF EXISTS ck_quality_reviews_subject;
ALTER TABLE quality_reviews ADD CONSTRAINT ck_quality_reviews_subject CHECK (
  CASE subject_type
    WHEN 'SHOT' THEN shot_id IS NOT NULL AND scene_id IS NOT NULL
    WHEN 'SCENE' THEN scene_id IS NOT NULL AND shot_id IS NULL
    WHEN 'EPISODE' THEN episode_id IS NOT NULL AND scene_id IS NULL AND shot_id IS NULL
    ELSE benchmark_result_id IS NOT NULL AND num_nonnulls(project_id, episode_id, scene_id, shot_id) = 0 END
  AND (subject_type = 'BENCHMARK_RESULT') = (stage IS NULL)
  AND (subject_type = 'BENCHMARK_RESULT' OR (project_id IS NOT NULL AND benchmark_result_id IS NULL)));
ALTER TABLE quality_reviews DROP CONSTRAINT IF EXISTS ck_quality_reviews_verdict;
ALTER TABLE quality_reviews ADD CONSTRAINT ck_quality_reviews_verdict CHECK (
  overall_score BETWEEN 0 AND 100
  AND CASE reviewer_kind WHEN 'MODEL' THEN reviewer_model_id IS NOT NULL AND reviewer_id IS NULL
                         ELSE reviewer_id IS NOT NULL AND reviewer_model_id IS NULL END
  AND (verdict <> 'REGENERATE' OR subject_type IN ('SHOT', 'SCENE'))
  AND (regeneration_job_id IS NULL OR verdict = 'REGENERATE'));
ALTER TABLE quality_review_scores DROP CONSTRAINT IF EXISTS ck_quality_review_scores_values;
ALTER TABLE quality_review_scores ADD CONSTRAINT ck_quality_review_scores_values CHECK (
  score BETWEEN 0 AND 100 AND criterion ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$' AND (at_ms IS NULL OR at_ms >= 0));

ALTER TABLE benchmark_suites DROP CONSTRAINT IF EXISTS ck_benchmark_suites_values;
ALTER TABLE benchmark_suites ADD CONSTRAINT ck_benchmark_suites_values CHECK (version >= 1 AND jsonb_typeof(rubric) = 'array');
ALTER TABLE benchmark_runs DROP CONSTRAINT IF EXISTS ck_benchmark_runs_values;
ALTER TABLE benchmark_runs ADD CONSTRAINT ck_benchmark_runs_values CHECK (
  sample_count >= 0 AND failed_count BETWEEN 0 AND sample_count AND cost_micros_usd >= 0
  AND (p50_latency_ms IS NULL OR p50_latency_ms >= 0) AND (overall_score IS NULL OR overall_score BETWEEN 0 AND 100)
  AND (status = 'RUNNING' OR finished_at IS NOT NULL));
ALTER TABLE benchmark_results DROP CONSTRAINT IF EXISTS ck_benchmark_results_values;
ALTER TABLE benchmark_results ADD CONSTRAINT ck_benchmark_results_values CHECK (
  sample_no >= 1 AND cost_micros_usd >= 0 AND (latency_ms IS NULL OR latency_ms >= 0));
ALTER TABLE model_recommendations DROP CONSTRAINT IF EXISTS ck_model_recommendations_values;
ALTER TABLE model_recommendations ADD CONSTRAINT ck_model_recommendations_values CHECK (
  rank BETWEEN 1 AND 10 AND (accepted_at IS NULL) = (accepted_by_id IS NULL));

-- 5.7 branding --------------------------------------------------------------------
ALTER TABLE brand_kit_versions DROP CONSTRAINT IF EXISTS ck_brand_kit_versions_approval;
ALTER TABLE brand_kit_versions ADD CONSTRAINT ck_brand_kit_versions_approval CHECK (
  version >= 1 AND app_is_hex64(content_hash) AND jsonb_typeof(content) = 'object'
  AND (trademark_check = 'NOT_CHECKED' OR (trademark_checked_at IS NOT NULL AND trademark_evidence IS NOT NULL))
  AND (status NOT IN ('APPROVED', 'SUPERSEDED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL
    AND trademark_check IN ('NO_CONFLICT_FOUND', 'CLEARED_BY_COUNSEL'))));

ALTER TABLE brand_assets DROP CONSTRAINT IF EXISTS ck_brand_assets_approval;
ALTER TABLE brand_assets ADD CONSTRAINT ck_brand_assets_approval CHECK (
  version >= 1 AND (source_asset_id IS NULL OR source_asset_id <> id)
  AND (creation_model_id IS NOT NULL OR creation_tool IS NOT NULL)
  AND (creation_model_id IS NULL OR prompt IS NOT NULL)
  AND (kind NOT IN ('CHARACTER_POSTER', 'CHARACTER_INTRO') OR coalesce(cardinality(identity_version_ids), 0) > 0)
  AND (status NOT IN ('APPROVED', 'SUPERSEDED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL
    AND commercial_use AND license IS NOT NULL AND brand_kit_version_id IS NOT NULL)));

-- -----------------------------------------------------------------------------
-- 6. PARTIAL UNIQUE INDEXES AND PARTIAL QUERY INDEXES
-- -----------------------------------------------------------------------------
-- operations
CREATE UNIQUE INDEX IF NOT EXISTS ux_reconciliation_items_open ON reconciliation_items (issue, entity_type, (coalesce(provider_reference, entity_id::text)))
  WHERE status = 'OPEN';
-- per-user concurrency quota (brief 3 section 2)
CREATE INDEX IF NOT EXISTS ix_generation_jobs_user_active_p ON generation_jobs (requested_by_id) WHERE status IN ('QUEUED', 'SUBMITTING', 'RUNNING');

-- SEO: sitemap per language
CREATE INDEX IF NOT EXISTS ix_seo_pages_sitemap_p ON seo_pages (language_code, entity_type, content_changed_at) WHERE is_indexable;

-- marketing
CREATE UNIQUE INDEX IF NOT EXISTS ux_social_metrics_daily_account ON social_metrics_daily (social_account_id, date) WHERE post_variant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_experiment_variants_control ON experiment_variants (experiment_id) WHERE is_control;
CREATE UNIQUE INDEX IF NOT EXISTS ux_experiment_variants_winner ON experiment_variants (experiment_id) WHERE is_winner;

-- character identity
CREATE UNIQUE INDEX IF NOT EXISTS ux_character_identity_versions_locked ON character_identity_versions (character_id) WHERE state = 'LOCKED';
CREATE UNIQUE INDEX IF NOT EXISTS ux_character_references_library ON character_references (character_id, asset_id) WHERE identity_version_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_character_voice_assignments_active ON character_voice_assignments (character_id, language_code)
  WHERE approved_at IS NOT NULL AND superseded_at IS NULL;

-- model evaluation
CREATE UNIQUE INDEX IF NOT EXISTS ux_model_recommendations_current ON model_recommendations (task_type, routing_mode, rank) WHERE superseded_at IS NULL;

-- branding
CREATE UNIQUE INDEX IF NOT EXISTS ux_brand_kits_corporate ON brand_kits ((project_id IS NULL)) WHERE project_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_brand_kit_versions_approved ON brand_kit_versions (brand_kit_id) WHERE status = 'APPROVED';

-- -----------------------------------------------------------------------------
-- 7. OPTIONAL LEAST-PRIVILEGE ROLES (see 001 section 9; run by the DBA)
-- -----------------------------------------------------------------------------
-- REVOKE UPDATE, DELETE, TRUNCATE ON security_events, metric_samples, attribution_touches, attribution_conversions FROM app_runtime;
-- GRANT SELECT, DELETE ON security_events, metric_samples, attribution_touches, attribution_conversions TO app_retention;

COMMENT ON SCHEMA public IS 'prisma schema + prisma/sql/001_integrity.sql + prisma/sql/002_growth_identity.sql';

-- <<<<< prisma/sql/002_growth_identity.sql

-- >>>>> prisma/sql/003_monetization.sql
-- =============================================================================
-- DASTOVIA 003_monetization.sql  (PostgreSQL 17, founder brief 6)
-- -----------------------------------------------------------------------------
--   1. rewarded unlocks: daily counter, slot function, state machine   4. CHECK constraints
--   2. films                                                           5. unique and partial indexes
--   3. payments, settlements, bank lines, owner decisions              6. default policy, reconciliation helper
--
-- Runs after 001 and 002, uses their helpers and SQLSTATEs, and is idempotent like them.
--
-- The daily limit (default 15) is held by four independent locks:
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
-- slot: an attempt may start only while used + in_flight < limit, so nobody watches an ad for nothing.
CREATE OR REPLACE FUNCTION app_reward_quota(p_user_id uuid, p_at timestamptz, p_time_zone text)
RETURNS TABLE (used integer, in_flight integer, used_this_week integer, reward_day date, resets_at timestamptz,
               last_unlocked_at timestamptz) LANGUAGE sql STABLE AS $$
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
         coalesce((SELECT o.reward_day FROM open_window o), w.reward_day),
         coalesce((SELECT o.window_end FROM open_window o), w.window_end),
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
-- same target; no slot is used) | LIMIT_REACHED | OFFER_ENDED. The last three leave the row VERIFIED; the caller moves it
-- to REJECTED with the failure code. The limit is the one the attempt started with.
CREATE OR REPLACE FUNCTION app_complete_rewarded_unlock(p_unlock_id uuid, p_at timestamptz, p_time_zone text)
RETURNS TABLE (outcome text, counter_before integer, counter_after integer, daily_limit integer, reward_day date,
               resets_at timestamptz, access_expires_at timestamptz)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_user uuid;
  u rewarded_unlocks%ROWTYPE;
  s record;
  v_until timestamptz;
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
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'rewarded_unlocks: an attempt starts as PENDING' USING ERRCODE = 'VY006';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.user_id, NEW.scope, NEW.series_id, NEW.season_id, NEW.episode_id, NEW.bundle_id, NEW.covered_series_ids,
      NEW.requested_episode_id, NEW.platform, NEW.network, NEW.policy_id, NEW.daily_limit, NEW.duration_mode, NEW.duration_hours,
      NEW.fixed_end_at, NEW.country_code, NEW.idempotency_key, NEW.expires_at, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.scope, OLD.series_id, OLD.season_id, OLD.episode_id, OLD.bundle_id, OLD.covered_series_ids,
      OLD.requested_episode_id, OLD.platform, OLD.network, OLD.policy_id, OLD.daily_limit, OLD.duration_mode, OLD.duration_hours,
      OLD.fixed_end_at, OLD.country_code, OLD.idempotency_key, OLD.expires_at, OLD.is_test, OLD.created_at)
     OR (OLD.ad_session_id IS NOT NULL AND NEW.ad_session_id IS DISTINCT FROM OLD.ad_session_id)
     OR (OLD.provider_event_id IS NOT NULL AND NEW.provider_event_id IS DISTINCT FROM OLD.provider_event_id) THEN
    RAISE EXCEPTION 'rewarded_unlocks: the attempt and its evidence are immutable' USING ERRCODE = 'VY001';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING'              AND NEW.status IN ('AD_REQUESTED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'AD_REQUESTED'         AND NEW.status IN ('AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'AD_SHOWN'             AND NEW.status IN ('VERIFICATION_PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    OR (OLD.status = 'VERIFICATION_PENDING' AND NEW.status IN ('VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED'))
    -- the client reported a failure, but the provider proves in time that the ad was watched
    OR (OLD.status = 'FAILED'               AND NEW.status = 'VERIFIED')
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

-- What the buyer agreed to pay does not change after the order was made.
CREATE OR REPLACE FUNCTION app_checkout_sessions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.user_id, NEW.product_id, NEW.purpose, NEW.provider, NEW.provider_key, NEW.merchant_reference, NEW.amount_minor,
      NEW.currency, NEW.coins, NEW.is_test, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.user_id, OLD.product_id, OLD.purpose, OLD.provider, OLD.provider_key, OLD.merchant_reference, OLD.amount_minor,
      OLD.currency, OLD.coins, OLD.is_test, OLD.created_at)
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id) THEN
    RAISE EXCEPTION 'checkout_sessions: the order is immutable' USING ERRCODE = 'VY001';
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
-- Unlocked means: provider proof, an ad session, one numbered slot within the limit. Nothing else has these fields.
ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_unlocked;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_unlocked CHECK (
  CASE WHEN status IN ('UNLOCKED', 'REVERSED') THEN
    coalesce(verification_state = 'VERIFIED' AND verified_at IS NOT NULL AND ad_session_id IS NOT NULL AND provider_event_id IS NOT NULL
      AND unlocked_at IS NOT NULL AND counter_id IS NOT NULL AND counter_after = counter_before + 1
      AND counter_after BETWEEN 1 AND daily_limit
      AND (duration_mode = 'PERMANENT') = (access_expires_at IS NULL)
      AND (access_expires_at IS NULL OR access_expires_at > unlocked_at), false)
  ELSE num_nonnulls(unlocked_at, counter_id, counter_before, counter_after, access_expires_at) = 0 END);
ALTER TABLE rewarded_unlocks DROP CONSTRAINT IF EXISTS ck_rewarded_unlocks_states;
ALTER TABLE rewarded_unlocks ADD CONSTRAINT ck_rewarded_unlocks_states CHECK (
  (status <> 'VERIFIED' OR coalesce(verification_state = 'VERIFIED' AND verified_at IS NOT NULL AND provider_event_id IS NOT NULL, false))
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
  AND (purpose <> 'COINS' OR status <> 'CREDITED' OR (counter_id IS NOT NULL AND verification_state = 'VERIFIED')));

ALTER TABLE ad_providers DROP CONSTRAINT IF EXISTS ck_ad_providers_values;
ALTER TABLE ad_providers ADD CONSTRAINT ck_ad_providers_values CHECK (
  (platform = 'WEB') = (network IN ('GAM_WEB', 'YANDEX_WEB', 'APPLIXIR_WEB')) AND jsonb_typeof(config) = 'object'
  AND (NOT content_unlock_approved
       OR (verification_method <> 'NONE' AND policy_checked_at IS NOT NULL AND policy_source_url IS NOT NULL)));

-- 4.2 titles and bundles ----------------------------------------------------------
ALTER TABLE series DROP CONSTRAINT IF EXISTS ck_series_content_type;
ALTER TABLE series ADD CONSTRAINT ck_series_content_type CHECK (
  (content_type = 'FILM') = (ad_unlock_scope = 'FILM') AND ad_unlock_scope <> 'BUNDLE'
  AND (content_type <> 'FILM' OR free_episode_count = 0));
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
  AND app_all_countries(countries) AND app_all_countries(ARRAY['ZZ'])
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
  AND (country_code IS NULL OR app_is_country(country_code)) AND app_is_hex64(request_hash));
ALTER TABLE saved_payment_methods DROP CONSTRAINT IF EXISTS ck_saved_payment_methods_values;
ALTER TABLE saved_payment_methods ADD CONSTRAINT ck_saved_payment_methods_values CHECK (
  (last4 IS NULL OR last4 ~ '^[0-9]{4}$') AND (expiry_month IS NULL OR expiry_month BETWEEN 1 AND 12)
  AND (expiry_year IS NULL OR expiry_year BETWEEN 2020 AND 2100)
  AND octet_length(token_iv) = 12 AND octet_length(token_auth_tag) = 16 AND octet_length(token_ciphertext) > 0 AND key_version >= 1);
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_gateway;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_gateway CHECK (
  charge_attempts >= 0 AND (provider = 'GATEWAY' OR (saved_payment_method_id IS NULL AND next_charge_at IS NULL)));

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
CREATE INDEX IF NOT EXISTS ix_checkout_sessions_open_p ON checkout_sessions (expires_at) WHERE status IN ('CREATED', 'REDIRECTED');
CREATE INDEX IF NOT EXISTS ix_subscriptions_charge_p ON subscriptions (next_charge_at) WHERE next_charge_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payments_unsettled_p ON payments (captured_at) WHERE settlement_status IN ('PENDING', 'HELD') AND captured_at IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. DEFAULT POLICY AND RECONCILIATION
-- -----------------------------------------------------------------------------
-- The platform always has a default: 15 unlocks per account and day, each for 48 hours (brief 6; the owner changes it).
INSERT INTO rewarded_unlock_policies (id, reason_text)
SELECT gen_random_uuid(), 'Default of founder brief 6: 15 successful unlocks per account and day'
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

COMMENT ON SCHEMA public IS 'prisma schema + prisma/sql/001_integrity.sql + 002_growth_identity.sql + 003_monetization.sql';

-- <<<<< prisma/sql/003_monetization.sql

