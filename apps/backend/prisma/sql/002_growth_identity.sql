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
ALTER TABLE users ADD CONSTRAINT ck_users_mfa_enrolment CHECK (mfa_key_version >= 1);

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
  -- No open redirect. A browser drops tabs and line breaks from an address, so "/<tab>/other.example" would leave our site.
  code ~ '^[A-Za-z0-9_-]{4,32}$' AND destination_path ~ '^/($|[^/\\])' AND destination_path !~ '[[:space:][:cntrl:]\\]');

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

-- Marketing gates: own artifact types. A row without a project is a marketing gate or a gate G5 to G8 of an uploaded episode.
ALTER TABLE gate_approvals DROP CONSTRAINT IF EXISTS ck_gate_approvals_marketing;
ALTER TABLE gate_approvals ADD CONSTRAINT ck_gate_approvals_marketing CHECK (
  (project_id IS NOT NULL
    OR (episode_id IS NOT NULL AND gate IN ('G5_AUTOMATED_QC', 'G6_RIGHTS', 'G7_LANGUAGE_VERSION', 'G8_PUBLICATION'))
    OR gate IN ('M1_BRAND_KIT', 'M2_BRAND_ASSET', 'M3_CAMPAIGN', 'M4_POST'))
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
