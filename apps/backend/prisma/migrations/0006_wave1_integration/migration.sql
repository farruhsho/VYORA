-- 0006_wave1_integration: change requests of wave 1 (W1-2 finding 2, W1-4). An uploaded episode has no production project,
-- so its gates G5, G6, G7 and G8 are stored with episode_id and without project_id (BR-1001). The old check allowed a row
-- without a project only for the marketing gates, so no uploaded episode could be published in a real database.
-- The readable source is prisma/sql/002_growth_identity.sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- >>>>> changed statements of prisma/sql/002_growth_identity.sql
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
-- <<<<<
