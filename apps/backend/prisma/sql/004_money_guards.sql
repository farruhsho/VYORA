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
