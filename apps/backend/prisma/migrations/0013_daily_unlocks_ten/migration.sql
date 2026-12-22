-- 0013_daily_unlocks_ten: founder decision of 2026-12-20 (D-036). One verified rewarded ad opens one episode, at most
-- 10 a day per account (it was 15). The owner still changes it in Admin > Economy > Rules of rewarded unlocks.
-- Never edit this file after it was applied.
SET lock_timeout = '5s';

ALTER TABLE "rewarded_unlock_policies" ALTER COLUMN "daily_limit" SET DEFAULT 10;

-- The default rule that 0002 and 0005 wrote, if nobody has changed it, is replaced by the next version with 10 a day and
-- otherwise the same terms. A rule that a person wrote (created_by_id set) stays as it is.
WITH retired AS (
  UPDATE rewarded_unlock_policies SET retired_at = greatest(now(), effective_from)
   WHERE country_code = 'ZZ' AND platform IS NULL AND retired_at IS NULL AND created_by_id IS NULL AND daily_limit = 15
  RETURNING *)
INSERT INTO rewarded_unlock_policies (id, country_code, platform, is_enabled, daily_limit, weekly_limit, title_daily_limit,
  cooldown_seconds, min_account_age_hours, require_verified_email, max_risk_score, allowed_scopes, duration_mode,
  duration_hours, fixed_end_at, reason_text)
SELECT gen_random_uuid(), country_code, platform, is_enabled, 10, weekly_limit, title_daily_limit, cooldown_seconds,
       min_account_age_hours, require_verified_email, max_risk_score, allowed_scopes, duration_mode, duration_hours,
       fixed_end_at, 'Founder decision 2026-12-20: one ad opens one episode, 10 a day: D-036'
  FROM retired;
