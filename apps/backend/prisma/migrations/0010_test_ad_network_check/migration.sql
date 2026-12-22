-- 0010_test_ad_network_check: TEST_WEB is a network of the web platform (0009 added the value). The readable source is
-- prisma/sql/003_monetization.sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- >>>>> changed statements of prisma/sql/003_monetization.sql
ALTER TABLE ad_providers DROP CONSTRAINT IF EXISTS ck_ad_providers_values;
ALTER TABLE ad_providers ADD CONSTRAINT ck_ad_providers_values CHECK (
  (platform = 'WEB') = (network IN ('GAM_WEB', 'YANDEX_WEB', 'APPLIXIR_WEB', 'TEST_WEB')) AND jsonb_typeof(config) = 'object'
  AND (NOT content_unlock_approved
       OR ((verification_method <> 'NONE' OR client_attested_allowed) AND policy_checked_at IS NOT NULL AND policy_source_url IS NOT NULL))
  -- The owner took the risk by name. A network that proves its views does not need this (BR-521).
  AND client_attested_allowed = (client_attested_allowed_at IS NOT NULL)
  AND client_attested_allowed = (client_attested_allowed_by_id IS NOT NULL)
  AND (NOT client_attested_allowed OR verification_method = 'NONE'));
-- <<<<<
