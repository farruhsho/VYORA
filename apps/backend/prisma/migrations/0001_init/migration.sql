-- Titles, subtitles and names come in 16 languages. A database with another encoding (PostgreSQL on Windows takes the one
-- of the system language) would refuse most of them later, so refuse the database now. Create it with:
--   CREATE DATABASE <name> TEMPLATE template0 ENCODING 'UTF8';   or   npm run db:create -w @platform/backend
DO $$ BEGIN
  IF current_setting('server_encoding') <> 'UTF8' THEN
    RAISE EXCEPTION 'The database encoding is %, it must be UTF8', current_setting('server_encoding');
  END IF;
END $$;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'PENDING_DELETION', 'DELETED');

-- CreateEnum
CREATE TYPE "age_band" AS ENUM ('AGE_13_15', 'AGE_16_17', 'ADULT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "age_signal_source" AS ENUM ('SELF_DECLARED', 'PARENT_DECLARED', 'STORE_DECLARED', 'STORE_VERIFIED');

-- CreateEnum
CREATE TYPE "client_platform" AS ENUM ('WEB', 'ANDROID', 'IOS');

-- CreateEnum
CREATE TYPE "oauth_provider" AS ENUM ('GOOGLE', 'APPLE');

-- CreateEnum
CREATE TYPE "session_revoke_reason" AS ENUM ('LOGOUT', 'LOGOUT_ALL', 'PASSWORD_RESET', 'REUSE_DETECTED', 'ADMIN', 'DEVICE_LIMIT', 'ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED', 'MFA_RESET', 'EXPIRED');

-- CreateEnum
CREATE TYPE "guest_session_status" AS ENUM ('ACTIVE', 'MERGED', 'MERGE_DECLINED', 'EXPIRED', 'CLEARED');

-- CreateEnum
CREATE TYPE "email_token_purpose" AS ENUM ('VERIFY_EMAIL', 'PASSWORD_RESET', 'EMAIL_CHANGE', 'ACCOUNT_RESTORE');

-- CreateEnum
CREATE TYPE "email_status" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'CAPTURED_DEV', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "consent_purpose" AS ENUM ('PERSONALIZED_ADS', 'ANALYTICS', 'MARKETING_EMAIL', 'MARKETING_PUSH', 'CONSUMPTION_DATA_SHARING', 'DO_NOT_SELL_SHARE');

-- CreateEnum
CREATE TYPE "consent_source" AS ENUM ('CMP', 'SETTINGS', 'SIGNUP', 'OS_PROMPT', 'GPC_SIGNAL', 'STORE');

-- CreateEnum
CREATE TYPE "legal_doc_type" AS ENUM ('TERMS', 'PRIVACY', 'COMMUNITY_GUIDELINES', 'OPEN_SOURCE_LICENSES', 'CREATOR_TERMS', 'COIN_REFUND_POLICY');

-- CreateEnum
CREATE TYPE "data_request_type" AS ENUM ('EXPORT', 'DELETION', 'CORRECTION');

-- CreateEnum
CREATE TYPE "data_request_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "attestation_verdict" AS ENUM ('UNKNOWN', 'PASSED', 'FAILED', 'EMULATOR_OR_ROOTED', 'NOT_SUPPORTED');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('USER', 'GUEST', 'STAFF', 'SYSTEM', 'WEBHOOK');

-- CreateEnum
CREATE TYPE "content_rating" AS ENUM ('ALL', 'AGE_13', 'AGE_16', 'AGE_18');

-- CreateEnum
CREATE TYPE "content_type" AS ENUM ('SERIES', 'FILM');

-- CreateEnum
CREATE TYPE "series_status" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'REMOVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "series_access_tier" AS ENUM ('STANDARD', 'PREMIUM_ONLY');

-- CreateEnum
CREATE TYPE "series_completion" AS ENUM ('ONGOING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "geo_availability_mode" AS ENUM ('WORLDWIDE', 'ALLOW_LIST', 'BLOCK_LIST');

-- CreateEnum
CREATE TYPE "episode_kind" AS ENUM ('EPISODE', 'TRAILER');

-- CreateEnum
CREATE TYPE "episode_status" AS ENUM ('DRAFT', 'READY_FOR_REVIEW', 'APPROVED', 'SCHEDULED', 'SCHEDULE_FAILED', 'PUBLISHED', 'UNPUBLISHED', 'REMOVED');

-- CreateEnum
CREATE TYPE "access_override" AS ENUM ('INHERIT', 'FREE', 'LOCKED', 'PREMIUM_ONLY');

-- CreateEnum
CREATE TYPE "content_origin" AS ENUM ('AI_PRODUCED', 'UPLOADED');

-- CreateEnum
CREATE TYPE "text_direction" AS ENUM ('LTR', 'RTL');

-- CreateEnum
CREATE TYPE "translation_review_state" AS ENUM ('DRAFT', 'MACHINE', 'IN_REVIEW', 'APPROVED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "collection_kind" AS ENUM ('EDITORIAL_ROW', 'CATEGORY', 'HERO_BANNER');

-- CreateEnum
CREATE TYPE "media_kind" AS ENUM ('VIDEO', 'AUDIO', 'IMAGE', 'SUBTITLE', 'DOCUMENT', 'ARCHIVE', 'JSON', 'OTHER');

-- CreateEnum
CREATE TYPE "media_status" AS ENUM ('PENDING_UPLOAD', 'UPLOADED', 'VALIDATING', 'READY', 'REJECTED', 'DELETED');

-- CreateEnum
CREATE TYPE "storage_driver" AS ENUM ('LOCAL', 'R2');

-- CreateEnum
CREATE TYPE "malware_scan_status" AS ENUM ('NOT_SCANNED', 'CLEAN', 'INFECTED', 'SKIPPED', 'ERROR');

-- CreateEnum
CREATE TYPE "rights_type" AS ENUM ('ORIGINAL_AI', 'LICENSED', 'OWNED_UPLOAD', 'PUBLIC_DOMAIN', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "episode_asset_role" AS ENUM ('MASTER_VIDEO', 'POSTER', 'THUMBNAIL', 'SPRITE_SHEET', 'THUMBNAIL_VTT', 'PREVIEW_CLIP', 'DIALOGUE_STEM', 'MUSIC_EFFECTS_STEM', 'MUSIC_STEM', 'SFX_STEM', 'AMBIENCE_STEM', 'MIXED_AUDIO', 'INTRO', 'OUTRO', 'PROJECT_FILE');

-- CreateEnum
CREATE TYPE "stream_driver" AS ENUM ('LOCAL_HLS', 'R2_HLS', 'CLOUDFLARE_STREAM');

-- CreateEnum
CREATE TYPE "video_asset_status" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "audio_track_kind" AS ENUM ('ORIGINAL', 'DUB', 'AUDIO_DESCRIPTION', 'COMMENTARY');

-- CreateEnum
CREATE TYPE "subtitle_kind" AS ENUM ('CAPTIONS', 'SUBTITLES', 'FORCED', 'SDH');

-- CreateEnum
CREATE TYPE "track_state" AS ENUM ('NOT_STARTED', 'GENERATING', 'QC_FAILED', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'UNPUBLISHED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "render_job_kind" AS ENUM ('MEDIA_VALIDATION', 'EPISODE_ASSEMBLY', 'AUDIO_MIX', 'LOUDNESS_NORMALIZE', 'HLS_VIDEO_PACKAGE', 'HLS_AUDIO_PACKAGE', 'SUBTITLE_PACKAGE', 'THUMBNAILS', 'PREVIEW_CLIP', 'QC_ANALYSIS', 'SOCIAL_EXPORT', 'BURN_SUBTITLES');

-- CreateEnum
CREATE TYPE "render_job_status" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "qc_subject_type" AS ENUM ('UPLOAD', 'VIDEO_ASSET', 'AUDIO_TRACK', 'SUBTITLE_TRACK', 'SCENE_OUTPUT', 'LOCALIZATION');

-- CreateEnum
CREATE TYPE "qc_result" AS ENUM ('PASS', 'WARN', 'FAIL');

-- CreateEnum
CREATE TYPE "access_source" AS ENUM ('FREE', 'TRAILER', 'ADMIN_GRANT', 'PROMO', 'PREMIUM', 'COIN_UNLOCK', 'AD_UNLOCK', 'GRANTED_UNLOCK', 'STAFF_PREVIEW');

-- CreateEnum
CREATE TYPE "network_mode" AS ENUM ('WIFI', 'CELLULAR', 'DATA_SAVER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "feed_feedback_kind" AS ENUM ('NOT_INTERESTED', 'HIDE_SERIES', 'DISMISS_LOCKED');

-- CreateEnum
CREATE TYPE "comment_status" AS ENUM ('VISIBLE', 'PENDING_REVIEW', 'HIDDEN', 'REMOVED');

-- CreateEnum
CREATE TYPE "wallet_status" AS ENUM ('ACTIVE', 'FROZEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "coin_bucket" AS ENUM ('PURCHASED', 'BONUS', 'TEST');

-- CreateEnum
CREATE TYPE "coin_source" AS ENUM ('PURCHASE', 'PLAN_BONUS', 'DAILY', 'TASK', 'AD_REWARD', 'REFERRAL', 'PROMO', 'ADMIN_GRANT', 'COMPENSATION', 'TEST', 'EPISODE_UNLOCK', 'FILM_UNLOCK', 'EXPIRY', 'REFUND', 'CHARGEBACK', 'DEBT', 'CONTENT_REMOVAL', 'REVERSAL', 'MERGE', 'ACCOUNT_DELETION');

-- CreateEnum
CREATE TYPE "coin_txn_type" AS ENUM ('PURCHASE_CREDIT', 'BONUS_CREDIT', 'TEST_CREDIT', 'SPEND_UNLOCK', 'EXPIRY', 'REFUND_CLAWBACK', 'CHARGEBACK_CLAWBACK', 'DEBT_REPAYMENT', 'REFUND_REVERSAL_CREDIT', 'CONTENT_REMOVAL_REFUND', 'REVERSAL', 'FORFEIT');

-- CreateEnum
CREATE TYPE "coin_operation_type" AS ENUM ('EPISODE_UNLOCK', 'FILM_UNLOCK', 'AUTO_UNLOCK', 'PURCHASE_CREDIT', 'PLAN_BONUS_CREDIT', 'TEST_CREDIT', 'DAILY_CLAIM', 'TASK_CLAIM', 'AD_REWARD_CREDIT', 'REFERRAL_CREDIT', 'PROMO_REDEMPTION', 'ADMIN_GRANT', 'COMPENSATION', 'EXPIRY', 'REFUND_CLAWBACK', 'CHARGEBACK_CLAWBACK', 'REFUND_REVERSAL', 'CONTENT_REMOVAL_REFUND', 'LEDGER_REVERSAL', 'GUEST_MERGE', 'ACCOUNT_FORFEIT');

-- CreateEnum
CREATE TYPE "verification_state" AS ENUM ('VERIFIED', 'CLIENT_ATTESTED', 'NOT_REQUIRED');

-- CreateEnum
CREATE TYPE "debt_entry_type" AS ENUM ('DEBT_CREATED', 'DEBT_REPAID', 'DEBT_CANCELLED');

-- CreateEnum
CREATE TYPE "unlock_source" AS ENUM ('COINS', 'PROMO', 'ADMIN', 'POLICY_GRANDFATHER', 'MERGE');

-- CreateEnum
CREATE TYPE "unlock_scope" AS ENUM ('EPISODE', 'FILM', 'SEASON', 'BUNDLE');

-- CreateEnum
CREATE TYPE "rewarded_unlock_status" AS ENUM ('PENDING', 'AD_REQUESTED', 'AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED', 'UNLOCKED', 'FAILED', 'REJECTED', 'EXPIRED', 'REVERSED');

-- CreateEnum
CREATE TYPE "reward_failure_code" AS ENUM ('AD_NOT_AVAILABLE', 'AD_ERROR', 'AD_DISMISSED', 'SUPERSEDED', 'SESSION_MISMATCH', 'LATE_CALLBACK', 'VERIFICATION_TIMEOUT', 'RISK_REJECTED', 'LIMIT_REACHED', 'ALREADY_ENTITLED', 'CONTENT_UNAVAILABLE', 'PROVIDER_INVALIDATED');

-- CreateEnum
CREATE TYPE "unlock_duration_mode" AS ENUM ('PERIOD', 'FIXED_END', 'PERMANENT');

-- CreateEnum
CREATE TYPE "grant_scope" AS ENUM ('EPISODE', 'SERIES');

-- CreateEnum
CREATE TYPE "admin_reason_code" AS ENUM ('SUPPORT_COMPENSATION', 'BUG_REMEDIATION', 'FRAUD', 'LEGAL', 'PROMO', 'TEST', 'OTHER');

-- CreateEnum
CREATE TYPE "product_type" AS ENUM ('COIN_PACK', 'SUBSCRIPTION', 'PREMIUM_PASS');

-- CreateEnum
CREATE TYPE "billing_store" AS ENUM ('APPLE', 'GOOGLE', 'STRIPE', 'GATEWAY');

-- CreateEnum
CREATE TYPE "integration_status" AS ENUM ('AWAITING_CONFIGURATION', 'SANDBOX', 'ACTIVE', 'DISABLED', 'ERROR');

-- CreateEnum
CREATE TYPE "payment_method_kind" AS ENUM ('VISA', 'MASTERCARD', 'ELCARD', 'UNIONPAY', 'BANK_QR', 'E_WALLET', 'STORE_ACCOUNT', 'OTHER');

-- CreateEnum
CREATE TYPE "three_ds_status" AS ENUM ('NOT_OFFERED', 'PASSED', 'ATTEMPTED', 'FAILED');

-- CreateEnum
CREATE TYPE "checkout_status" AS ENUM ('CREATED', 'REDIRECTED', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "payment_event_type" AS ENUM ('CREATED', 'REDIRECTED', 'AUTHENTICATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'FEE_CONFIRMED', 'SETTLED', 'REFUND_REQUESTED', 'REFUNDED', 'REFUND_FAILED', 'CHARGEBACK_OPENED', 'CHARGEBACK_WON', 'CHARGEBACK_LOST');

-- CreateEnum
CREATE TYPE "settlement_status" AS ENUM ('NOT_EXPECTED', 'PENDING', 'HELD', 'SETTLED');

-- CreateEnum
CREATE TYPE "plan_tier" AS ENUM ('FREE', 'BASIC', 'STANDARD', 'PREMIUM', 'CUSTOM');

-- CreateEnum
CREATE TYPE "plan_content_access" AS ENUM ('FREE_ONLY', 'SELECTED', 'STANDARD', 'ALL');

-- CreateEnum
CREATE TYPE "plan_ad_experience" AS ENUM ('FULL_ADS', 'REDUCED_ADS', 'AD_FREE');

-- CreateEnum
CREATE TYPE "plan_period" AS ENUM ('NONE', 'WEEKLY', 'MONTHLY', 'ANNUAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "payment_kind" AS ENUM ('COIN_PACK', 'SUBSCRIPTION_INITIAL', 'SUBSCRIPTION_RENEWAL', 'PREMIUM_PASS');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('PENDING', 'AUTHORIZED', 'COMPLETED', 'FAILED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'CHARGEBACK_OPEN', 'CHARGEBACK_LOST');

-- CreateEnum
CREATE TYPE "store_environment" AS ENUM ('PRODUCTION', 'SANDBOX');

-- CreateEnum
CREATE TYPE "refund_kind" AS ENUM ('REFUND', 'CHARGEBACK', 'VOIDED_PURCHASE', 'REFUND_REVERSAL', 'DISPUTE_WON');

-- CreateEnum
CREATE TYPE "refund_status" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REVERSED');

-- CreateEnum
CREATE TYPE "refund_initiator" AS ENUM ('STORE', 'PSP', 'USER_REQUEST', 'FINANCE');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('PENDING', 'ACTIVE', 'IN_GRACE', 'ON_HOLD', 'PAUSED', 'EXPIRED', 'REVOKED', 'REFUNDED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "entitlement_source" AS ENUM ('SUBSCRIPTION', 'PREMIUM_PASS', 'PROMO', 'ADMIN_COMP');

-- CreateEnum
CREATE TYPE "entitlement_state" AS ENUM ('PENDING', 'ACTIVE', 'GRACE', 'ON_HOLD', 'PAUSED', 'EXPIRED', 'REVOKED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "billing_event_type" AS ENUM ('PURCHASED', 'PURCHASE_PENDING', 'PENDING_CANCELLED', 'RENEWED', 'RECOVERED', 'AUTO_RENEW_OFF', 'AUTO_RENEW_ON', 'RENEWAL_FAILED_GRACE', 'RENEWAL_FAILED_NO_GRACE', 'GRACE_EXPIRED', 'PAUSE_STARTED', 'RESUMED', 'EXPIRED', 'REVOKED', 'REFUNDED', 'REFUND_REVERSED', 'PERIOD_EXTENDED', 'PLAN_CHANGED', 'ADMIN_GRANTED', 'ADMIN_REVOKED');

-- CreateEnum
CREATE TYPE "webhook_source" AS ENUM ('STRIPE', 'GOOGLE_PLAY_RTDN', 'APPLE_ASSN_V2', 'ADMOB_SSV', 'GAM_WEB_SSV', 'PAYMENT_GATEWAY', 'CLOUDFLARE_STREAM', 'AI_PROVIDER', 'EMAIL_PROVIDER');

-- CreateEnum
CREATE TYPE "webhook_processing_status" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD');

-- CreateEnum
CREATE TYPE "promotion_type" AS ENUM ('FREE_WINDOW', 'CODE_COINS', 'CODE_UNLOCK', 'CODE_PREMIUM');

-- CreateEnum
CREATE TYPE "promotion_status" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED', 'EXHAUSTED');

-- CreateEnum
CREATE TYPE "referral_status" AS ENUM ('PENDING', 'QUALIFIED', 'CREDITED', 'HELD', 'REJECTED', 'VOID');

-- CreateEnum
CREATE TYPE "task_recurrence" AS ENUM ('ONCE', 'DAILY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "task_condition_type" AS ENUM ('PLAYBACK_COMPLETE_COUNT', 'WATCH_SECONDS', 'DISTINCT_SERIES_STARTED', 'FOLLOW_SERIES', 'DAILY_CHECKIN_STREAK', 'PROFILE_COMPLETED', 'EMAIL_VERIFIED');

-- CreateEnum
CREATE TYPE "task_completion_status" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CLAIMED', 'LAPSED');

-- CreateEnum
CREATE TYPE "reward_source" AS ENUM ('DAILY', 'TASK', 'AD_REWARD', 'REFERRAL', 'PROMO', 'ADMIN_GRANT', 'COMPENSATION', 'PLAN_BONUS');

-- CreateEnum
CREATE TYPE "reward_status" AS ENUM ('CREDITED', 'HELD', 'REJECTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ad_format" AS ENUM ('REWARDED', 'REWARDED_INTERSTITIAL', 'INTERSTITIAL', 'NATIVE', 'BANNER');

-- CreateEnum
CREATE TYPE "ad_network" AS ENUM ('ADMOB', 'GAM_APP', 'GAM_WEB', 'YANDEX_WEB', 'APPLIXIR_WEB');

-- CreateEnum
CREATE TYPE "ad_purpose" AS ENUM ('COINS', 'CONTENT_UNLOCK');

-- CreateEnum
CREATE TYPE "ad_verification_method" AS ENUM ('SIGNED_CALLBACK', 'PROVIDER_API', 'NONE');

-- CreateEnum
CREATE TYPE "ad_session_status" AS ENUM ('OPEN', 'CREDITED', 'HELD', 'EXPIRED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ad_event_type" AS ENUM ('AD_REQUESTED', 'AD_LOADED', 'AD_FAILED', 'AD_IMPRESSION', 'AD_START', 'AD_COMPLETE', 'AD_CLICK', 'AD_DISMISSED', 'REWARD_CLIENT_REPORTED', 'REWARD_VERIFIED', 'REWARD_CREDITED', 'REWARD_REJECTED');

-- CreateEnum
CREATE TYPE "ad_event_source" AS ENUM ('CLIENT', 'SERVER', 'SSV');

-- CreateEnum
CREATE TYPE "ad_rule_type" AS ENUM ('REGION_ENABLED', 'REWARD_AMOUNT', 'USER_HOURLY', 'USER_DAILY', 'COOLDOWN_SECONDS', 'DEVICE_DAILY', 'NEW_ACCOUNT_TOTAL', 'SESSION_TTL_MINUTES', 'WEB_HOURLY', 'WEB_DAILY', 'INTERSTITIAL_EVERY_N_BOUNDARIES', 'INTERSTITIAL_MIN_GAP_MIN', 'INTERSTITIAL_MINOR_MIN_GAP_MIN', 'INTERSTITIAL_FIRST_N_EPISODES', 'INTERSTITIAL_INSTALL_GRACE_MIN');

-- CreateEnum
CREATE TYPE "notification_category" AS ENUM ('SECURITY', 'TRANSACTIONAL', 'NEW_EPISODES', 'REWARDS', 'PROMOTIONS');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('PUSH', 'EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('QUEUED', 'DEFERRED', 'SENT', 'FAILED', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "push_provider" AS ENUM ('FCM', 'APNS', 'WEB_PUSH');

-- CreateEnum
CREATE TYPE "campaign_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "report_target_type" AS ENUM ('SERIES', 'EPISODE', 'COMMENT', 'USER');

-- CreateEnum
CREATE TYPE "report_category" AS ENUM ('CSAM', 'IMMINENT_HARM', 'TERRORISM', 'COPYRIGHT', 'LIKENESS_PRIVACY', 'NON_CONSENSUAL_INTIMATE', 'ILLEGAL_OTHER', 'VIOLENCE', 'HATE', 'HARASSMENT', 'SEXUAL_BEYOND_RATING', 'MISLEADING_DEEPFAKE', 'SPAM', 'QUALITY', 'OTHER');

-- CreateEnum
CREATE TYPE "moderation_priority" AS ENUM ('P0', 'P1', 'P2', 'P3');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('RECEIVED', 'LINKED', 'ACTIONED', 'REJECTED', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "moderation_case_status" AS ENUM ('OPEN', 'IN_REVIEW', 'DECIDED', 'APPEALED', 'CLOSED');

-- CreateEnum
CREATE TYPE "moderation_action_type" AS ENUM ('NONE', 'AGE_RESTRICT', 'GEO_RESTRICT', 'UNPUBLISH', 'REMOVE', 'WARN', 'SUSPEND_7D', 'SUSPEND_30D', 'TERMINATE', 'RESTORE');

-- CreateEnum
CREATE TYPE "appeal_status" AS ENUM ('PENDING', 'UPHELD', 'OVERTURNED');

-- CreateEnum
CREATE TYPE "copyright_subject_type" AS ENUM ('MEDIA_ASSET', 'EPISODE', 'SERIES', 'MUSIC', 'VOICE', 'LIKENESS', 'MODEL_OUTPUT');

-- CreateEnum
CREATE TYPE "copyright_notice_kind" AS ENUM ('NOTICE', 'COUNTER_NOTICE');

-- CreateEnum
CREATE TYPE "copyright_notice_status" AS ENUM ('RECEIVED', 'INCOMPLETE', 'VALID', 'ACTIONED', 'FORWARDED', 'RESTORED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "rights_consent_status" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "support_ticket_category" AS ENUM ('PAYMENT', 'ACCOUNT', 'CONTENT', 'TECHNICAL', 'PRIVACY', 'FINANCE_REVIEW', 'FRAUD_REVIEW', 'OTHER');

-- CreateEnum
CREATE TYPE "support_ticket_status" AS ENUM ('OPEN', 'PENDING_USER', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ticket_author" AS ENUM ('USER', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "risk_flag_kind" AS ENUM ('REFUND_ABUSE', 'AD_FRAUD', 'REFERRAL_FRAUD', 'MULTI_ACCOUNT', 'CHARGEBACK', 'WEB_PURCHASE_BLOCK', 'WALLET_MISMATCH', 'MINOR_REVIEW', 'ACCOUNT_TAKEOVER', 'BOT_ACTIVITY', 'CREDENTIAL_STUFFING', 'PAYMENT_FRAUD', 'CONTENT_SCRAPING');

-- CreateEnum
CREATE TYPE "risk_flag_status" AS ENUM ('OPEN', 'CONFIRMED', 'CLEARED');

-- CreateEnum
CREATE TYPE "audit_result" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');

-- CreateEnum
CREATE TYPE "approval_action" AS ENUM ('COIN_GRANT', 'BULK_COIN_ACTION', 'LEDGER_REVERSAL', 'UNLOCK_REVOKE', 'COMP_PREMIUM', 'WEB_REFUND', 'ROLE_GRANT_OWNER', 'DISABLE_PROTECTION', 'LOC_AUTO_PUBLISH', 'NOTIFICATION_CAMPAIGN', 'SUBSCRIPTION_TRANSFER', 'FINANCE_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "approval_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "reconciliation_kind" AS ENUM ('WALLET_HOURLY', 'WALLET_NIGHTLY', 'AUDIT_CHAIN', 'GOOGLE_VOIDED_PURCHASES', 'APPLE_NOTIFICATION_HISTORY', 'STRIPE_EVENTS', 'GATEWAY_PAYMENTS', 'PROVIDER_SETTLEMENTS', 'BANK_STATEMENTS', 'AD_REVENUE', 'REWARD_COUNTERS', 'AI_COSTS', 'AI_BUDGETS');

-- CreateEnum
CREATE TYPE "run_status" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "expense_category" AS ENUM ('AI_GENERATION', 'STORAGE', 'CDN_DELIVERY', 'VIDEO_STREAMING', 'COMPUTE', 'DATABASE', 'EMAIL', 'PUSH', 'PAYMENT_FEES', 'STORE_FEES', 'MONITORING', 'SOFTWARE', 'OTHER_INFRA', 'MARKETING_ADS', 'MARKETING_OTHER', 'SALARIES', 'CONTRACTORS', 'CONTENT_LICENSES', 'LEGAL_AND_ACCOUNTING', 'OFFICE', 'BANK_FEES', 'TAXES', 'OTHER_OPERATING');

-- CreateEnum
CREATE TYPE "expense_source" AS ENUM ('AI_COST_ROLLUP', 'INVOICE_IMPORT', 'PROVIDER_API', 'MANUAL');

-- CreateEnum
CREATE TYPE "finance_source_type" AS ENUM ('PAYMENT_PROVIDER', 'APP_STORE', 'AD_NETWORK');

-- CreateEnum
CREATE TYPE "provider_settlement_status" AS ENUM ('EXPECTED', 'PAID', 'MATCHED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "settlement_line_type" AS ENUM ('CHARGE', 'REFUND', 'CHARGEBACK', 'CHARGEBACK_REVERSAL', 'FEE', 'TAX', 'RESERVE', 'RESERVE_RELEASE', 'AD_EARNINGS', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('UNMATCHED', 'MATCHED', 'MISMATCH', 'IGNORED');

-- CreateEnum
CREATE TYPE "finance_import_kind" AS ENUM ('PROVIDER_SETTLEMENT', 'BANK_STATEMENT', 'AD_REPORT');

-- CreateEnum
CREATE TYPE "finance_import_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "cash_flow_category" AS ENUM ('CUSTOMER_PAYMENTS', 'AD_INCOME', 'OTHER_INCOME', 'SUPPLIERS', 'PAYROLL', 'MARKETING', 'TAXES', 'BANK_FEES', 'REFUNDS', 'OWNER_FUNDING', 'INTERNAL_TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "tax_kind" AS ENUM ('VAT', 'SALES_TAX', 'TURNOVER_TAX', 'INCOME_TAX', 'WITHHOLDING_TAX', 'OTHER');

-- CreateEnum
CREATE TYPE "export_format" AS ENUM ('CSV', 'XLSX', 'PDF');

-- CreateEnum
CREATE TYPE "export_status" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "report_frequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "safety_term_list" AS ENUM ('PROTECTED_WORK', 'REAL_PERSON');

-- CreateEnum
CREATE TYPE "ai_provider_status" AS ENUM ('AWAITING_CONFIGURATION', 'ACTIVE', 'DISABLED', 'ERROR');

-- CreateEnum
CREATE TYPE "ai_auth_scheme" AS ENUM ('BEARER_API_KEY', 'HEADER_API_KEY', 'GCP_SERVICE_ACCOUNT', 'JWT_AK_SK', 'NONE');

-- CreateEnum
CREATE TYPE "ai_modality" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'TTS', 'STT', 'VOICE_CLONE', 'VOICE_DESIGN', 'TRANSLATION', 'DUBBING', 'LIPSYNC', 'UPSCALE', 'AUDIO_ENHANCE', 'SFX', 'MUSIC', 'WORKFLOW', 'MODERATION', 'EMBEDDING');

-- CreateEnum
CREATE TYPE "ai_model_lifecycle" AS ENUM ('ANNOUNCED', 'PREVIEW', 'BETA', 'GA', 'DEPRECATED', 'RETIRED');

-- CreateEnum
CREATE TYPE "ai_cost_class" AS ENUM ('CHEAP', 'EXPENSIVE');

-- CreateEnum
CREATE TYPE "ai_task_type" AS ENUM ('SCRIPT_CONCEPT', 'SCRIPT_OUTLINE', 'SCRIPT_SCREENPLAY', 'SCRIPT_REVISION', 'SCENE_BREAKDOWN', 'SHOT_PROMPTS', 'STORY_BIBLE_UPDATE', 'EPISODE_SUMMARY', 'CONTINUITY_CHECK', 'IMAGE_GENERATION', 'CHARACTER_SHEET', 'VIDEO_GENERATION', 'TTS', 'VOICE_DESIGN', 'VOICE_CLONE', 'STT', 'TRANSLATION', 'DUBBING', 'LIP_SYNC', 'UPSCALE', 'AUDIO_ENHANCE', 'SFX', 'MUSIC', 'SAFETY_CLASSIFICATION', 'IDENTITY_CHECK', 'QUALITY_REVIEW', 'LOGO_DESIGN', 'TRAILER_EDIT', 'MARKETING_COPY', 'CAMPAIGN_STRATEGY', 'SEO_METADATA', 'GROWTH_ANALYSIS');

-- CreateEnum
CREATE TYPE "routing_mode" AS ENUM ('QUALITY', 'ECONOMY', 'SPEED', 'PINNED');

-- CreateEnum
CREATE TYPE "config_scope" AS ENUM ('PLATFORM', 'PROJECT');

-- CreateEnum
CREATE TYPE "price_unit" AS ENUM ('PER_OUTPUT_SECOND', 'PER_VIDEO', 'PER_IMAGE', 'PER_1M_INPUT_TOKENS', 'PER_1M_OUTPUT_TOKENS', 'PER_1M_CACHED_INPUT_TOKENS', 'PER_1K_CHARACTERS', 'PER_AUDIO_MINUTE', 'PER_AUDIO_HOUR', 'PER_CREDIT', 'PER_GPU_SECOND', 'PER_REQUEST');

-- CreateEnum
CREATE TYPE "credential_status" AS ENUM ('ACTIVE', 'ROTATED', 'REVOKED');

-- CreateEnum
CREATE TYPE "circuit_state" AS ENUM ('CLOSED', 'OPEN', 'HALF_OPEN');

-- CreateEnum
CREATE TYPE "budget_scope" AS ENUM ('PLATFORM_MONTHLY', 'NONPROD_MONTHLY', 'PROVIDER_MONTHLY', 'PROJECT', 'EPISODE', 'PLATFORM_DAILY', 'USER_DAILY', 'USER_MONTHLY');

-- CreateEnum
CREATE TYPE "reservation_status" AS ENUM ('RESERVED', 'SETTLED', 'RELEASED');

-- CreateEnum
CREATE TYPE "generation_job_status" AS ENUM ('PENDING_APPROVAL', 'BLOCKED_BUDGET', 'QUEUED', 'SUBMITTING', 'RUNNING', 'SUCCEEDED', 'FAILED_NEEDS_REVIEW', 'UNKNOWN_NEEDS_RECONCILE', 'CANCELLED', 'REJECTED_SAFETY');

-- CreateEnum
CREATE TYPE "generation_attempt_status" AS ENUM ('SUBMITTING', 'SUBMITTED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'UNKNOWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ai_error_class" AS ENUM ('TRANSIENT', 'PROVIDER_CAPACITY', 'CONTENT_REJECTED', 'INVALID_INPUT', 'AUTH_OR_QUOTA', 'UNKNOWN_STATE', 'BUDGET', 'CANCELLED');

-- CreateEnum
CREATE TYPE "generation_result_kind" AS ENUM ('TEXT', 'JSON', 'IMAGE', 'VIDEO', 'AUDIO', 'SUBTITLE', 'ALIGNMENT');

-- CreateEnum
CREATE TYPE "safety_status" AS ENUM ('PENDING', 'PASSED', 'FLAGGED', 'BLOCKED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "cost_line_source" AS ENUM ('PROVIDER_REPORTED', 'METERED', 'ESTIMATE_FALLBACK', 'MANUAL_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "prompt_template_status" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "project_status" AS ENUM ('ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "project_member_role" AS ENUM ('PRODUCER', 'WRITER', 'EDITOR', 'LOCALIZATION_REVIEWER', 'VIEWER');

-- CreateEnum
CREATE TYPE "artifact_status" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'STALE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "character_role" AS ENUM ('LEAD', 'SUPPORTING', 'MINOR', 'EXTRA');

-- CreateEnum
CREATE TYPE "reference_kind" AS ENUM ('FACE_FRONT', 'FACE_THREE_QUARTER', 'FACE_PROFILE', 'FULL_BODY', 'TURNAROUND', 'EXPRESSION', 'NEUTRAL_LIGHT', 'OUTFIT', 'STYLE', 'SCENE', 'LOCATION', 'PROP', 'FIRST_FRAME', 'LAST_FRAME', 'VOICE_SAMPLE');

-- CreateEnum
CREATE TYPE "provider_asset_type" AS ENUM ('ELEMENT_ID', 'ASSET_LIBRARY_ID', 'TRUSTED_OUTPUT', 'VOICE_ID');

-- CreateEnum
CREATE TYPE "voice_origin" AS ENUM ('DESIGNED', 'LIBRARY_LICENSED', 'INSTANT_CLONE', 'PROFESSIONAL_CLONE', 'RECORDED_ACTOR');

-- CreateEnum
CREATE TYPE "voice_profile_status" AS ENUM ('ACTIVE', 'REVOKED', 'REMOVED_BY_PROVIDER', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "scene_status" AS ENUM ('DRAFT', 'READY', 'GENERATING', 'GENERATED', 'APPROVED', 'STALE', 'FAILED');

-- CreateEnum
CREATE TYPE "shot_status" AS ENUM ('DRAFT', 'READY', 'GENERATING', 'GENERATED', 'SELECTED', 'STALE', 'FAILED');

-- CreateEnum
CREATE TYPE "production_stage" AS ENUM ('SERIES_IDEA', 'STORY_DEVELOPMENT', 'STORY_BIBLE', 'SCREENPLAY', 'SCRIPT_APPROVAL', 'CHARACTER_DESIGN', 'CHARACTER_APPROVAL', 'SCENE_BREAKDOWN', 'STORYBOARD', 'SHOT_PROMPTS', 'VIDEO_GENERATION', 'VOICE_GENERATION', 'AUDIO_MIXING', 'LOCALIZATION', 'LIP_SYNC', 'VIDEO_ASSEMBLY', 'QUALITY_CONTROL', 'FILM_BRANDING', 'MARKETING_CAMPAIGN', 'ADMIN_APPROVAL', 'PUBLICATION');

-- CreateEnum
CREATE TYPE "stage_run_state" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'STALE', 'SKIPPED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "production_gate" AS ENUM ('G1_SCRIPT', 'G2_CHARACTER', 'G3_STORYBOARD', 'G4_SCENE_OUTPUT', 'G5_AUTOMATED_QC', 'G6_RIGHTS', 'G7_LANGUAGE_VERSION', 'G8_PUBLICATION', 'M1_BRAND_KIT', 'M2_BRAND_ASSET', 'M3_CAMPAIGN', 'M4_POST');

-- CreateEnum
CREATE TYPE "gate_artifact_type" AS ENUM ('SCRIPT_VERSION', 'CHARACTER', 'CHARACTER_VOICE', 'STORYBOARD', 'SCENE', 'QC_REPORT', 'RIGHTS_CHECKLIST', 'AUDIO_TRACK', 'SUBTITLE_TRACK', 'VIDEO_ASSET', 'CHARACTER_IDENTITY', 'BRAND_KIT_VERSION', 'BRAND_ASSET', 'MARKETING_CAMPAIGN', 'MARKETING_POST');

-- CreateEnum
CREATE TYPE "gate_decision" AS ENUM ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "rights_checklist_status" AS ENUM ('DRAFT', 'SUBMITTED', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "localization_mode" AS ENUM ('RESYNTHESIS_TTS', 'DUBBING_SERVICE', 'SUBTITLES_ONLY');

-- CreateEnum
CREATE TYPE "localization_job_status" AS ENUM ('PENDING', 'TRANSCRIBING', 'TRANSLATING', 'VOICING', 'MIXING', 'LIP_SYNCING', 'PACKAGING', 'QC', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "track_type" AS ENUM ('AUDIO', 'SUBTITLE');

-- CreateEnum
CREATE TYPE "line_translation_status" AS ENUM ('MACHINE', 'EDITED', 'APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "glossary_term_kind" AS ENUM ('CHARACTER_NAME', 'PLACE', 'TERM', 'DO_NOT_TRANSLATE');

-- CreateEnum
CREATE TYPE "security_event_type" AS ENUM ('LOGIN_SUCCEEDED', 'LOGIN_FAILED', 'LOGIN_THROTTLED', 'ACCOUNT_LOCKED', 'NEW_DEVICE_LOGIN', 'MFA_ENROLLED', 'MFA_DISABLED', 'MFA_FAILED', 'RECOVERY_CODE_USED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_CHANGED', 'REFRESH_TOKEN_REUSED', 'SESSION_REVOKED', 'CSRF_REJECTED', 'PERMISSION_DENIED', 'RATE_LIMITED', 'BOT_SUSPECTED', 'ENUMERATION_SUSPECTED', 'SSRF_BLOCKED', 'UPLOAD_REJECTED', 'WEBHOOK_REJECTED', 'PROMPT_INJECTION_SUSPECTED');

-- CreateEnum
CREATE TYPE "security_severity" AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "reconciliation_issue" AS ENUM ('MISSING_LOCALLY', 'MISSING_AT_PROVIDER', 'AMOUNT_MISMATCH', 'CURRENCY_MISMATCH', 'STATUS_MISMATCH', 'REFUND_MISMATCH', 'ENTITLEMENT_MISMATCH', 'BALANCE_MISMATCH', 'FEE_MISMATCH', 'DUPLICATE_ENTRY', 'SETTLEMENT_OVERDUE', 'UNMATCHED_BANK_ENTRY');

-- CreateEnum
CREATE TYPE "reconciliation_item_status" AS ENUM ('OPEN', 'RESOLVED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "dead_letter_status" AS ENUM ('OPEN', 'REPLAYED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "metric_basis" AS ENUM ('MEASURED', 'ESTIMATED', 'PROJECTED');

-- CreateEnum
CREATE TYPE "seo_entity_type" AS ENUM ('SERIES', 'EPISODE', 'GENRE', 'COLLECTION', 'LANGUAGE', 'EDITORIAL_PAGE', 'STATIC_PAGE');

-- CreateEnum
CREATE TYPE "editorial_page_kind" AS ENUM ('LANDING', 'ARTICLE', 'PRESS');

-- CreateEnum
CREATE TYPE "editorial_page_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "search_engine" AS ENUM ('GOOGLE', 'BING');

-- CreateEnum
CREATE TYPE "social_platform" AS ENUM ('INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'FACEBOOK', 'X', 'TELEGRAM', 'OTHER');

-- CreateEnum
CREATE TYPE "social_account_status" AS ENUM ('AWAITING_CONNECTION', 'CONNECTED', 'EXPIRED', 'REVOKED', 'DISABLED');

-- CreateEnum
CREATE TYPE "marketing_campaign_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "marketing_post_format" AS ENUM ('SHORT_VIDEO', 'LONG_VIDEO', 'IMAGE', 'CAROUSEL', 'STORY', 'TEXT', 'AD');

-- CreateEnum
CREATE TYPE "marketing_post_status" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'CANCELLED', 'REMOVED');

-- CreateEnum
CREATE TYPE "attribution_channel" AS ENUM ('DIRECT', 'ORGANIC_SEARCH', 'ORGANIC_SOCIAL', 'PAID_SOCIAL', 'PAID_SEARCH', 'EMAIL', 'PUSH', 'REFERRAL', 'INFLUENCER', 'OTHER');

-- CreateEnum
CREATE TYPE "attribution_model" AS ENUM ('FIRST_TOUCH', 'LAST_TOUCH');

-- CreateEnum
CREATE TYPE "conversion_type" AS ENUM ('REGISTRATION', 'FIRST_EPISODE_VIEW', 'PURCHASE', 'SUBSCRIPTION_START');

-- CreateEnum
CREATE TYPE "experiment_factor" AS ENUM ('THUMBNAIL', 'POSTER', 'TRAILER_OPENING', 'CAPTION', 'PUBLISH_TIME', 'OTHER');

-- CreateEnum
CREATE TYPE "experiment_status" AS ENUM ('DRAFT', 'RUNNING', 'COMPLETED', 'STOPPED');

-- CreateEnum
CREATE TYPE "identity_state" AS ENUM ('DRAFT', 'CANDIDATE', 'APPROVED', 'LOCKED', 'SUPERSEDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "identity_check_method" AS ENUM ('FACE_EMBEDDING', 'IMAGE_EMBEDDING', 'VOICE_EMBEDDING', 'VISION_MODEL', 'HUMAN');

-- CreateEnum
CREATE TYPE "quality_stage" AS ENUM ('DRAFT', 'DIRECTOR_REVIEW', 'PREMIUM', 'TECHNICAL_QA', 'MASTERING');

-- CreateEnum
CREATE TYPE "quality_subject" AS ENUM ('SHOT', 'SCENE', 'EPISODE', 'BENCHMARK_RESULT');

-- CreateEnum
CREATE TYPE "reviewer_kind" AS ENUM ('MODEL', 'HUMAN');

-- CreateEnum
CREATE TYPE "quality_verdict" AS ENUM ('APPROVED', 'REGENERATE', 'FIX_IN_POST', 'NEEDS_HUMAN');

-- CreateEnum
CREATE TYPE "trademark_check_status" AS ENUM ('NOT_CHECKED', 'NO_CONFLICT_FOUND', 'POSSIBLE_CONFLICT', 'CLEARED_BY_COUNSEL');

-- CreateEnum
CREATE TYPE "brand_asset_kind" AS ENUM ('LOGO_PRIMARY', 'LOGO_SECONDARY', 'LOGO_SYMBOL', 'LOGO_WORDMARK', 'LOGO_MONOGRAM', 'LOGO_ANIMATED', 'APP_ICON', 'FAVICON', 'INTRO_ANIMATION', 'OUTRO_ANIMATION', 'TITLE_CARD', 'OPENING_TITLE', 'CLOSING_CREDITS', 'MAIN_POSTER', 'ALTERNATIVE_POSTER', 'CHARACTER_POSTER', 'SEASON_ARTWORK', 'BACKGROUND_ARTWORK', 'EPISODE_THUMBNAIL', 'STREAMING_THUMBNAIL', 'PROMO_GRAPHIC', 'SOCIAL_COVER', 'AD_CREATIVE', 'PRESS_KIT', 'TRAILER', 'TEASER', 'SHORT_CLIP', 'CHARACTER_INTRO', 'BEHIND_THE_SCENES');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" CITEXT,
    "email_verified_at" TIMESTAMPTZ(3),
    "password_hash" TEXT,
    "password_changed_at" TIMESTAMPTZ(3),
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "suspended_until" TIMESTAMPTZ(3),
    "suspension_reason" VARCHAR(500),
    "birth_date" DATE,
    "age_band" "age_band" NOT NULL DEFAULT 'UNKNOWN',
    "age_signal_source" "age_signal_source",
    "age_verified_at" TIMESTAMPTZ(3),
    "country_code" CHAR(2),
    "ui_locale" VARCHAR(16) NOT NULL DEFAULT 'en-US',
    "reward_timezone" VARCHAR(64),
    "reward_timezone_changed_at" TIMESTAMPTZ(3),
    "is_test_account" BOOLEAN NOT NULL DEFAULT false,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret_ciphertext" BYTEA,
    "mfa_enrolled_at" TIMESTAMPTZ(3),
    "mfa_key_version" INTEGER NOT NULL DEFAULT 1,
    "mfa_last_used_step" BIGINT,
    "billing_uuid" UUID NOT NULL,
    "play_obfuscated_account_id" CHAR(64),
    "stripe_customer_id" VARCHAR(64),
    "referral_code" VARCHAR(16),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "last_failed_login_at" TIMESTAMPTZ(3),
    "login_locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "deletion_requested_at" TIMESTAMPTZ(3),
    "deletion_scheduled_for" TIMESTAMPTZ(3),
    "pii_scrubbed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "user_id" UUID NOT NULL,
    "display_name" VARCHAR(50) NOT NULL,
    "avatar_preset_key" VARCHAR(64),
    "content_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subtitles_enabled" BOOLEAN NOT NULL DEFAULT true,
    "subtitle_language_code" VARCHAR(16),
    "autoplay_enabled" BOOLEAN NOT NULL DEFAULT true,
    "data_saver_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_unlock_enabled" BOOLEAN NOT NULL DEFAULT false,
    "non_personalized_feed" BOOLEAN NOT NULL DEFAULT false,
    "reduce_motion" BOOLEAN NOT NULL DEFAULT false,
    "preferences_explicitly_set" BOOLEAN NOT NULL DEFAULT false,
    "timezone" VARCHAR(64),
    "quiet_hours_start" VARCHAR(5) NOT NULL DEFAULT '22:00',
    "quiet_hours_end" VARCHAR(5) NOT NULL DEFAULT '08:00',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "oauth_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "oauth_provider" NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "email" CITEXT,
    "is_private_relay_email" BOOLEAN NOT NULL DEFAULT false,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oauth_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_staff" BOOLEAN NOT NULL DEFAULT true,
    "requires_mfa" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "key" VARCHAR(96) NOT NULL,
    "domain" VARCHAR(32) NOT NULL,
    "description" VARCHAR(500),
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_role_assignments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "granted_by_id" UUID,
    "reason" VARCHAR(500),
    "approval_id" UUID,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "install_id_hash" CHAR(64) NOT NULL,
    "platform" "client_platform" NOT NULL,
    "model" VARCHAR(100),
    "os_version" VARCHAR(32),
    "app_version" VARCHAR(32),
    "attestation_verdict" "attestation_verdict" NOT NULL DEFAULT 'UNKNOWN',
    "attestation_checked_at" TIMESTAMPTZ(3),
    "risk_score" INTEGER NOT NULL DEFAULT 0,
    "rewards_blocked_until" TIMESTAMPTZ(3),
    "age_gate_blocked_until" TIMESTAMPTZ(3),
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_account_links" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "first_linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_account_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "client_type" "client_platform" NOT NULL,
    "device_name" VARCHAR(120),
    "user_agent" VARCHAR(512),
    "ip_hash" CHAR(64),
    "country_code" CHAR(2),
    "is_staff_session" BOOLEAN NOT NULL DEFAULT false,
    "mfa_verified_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "absolute_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "idle_expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" "session_revoke_reason",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "rotated_at" TIMESTAMPTZ(3),
    "replaced_by_token_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_sessions" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "device_id" UUID,
    "platform" "client_platform" NOT NULL,
    "status" "guest_session_status" NOT NULL DEFAULT 'ACTIVE',
    "country_code" CHAR(2),
    "ui_locale" VARCHAR(16) NOT NULL DEFAULT 'en-US',
    "content_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "merged_into_user_id" UUID,
    "merged_at" TIMESTAMPTZ(3),
    "merge_declined_at" TIMESTAMPTZ(3),
    "merge_offer_count" INTEGER NOT NULL DEFAULT 0,
    "last_active_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guest_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "email_token_purpose" NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "target_email" CITEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "invalidated_at" TIMESTAMPTZ(3),
    "request_ip_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "to_email" CITEXT NOT NULL,
    "template_key" VARCHAR(64) NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "params" JSONB,
    "driver" VARCHAR(32) NOT NULL,
    "status" "email_status" NOT NULL DEFAULT 'QUEUED',
    "provider_message_id" VARCHAR(255),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(1000),
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dev_mailbox" (
    "id" UUID NOT NULL,
    "outbox_id" UUID NOT NULL,
    "to_email" CITEXT NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "body_text" TEXT NOT NULL,
    "body_html" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dev_mailbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mfa_recovery_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "purpose" "consent_purpose" NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" "consent_source" NOT NULL,
    "policy_version" VARCHAR(32),
    "tc_string" TEXT,
    "country_code" CHAR(2),
    "platform" "client_platform",
    "ip_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_documents" (
    "id" UUID NOT NULL,
    "doc_type" "legal_doc_type" NOT NULL,
    "version" VARCHAR(16) NOT NULL,
    "version_major" INTEGER NOT NULL,
    "version_minor" INTEGER NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body_markdown" TEXT NOT NULL,
    "effective_at" TIMESTAMPTZ(3) NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "legal_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_acceptances" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "legal_document_id" UUID NOT NULL,
    "doc_type" "legal_doc_type" NOT NULL,
    "version" VARCHAR(16) NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "platform" "client_platform",
    "ip_hash" CHAR(64),
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "data_request_type" NOT NULL,
    "status" "data_request_status" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "export_asset_id" UUID,
    "download_expires_at" TIMESTAMPTZ(3),
    "handled_by_id" UUID,
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tester_allowlist" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "email" CITEXT,
    "store" "billing_store",
    "note" VARCHAR(500),
    "added_by_id" UUID,
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tester_allowlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "languages" (
    "code" VARCHAR(16) NOT NULL,
    "english_name" VARCHAR(64) NOT NULL,
    "native_name" VARCHAR(64) NOT NULL,
    "script" VARCHAR(8),
    "direction" "text_direction" NOT NULL DEFAULT 'LTR',
    "is_ui_locale" BOOLEAN NOT NULL DEFAULT true,
    "is_content_language" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "max_reading_cps" INTEGER NOT NULL DEFAULT 20,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "languages_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "genres" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "genres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genre_translations" (
    "genre_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "genre_translations_pkey" PRIMARY KEY ("genre_id","language_code")
);

-- CreateTable
CREATE TABLE "series_genres" (
    "series_id" UUID NOT NULL,
    "genre_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "series_genres_pkey" PRIMARY KEY ("series_id","genre_id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "kind" "collection_kind" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_translations" (
    "collection_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "subtitle" VARCHAR(240),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "collection_translations_pkey" PRIMARY KEY ("collection_id","language_code")
);

-- CreateTable
CREATE TABLE "collection_items" (
    "collection_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "collection_items_pkey" PRIMARY KEY ("collection_id","series_id")
);

-- CreateTable
CREATE TABLE "series" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "original_language_code" VARCHAR(16) NOT NULL,
    "content_type" "content_type" NOT NULL DEFAULT 'SERIES',
    "status" "series_status" NOT NULL DEFAULT 'DRAFT',
    "access_tier" "series_access_tier" NOT NULL DEFAULT 'STANDARD',
    "free_episode_count" INTEGER NOT NULL DEFAULT 10,
    "coin_price_default" INTEGER,
    "coin_unlock_enabled" BOOLEAN NOT NULL DEFAULT true,
    "ad_unlock_enabled" BOOLEAN NOT NULL DEFAULT true,
    "ad_unlock_scope" "unlock_scope" NOT NULL DEFAULT 'EPISODE',
    "premium_eligible" BOOLEAN NOT NULL DEFAULT true,
    "rating" "content_rating" NOT NULL DEFAULT 'AGE_13',
    "geo_mode" "geo_availability_mode" NOT NULL DEFAULT 'WORLDWIDE',
    "geo_country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completion" "series_completion" NOT NULL DEFAULT 'ONGOING',
    "origin" "content_origin" NOT NULL DEFAULT 'UPLOADED',
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "ai_disclosure" JSONB,
    "owner_user_id" UUID,
    "poster_asset_id" UUID,
    "cover_asset_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "first_published_at" TIMESTAMPTZ(3),
    "latest_episode_published_at" TIMESTAMPTZ(3),
    "published_episode_count" INTEGER NOT NULL DEFAULT 0,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "favorite_count" INTEGER NOT NULL DEFAULT 0,
    "follow_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_translations" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "synopsis" TEXT,
    "tagline" VARCHAR(300),
    "review_state" "translation_review_state" NOT NULL DEFAULT 'DRAFT',
    "is_machine_translated" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "series_translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_country_ratings" (
    "series_id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "rating" "content_rating" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "series_country_ratings_pkey" PRIMARY KEY ("series_id","country_code")
);

-- CreateTable
CREATE TABLE "seasons" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "season_number" INTEGER NOT NULL,
    "title" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_bundles" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "ad_unlock_enabled" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "content_bundles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_bundle_translations" (
    "bundle_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "content_bundle_translations_pkey" PRIMARY KEY ("bundle_id","language_code")
);

-- CreateTable
CREATE TABLE "content_bundle_items" (
    "bundle_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_bundle_items_pkey" PRIMARY KEY ("bundle_id","series_id")
);

-- CreateTable
CREATE TABLE "episodes" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "season_id" UUID,
    "kind" "episode_kind" NOT NULL DEFAULT 'EPISODE',
    "season_number" INTEGER NOT NULL DEFAULT 1,
    "episode_number" INTEGER NOT NULL,
    "sequence_index" INTEGER,
    "status" "episode_status" NOT NULL DEFAULT 'DRAFT',
    "access_override" "access_override" NOT NULL DEFAULT 'INHERIT',
    "coin_price" INTEGER,
    "early_access_until" TIMESTAMPTZ(3),
    "publish_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "first_published_at" TIMESTAMPTZ(3),
    "unpublished_at" TIMESTAMPTZ(3),
    "removed_at" TIMESTAMPTZ(3),
    "duration_ms" INTEGER,
    "credits_start_ms" INTEGER,
    "rating_override" "content_rating",
    "geo_mode" "geo_availability_mode",
    "geo_country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "original_language_code" VARCHAR(16) NOT NULL,
    "origin" "content_origin" NOT NULL DEFAULT 'UPLOADED',
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "current_video_asset_id" UUID,
    "poster_asset_id" UUID,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "episodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episode_translations" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "synopsis" TEXT,
    "review_state" "translation_review_state" NOT NULL DEFAULT 'DRAFT',
    "is_machine_translated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "episode_translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "kind" "media_kind" NOT NULL,
    "status" "media_status" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "storage_driver" "storage_driver" NOT NULL,
    "bucket" VARCHAR(63) NOT NULL,
    "object_key" VARCHAR(1024) NOT NULL,
    "content_sha256" CHAR(64),
    "mime_type" VARCHAR(127) NOT NULL,
    "size_bytes" BIGINT,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "original_filename" VARCHAR(255),
    "multipart_upload_id" VARCHAR(255),
    "upload_expires_at" TIMESTAMPTZ(3),
    "uploaded_by_id" UUID,
    "project_id" UUID,
    "rights_type" "rights_type" NOT NULL DEFAULT 'UNKNOWN',
    "scan_status" "malware_scan_status" NOT NULL DEFAULT 'NOT_SCANNED',
    "validation_report" JSONB,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episode_assets" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "role" "episode_asset_role" NOT NULL,
    "language_code" VARCHAR(16),
    "video_asset_id" UUID,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "episode_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_assets" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "encode_version" INTEGER NOT NULL,
    "status" "video_asset_status" NOT NULL DEFAULT 'PENDING',
    "stream_driver" "stream_driver" NOT NULL,
    "source_asset_id" UUID NOT NULL,
    "storage_prefix" VARCHAR(512),
    "provider_video_uid" VARCHAR(64),
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "fps" DECIMAL(6,3),
    "first_pts_ms" INTEGER,
    "content_hash" CHAR(64),
    "created_by_id" UUID,
    "ready_at" TIMESTAMPTZ(3),
    "failed_reason" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "video_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_renditions" (
    "id" UUID NOT NULL,
    "video_asset_id" UUID NOT NULL,
    "height" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "bitrate_kbps" INTEGER NOT NULL,
    "max_bitrate_kbps" INTEGER NOT NULL,
    "bandwidth" INTEGER NOT NULL,
    "average_bandwidth" INTEGER NOT NULL,
    "codecs" VARCHAR(64) NOT NULL,
    "frame_rate" DECIMAL(6,3) NOT NULL,
    "playlist_path" VARCHAR(512) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_renditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audio_tracks" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "video_asset_id" UUID,
    "language_code" VARCHAR(16) NOT NULL,
    "kind" "audio_track_kind" NOT NULL DEFAULT 'ORIGINAL',
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" "track_state" NOT NULL DEFAULT 'NOT_STARTED',
    "label" VARCHAR(64) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_ai_voice" BOOLEAN NOT NULL DEFAULT false,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "content_hash" CHAR(64),
    "source_asset_id" UUID,
    "playlist_path" VARCHAR(512),
    "provider_track_id" VARCHAR(64),
    "codec" VARCHAR(32),
    "bitrate_kbps" INTEGER,
    "channels" INTEGER,
    "sample_rate_hz" INTEGER,
    "loudness_lufs" DECIMAL(5,2),
    "true_peak_dbtp" DECIMAL(5,2),
    "duration_ms" INTEGER,
    "localization_job_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "unpublished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "audio_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subtitle_tracks" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "video_asset_id" UUID,
    "language_code" VARCHAR(16) NOT NULL,
    "kind" "subtitle_kind" NOT NULL DEFAULT 'SUBTITLES',
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" "track_state" NOT NULL DEFAULT 'NOT_STARTED',
    "label" VARCHAR(64) NOT NULL,
    "is_machine_translated" BOOLEAN NOT NULL DEFAULT false,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "content_hash" CHAR(64),
    "asset_id" UUID,
    "playlist_path" VARCHAR(512),
    "cue_count" INTEGER,
    "localization_job_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "unpublished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subtitle_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "render_jobs" (
    "id" UUID NOT NULL,
    "kind" "render_job_kind" NOT NULL,
    "status" "render_job_status" NOT NULL DEFAULT 'QUEUED',
    "priority" INTEGER NOT NULL DEFAULT 5,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "project_id" UUID,
    "episode_id" UUID,
    "video_asset_id" UUID,
    "localization_job_id" UUID,
    "stage_run_id" UUID,
    "params" JSONB NOT NULL,
    "input_hash" CHAR(64) NOT NULL,
    "outputs" JSONB,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 2,
    "worker_id" VARCHAR(128),
    "log_object_key" VARCHAR(1024),
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(2000),
    "compute_seconds" INTEGER,
    "requested_by_id" UUID,
    "queued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "cancel_requested_at" TIMESTAMPTZ(3),
    "cancel_requested_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "render_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_reports" (
    "id" UUID NOT NULL,
    "subject_type" "qc_subject_type" NOT NULL,
    "episode_id" UUID,
    "video_asset_id" UUID,
    "audio_track_id" UUID,
    "subtitle_track_id" UUID,
    "scene_id" UUID,
    "localization_job_id" UUID,
    "render_job_id" UUID,
    "language_code" VARCHAR(16),
    "result" "qc_result" NOT NULL,
    "blocking_failures" INTEGER NOT NULL DEFAULT 0,
    "warnings" INTEGER NOT NULL DEFAULT 0,
    "checks" JSONB NOT NULL,
    "thresholds_version" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qc_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watch_progress" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "episode_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "position_ms" INTEGER NOT NULL,
    "max_position_ms" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMPTZ(3),
    "audio_language_code" VARCHAR(16),
    "platform" "client_platform",
    "client_ts" TIMESTAMPTZ(3) NOT NULL,
    "server_ts" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "watch_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watch_history" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "episode_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "playback_session_id" UUID,
    "access_source" "access_source" NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "watched_ms" INTEGER NOT NULL DEFAULT 0,
    "start_position_ms" INTEGER NOT NULL DEFAULT 0,
    "end_position_ms" INTEGER,
    "audio_language_code" VARCHAR(16),
    "subtitle_language_code" VARCHAR(16),
    "platform" "client_platform",
    "country_code" CHAR(2),
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "valid_view_at" TIMESTAMPTZ(3),
    "suspicion_reason" VARCHAR(48),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "watch_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "playback_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "device_id" UUID,
    "episode_id" UUID NOT NULL,
    "video_asset_id" UUID NOT NULL,
    "access_source" "access_source" NOT NULL,
    "token_jti" VARCHAR(64) NOT NULL,
    "network_mode" "network_mode" NOT NULL DEFAULT 'UNKNOWN',
    "max_height" INTEGER NOT NULL,
    "audio_language_code" VARCHAR(16),
    "country_code" CHAR(2),
    "ip_hash" CHAR(64),
    "is_staff_preview" BOOLEAN NOT NULL DEFAULT false,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "token_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_heartbeat_at" TIMESTAMPTZ(3),
    "lease_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "playback_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorites" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "series_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "likes" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "episode_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "likes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follows" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "notify_new_episodes" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "parent_id" UUID,
    "body" VARCHAR(2000) NOT NULL,
    "language_code" VARCHAR(16),
    "status" "comment_status" NOT NULL DEFAULT 'VISIBLE',
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_feedback" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "series_id" UUID NOT NULL,
    "kind" "feed_feedback_kind" NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feed_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_genre_affinities" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "genre_id" UUID NOT NULL,
    "watch_seconds_30d" INTEGER NOT NULL DEFAULT 0,
    "adjustment" DECIMAL(4,3) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_genre_affinities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coin_wallets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purchased_balance" INTEGER NOT NULL DEFAULT 0,
    "bonus_balance" INTEGER NOT NULL DEFAULT 0,
    "test_balance" INTEGER NOT NULL DEFAULT 0,
    "coin_debt" INTEGER NOT NULL DEFAULT 0,
    "last_seq" BIGINT NOT NULL DEFAULT 0,
    "status" "wallet_status" NOT NULL DEFAULT 'ACTIVE',
    "frozen_reason" VARCHAR(500),
    "frozen_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coin_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coin_lots" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "bucket" "coin_bucket" NOT NULL,
    "source" "coin_source" NOT NULL,
    "original_amount" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "unit_value_micros" BIGINT NOT NULL DEFAULT 0,
    "unit_currency" CHAR(3),
    "usd_unit_value_micros" BIGINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "payment_id" UUID,
    "origin_lot_id" UUID,
    "created_by_operation_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coin_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coin_operations" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "operation_type" "coin_operation_type" NOT NULL,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "result_code" VARCHAR(48) NOT NULL,
    "response" JSONB NOT NULL,
    "net_amount" INTEGER NOT NULL,
    "actor_type" "actor_type" NOT NULL,
    "actor_id" UUID,
    "reason_code" "admin_reason_code",
    "reason_text" VARCHAR(1000),
    "approval_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coin_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coin_transactions" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "operation_id" UUID NOT NULL,
    "type" "coin_txn_type" NOT NULL,
    "bucket" "coin_bucket" NOT NULL,
    "lot_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "balance_before" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "bucket_balance_after" INTEGER NOT NULL,
    "source" "coin_source" NOT NULL,
    "source_ref" VARCHAR(200),
    "idempotency_key" VARCHAR(200) NOT NULL,
    "verification_state" "verification_state" NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "actor_type" "actor_type" NOT NULL,
    "actor_id" UUID,
    "reason_code" "admin_reason_code",
    "reversed_entry_id" UUID,
    "payment_id" UUID,
    "episode_unlock_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coin_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_debt_ledger" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "debt_entry_type" NOT NULL,
    "amount" INTEGER NOT NULL,
    "debt_before" INTEGER NOT NULL,
    "debt_after" INTEGER NOT NULL,
    "cause_ref" VARCHAR(200) NOT NULL,
    "operation_id" UUID,
    "refund_id" UUID,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_debt_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episode_unlocks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "source" "unlock_source" NOT NULL,
    "coins_spent" INTEGER NOT NULL DEFAULT 0,
    "price_snapshot" INTEGER,
    "operation_id" UUID,
    "promo_redemption_id" UUID,
    "granted_by_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "revoke_reason" "admin_reason_code",
    "revoke_case_ref" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "episode_unlocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_grants" (
    "id" UUID NOT NULL,
    "guest_session_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "source" "unlock_source" NOT NULL DEFAULT 'POLICY_GRANDFATHER',
    "transferred_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guest_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_grants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope" "grant_scope" NOT NULL,
    "series_id" UUID,
    "episode_id" UUID,
    "expires_at" TIMESTAMPTZ(3),
    "reason_code" "admin_reason_code" NOT NULL,
    "reason_text" VARCHAR(1000) NOT NULL,
    "granted_by_id" UUID NOT NULL,
    "approval_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "type" "promotion_type" NOT NULL,
    "status" "promotion_status" NOT NULL DEFAULT 'DRAFT',
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(1000),
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "new_users_only" BOOLEAN NOT NULL DEFAULT false,
    "coins_per_redemption" INTEGER,
    "bonus_expiry_days" INTEGER,
    "premium_days" INTEGER,
    "includes_early_access" BOOLEAN NOT NULL DEFAULT false,
    "max_redemptions" INTEGER,
    "redemption_count" INTEGER NOT NULL DEFAULT 0,
    "coin_budget_cap" INTEGER,
    "issued_coins" INTEGER NOT NULL DEFAULT 0,
    "plan_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_targets" (
    "id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "series_id" UUID,
    "episode_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promotion_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "code" CITEXT NOT NULL,
    "max_redemptions" INTEGER,
    "redemption_count" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" UUID NOT NULL,
    "promo_code_id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "operation_id" UUID,
    "coins_credited" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_redemption_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "success" BOOLEAN NOT NULL,
    "failure_code" VARCHAR(48),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemption_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" UUID NOT NULL,
    "referrer_user_id" UUID NOT NULL,
    "referee_user_id" UUID NOT NULL,
    "code_used" VARCHAR(16) NOT NULL,
    "status" "referral_status" NOT NULL DEFAULT 'PENDING',
    "applied_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qualified_at" TIMESTAMPTZ(3),
    "credited_at" TIMESTAMPTZ(3),
    "held_reason" VARCHAR(200),
    "risk_signals" JSONB,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "referrer_operation_id" UUID,
    "referee_operation_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_check_ins" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reward_day" DATE NOT NULL,
    "streak_day" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "device_id" UUID,
    "timezone" VARCHAR(64) NOT NULL,
    "operation_id" UUID,
    "claimed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "recurrence" "task_recurrence" NOT NULL,
    "condition_type" "task_condition_type" NOT NULL,
    "condition_params" JSONB NOT NULL,
    "target" INTEGER NOT NULL,
    "reward_coins" INTEGER NOT NULL,
    "active_from" TIMESTAMPTZ(3) NOT NULL,
    "active_to" TIMESTAMPTZ(3),
    "platforms" "client_platform"[] DEFAULT ARRAY[]::"client_platform"[],
    "country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "min_app_version" VARCHAR(32),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_translations" (
    "task_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "task_translations_pkey" PRIMARY KEY ("task_id","language_code")
);

-- CreateTable
CREATE TABLE "task_completions" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "period_key" VARCHAR(16) NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "target" INTEGER NOT NULL,
    "status" "task_completion_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "completed_at" TIMESTAMPTZ(3),
    "claim_deadline_at" TIMESTAMPTZ(3),
    "claimed_at" TIMESTAMPTZ(3),
    "operation_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "task_completions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rewards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "reward_source" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reward_day" DATE NOT NULL,
    "status" "reward_status" NOT NULL,
    "source_ref" VARCHAR(200) NOT NULL,
    "operation_id" UUID,
    "risk_score" INTEGER,
    "held_reason" VARCHAR(200),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rewards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placements" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "format" "ad_format" NOT NULL,
    "platform" "client_platform" NOT NULL,
    "network" "ad_network" NOT NULL,
    "ad_unit_id" VARCHAR(200) NOT NULL,
    "is_test_unit" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "reward_amount" INTEGER,
    "reward_item" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_policy_rules" (
    "id" UUID NOT NULL,
    "format" "ad_format" NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'ZZ',
    "rule_type" "ad_rule_type" NOT NULL,
    "value" INTEGER NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_policy_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "platform" "client_platform" NOT NULL,
    "placement_id" UUID NOT NULL,
    "network" "ad_network" NOT NULL,
    "ad_unit_id" VARCHAR(200) NOT NULL,
    "purpose" "ad_purpose" NOT NULL,
    "episode_id" UUID,
    "series_id" UUID,
    "reward_amount" INTEGER NOT NULL,
    "reward_item" VARCHAR(32),
    "status" "ad_session_status" NOT NULL DEFAULT 'OPEN',
    "reject_reason" VARCHAR(64),
    "country_code" CHAR(2),
    "risk_score" INTEGER NOT NULL DEFAULT 0,
    "verification_state" "verification_state",
    "provider_transaction_id" VARCHAR(128),
    "callback_reward_amount" INTEGER,
    "client_reported_at" TIMESTAMPTZ(3),
    "credited_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "operation_id" UUID,
    "counter_id" UUID,
    "counter_after" INTEGER,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rewarded_unlock_policies" (
    "id" UUID NOT NULL,
    "version" SERIAL NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'ZZ',
    "platform" "client_platform",
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "daily_limit" INTEGER NOT NULL DEFAULT 15,
    "weekly_limit" INTEGER,
    "title_daily_limit" INTEGER,
    "cooldown_seconds" INTEGER NOT NULL DEFAULT 0,
    "min_account_age_hours" INTEGER NOT NULL DEFAULT 0,
    "require_verified_email" BOOLEAN NOT NULL DEFAULT false,
    "max_risk_score" INTEGER NOT NULL DEFAULT 69,
    "allowed_scopes" "unlock_scope"[] DEFAULT ARRAY['EPISODE', 'FILM']::"unlock_scope"[],
    "duration_mode" "unlock_duration_mode" NOT NULL DEFAULT 'PERIOD',
    "duration_hours" INTEGER DEFAULT 48,
    "fixed_end_at" TIMESTAMPTZ(3),
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "reason_text" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rewarded_unlock_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_reward_counters" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reward_day" DATE NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "window_end" TIMESTAMPTZ(3) NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "daily_limit" INTEGER NOT NULL,
    "last_granted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_reward_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rewarded_unlocks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope" "unlock_scope" NOT NULL,
    "series_id" UUID,
    "season_id" UUID,
    "episode_id" UUID,
    "bundle_id" UUID,
    "covered_series_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "requested_episode_id" UUID,
    "status" "rewarded_unlock_status" NOT NULL DEFAULT 'PENDING',
    "failure_code" "reward_failure_code",
    "platform" "client_platform" NOT NULL,
    "network" "ad_network" NOT NULL,
    "ad_session_id" UUID,
    "provider_event_id" VARCHAR(128),
    "verification_state" "verification_state",
    "policy_id" UUID NOT NULL,
    "daily_limit" INTEGER NOT NULL,
    "duration_mode" "unlock_duration_mode" NOT NULL,
    "duration_hours" INTEGER,
    "fixed_end_at" TIMESTAMPTZ(3),
    "counter_id" UUID,
    "counter_before" INTEGER,
    "counter_after" INTEGER,
    "device_id" UUID,
    "country_code" CHAR(2),
    "risk_score" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "ad_requested_at" TIMESTAMPTZ(3),
    "ad_shown_at" TIMESTAMPTZ(3),
    "client_completed_at" TIMESTAMPTZ(3),
    "verified_at" TIMESTAMPTZ(3),
    "unlocked_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "access_expires_at" TIMESTAMPTZ(3),
    "reversed_at" TIMESTAMPTZ(3),
    "reversed_by_id" UUID,
    "reverse_reason" "admin_reason_code",
    "approval_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rewarded_unlocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_providers" (
    "id" UUID NOT NULL,
    "platform" "client_platform" NOT NULL,
    "network" "ad_network" NOT NULL,
    "status" "integration_status" NOT NULL DEFAULT 'AWAITING_CONFIGURATION',
    "verification_method" "ad_verification_method" NOT NULL DEFAULT 'NONE',
    "content_unlock_approved" BOOLEAN NOT NULL DEFAULT false,
    "policy_checked_at" TIMESTAMPTZ(3),
    "policy_source_url" VARCHAR(512),
    "policy_notes" VARCHAR(2000),
    "priority" INTEGER NOT NULL DEFAULT 100,
    "config" JSONB NOT NULL DEFAULT '{}',
    "last_checked_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(1000),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertising_events" (
    "id" UUID NOT NULL,
    "ad_session_id" UUID,
    "user_id" UUID,
    "guest_session_id" UUID,
    "device_id" UUID,
    "event_type" "ad_event_type" NOT NULL,
    "source" "ad_event_source" NOT NULL,
    "placement_key" VARCHAR(64),
    "network" "ad_network",
    "ad_unit_id" VARCHAR(200),
    "format" "ad_format",
    "platform" "client_platform",
    "country_code" CHAR(2),
    "reward_amount" INTEGER,
    "series_id" UUID,
    "episode_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advertising_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_revenue_daily" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "network" "ad_network" NOT NULL,
    "platform" "client_platform" NOT NULL,
    "ad_unit_id" VARCHAR(200) NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "format" "ad_format",
    "requests" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "estimated_earnings_micros" BIGINT NOT NULL,
    "confirmed_earnings_micros" BIGINT,
    "confirmed_at" TIMESTAMPTZ(3),
    "currency" CHAR(3) NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_revenue_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "tier" "plan_tier" NOT NULL,
    "plan_group" VARCHAR(32) NOT NULL DEFAULT 'main',
    "period" "plan_period" NOT NULL,
    "period_days" INTEGER,
    "is_auto_renewing" BOOLEAN NOT NULL DEFAULT true,
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "grace_days" INTEGER NOT NULL DEFAULT 7,
    "content_access" "plan_content_access" NOT NULL,
    "ad_experience" "plan_ad_experience" NOT NULL,
    "early_access" BOOLEAN NOT NULL DEFAULT false,
    "max_quality_height" INTEGER NOT NULL DEFAULT 720,
    "max_streams" INTEGER NOT NULL DEFAULT 1,
    "max_devices" INTEGER NOT NULL DEFAULT 5,
    "downloads_allowed" BOOLEAN NOT NULL DEFAULT false,
    "monthly_bonus_coins" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan_translations" (
    "plan_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500),
    "benefits" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_plan_translations_pkey" PRIMARY KEY ("plan_id","language_code")
);

-- CreateTable
CREATE TABLE "plan_content_items" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "series_id" UUID,
    "genre_id" UUID,
    "collection_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_content_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "type" "product_type" NOT NULL,
    "coins" INTEGER,
    "display_bonus_coins" INTEGER,
    "is_first_purchase_offer" BOOLEAN NOT NULL DEFAULT false,
    "plan_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_store_skus" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "store" "billing_store" NOT NULL,
    "store_product_id" VARCHAR(200) NOT NULL,
    "base_plan_id" VARCHAR(100) NOT NULL DEFAULT '',
    "offer_id" VARCHAR(100) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_store_skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_points" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "store" "billing_store" NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'ZZ',
    "currency" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "compare_at_minor" INTEGER,
    "tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
    "stripe_price_id" VARCHAR(100),
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "price_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "billing_store" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "method_kind" "payment_method_kind",
    "kind" "payment_kind" NOT NULL,
    "product_id" UUID,
    "store_product_id" VARCHAR(200),
    "provider_transaction_id" VARCHAR(200) NOT NULL,
    "provider_reference" VARCHAR(512),
    "subscription_id" UUID,
    "status" "payment_status" NOT NULL DEFAULT 'PENDING',
    "environment" "store_environment" NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "authorized_at" TIMESTAMPTZ(3),
    "captured_at" TIMESTAMPTZ(3),
    "settlement_status" "settlement_status" NOT NULL DEFAULT 'PENDING',
    "settled_at" TIMESTAMPTZ(3),
    "gross_minor" INTEGER NOT NULL,
    "tax_minor" INTEGER NOT NULL DEFAULT 0,
    "fee_minor" INTEGER NOT NULL DEFAULT 0,
    "fee_basis" "metric_basis" NOT NULL DEFAULT 'ESTIMATED',
    "tax_basis" "metric_basis" NOT NULL DEFAULT 'ESTIMATED',
    "net_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "fx_rate_usd" DECIMAL(20,10),
    "fx_rate_date" DATE,
    "usd_gross_micros" BIGINT,
    "usd_net_micros" BIGINT,
    "storefront_country" CHAR(2),
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "coins_credited" INTEGER NOT NULL DEFAULT 0,
    "purchased_at" TIMESTAMPTZ(3) NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),
    "consumed_at" TIMESTAMPTZ(3),
    "bound_user_mismatch" BOOLEAN NOT NULL DEFAULT false,
    "withdrawal_waiver_at" TIMESTAMPTZ(3),
    "withdrawal_waiver_version" VARCHAR(16),
    "verification_facts" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "provider" "billing_store" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "provider_refund_id" VARCHAR(200) NOT NULL,
    "kind" "refund_kind" NOT NULL,
    "status" "refund_status" NOT NULL DEFAULT 'PENDING',
    "initiator" "refund_initiator" NOT NULL,
    "initiated_by_id" UUID,
    "reason" VARCHAR(200),
    "amount_minor" INTEGER NOT NULL,
    "fee_minor" INTEGER NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "usd_micros" BIGINT,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "clawback_operation_id" UUID,
    "approval_id" UUID,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_group" VARCHAR(32) NOT NULL,
    "provider" "billing_store" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "provider_subscription_id" VARCHAR(512) NOT NULL,
    "store_product_id" VARCHAR(200) NOT NULL,
    "base_plan_id" VARCHAR(100),
    "status" "subscription_status" NOT NULL DEFAULT 'PENDING',
    "auto_renew" BOOLEAN NOT NULL DEFAULT true,
    "current_period_start" TIMESTAMPTZ(3) NOT NULL,
    "current_period_end" TIMESTAMPTZ(3) NOT NULL,
    "grace_until" TIMESTAMPTZ(3),
    "hold_until" TIMESTAMPTZ(3),
    "paused_until" TIMESTAMPTZ(3),
    "trial_ends_at" TIMESTAMPTZ(3),
    "is_trial" BOOLEAN NOT NULL DEFAULT false,
    "cancel_reason" VARCHAR(64),
    "saved_payment_method_id" UUID,
    "next_charge_at" TIMESTAMPTZ(3),
    "charge_attempts" INTEGER NOT NULL DEFAULT 0,
    "environment" "store_environment" NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "superseded_by_id" UUID,
    "last_synced_at" TIMESTAMPTZ(3),
    "last_transfer_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "entitlement_source" NOT NULL,
    "state" "entitlement_state" NOT NULL DEFAULT 'PENDING',
    "subscription_id" UUID,
    "plan_id" UUID,
    "promotion_id" UUID,
    "payment_id" UUID,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "period_end" TIMESTAMPTZ(3) NOT NULL,
    "grace_ends_at" TIMESTAMPTZ(3),
    "access_until" TIMESTAMPTZ(3),
    "plan_tier" "plan_tier" NOT NULL,
    "content_access" "plan_content_access" NOT NULL,
    "ad_experience" "plan_ad_experience" NOT NULL,
    "early_access" BOOLEAN NOT NULL DEFAULT false,
    "max_quality_height" INTEGER NOT NULL,
    "max_streams" INTEGER NOT NULL,
    "max_devices" INTEGER NOT NULL,
    "downloads_allowed" BOOLEAN NOT NULL DEFAULT false,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "granted_by_id" UUID,
    "reason_code" "admin_reason_code",
    "reason_text" VARCHAR(1000),
    "approval_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlement_events" (
    "id" UUID NOT NULL,
    "entitlement_id" UUID NOT NULL,
    "event" "billing_event_type" NOT NULL,
    "from_state" "entitlement_state",
    "to_state" "entitlement_state" NOT NULL,
    "webhook_event_id" UUID,
    "actor_type" "actor_type" NOT NULL,
    "actor_id" UUID,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entitlement_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_providers" (
    "id" UUID NOT NULL,
    "key" VARCHAR(48) NOT NULL,
    "display_name" VARCHAR(100) NOT NULL,
    "store" "billing_store" NOT NULL,
    "adapter_key" VARCHAR(48) NOT NULL,
    "status" "integration_status" NOT NULL DEFAULT 'AWAITING_CONFIGURATION',
    "methods" "payment_method_kind"[] DEFAULT ARRAY[]::"payment_method_kind"[],
    "supports_three_ds" BOOLEAN NOT NULL DEFAULT false,
    "supports_auth_capture" BOOLEAN NOT NULL DEFAULT false,
    "supports_refunds" BOOLEAN NOT NULL DEFAULT false,
    "supports_partial_refunds" BOOLEAN NOT NULL DEFAULT false,
    "supports_recurring" BOOLEAN NOT NULL DEFAULT false,
    "currencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "settlement_currency" CHAR(3),
    "settlement_days" INTEGER,
    "fee_bps" INTEGER,
    "fee_fixed_minor" INTEGER,
    "config" JSONB NOT NULL DEFAULT '{}',
    "docs_url" VARCHAR(512),
    "contract_ref" VARCHAR(200),
    "last_checked_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(1000),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_routes" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'ZZ',
    "platform" "client_platform" NOT NULL,
    "product_type" "product_type" NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "store_policy_ref" VARCHAR(512),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_credentials" (
    "id" UUID NOT NULL,
    "integration_key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "auth_tag" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "masked_hint" VARCHAR(32) NOT NULL,
    "is_test_mode" BOOLEAN NOT NULL,
    "status" "credential_status" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkout_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "purpose" "payment_kind" NOT NULL,
    "provider" "billing_store" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "merchant_reference" VARCHAR(64) NOT NULL,
    "provider_session_id" VARCHAR(200),
    "status" "checkout_status" NOT NULL DEFAULT 'CREATED',
    "platform" "client_platform" NOT NULL,
    "country_code" CHAR(2),
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "coins" INTEGER,
    "method_kind" "payment_method_kind",
    "three_ds_status" "three_ds_status",
    "recurring_consent_at" TIMESTAMPTZ(3),
    "recurring_consent_version" VARCHAR(16),
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "payment_id" UUID,
    "failure_code" VARCHAR(64),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "checkout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "type" "payment_event_type" NOT NULL,
    "provider_status" VARCHAR(64),
    "amount_minor" INTEGER,
    "currency" CHAR(3),
    "webhook_event_id" UUID,
    "actor_type" "actor_type" NOT NULL,
    "actor_id" UUID,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_payment_methods" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "billing_store" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "kind" "payment_method_kind" NOT NULL,
    "last4" CHAR(4),
    "expiry_month" INTEGER,
    "expiry_year" INTEGER,
    "token_ciphertext" BYTEA NOT NULL,
    "token_iv" BYTEA NOT NULL,
    "token_auth_tag" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "consent_at" TIMESTAMPTZ(3) NOT NULL,
    "consent_version" VARCHAR(16) NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saved_payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "source" "webhook_source" NOT NULL,
    "provider_key" VARCHAR(48) NOT NULL DEFAULT '',
    "provider_event_id" VARCHAR(255) NOT NULL,
    "event_type" VARCHAR(128),
    "environment" "store_environment",
    "signature_valid" BOOLEAN NOT NULL,
    "headers" JSONB,
    "raw_body" TEXT NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_event_states" (
    "webhook_event_id" UUID NOT NULL,
    "status" "webhook_processing_status" NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(2000),
    "next_attempt_at" TIMESTAMPTZ(3),
    "processed_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_event_states_pkey" PRIMARY KEY ("webhook_event_id")
);

-- CreateTable
CREATE TABLE "fx_rates" (
    "id" UUID NOT NULL,
    "rate_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "usd_per_unit" DECIMAL(20,10) NOT NULL,
    "source" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fx_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" "notification_category" NOT NULL,
    "template_key" VARCHAR(64) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "data" JSONB,
    "campaign_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "delivery_status" NOT NULL DEFAULT 'QUEUED',
    "push_token_id" UUID,
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "provider_message_id" VARCHAR(255),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "device_id" UUID,
    "provider" "push_provider" NOT NULL,
    "platform" "client_platform" NOT NULL,
    "token" VARCHAR(512) NOT NULL,
    "permission_granted" BOOLEAN NOT NULL DEFAULT true,
    "locale" VARCHAR(16),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" "notification_category" NOT NULL,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "category" "notification_category" NOT NULL,
    "audience" JSONB NOT NULL,
    "content" JSONB NOT NULL,
    "channels" "notification_channel"[] DEFAULT ARRAY[]::"notification_channel"[],
    "scheduled_at" TIMESTAMPTZ(3),
    "status" "campaign_status" NOT NULL DEFAULT 'DRAFT',
    "estimated_audience" INTEGER,
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "approval_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "reporter_user_id" UUID,
    "reporter_guest_session_id" UUID,
    "target_type" "report_target_type" NOT NULL,
    "series_id" UUID,
    "episode_id" UUID,
    "comment_id" UUID,
    "target_user_id" UUID,
    "category" "report_category" NOT NULL,
    "priority" "moderation_priority" NOT NULL,
    "description" VARCHAR(2000),
    "status" "report_status" NOT NULL DEFAULT 'RECEIVED',
    "moderation_case_id" UUID,
    "sla_due_at" TIMESTAMPTZ(3) NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_cases" (
    "id" UUID NOT NULL,
    "target_type" "report_target_type" NOT NULL,
    "series_id" UUID,
    "episode_id" UUID,
    "comment_id" UUID,
    "target_user_id" UUID,
    "priority" "moderation_priority" NOT NULL,
    "status" "moderation_case_status" NOT NULL DEFAULT 'OPEN',
    "assigned_to_id" UUID,
    "sla_due_at" TIMESTAMPTZ(3) NOT NULL,
    "decision_action" "moderation_action_type",
    "decision_ground" VARCHAR(200),
    "statement_of_reasons" TEXT,
    "automated" BOOLEAN NOT NULL DEFAULT false,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "appeal_deadline_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moderation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_actions" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "action" "moderation_action_type" NOT NULL,
    "actor_id" UUID,
    "automated" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(2000),
    "effective_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moderation_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_appeals" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "appellant_user_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "status" "appeal_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "moderation_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copyright_records" (
    "id" UUID NOT NULL,
    "subject_type" "copyright_subject_type" NOT NULL,
    "media_asset_id" UUID,
    "episode_id" UUID,
    "series_id" UUID,
    "rights_type" "rights_type" NOT NULL,
    "licensor" VARCHAR(200),
    "license_ref" VARCHAR(200),
    "territories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "document_asset_id" UUID,
    "notes" VARCHAR(2000),
    "created_by_id" UUID,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "copyright_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copyright_notices" (
    "id" UUID NOT NULL,
    "kind" "copyright_notice_kind" NOT NULL,
    "parent_notice_id" UUID,
    "claimant_name" VARCHAR(200) NOT NULL,
    "claimant_email" CITEXT NOT NULL,
    "claimant_contact" VARCHAR(1000),
    "work_description" VARCHAR(4000) NOT NULL,
    "target_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "series_id" UUID,
    "episode_id" UUID,
    "signature" VARCHAR(200) NOT NULL,
    "good_faith_statement" BOOLEAN NOT NULL,
    "accuracy_statement" BOOLEAN NOT NULL,
    "status" "copyright_notice_status" NOT NULL DEFAULT 'RECEIVED',
    "moderation_case_id" UUID,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actioned_at" TIMESTAMPTZ(3),
    "restore_eligible_from" TIMESTAMPTZ(3),
    "restore_deadline" TIMESTAMPTZ(3),
    "court_action_reported_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "copyright_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copyright_strikes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "notice_id" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "removed_at" TIMESTAMPTZ(3),
    "removed_reason" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "copyright_strikes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_consents" (
    "id" UUID NOT NULL,
    "person_name" VARCHAR(200) NOT NULL,
    "person_contact" VARCHAR(500),
    "identity_verified_at" TIMESTAMPTZ(3),
    "scope_all_projects" BOOLEAN NOT NULL DEFAULT false,
    "scope_project_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "scope_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allows_cloning" BOOLEAN NOT NULL DEFAULT true,
    "allows_translation" BOOLEAN NOT NULL DEFAULT false,
    "allows_lip_sync" BOOLEAN NOT NULL DEFAULT false,
    "term_start" TIMESTAMPTZ(3) NOT NULL,
    "term_end" TIMESTAMPTZ(3),
    "compensation_ref" VARCHAR(200),
    "revocation_contact" VARCHAR(500),
    "document_asset_id" UUID,
    "status" "rights_consent_status" NOT NULL DEFAULT 'ACTIVE',
    "revoked_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "voice_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "likeness_releases" (
    "id" UUID NOT NULL,
    "person_name" VARCHAR(200) NOT NULL,
    "scope_all_projects" BOOLEAN NOT NULL DEFAULT false,
    "scope_project_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "territories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "term_start" TIMESTAMPTZ(3) NOT NULL,
    "term_end" TIMESTAMPTZ(3),
    "document_asset_id" UUID,
    "status" "rights_consent_status" NOT NULL DEFAULT 'ACTIVE',
    "revoked_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "likeness_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(16) NOT NULL,
    "user_id" UUID,
    "contact_email" CITEXT,
    "category" "support_ticket_category" NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "body" VARCHAR(8000) NOT NULL,
    "store_transaction_id" VARCHAR(200),
    "status" "support_ticket_status" NOT NULL DEFAULT 'OPEN',
    "priority" "moderation_priority" NOT NULL DEFAULT 'P3',
    "assigned_to_id" UUID,
    "related_entity_type" VARCHAR(48),
    "related_entity_id" UUID,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_ticket_messages" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author" "ticket_author" NOT NULL,
    "author_id" UUID,
    "body" VARCHAR(8000) NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "attachment_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_ticket_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_flags" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "device_id" UUID,
    "kind" "risk_flag_kind" NOT NULL,
    "status" "risk_flag_status" NOT NULL DEFAULT 'OPEN',
    "score" INTEGER,
    "signals" JSONB NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" UUID,
    "resolution" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "risk_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID,
    "actor_type" "actor_type" NOT NULL,
    "actor_roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "action" VARCHAR(96) NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" VARCHAR(64),
    "before" JSONB,
    "after" JSONB,
    "reason_code" "admin_reason_code",
    "reason_text" VARCHAR(1000),
    "approval_id" UUID,
    "request_id" VARCHAR(128),
    "ip_hash" CHAR(64),
    "user_agent" VARCHAR(512),
    "result" "audit_result" NOT NULL DEFAULT 'SUCCESS',
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "prev_hash" CHAR(64),
    "hash" CHAR(64),

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL,
    "action" "approval_action" NOT NULL,
    "status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "required_permission" VARCHAR(96) NOT NULL,
    "target_user_id" UUID,
    "requested_by_id" UUID NOT NULL,
    "request_reason" VARCHAR(1000) NOT NULL,
    "decided_by_id" UUID,
    "is_owner_decision" BOOLEAN NOT NULL DEFAULT false,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" VARCHAR(1000),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "executed_at" TIMESTAMPTZ(3),
    "result_ref" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" VARCHAR(96) NOT NULL,
    "value" JSONB NOT NULL,
    "description" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "key" VARCHAR(96) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_kill_switch" BOOLEAN NOT NULL DEFAULT false,
    "rules" JSONB,
    "description" VARCHAR(500),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ranking_configs" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "weights" JSONB NOT NULL,
    "cold_start_weights" JSONB NOT NULL,
    "exploration_every_n" INTEGER NOT NULL DEFAULT 10,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "activated_at" TIMESTAMPTZ(3),

    CONSTRAINT "ranking_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_runs" (
    "id" UUID NOT NULL,
    "kind" "reconciliation_kind" NOT NULL,
    "period_start" TIMESTAMPTZ(3),
    "period_end" TIMESTAMPTZ(3),
    "status" "run_status" NOT NULL DEFAULT 'RUNNING',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "checked_count" INTEGER NOT NULL DEFAULT 0,
    "mismatch_count" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_records" (
    "id" UUID NOT NULL,
    "category" "expense_category" NOT NULL,
    "source" "expense_source" NOT NULL,
    "vendor" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "incurred_on" DATE NOT NULL,
    "period_start" DATE,
    "period_end" DATE,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "usd_micros" BIGINT NOT NULL,
    "fx_rate_usd" DECIMAL(20,10),
    "project_id" UUID,
    "series_id" UUID,
    "episode_id" UUID,
    "campaign_id" UUID,
    "channel" "attribution_channel",
    "country_code" CHAR(2),
    "language_code" VARCHAR(16),
    "invoice_ref" VARCHAR(200),
    "document_asset_id" UUID,
    "reverses_id" UUID,
    "basis" "metric_basis" NOT NULL DEFAULT 'MEASURED',
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_imports" (
    "id" UUID NOT NULL,
    "kind" "finance_import_kind" NOT NULL,
    "status" "finance_import_status" NOT NULL DEFAULT 'PENDING',
    "source_type" "finance_source_type",
    "source_key" VARCHAR(64) NOT NULL,
    "file_asset_id" UUID,
    "content_sha256" CHAR(64) NOT NULL,
    "period_start" DATE,
    "period_end" DATE,
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "accepted_count" INTEGER NOT NULL DEFAULT 0,
    "row_errors" JSONB,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "finance_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_settlements" (
    "id" UUID NOT NULL,
    "source_type" "finance_source_type" NOT NULL,
    "source_key" VARCHAR(64) NOT NULL,
    "settlement_ref" VARCHAR(200) NOT NULL,
    "import_id" UUID,
    "status" "provider_settlement_status" NOT NULL DEFAULT 'EXPECTED',
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "gross_minor" BIGINT NOT NULL,
    "refunds_minor" BIGINT NOT NULL DEFAULT 0,
    "chargebacks_minor" BIGINT NOT NULL DEFAULT 0,
    "fees_minor" BIGINT NOT NULL DEFAULT 0,
    "tax_withheld_minor" BIGINT NOT NULL DEFAULT 0,
    "adjustments_minor" BIGINT NOT NULL DEFAULT 0,
    "net_minor" BIGINT NOT NULL,
    "payout_expected_on" DATE,
    "paid_out_on" DATE,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_settlement_lines" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "type" "settlement_line_type" NOT NULL,
    "provider_transaction_id" VARCHAR(200),
    "payment_id" UUID,
    "refund_id" UUID,
    "gross_minor" BIGINT NOT NULL,
    "fee_minor" BIGINT NOT NULL DEFAULT 0,
    "net_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "occurred_on" DATE,
    "match_status" "match_status" NOT NULL DEFAULT 'UNMATCHED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_settlement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL,
    "import_id" UUID NOT NULL,
    "account_label" VARCHAR(64) NOT NULL,
    "bank_reference" VARCHAR(200) NOT NULL,
    "booked_on" DATE NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "balance_after_minor" BIGINT,
    "counterparty" VARCHAR(200),
    "description" VARCHAR(1000),
    "category" "cash_flow_category" NOT NULL DEFAULT 'OTHER',
    "match_status" "match_status" NOT NULL DEFAULT 'UNMATCHED',
    "settlement_id" UUID,
    "expense_id" UUID,
    "matched_by_id" UUID,
    "matched_at" TIMESTAMPTZ(3),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rates" (
    "id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "kind" "tax_kind" NOT NULL,
    "rate_bps" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "source" VARCHAR(500) NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_exports" (
    "id" UUID NOT NULL,
    "report" VARCHAR(48) NOT NULL,
    "format" "export_format" NOT NULL DEFAULT 'CSV',
    "filters" JSONB NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "includes_test" BOOLEAN NOT NULL DEFAULT false,
    "status" "export_status" NOT NULL DEFAULT 'QUEUED',
    "requested_by_id" UUID,
    "schedule_id" UUID,
    "file_name" VARCHAR(255),
    "storage_key" VARCHAR(512),
    "row_count" INTEGER,
    "size_bytes" BIGINT,
    "error_code" VARCHAR(64),
    "completed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_schedules" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "report" VARCHAR(48) NOT NULL,
    "format" "export_format" NOT NULL DEFAULT 'CSV',
    "filters" JSONB NOT NULL,
    "frequency" "report_frequency" NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL,
    "recipient_ids" UUID[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "next_run_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "report_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "event_name" VARCHAR(64) NOT NULL,
    "event_version" INTEGER NOT NULL DEFAULT 1,
    "actor_type" "actor_type" NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "app_session_id" VARCHAR(64),
    "device_id" UUID,
    "platform" "client_platform",
    "app_version" VARCHAR(32),
    "country_code" CHAR(2),
    "locale" VARCHAR(16),
    "ts_client" TIMESTAMPTZ(3),
    "series_id" UUID,
    "episode_id" UUID,
    "language_code" VARCHAR(16),
    "properties" JSONB,
    "server_authored" BOOLEAN NOT NULL DEFAULT false,
    "is_test" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "analytics_events_pkey" PRIMARY KEY ("id","occurred_at")
);

-- CreateTable
CREATE TABLE "analytics_daily_metrics" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "metric" VARCHAR(64) NOT NULL,
    "dimensions_key" CHAR(64) NOT NULL,
    "dimensions" JSONB NOT NULL,
    "value" DECIMAL(24,6) NOT NULL,
    "basis" "metric_basis" NOT NULL DEFAULT 'MEASURED',
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_daily_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_stats_daily" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "starts" INTEGER NOT NULL DEFAULT 0,
    "completes" INTEGER NOT NULL DEFAULT 0,
    "first_episodes_starts" INTEGER NOT NULL DEFAULT 0,
    "first_episodes_completes" INTEGER NOT NULL DEFAULT 0,
    "distinct_viewers" INTEGER NOT NULL DEFAULT 0,
    "rewatch_viewers" INTEGER NOT NULL DEFAULT 0,
    "watch_seconds" BIGINT NOT NULL DEFAULT 0,
    "unlocks" INTEGER NOT NULL DEFAULT 0,
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "series_stats_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episode_stats_daily" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "plays" INTEGER NOT NULL DEFAULT 0,
    "valid_views" INTEGER NOT NULL DEFAULT 0,
    "suspicious_views" INTEGER NOT NULL DEFAULT 0,
    "distinct_viewers" INTEGER NOT NULL DEFAULT 0,
    "completes" INTEGER NOT NULL DEFAULT 0,
    "watch_seconds" BIGINT NOT NULL DEFAULT 0,
    "free_views" INTEGER NOT NULL DEFAULT 0,
    "ad_unlock_views" INTEGER NOT NULL DEFAULT 0,
    "coin_unlock_views" INTEGER NOT NULL DEFAULT 0,
    "plan_views" INTEGER NOT NULL DEFAULT 0,
    "grant_views" INTEGER NOT NULL DEFAULT 0,
    "ad_unlocks" INTEGER NOT NULL DEFAULT 0,
    "coin_unlocks" INTEGER NOT NULL DEFAULT 0,
    "coins_spent" INTEGER NOT NULL DEFAULT 0,
    "reached_buckets" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "episode_stats_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_providers" (
    "id" UUID NOT NULL,
    "key" VARCHAR(48) NOT NULL,
    "display_name" VARCHAR(100) NOT NULL,
    "adapter_key" VARCHAR(48) NOT NULL,
    "status" "ai_provider_status" NOT NULL DEFAULT 'AWAITING_CONFIGURATION',
    "base_url" VARCHAR(512),
    "auth_scheme" "ai_auth_scheme" NOT NULL,
    "api_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "terms_url" VARCHAR(512),
    "terms_checked_at" TIMESTAMPTZ(3),
    "commercial_use_allowed" BOOLEAN,
    "trains_on_customer_data" BOOLEAN,
    "attribution_required" VARCHAR(200),
    "data_retention_notes" VARCHAR(1000),
    "is_mock" BOOLEAN NOT NULL DEFAULT false,
    "last_health_check_at" TIMESTAMPTZ(3),
    "last_health_status" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_safety_terms" (
    "id" UUID NOT NULL,
    "list" "safety_term_list" NOT NULL,
    "term" VARCHAR(200) NOT NULL,
    "normalized_term" VARCHAR(200) NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_safety_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_credentials" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "auth_tag" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "masked_hint" VARCHAR(32) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "status" "credential_status" NOT NULL DEFAULT 'ACTIVE',
    "is_test_mode" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "last_used_at" TIMESTAMPTZ(3),
    "rotated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_models" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "model_family" VARCHAR(64) NOT NULL,
    "provider_model_id" VARCHAR(200) NOT NULL,
    "version" VARCHAR(64) NOT NULL,
    "modality" "ai_modality" NOT NULL,
    "task_types" "ai_task_type"[] DEFAULT ARRAY[]::"ai_task_type"[],
    "lifecycle" "ai_model_lifecycle" NOT NULL DEFAULT 'GA',
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "cost_class" "ai_cost_class" NOT NULL,
    "capabilities" JSONB NOT NULL,
    "supported_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "commercial_use_allowed" BOOLEAN NOT NULL DEFAULT false,
    "terms_checked_at" TIMESTAMPTZ(3),
    "max_concurrency" INTEGER,
    "rpm" INTEGER,
    "wall_timeout_sec" INTEGER,
    "release_date" DATE,
    "retirement_date" DATE,
    "source_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verified_at" TIMESTAMPTZ(3),
    "quality_rating_avg" DECIMAL(4,3),
    "quality_rating_count" INTEGER NOT NULL DEFAULT 0,
    "p50_latency_ms" INTEGER,
    "error_rate_24h" DECIMAL(5,4),
    "admin_notes" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_model_prices" (
    "id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "price_version" INTEGER NOT NULL,
    "unit" "price_unit" NOT NULL,
    "amount_micros_usd" BIGINT NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '{}',
    "conditions_key" VARCHAR(200) NOT NULL DEFAULT '',
    "effective_from" TIMESTAMPTZ(3) NOT NULL,
    "effective_to" TIMESTAMPTZ(3),
    "source_url" VARCHAR(512),
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_model_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_model_circuits" (
    "model_id" UUID NOT NULL,
    "state" "circuit_state" NOT NULL DEFAULT 'CLOSED',
    "window_start" TIMESTAMPTZ(3),
    "window_calls" INTEGER NOT NULL DEFAULT 0,
    "window_failures" INTEGER NOT NULL DEFAULT 0,
    "opened_at" TIMESTAMPTZ(3),
    "half_open_at" TIMESTAMPTZ(3),
    "last_error_class" "ai_error_class",
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_model_circuits_pkey" PRIMARY KEY ("model_id")
);

-- CreateTable
CREATE TABLE "ai_configurations" (
    "id" UUID NOT NULL,
    "task_type" "ai_task_type" NOT NULL,
    "scope" "config_scope" NOT NULL DEFAULT 'PLATFORM',
    "project_id" UUID,
    "default_model_id" UUID,
    "routing_mode" "routing_mode" NOT NULL DEFAULT 'QUALITY',
    "fallback_enabled" BOOLEAN NOT NULL DEFAULT true,
    "max_attempts" INTEGER,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "job_cost_cap_micros_usd" BIGINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_configuration_fallbacks" (
    "id" UUID NOT NULL,
    "configuration_id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_configuration_fallbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prompt_templates" (
    "id" UUID NOT NULL,
    "key" VARCHAR(96) NOT NULL,
    "task_type" "ai_task_type" NOT NULL,
    "description" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "prompt_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prompt_template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "prompt_template_status" NOT NULL DEFAULT 'DRAFT',
    "system_prompt" TEXT NOT NULL,
    "user_template" TEXT NOT NULL,
    "variables" JSONB NOT NULL,
    "output_schema" JSONB,
    "model_hints" JSONB,
    "content_hash" CHAR(64) NOT NULL,
    "created_by_id" UUID,
    "activated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "prompt_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_budgets" (
    "id" UUID NOT NULL,
    "scope" "budget_scope" NOT NULL,
    "scope_key" VARCHAR(120) NOT NULL,
    "provider_id" UUID,
    "project_id" UUID,
    "episode_id" UUID,
    "user_id" UUID,
    "period_start" DATE,
    "limit_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "reserved_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "spent_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "max_jobs" INTEGER,
    "job_count" INTEGER NOT NULL DEFAULT 0,
    "alerts_sent" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_budget_reservations" (
    "id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "amount_micros_usd" BIGINT NOT NULL,
    "settled_micros_usd" BIGINT,
    "status" "reservation_status" NOT NULL DEFAULT 'RESERVED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "settled_at" TIMESTAMPTZ(3),

    CONSTRAINT "ai_budget_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_jobs" (
    "id" UUID NOT NULL,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "task_type" "ai_task_type" NOT NULL,
    "status" "generation_job_status" NOT NULL DEFAULT 'QUEUED',
    "priority" INTEGER NOT NULL DEFAULT 5,
    "project_id" UUID,
    "episode_id" UUID,
    "scene_id" UUID,
    "shot_id" UUID,
    "character_id" UUID,
    "campaign_id" UUID,
    "localization_job_id" UUID,
    "stage_run_id" UUID,
    "configuration_id" UUID,
    "routing_mode" "routing_mode" NOT NULL,
    "selected_model_id" UUID,
    "prompt_template_version_id" UUID,
    "input" JSONB NOT NULL,
    "input_hash" CHAR(64) NOT NULL,
    "for_publication" BOOLEAN NOT NULL DEFAULT true,
    "quality_stage" "quality_stage",
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL,
    "fallback_count" INTEGER NOT NULL DEFAULT 0,
    "max_fallbacks" INTEGER NOT NULL,
    "manual_retry_count" INTEGER NOT NULL DEFAULT 0,
    "estimate_micros_usd" BIGINT,
    "cost_cap_micros_usd" BIGINT,
    "reserved_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "actual_cost_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "budget_approval_by_id" UUID,
    "budget_approved_at" TIMESTAMPTZ(3),
    "safety_status" "safety_status" NOT NULL DEFAULT 'PENDING',
    "error_class" "ai_error_class",
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(2000),
    "current_provider_request_id" VARCHAR(255),
    "requested_by_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "queued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "next_attempt_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "cancel_requested_at" TIMESTAMPTZ(3),
    "cancel_requested_by_id" UUID,
    "cancel_reason" VARCHAR(500),
    "dead_lettered_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_attempts" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "model_id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "is_fallback" BOOLEAN NOT NULL DEFAULT false,
    "is_manual_retry" BOOLEAN NOT NULL DEFAULT false,
    "status" "generation_attempt_status" NOT NULL DEFAULT 'SUBMITTING',
    "provider_request_id" VARCHAR(255),
    "provider_idempotency_key" VARCHAR(200) NOT NULL,
    "price_version" INTEGER,
    "estimate_micros_usd" BIGINT,
    "submitted_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "status_checks" INTEGER NOT NULL DEFAULT 0,
    "last_status_check_at" TIMESTAMPTZ(3),
    "error_class" "ai_error_class",
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(2000),
    "http_status" INTEGER,
    "latency_ms" INTEGER,
    "response_meta" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "generation_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_cost_lines" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "provider_id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "price_version" INTEGER,
    "unit" "price_unit" NOT NULL,
    "units" DECIMAL(20,6) NOT NULL,
    "estimated_micros_usd" BIGINT NOT NULL,
    "actual_micros_usd" BIGINT NOT NULL,
    "source" "cost_line_source" NOT NULL,
    "project_id" UUID,
    "episode_id" UUID,
    "scene_id" UUID,
    "language_code" VARCHAR(16),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generation_cost_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_results" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "kind" "generation_result_kind" NOT NULL,
    "asset_id" UUID,
    "text" TEXT,
    "json" JSONB,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "seed" VARCHAR(64),
    "content_hash" CHAR(64),
    "safety_status" "safety_status" NOT NULL DEFAULT 'PENDING',
    "is_selected" BOOLEAN NOT NULL DEFAULT false,
    "quality_rating" INTEGER,
    "rated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "generation_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_projects" (
    "id" UUID NOT NULL,
    "series_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "content_type" "content_type" NOT NULL DEFAULT 'SERIES',
    "logline" VARCHAR(1000),
    "target_audience" VARCHAR(500),
    "target_episode_count" INTEGER,
    "target_episode_duration_sec" INTEGER,
    "original_language_code" VARCHAR(16) NOT NULL,
    "status" "project_status" NOT NULL DEFAULT 'ACTIVE',
    "owner_id" UUID NOT NULL,
    "publishable" BOOLEAN NOT NULL DEFAULT true,
    "allowed_provider_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "default_routing_mode" "routing_mode" NOT NULL DEFAULT 'QUALITY',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_members" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "project_member_role" NOT NULL,
    "added_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "story_bibles" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "story_bibles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "story_bible_versions" (
    "id" UUID NOT NULL,
    "bible_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "rendered_text" TEXT NOT NULL,
    "token_estimate" INTEGER,
    "content_hash" CHAR(64) NOT NULL,
    "source_script_version_id" UUID,
    "change_note" VARCHAR(1000),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_bible_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "episode_summaries" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "script_version_id" UUID,
    "version" INTEGER NOT NULL,
    "summary" VARCHAR(4000) NOT NULL,
    "key_events" JSONB NOT NULL,
    "open_threads" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "episode_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(4000),
    "visual_notes" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_references" (
    "id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "kind" "reference_kind" NOT NULL DEFAULT 'LOCATION',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "location_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "characters" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "role" "character_role" NOT NULL DEFAULT 'SUPPORTING',
    "description" VARCHAR(4000),
    "personality" VARCHAR(4000),
    "history" VARCHAR(8000),
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "content_hash" CHAR(64),
    "is_real_person" BOOLEAN NOT NULL DEFAULT false,
    "likeness_release_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "characters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_relationships" (
    "id" UUID NOT NULL,
    "from_id" UUID NOT NULL,
    "to_id" UUID NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "description" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "character_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_references" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "identity_version_id" UUID,
    "outfit_id" UUID,
    "kind" "reference_kind" NOT NULL,
    "label" VARCHAR(120),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "rejected_at" TIMESTAMPTZ(3),
    "generation_result_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "character_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_provider_assets" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "asset_type" "provider_asset_type" NOT NULL,
    "provider_asset_id" VARCHAR(255) NOT NULL,
    "source_reference_id" UUID,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "character_provider_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_profiles" (
    "id" UUID NOT NULL,
    "project_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "origin" "voice_origin" NOT NULL,
    "provider_id" UUID NOT NULL,
    "provider_voice_id" VARCHAR(255) NOT NULL,
    "language_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "consent_id" UUID,
    "license_ref" VARCHAR(200),
    "status" "voice_profile_status" NOT NULL DEFAULT 'ACTIVE',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "sample_asset_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "voice_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_voice_assignments" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "voice_profile_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "delivery" JSONB NOT NULL DEFAULT '{}',
    "pronunciation" JSONB NOT NULL DEFAULT '[]',
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "superseded_at" TIMESTAMPTZ(3),
    "supersede_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "character_voice_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scripts" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 0,
    "approved_version_no" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scripts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "script_versions" (
    "id" UUID NOT NULL,
    "script_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "title" VARCHAR(200),
    "content" JSONB NOT NULL,
    "plain_text" TEXT NOT NULL,
    "runtime_estimate_sec" INTEGER,
    "content_hash" CHAR(64) NOT NULL,
    "story_bible_version_id" UUID,
    "episode_summary_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "prompt_template_version_id" UUID,
    "model_id" UUID,
    "generation_job_id" UUID,
    "continuity_report" JSONB,
    "change_note" VARCHAR(1000),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "script_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scenes" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "script_version_id" UUID NOT NULL,
    "scene_number" INTEGER NOT NULL,
    "heading" VARCHAR(300),
    "location_id" UUID,
    "time_of_day" VARCHAR(32),
    "mood" VARCHAR(200),
    "visual_style" VARCHAR(1000),
    "camera_direction" VARCHAR(2000),
    "duration_target_ms" INTEGER,
    "generation_prompt" TEXT,
    "negative_prompt" TEXT,
    "status" "scene_status" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "content_hash" CHAR(64),
    "selected_model_id" UUID,
    "approved_result_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scenes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_characters" (
    "scene_id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "character_version" INTEGER NOT NULL,
    "identity_version_id" UUID,
    "outfit_id" UUID,
    "hair" VARCHAR(500),
    "injuries" VARCHAR(1000),
    "objects" JSONB NOT NULL DEFAULT '[]',
    "emotional_state" VARCHAR(200),
    "exit_state" JSONB,
    "continuity_notes" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scene_characters_pkey" PRIMARY KEY ("scene_id","character_id")
);

-- CreateTable
CREATE TABLE "scene_references" (
    "id" UUID NOT NULL,
    "scene_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "kind" "reference_kind" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scene_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dialogue_lines" (
    "id" UUID NOT NULL,
    "script_version_id" UUID NOT NULL,
    "scene_id" UUID,
    "character_id" UUID,
    "line_no" INTEGER NOT NULL,
    "text" VARCHAR(4000) NOT NULL,
    "emotion" VARCHAR(64),
    "delivery_notes" VARCHAR(1000),
    "start_ms" INTEGER,
    "end_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dialogue_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shots" (
    "id" UUID NOT NULL,
    "scene_id" UUID NOT NULL,
    "shot_number" INTEGER NOT NULL,
    "description" VARCHAR(2000),
    "camera_movement" VARCHAR(200),
    "framing" VARCHAR(64),
    "duration_ms" INTEGER NOT NULL,
    "prompt" TEXT,
    "negative_prompt" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "status" "shot_status" NOT NULL DEFAULT 'DRAFT',
    "selected_model_id" UUID,
    "selected_result_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shot_references" (
    "id" UUID NOT NULL,
    "shot_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "kind" "reference_kind" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shot_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storyboards" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "content_hash" CHAR(64),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "storyboards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storyboard_frames" (
    "id" UUID NOT NULL,
    "storyboard_id" UUID NOT NULL,
    "scene_id" UUID,
    "shot_id" UUID,
    "position" INTEGER NOT NULL,
    "asset_id" UUID,
    "caption" VARCHAR(1000),
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "storyboard_frames_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_stage_runs" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "episode_id" UUID,
    "stage" "production_stage" NOT NULL,
    "subject_key" VARCHAR(200) NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "state" "stage_run_state" NOT NULL DEFAULT 'PENDING',
    "input_hashes" JSONB NOT NULL DEFAULT '{}',
    "output_refs" JSONB,
    "checkpoint" JSONB,
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(2000),
    "pg_boss_job_id" VARCHAR(64),
    "triggered_by_id" UUID,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "stale_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_stage_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gate_approvals" (
    "id" UUID NOT NULL,
    "project_id" UUID,
    "episode_id" UUID,
    "gate" "production_gate" NOT NULL,
    "artifact_type" "gate_artifact_type" NOT NULL,
    "artifact_id" UUID NOT NULL,
    "artifact_hash" CHAR(64) NOT NULL,
    "language_code" VARCHAR(16),
    "decision" "gate_decision" NOT NULL,
    "comment" VARCHAR(4000),
    "decided_by_id" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalidated_at" TIMESTAMPTZ(3),
    "invalid_reason" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gate_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rights_checklists" (
    "id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "rights_checklist_status" NOT NULL DEFAULT 'DRAFT',
    "items" JSONB NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rights_checklists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_comments" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "entity_type" VARCHAR(48) NOT NULL,
    "entity_id" UUID NOT NULL,
    "parent_id" UUID,
    "author_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "anchor" JSONB,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "studio_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "localization_jobs" (
    "id" UUID NOT NULL,
    "project_id" UUID,
    "episode_id" UUID NOT NULL,
    "source_language_code" VARCHAR(16) NOT NULL,
    "target_language_code" VARCHAR(16) NOT NULL,
    "mode" "localization_mode" NOT NULL,
    "want_audio" BOOLEAN NOT NULL DEFAULT true,
    "want_subtitles" BOOLEAN NOT NULL DEFAULT true,
    "want_lip_sync" BOOLEAN NOT NULL DEFAULT false,
    "status" "localization_job_status" NOT NULL DEFAULT 'PENDING',
    "script_version_id" UUID,
    "glossary_version" INTEGER,
    "estimate_micros_usd" BIGINT,
    "actual_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "error_message" VARCHAR(2000),
    "requested_by_id" UUID,
    "reviewer_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "localization_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "translations" (
    "id" UUID NOT NULL,
    "dialogue_line_id" UUID NOT NULL,
    "episode_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "localization_job_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "text" VARCHAR(4000) NOT NULL,
    "start_ms" INTEGER,
    "end_ms" INTEGER,
    "status" "line_translation_status" NOT NULL DEFAULT 'MACHINE',
    "is_machine" BOOLEAN NOT NULL DEFAULT true,
    "glossary_violations" JSONB,
    "edited_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "glossary_terms" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "kind" "glossary_term_kind" NOT NULL,
    "source_term" VARCHAR(200) NOT NULL,
    "target_term" VARCHAR(200),
    "notes" VARCHAR(1000),
    "locked" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "glossary_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "localization_auto_publish_policies" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "track_type" "track_type" NOT NULL,
    "approval_id" UUID NOT NULL,
    "enabled_by_id" UUID NOT NULL,
    "enabled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "localization_auto_publish_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "security_event_type" NOT NULL,
    "severity" "security_severity" NOT NULL DEFAULT 'INFO',
    "user_id" UUID,
    "guest_session_id" UUID,
    "device_id" UUID,
    "session_id" UUID,
    "account_key_hash" CHAR(64),
    "ip_hash" CHAR(64),
    "country_code" CHAR(2),
    "user_agent" VARCHAR(512),
    "route" VARCHAR(200),
    "request_id" VARCHAR(128),
    "signals" JSONB,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upload_scans" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "engine" VARCHAR(64) NOT NULL,
    "engine_version" VARCHAR(64),
    "signature_version" VARCHAR(64),
    "verdict" "malware_scan_status" NOT NULL,
    "threat_name" VARCHAR(200),
    "detail" VARCHAR(1000),
    "scanned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upload_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_items" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "issue" "reconciliation_issue" NOT NULL,
    "status" "reconciliation_item_status" NOT NULL DEFAULT 'OPEN',
    "entity_type" VARCHAR(32) NOT NULL,
    "entity_id" UUID,
    "provider_reference" VARCHAR(512),
    "expected" JSONB,
    "actual" JSONB,
    "difference_minor" BIGINT,
    "currency" CHAR(3),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" UUID,
    "resolution" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reconciliation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dead_letter_jobs" (
    "id" UUID NOT NULL,
    "queue" VARCHAR(96) NOT NULL,
    "boss_job_id" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "entity_type" VARCHAR(64),
    "entity_id" UUID,
    "attempts" INTEGER NOT NULL,
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(2000),
    "status" "dead_letter_status" NOT NULL DEFAULT 'OPEN',
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" UUID,
    "resolution_note" VARCHAR(1000),
    "replayed_job_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dead_letter_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "metric_samples" (
    "id" UUID NOT NULL,
    "sampled_at" TIMESTAMPTZ(3) NOT NULL,
    "metric" VARCHAR(64) NOT NULL,
    "dimensions_key" CHAR(64) NOT NULL,
    "dimensions" JSONB NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "metric_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_pages" (
    "id" UUID NOT NULL,
    "entity_type" "seo_entity_type" NOT NULL,
    "entity_key" VARCHAR(64) NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "slug" VARCHAR(160),
    "meta_title" VARCHAR(120) NOT NULL,
    "meta_description" VARCHAR(320),
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "intro_text" VARCHAR(4000),
    "image_asset_id" UUID,
    "is_machine_translated" BOOLEAN NOT NULL DEFAULT false,
    "review_state" "translation_review_state" NOT NULL DEFAULT 'DRAFT',
    "quality_score" INTEGER,
    "quality_findings" JSONB,
    "content_hash" CHAR(64),
    "approved_content_hash" CHAR(64),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "is_indexable" BOOLEAN NOT NULL DEFAULT false,
    "noindex_reason" VARCHAR(200),
    "published_at" TIMESTAMPTZ(3),
    "content_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "seo_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slug_redirects" (
    "entity_type" "seo_entity_type" NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "old_slug" VARCHAR(160) NOT NULL,
    "seo_page_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slug_redirects_pkey" PRIMARY KEY ("entity_type","language_code","old_slug")
);

-- CreateTable
CREATE TABLE "editorial_pages" (
    "id" UUID NOT NULL,
    "kind" "editorial_page_kind" NOT NULL,
    "status" "editorial_page_status" NOT NULL DEFAULT 'DRAFT',
    "hero_asset_id" UUID,
    "created_by_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "editorial_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editorial_page_translations" (
    "page_id" UUID NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" JSONB NOT NULL,
    "is_machine_translated" BOOLEAN NOT NULL DEFAULT false,
    "review_state" "translation_review_state" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "editorial_page_translations_pkey" PRIMARY KEY ("page_id","language_code")
);

-- CreateTable
CREATE TABLE "search_performance_daily" (
    "id" UUID NOT NULL,
    "source" "search_engine" NOT NULL,
    "date" DATE NOT NULL,
    "dimensions_key" CHAR(64) NOT NULL,
    "page_path" VARCHAR(1024) NOT NULL,
    "seo_page_id" UUID,
    "query" VARCHAR(500),
    "query_language" VARCHAR(16),
    "country_code" CHAR(2),
    "device" VARCHAR(16),
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "average_rank" DECIMAL(7,2),
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_performance_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_accounts" (
    "id" UUID NOT NULL,
    "platform" "social_platform" NOT NULL,
    "handle" CITEXT NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "status" "social_account_status" NOT NULL DEFAULT 'AWAITING_CONNECTION',
    "region" VARCHAR(64),
    "language_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "owner_id" UUID NOT NULL,
    "manager_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "external_account_id" VARCHAR(128),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "token_ciphertext" BYTEA,
    "token_iv" BYTEA,
    "token_auth_tag" BYTEA,
    "token_key_version" INTEGER NOT NULL DEFAULT 1,
    "token_expires_at" TIMESTAMPTZ(3),
    "authorized_by_id" UUID,
    "authorized_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(500),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_campaigns" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "status" "marketing_campaign_status" NOT NULL DEFAULT 'DRAFT',
    "objective" VARCHAR(200),
    "project_id" UUID,
    "series_id" UUID,
    "brand_kit_version_id" UUID,
    "strategy" JSONB NOT NULL DEFAULT '{}',
    "country_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "language_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "content_hash" CHAR(64),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "spend_limit_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "spend_approved_by_id" UUID,
    "spend_approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_automation_grants" (
    "id" UUID NOT NULL,
    "campaign_id" UUID,
    "social_account_id" UUID,
    "max_posts_per_day" INTEGER NOT NULL,
    "granted_by_id" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marketing_automation_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_posts" (
    "id" UUID NOT NULL,
    "campaign_id" UUID,
    "series_id" UUID,
    "episode_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "brief" VARCHAR(4000),
    "pillar" VARCHAR(64),
    "planned_for" DATE,
    "owner_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "marketing_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_post_variants" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "platform" "social_platform" NOT NULL,
    "social_account_id" UUID,
    "format" "marketing_post_format" NOT NULL,
    "language_code" VARCHAR(16) NOT NULL,
    "title" VARCHAR(300),
    "caption" VARCHAR(8000),
    "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "cover_asset_id" UUID,
    "link_id" UUID,
    "content_hash" CHAR(64),
    "status" "marketing_post_status" NOT NULL DEFAULT 'DRAFT',
    "automation_grant_id" UUID,
    "scheduled_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "is_manual_publish" BOOLEAN NOT NULL DEFAULT false,
    "external_post_id" VARCHAR(200),
    "external_url" VARCHAR(1024),
    "last_error" VARCHAR(1000),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marketing_post_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_links" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "campaign_id" UUID,
    "channel" "attribution_channel" NOT NULL,
    "destination_path" VARCHAR(1024) NOT NULL,
    "utm_source" VARCHAR(64) NOT NULL,
    "utm_medium" VARCHAR(64) NOT NULL,
    "utm_content" VARCHAR(128),
    "utm_term" VARCHAR(128),
    "disabled_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marketing_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attribution_touches" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "channel" "attribution_channel" NOT NULL,
    "link_id" UUID,
    "campaign_id" UUID,
    "visitor_key" CHAR(64),
    "user_id" UUID,
    "guest_session_id" UUID,
    "landing_path" VARCHAR(1024) NOT NULL,
    "referrer_host" VARCHAR(255),
    "utm_source" VARCHAR(64),
    "utm_medium" VARCHAR(64),
    "utm_campaign" VARCHAR(64),
    "country_code" CHAR(2),
    "platform" "client_platform",
    "is_bot" BOOLEAN NOT NULL DEFAULT false,
    "is_test" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "attribution_touches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attribution_conversions" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "type" "conversion_type" NOT NULL,
    "model" "attribution_model" NOT NULL,
    "subject_id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "touch_id" UUID NOT NULL,
    "channel" "attribution_channel" NOT NULL,
    "campaign_id" UUID,
    "link_id" UUID,
    "landing_path" VARCHAR(1024) NOT NULL,
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attribution_conversions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_metrics_daily" (
    "id" UUID NOT NULL,
    "social_account_id" UUID NOT NULL,
    "post_variant_id" UUID,
    "date" DATE NOT NULL,
    "followers" INTEGER,
    "impressions" BIGINT,
    "reach" BIGINT,
    "views" BIGINT,
    "watch_time_seconds" BIGINT,
    "average_watch_ms" INTEGER,
    "completion_rate" DECIMAL(6,5),
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "link_clicks" INTEGER,
    "profile_visits" INTEGER,
    "raw" JSONB,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiments" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "hypothesis" VARCHAR(1000) NOT NULL,
    "factor" "experiment_factor" NOT NULL,
    "campaign_id" UUID,
    "status" "experiment_status" NOT NULL DEFAULT 'DRAFT',
    "primary_metric" VARCHAR(64) NOT NULL,
    "min_exposures_per_arm" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "conclusion" VARCHAR(2000),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiment_variants" (
    "id" UUID NOT NULL,
    "experiment_id" UUID NOT NULL,
    "key" VARCHAR(32) NOT NULL,
    "is_control" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "brand_asset_id" UUID,
    "post_variant_id" UUID,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "is_winner" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "experiment_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiment_results" (
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "metric" VARCHAR(64) NOT NULL,
    "exposures" INTEGER NOT NULL,
    "outcomes" INTEGER NOT NULL,
    "value_sum" DECIMAL(20,4),
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "experiment_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_identity_versions" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "state" "identity_state" NOT NULL DEFAULT 'DRAFT',
    "age_years" INTEGER,
    "allows_sensual_styling" BOOLEAN NOT NULL DEFAULT false,
    "height_cm" INTEGER,
    "profile" JSONB NOT NULL,
    "visual_description" VARCHAR(8000),
    "negative_prompt" VARCHAR(4000),
    "sheet_asset_id" UUID,
    "creation_model_id" UUID,
    "content_hash" CHAR(64),
    "based_on_version_id" UUID,
    "change_reason" VARCHAR(1000),
    "source_script_version_id" UUID,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "locked_by_id" UUID,
    "locked_at" TIMESTAMPTZ(3),
    "superseded_by_version_id" UUID,
    "superseded_by_id" UUID,
    "superseded_at" TIMESTAMPTZ(3),
    "supersede_reason" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "character_identity_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_outfits" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(4000) NOT NULL,
    "accessories" JSONB NOT NULL DEFAULT '[]',
    "hairstyle" VARCHAR(500),
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "character_outfits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_identity_checks" (
    "id" UUID NOT NULL,
    "identity_version_id" UUID NOT NULL,
    "scene_id" UUID,
    "shot_id" UUID,
    "generation_result_id" UUID,
    "asset_id" UUID NOT NULL,
    "frame_ms" INTEGER,
    "method" "identity_check_method" NOT NULL,
    "measured_by" VARCHAR(160),
    "model_id" UUID,
    "reviewer_id" UUID,
    "score" DECIMAL(7,5),
    "threshold" DECIMAL(7,5),
    "verdict" "qc_result" NOT NULL,
    "deviations" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "character_identity_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_reviews" (
    "id" UUID NOT NULL,
    "subject_type" "quality_subject" NOT NULL,
    "project_id" UUID,
    "episode_id" UUID,
    "scene_id" UUID,
    "shot_id" UUID,
    "benchmark_result_id" UUID,
    "generation_result_id" UUID,
    "qc_report_id" UUID,
    "stage" "quality_stage",
    "reviewer_kind" "reviewer_kind" NOT NULL,
    "reviewer_model_id" UUID,
    "reviewer_id" UUID,
    "rubric_version" VARCHAR(32) NOT NULL,
    "overall_score" DECIMAL(5,2) NOT NULL,
    "verdict" "quality_verdict" NOT NULL,
    "summary" VARCHAR(4000),
    "regeneration_job_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_review_scores" (
    "review_id" UUID NOT NULL,
    "criterion" VARCHAR(64) NOT NULL,
    "score" DECIMAL(5,2) NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "at_ms" INTEGER,
    "note" VARCHAR(1000),

    CONSTRAINT "quality_review_scores_pkey" PRIMARY KEY ("review_id","criterion")
);

-- CreateTable
CREATE TABLE "benchmark_suites" (
    "id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(200) NOT NULL,
    "task_type" "ai_task_type" NOT NULL,
    "rubric" JSONB NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "benchmark_suites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "benchmark_prompts" (
    "id" UUID NOT NULL,
    "suite_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "prompt" TEXT NOT NULL,
    "negative_prompt" TEXT,
    "params" JSONB NOT NULL DEFAULT '{}',
    "reference_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "benchmark_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "benchmark_runs" (
    "id" UUID NOT NULL,
    "suite_id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "status" "run_status" NOT NULL DEFAULT 'RUNNING',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "sample_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "cost_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "p50_latency_ms" INTEGER,
    "overall_score" DECIMAL(5,2),
    "notes" VARCHAR(2000),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "benchmark_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "benchmark_results" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "prompt_id" UUID NOT NULL,
    "sample_no" INTEGER NOT NULL DEFAULT 1,
    "generation_job_id" UUID,
    "generation_result_id" UUID,
    "cost_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "error_class" "ai_error_class",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "benchmark_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_recommendations" (
    "id" UUID NOT NULL,
    "task_type" "ai_task_type" NOT NULL,
    "routing_mode" "routing_mode" NOT NULL DEFAULT 'QUALITY',
    "rank" INTEGER NOT NULL DEFAULT 1,
    "model_id" UUID NOT NULL,
    "benchmark_run_id" UUID NOT NULL,
    "compared_run_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "recommended_on" DATE NOT NULL,
    "rationale" VARCHAR(4000) NOT NULL,
    "accepted_by_id" UUID,
    "accepted_at" TIMESTAMPTZ(3),
    "superseded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "model_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_kits" (
    "id" UUID NOT NULL,
    "project_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "brand_kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_kit_versions" (
    "id" UUID NOT NULL,
    "brand_kit_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "direction" VARCHAR(120) NOT NULL,
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "content" JSONB NOT NULL,
    "book_asset_id" UUID,
    "content_hash" CHAR(64) NOT NULL,
    "trademark_check" "trademark_check_status" NOT NULL DEFAULT 'NOT_CHECKED',
    "trademark_checked_at" TIMESTAMPTZ(3),
    "trademark_evidence" JSONB,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "brand_kit_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_assets" (
    "id" UUID NOT NULL,
    "lineage_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "kind" "brand_asset_kind" NOT NULL,
    "variant" VARCHAR(64),
    "title" VARCHAR(200) NOT NULL,
    "status" "artifact_status" NOT NULL DEFAULT 'DRAFT',
    "project_id" UUID,
    "campaign_id" UUID,
    "brand_kit_version_id" UUID,
    "language_code" VARCHAR(16),
    "media_asset_id" UUID NOT NULL,
    "source_asset_id" UUID,
    "creation_model_id" UUID,
    "creation_tool" VARCHAR(100),
    "prompt" TEXT,
    "generation_result_id" UUID,
    "identity_version_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "commercial_use" BOOLEAN NOT NULL DEFAULT false,
    "license" JSONB,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "brand_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_billing_uuid_key" ON "users"("billing_uuid");

-- CreateIndex
CREATE UNIQUE INDEX "users_play_obfuscated_account_id_key" ON "users"("play_obfuscated_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_stripe_customer_id_key" ON "users"("stripe_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_referral_code_key" ON "users"("referral_code");

-- CreateIndex
CREATE INDEX "users_status_created_at_idx" ON "users"("status", "created_at");

-- CreateIndex
CREATE INDEX "users_deletion_scheduled_for_idx" ON "users"("deletion_scheduled_for");

-- CreateIndex
CREATE INDEX "oauth_accounts_user_id_idx" ON "oauth_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_accounts_provider_provider_subject_key" ON "oauth_accounts"("provider", "provider_subject");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_role_assignments_user_id_revoked_at_idx" ON "user_role_assignments"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_role_assignments_role_id_idx" ON "user_role_assignments"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_install_id_hash_key" ON "devices"("install_id_hash");

-- CreateIndex
CREATE INDEX "device_account_links_user_id_idx" ON "device_account_links"("user_id");

-- CreateIndex
CREATE INDEX "device_account_links_device_id_first_linked_at_idx" ON "device_account_links"("device_id", "first_linked_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_account_links_device_id_user_id_key" ON "device_account_links"("device_id", "user_id");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "sessions_absolute_expires_at_idx" ON "sessions"("absolute_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_replaced_by_token_id_key" ON "refresh_tokens"("replaced_by_token_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_session_id_idx" ON "refresh_tokens"("session_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "guest_sessions_token_hash_key" ON "guest_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "guest_sessions_status_expires_at_idx" ON "guest_sessions"("status", "expires_at");

-- CreateIndex
CREATE INDEX "guest_sessions_device_id_idx" ON "guest_sessions"("device_id");

-- CreateIndex
CREATE INDEX "guest_sessions_merged_into_user_id_idx" ON "guest_sessions"("merged_into_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_tokens_token_hash_key" ON "email_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "email_tokens_user_id_purpose_idx" ON "email_tokens"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "email_outbox_status_scheduled_at_idx" ON "email_outbox"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "email_outbox_user_id_created_at_idx" ON "email_outbox"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "dev_mailbox_outbox_id_key" ON "dev_mailbox"("outbox_id");

-- CreateIndex
CREATE INDEX "dev_mailbox_to_email_created_at_idx" ON "dev_mailbox"("to_email", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "mfa_recovery_codes_user_id_code_hash_key" ON "mfa_recovery_codes"("user_id", "code_hash");

-- CreateIndex
CREATE INDEX "consent_records_user_id_purpose_created_at_idx" ON "consent_records"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "consent_records_guest_session_id_purpose_created_at_idx" ON "consent_records"("guest_session_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "legal_documents_doc_type_effective_at_idx" ON "legal_documents"("doc_type", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "legal_documents_doc_type_version_locale_key" ON "legal_documents"("doc_type", "version", "locale");

-- CreateIndex
CREATE INDEX "legal_acceptances_user_id_doc_type_idx" ON "legal_acceptances"("user_id", "doc_type");

-- CreateIndex
CREATE UNIQUE INDEX "legal_acceptances_user_id_legal_document_id_key" ON "legal_acceptances"("user_id", "legal_document_id");

-- CreateIndex
CREATE INDEX "data_requests_user_id_type_requested_at_idx" ON "data_requests"("user_id", "type", "requested_at");

-- CreateIndex
CREATE INDEX "data_requests_status_due_at_idx" ON "data_requests"("status", "due_at");

-- CreateIndex
CREATE INDEX "tester_allowlist_user_id_idx" ON "tester_allowlist"("user_id");

-- CreateIndex
CREATE INDEX "tester_allowlist_email_idx" ON "tester_allowlist"("email");

-- CreateIndex
CREATE UNIQUE INDEX "genres_slug_key" ON "genres"("slug");

-- CreateIndex
CREATE INDEX "series_genres_genre_id_idx" ON "series_genres"("genre_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_slug_key" ON "collections"("slug");

-- CreateIndex
CREATE INDEX "collections_kind_is_active_sort_order_idx" ON "collections"("kind", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "collection_items_series_id_idx" ON "collection_items"("series_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_items_collection_id_position_key" ON "collection_items"("collection_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "series_slug_key" ON "series"("slug");

-- CreateIndex
CREATE INDEX "series_status_published_at_idx" ON "series"("status", "published_at");

-- CreateIndex
CREATE INDEX "series_status_latest_episode_published_at_idx" ON "series"("status", "latest_episode_published_at");

-- CreateIndex
CREATE INDEX "series_owner_user_id_idx" ON "series"("owner_user_id");

-- CreateIndex
CREATE INDEX "ix_series_translations_title_trgm" ON "series_translations" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "series_translations_series_id_language_code_key" ON "series_translations"("series_id", "language_code");

-- CreateIndex
CREATE UNIQUE INDEX "seasons_series_id_season_number_key" ON "seasons"("series_id", "season_number");

-- CreateIndex
CREATE UNIQUE INDEX "content_bundles_key_key" ON "content_bundles"("key");

-- CreateIndex
CREATE INDEX "content_bundle_items_series_id_idx" ON "content_bundle_items"("series_id");

-- CreateIndex
CREATE UNIQUE INDEX "episodes_current_video_asset_id_key" ON "episodes"("current_video_asset_id");

-- CreateIndex
CREATE INDEX "episodes_series_id_status_sequence_index_idx" ON "episodes"("series_id", "status", "sequence_index");

-- CreateIndex
CREATE INDEX "episodes_status_publish_at_idx" ON "episodes"("status", "publish_at");

-- CreateIndex
CREATE INDEX "episodes_status_published_at_idx" ON "episodes"("status", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "episodes_series_id_kind_season_number_episode_number_key" ON "episodes"("series_id", "kind", "season_number", "episode_number");

-- CreateIndex
CREATE UNIQUE INDEX "episode_translations_episode_id_language_code_key" ON "episode_translations"("episode_id", "language_code");

-- CreateIndex
CREATE INDEX "media_assets_content_sha256_idx" ON "media_assets"("content_sha256");

-- CreateIndex
CREATE INDEX "media_assets_project_id_kind_idx" ON "media_assets"("project_id", "kind");

-- CreateIndex
CREATE INDEX "media_assets_status_created_at_idx" ON "media_assets"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_bucket_object_key_key" ON "media_assets"("bucket", "object_key");

-- CreateIndex
CREATE INDEX "episode_assets_episode_id_role_is_current_idx" ON "episode_assets"("episode_id", "role", "is_current");

-- CreateIndex
CREATE UNIQUE INDEX "episode_assets_episode_id_asset_id_role_key" ON "episode_assets"("episode_id", "asset_id", "role");

-- CreateIndex
CREATE INDEX "video_assets_status_idx" ON "video_assets"("status");

-- CreateIndex
CREATE UNIQUE INDEX "video_assets_episode_id_encode_version_key" ON "video_assets"("episode_id", "encode_version");

-- CreateIndex
CREATE UNIQUE INDEX "video_renditions_video_asset_id_height_key" ON "video_renditions"("video_asset_id", "height");

-- CreateIndex
CREATE INDEX "audio_tracks_episode_id_state_idx" ON "audio_tracks"("episode_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "audio_tracks_episode_id_language_code_kind_version_key" ON "audio_tracks"("episode_id", "language_code", "kind", "version");

-- CreateIndex
CREATE INDEX "subtitle_tracks_episode_id_state_idx" ON "subtitle_tracks"("episode_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "subtitle_tracks_episode_id_language_code_kind_version_key" ON "subtitle_tracks"("episode_id", "language_code", "kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "render_jobs_idempotency_key_key" ON "render_jobs"("idempotency_key");

-- CreateIndex
CREATE INDEX "render_jobs_status_priority_queued_at_idx" ON "render_jobs"("status", "priority", "queued_at");

-- CreateIndex
CREATE INDEX "render_jobs_episode_id_kind_idx" ON "render_jobs"("episode_id", "kind");

-- CreateIndex
CREATE INDEX "qc_reports_episode_id_created_at_idx" ON "qc_reports"("episode_id", "created_at");

-- CreateIndex
CREATE INDEX "qc_reports_video_asset_id_idx" ON "qc_reports"("video_asset_id");

-- CreateIndex
CREATE INDEX "watch_progress_user_id_updated_at_idx" ON "watch_progress"("user_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "watch_progress_guest_session_id_updated_at_idx" ON "watch_progress"("guest_session_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "watch_progress_user_id_series_id_idx" ON "watch_progress"("user_id", "series_id");

-- CreateIndex
CREATE INDEX "watch_progress_episode_id_completed_idx" ON "watch_progress"("episode_id", "completed");

-- CreateIndex
CREATE UNIQUE INDEX "watch_progress_user_id_episode_id_key" ON "watch_progress"("user_id", "episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "watch_progress_guest_session_id_episode_id_key" ON "watch_progress"("guest_session_id", "episode_id");

-- CreateIndex
CREATE INDEX "watch_history_user_id_started_at_idx" ON "watch_history"("user_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "watch_history_guest_session_id_started_at_idx" ON "watch_history"("guest_session_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "watch_history_episode_id_started_at_idx" ON "watch_history"("episode_id", "started_at");

-- CreateIndex
CREATE INDEX "watch_history_series_id_valid_view_at_idx" ON "watch_history"("series_id", "valid_view_at");

-- CreateIndex
CREATE UNIQUE INDEX "playback_sessions_token_jti_key" ON "playback_sessions"("token_jti");

-- CreateIndex
CREATE INDEX "playback_sessions_user_id_lease_expires_at_idx" ON "playback_sessions"("user_id", "lease_expires_at");

-- CreateIndex
CREATE INDEX "playback_sessions_guest_session_id_idx" ON "playback_sessions"("guest_session_id");

-- CreateIndex
CREATE INDEX "playback_sessions_episode_id_issued_at_idx" ON "playback_sessions"("episode_id", "issued_at");

-- CreateIndex
CREATE INDEX "playback_sessions_issued_at_idx" ON "playback_sessions"("issued_at");

-- CreateIndex
CREATE INDEX "favorites_series_id_idx" ON "favorites"("series_id");

-- CreateIndex
CREATE INDEX "favorites_user_id_created_at_idx" ON "favorites"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "favorites_user_id_series_id_key" ON "favorites"("user_id", "series_id");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_guest_session_id_series_id_key" ON "favorites"("guest_session_id", "series_id");

-- CreateIndex
CREATE INDEX "likes_episode_id_idx" ON "likes"("episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "likes_user_id_episode_id_key" ON "likes"("user_id", "episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "likes_guest_session_id_episode_id_key" ON "likes"("guest_session_id", "episode_id");

-- CreateIndex
CREATE INDEX "follows_series_id_notify_new_episodes_idx" ON "follows"("series_id", "notify_new_episodes");

-- CreateIndex
CREATE UNIQUE INDEX "follows_user_id_series_id_key" ON "follows"("user_id", "series_id");

-- CreateIndex
CREATE INDEX "comments_episode_id_status_created_at_idx" ON "comments"("episode_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "comments_user_id_idx" ON "comments"("user_id");

-- CreateIndex
CREATE INDEX "feed_feedback_user_id_kind_created_at_idx" ON "feed_feedback"("user_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "feed_feedback_guest_session_id_kind_created_at_idx" ON "feed_feedback"("guest_session_id", "kind", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_genre_affinities_user_id_genre_id_key" ON "user_genre_affinities"("user_id", "genre_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_genre_affinities_guest_session_id_genre_id_key" ON "user_genre_affinities"("guest_session_id", "genre_id");

-- CreateIndex
CREATE UNIQUE INDEX "coin_wallets_user_id_key" ON "coin_wallets"("user_id");

-- CreateIndex
CREATE INDEX "coin_lots_wallet_id_bucket_expires_at_created_at_idx" ON "coin_lots"("wallet_id", "bucket", "expires_at", "created_at");

-- CreateIndex
CREATE INDEX "coin_lots_payment_id_idx" ON "coin_lots"("payment_id");

-- CreateIndex
CREATE INDEX "coin_lots_expires_at_idx" ON "coin_lots"("expires_at");

-- CreateIndex
CREATE INDEX "coin_operations_wallet_id_created_at_idx" ON "coin_operations"("wallet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "coin_operations_user_id_operation_type_idempotency_key_key" ON "coin_operations"("user_id", "operation_type", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "coin_transactions_reversed_entry_id_key" ON "coin_transactions"("reversed_entry_id");

-- CreateIndex
CREATE INDEX "coin_transactions_wallet_id_bucket_seq_idx" ON "coin_transactions"("wallet_id", "bucket", "seq");

-- CreateIndex
CREATE INDEX "coin_transactions_user_id_created_at_idx" ON "coin_transactions"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "coin_transactions_lot_id_idx" ON "coin_transactions"("lot_id");

-- CreateIndex
CREATE INDEX "coin_transactions_type_created_at_idx" ON "coin_transactions"("type", "created_at");

-- CreateIndex
CREATE INDEX "coin_transactions_payment_id_idx" ON "coin_transactions"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "coin_transactions_wallet_id_seq_key" ON "coin_transactions"("wallet_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "coin_transactions_operation_id_lot_id_type_key" ON "coin_transactions"("operation_id", "lot_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_debt_ledger_idempotency_key_key" ON "wallet_debt_ledger"("idempotency_key");

-- CreateIndex
CREATE INDEX "wallet_debt_ledger_wallet_id_created_at_idx" ON "wallet_debt_ledger"("wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "episode_unlocks_episode_id_idx" ON "episode_unlocks"("episode_id");

-- CreateIndex
CREATE INDEX "episode_unlocks_user_id_series_id_idx" ON "episode_unlocks"("user_id", "series_id");

-- CreateIndex
CREATE UNIQUE INDEX "episode_unlocks_user_id_episode_id_key" ON "episode_unlocks"("user_id", "episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_grants_guest_session_id_episode_id_key" ON "guest_grants"("guest_session_id", "episode_id");

-- CreateIndex
CREATE INDEX "access_grants_user_id_scope_idx" ON "access_grants"("user_id", "scope");

-- CreateIndex
CREATE INDEX "access_grants_episode_id_idx" ON "access_grants"("episode_id");

-- CreateIndex
CREATE INDEX "access_grants_series_id_idx" ON "access_grants"("series_id");

-- CreateIndex
CREATE INDEX "promotions_type_status_starts_at_ends_at_idx" ON "promotions"("type", "status", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "promotion_targets_episode_id_idx" ON "promotion_targets"("episode_id");

-- CreateIndex
CREATE INDEX "promotion_targets_series_id_idx" ON "promotion_targets"("series_id");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_targets_promotion_id_series_id_episode_id_key" ON "promotion_targets"("promotion_id", "series_id", "episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

-- CreateIndex
CREATE INDEX "promo_codes_promotion_id_idx" ON "promo_codes"("promotion_id");

-- CreateIndex
CREATE INDEX "promo_redemptions_promotion_id_idx" ON "promo_redemptions"("promotion_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_user_id_promo_code_id_key" ON "promo_redemptions"("user_id", "promo_code_id");

-- CreateIndex
CREATE INDEX "promo_redemption_attempts_user_id_created_at_idx" ON "promo_redemption_attempts"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referee_user_id_key" ON "referrals"("referee_user_id");

-- CreateIndex
CREATE INDEX "referrals_referrer_user_id_status_qualified_at_idx" ON "referrals"("referrer_user_id", "status", "qualified_at");

-- CreateIndex
CREATE INDEX "daily_check_ins_user_id_claimed_at_idx" ON "daily_check_ins"("user_id", "claimed_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "daily_check_ins_user_id_reward_day_key" ON "daily_check_ins"("user_id", "reward_day");

-- CreateIndex
CREATE UNIQUE INDEX "daily_check_ins_device_id_reward_day_key" ON "daily_check_ins"("device_id", "reward_day");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_code_key" ON "tasks"("code");

-- CreateIndex
CREATE INDEX "tasks_is_active_active_from_idx" ON "tasks"("is_active", "active_from");

-- CreateIndex
CREATE INDEX "task_completions_user_id_status_idx" ON "task_completions"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "task_completions_user_id_task_id_period_key_key" ON "task_completions"("user_id", "task_id", "period_key");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_operation_id_key" ON "rewards"("operation_id");

-- CreateIndex
CREATE INDEX "rewards_user_id_reward_day_source_idx" ON "rewards"("user_id", "reward_day", "source");

-- CreateIndex
CREATE INDEX "rewards_status_created_at_idx" ON "rewards"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_source_source_ref_key" ON "rewards"("source", "source_ref");

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_key_platform_network_key" ON "ad_placements"("key", "platform", "network");

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_network_ad_unit_id_key" ON "ad_placements"("network", "ad_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "ad_policy_rules_format_country_code_rule_type_key" ON "ad_policy_rules"("format", "country_code", "rule_type");

-- CreateIndex
CREATE INDEX "ad_sessions_user_id_created_at_idx" ON "ad_sessions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ad_sessions_device_id_created_at_idx" ON "ad_sessions"("device_id", "created_at");

-- CreateIndex
CREATE INDEX "ad_sessions_status_expires_at_idx" ON "ad_sessions"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "ad_sessions_network_provider_transaction_id_key" ON "ad_sessions"("network", "provider_transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "rewarded_unlock_policies_version_key" ON "rewarded_unlock_policies"("version");

-- CreateIndex
CREATE INDEX "rewarded_unlock_policies_country_code_platform_idx" ON "rewarded_unlock_policies"("country_code", "platform");

-- CreateIndex
CREATE INDEX "daily_reward_counters_reward_day_idx" ON "daily_reward_counters"("reward_day");

-- CreateIndex
CREATE UNIQUE INDEX "daily_reward_counters_user_id_reward_day_key" ON "daily_reward_counters"("user_id", "reward_day");

-- CreateIndex
CREATE UNIQUE INDEX "rewarded_unlocks_ad_session_id_key" ON "rewarded_unlocks"("ad_session_id");

-- CreateIndex
CREATE INDEX "rewarded_unlocks_user_id_created_at_idx" ON "rewarded_unlocks"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "rewarded_unlocks_created_at_status_idx" ON "rewarded_unlocks"("created_at", "status");

-- CreateIndex
CREATE INDEX "rewarded_unlocks_series_id_unlocked_at_idx" ON "rewarded_unlocks"("series_id", "unlocked_at");

-- CreateIndex
CREATE INDEX "rewarded_unlocks_requested_episode_id_idx" ON "rewarded_unlocks"("requested_episode_id");

-- CreateIndex
CREATE UNIQUE INDEX "rewarded_unlocks_user_id_idempotency_key_key" ON "rewarded_unlocks"("user_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "ad_providers_platform_network_key" ON "ad_providers"("platform", "network");

-- CreateIndex
CREATE INDEX "advertising_events_occurred_at_idx" ON "advertising_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "advertising_events_ad_session_id_idx" ON "advertising_events"("ad_session_id");

-- CreateIndex
CREATE INDEX "advertising_events_event_type_occurred_at_idx" ON "advertising_events"("event_type", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_revenue_daily_date_idx" ON "ad_revenue_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ad_revenue_daily_date_network_ad_unit_id_country_code_key" ON "ad_revenue_daily"("date", "network", "ad_unit_id", "country_code");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

-- CreateIndex
CREATE INDEX "plan_content_items_series_id_idx" ON "plan_content_items"("series_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_content_items_plan_id_series_id_key" ON "plan_content_items"("plan_id", "series_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_content_items_plan_id_genre_id_key" ON "plan_content_items"("plan_id", "genre_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_content_items_plan_id_collection_id_key" ON "plan_content_items"("plan_id", "collection_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- CreateIndex
CREATE INDEX "products_type_is_active_sort_order_idx" ON "products"("type", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "product_store_skus_product_id_idx" ON "product_store_skus"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_store_skus_store_store_product_id_base_plan_id_offe_key" ON "product_store_skus"("store", "store_product_id", "base_plan_id", "offer_id");

-- CreateIndex
CREATE INDEX "price_points_product_id_store_is_active_idx" ON "price_points"("product_id", "store", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "price_points_product_id_store_country_code_currency_effecti_key" ON "price_points"("product_id", "store", "country_code", "currency", "effective_from");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "payments_subscription_id_idx" ON "payments"("subscription_id");

-- CreateIndex
CREATE INDEX "payments_purchased_at_idx" ON "payments"("purchased_at");

-- CreateIndex
CREATE INDEX "payments_settlement_status_captured_at_idx" ON "payments"("settlement_status", "captured_at");

-- CreateIndex
CREATE INDEX "payments_provider_reference_idx" ON "payments"("provider_reference");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_provider_key_provider_transaction_id_key" ON "payments"("provider", "provider_key", "provider_transaction_id");

-- CreateIndex
CREATE INDEX "refunds_payment_id_idx" ON "refunds"("payment_id");

-- CreateIndex
CREATE INDEX "refunds_occurred_at_idx" ON "refunds"("occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_provider_key_provider_refund_id_key" ON "refunds"("provider", "provider_key", "provider_refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_superseded_by_id_key" ON "subscriptions"("superseded_by_id");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_status_idx" ON "subscriptions"("user_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_status_current_period_end_idx" ON "subscriptions"("status", "current_period_end");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_provider_key_provider_subscription_i_key" ON "subscriptions"("provider", "provider_key", "provider_subscription_id");

-- CreateIndex
CREATE INDEX "entitlements_user_id_state_access_until_idx" ON "entitlements"("user_id", "state", "access_until");

-- CreateIndex
CREATE INDEX "entitlements_subscription_id_idx" ON "entitlements"("subscription_id");

-- CreateIndex
CREATE INDEX "entitlements_state_access_until_idx" ON "entitlements"("state", "access_until");

-- CreateIndex
CREATE INDEX "entitlement_events_entitlement_id_created_at_idx" ON "entitlement_events"("entitlement_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_providers_key_key" ON "payment_providers"("key");

-- CreateIndex
CREATE UNIQUE INDEX "payment_routes_country_code_platform_product_type_provider__key" ON "payment_routes"("country_code", "platform", "product_type", "provider_id");

-- CreateIndex
CREATE INDEX "integration_credentials_integration_key_idx" ON "integration_credentials"("integration_key");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_merchant_reference_key" ON "checkout_sessions"("merchant_reference");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_payment_id_key" ON "checkout_sessions"("payment_id");

-- CreateIndex
CREATE INDEX "checkout_sessions_status_expires_at_idx" ON "checkout_sessions"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_user_id_idempotency_key_key" ON "checkout_sessions"("user_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_provider_provider_key_provider_session_id_key" ON "checkout_sessions"("provider", "provider_key", "provider_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_dedupe_key_key" ON "payment_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "payment_events_payment_id_occurred_at_idx" ON "payment_events"("payment_id", "occurred_at");

-- CreateIndex
CREATE INDEX "saved_payment_methods_user_id_idx" ON "saved_payment_methods"("user_id");

-- CreateIndex
CREATE INDEX "webhook_events_source_received_at_idx" ON "webhook_events"("source", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_source_provider_key_provider_event_id_key" ON "webhook_events"("source", "provider_key", "provider_event_id");

-- CreateIndex
CREATE INDEX "webhook_event_states_status_next_attempt_at_idx" ON "webhook_event_states"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "fx_rates_rate_date_currency_key" ON "fx_rates"("rate_date", "currency");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_scheduled_for_idx" ON "notification_deliveries"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "notification_deliveries_notification_id_idx" ON "notification_deliveries"("notification_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_key" ON "push_tokens"("token");

-- CreateIndex
CREATE INDEX "push_tokens_user_id_idx" ON "push_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_category_key" ON "notification_preferences"("user_id", "category");

-- CreateIndex
CREATE INDEX "notification_campaigns_status_scheduled_at_idx" ON "notification_campaigns"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "reports_status_priority_sla_due_at_idx" ON "reports"("status", "priority", "sla_due_at");

-- CreateIndex
CREATE INDEX "reports_reporter_user_id_created_at_idx" ON "reports"("reporter_user_id", "created_at");

-- CreateIndex
CREATE INDEX "reports_episode_id_idx" ON "reports"("episode_id");

-- CreateIndex
CREATE INDEX "moderation_cases_status_priority_sla_due_at_idx" ON "moderation_cases"("status", "priority", "sla_due_at");

-- CreateIndex
CREATE INDEX "moderation_cases_assigned_to_id_status_idx" ON "moderation_cases"("assigned_to_id", "status");

-- CreateIndex
CREATE INDEX "moderation_actions_case_id_idx" ON "moderation_actions"("case_id");

-- CreateIndex
CREATE INDEX "moderation_appeals_status_created_at_idx" ON "moderation_appeals"("status", "created_at");

-- CreateIndex
CREATE INDEX "copyright_records_media_asset_id_idx" ON "copyright_records"("media_asset_id");

-- CreateIndex
CREATE INDEX "copyright_records_episode_id_idx" ON "copyright_records"("episode_id");

-- CreateIndex
CREATE INDEX "copyright_records_series_id_idx" ON "copyright_records"("series_id");

-- CreateIndex
CREATE INDEX "copyright_records_ends_at_idx" ON "copyright_records"("ends_at");

-- CreateIndex
CREATE INDEX "copyright_notices_status_received_at_idx" ON "copyright_notices"("status", "received_at");

-- CreateIndex
CREATE INDEX "copyright_strikes_user_id_expires_at_idx" ON "copyright_strikes"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "copyright_strikes_user_id_notice_id_key" ON "copyright_strikes"("user_id", "notice_id");

-- CreateIndex
CREATE INDEX "voice_consents_status_idx" ON "voice_consents"("status");

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_reference_key" ON "support_tickets"("reference");

-- CreateIndex
CREATE INDEX "support_tickets_status_category_created_at_idx" ON "support_tickets"("status", "category", "created_at");

-- CreateIndex
CREATE INDEX "support_tickets_user_id_idx" ON "support_tickets"("user_id");

-- CreateIndex
CREATE INDEX "support_ticket_messages_ticket_id_created_at_idx" ON "support_ticket_messages"("ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "risk_flags_user_id_kind_status_idx" ON "risk_flags"("user_id", "kind", "status");

-- CreateIndex
CREATE INDEX "risk_flags_status_created_at_idx" ON "risk_flags"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "audit_logs_seq_key" ON "audit_logs"("seq");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_occurred_at_idx" ON "audit_logs"("actor_user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_occurred_at_idx" ON "audit_logs"("action", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_occurred_at_idx" ON "audit_logs" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "approvals_status_expires_at_idx" ON "approvals"("status", "expires_at");

-- CreateIndex
CREATE INDEX "approvals_requested_by_id_idx" ON "approvals"("requested_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "ranking_configs_version_key" ON "ranking_configs"("version");

-- CreateIndex
CREATE INDEX "reconciliation_runs_kind_started_at_idx" ON "reconciliation_runs"("kind", "started_at");

-- CreateIndex
CREATE INDEX "expense_records_incurred_on_category_idx" ON "expense_records"("incurred_on", "category");

-- CreateIndex
CREATE INDEX "expense_records_project_id_incurred_on_idx" ON "expense_records"("project_id", "incurred_on");

-- CreateIndex
CREATE INDEX "expense_records_campaign_id_incurred_on_idx" ON "expense_records"("campaign_id", "incurred_on");

-- CreateIndex
CREATE INDEX "finance_imports_kind_created_at_idx" ON "finance_imports"("kind", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "finance_imports_kind_source_key_content_sha256_key" ON "finance_imports"("kind", "source_key", "content_sha256");

-- CreateIndex
CREATE INDEX "provider_settlements_status_payout_expected_on_idx" ON "provider_settlements"("status", "payout_expected_on");

-- CreateIndex
CREATE INDEX "provider_settlements_period_end_idx" ON "provider_settlements"("period_end");

-- CreateIndex
CREATE UNIQUE INDEX "provider_settlements_source_type_source_key_settlement_ref_key" ON "provider_settlements"("source_type", "source_key", "settlement_ref");

-- CreateIndex
CREATE INDEX "provider_settlement_lines_payment_id_idx" ON "provider_settlement_lines"("payment_id");

-- CreateIndex
CREATE INDEX "provider_settlement_lines_refund_id_idx" ON "provider_settlement_lines"("refund_id");

-- CreateIndex
CREATE INDEX "provider_settlement_lines_match_status_idx" ON "provider_settlement_lines"("match_status");

-- CreateIndex
CREATE UNIQUE INDEX "provider_settlement_lines_settlement_id_line_no_key" ON "provider_settlement_lines"("settlement_id", "line_no");

-- CreateIndex
CREATE INDEX "bank_statement_lines_booked_on_idx" ON "bank_statement_lines"("booked_on");

-- CreateIndex
CREATE INDEX "bank_statement_lines_match_status_booked_on_idx" ON "bank_statement_lines"("match_status", "booked_on");

-- CreateIndex
CREATE INDEX "bank_statement_lines_settlement_id_idx" ON "bank_statement_lines"("settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_account_label_bank_reference_key" ON "bank_statement_lines"("account_label", "bank_reference");

-- CreateIndex
CREATE UNIQUE INDEX "tax_rates_country_code_kind_effective_from_key" ON "tax_rates"("country_code", "kind", "effective_from");

-- CreateIndex
CREATE INDEX "staff_exports_report_created_at_idx" ON "staff_exports"("report", "created_at");

-- CreateIndex
CREATE INDEX "staff_exports_status_expires_at_idx" ON "staff_exports"("status", "expires_at");

-- CreateIndex
CREATE INDEX "staff_exports_schedule_id_idx" ON "staff_exports"("schedule_id");

-- CreateIndex
CREATE INDEX "report_schedules_is_active_next_run_at_idx" ON "report_schedules"("is_active", "next_run_at");

-- CreateIndex
CREATE INDEX "analytics_events_occurred_at_idx" ON "analytics_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "analytics_events_event_name_occurred_at_idx" ON "analytics_events"("event_name", "occurred_at");

-- CreateIndex
CREATE INDEX "analytics_events_user_id_occurred_at_idx" ON "analytics_events"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "analytics_events_episode_id_event_name_occurred_at_idx" ON "analytics_events"("episode_id", "event_name", "occurred_at");

-- CreateIndex
CREATE INDEX "analytics_daily_metrics_metric_date_idx" ON "analytics_daily_metrics"("metric", "date");

-- CreateIndex
CREATE UNIQUE INDEX "analytics_daily_metrics_date_metric_dimensions_key_is_test__key" ON "analytics_daily_metrics"("date", "metric", "dimensions_key", "is_test", "basis");

-- CreateIndex
CREATE INDEX "series_stats_daily_date_idx" ON "series_stats_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "series_stats_daily_series_id_date_key" ON "series_stats_daily"("series_id", "date");

-- CreateIndex
CREATE INDEX "episode_stats_daily_series_id_date_idx" ON "episode_stats_daily"("series_id", "date");

-- CreateIndex
CREATE INDEX "episode_stats_daily_date_idx" ON "episode_stats_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "episode_stats_daily_episode_id_date_key" ON "episode_stats_daily"("episode_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ai_providers_key_key" ON "ai_providers"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ai_safety_terms_list_normalized_term_key" ON "ai_safety_terms"("list", "normalized_term");

-- CreateIndex
CREATE INDEX "provider_credentials_provider_id_status_idx" ON "provider_credentials"("provider_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ai_models_key_key" ON "ai_models"("key");

-- CreateIndex
CREATE INDEX "ai_models_modality_is_enabled_lifecycle_idx" ON "ai_models"("modality", "is_enabled", "lifecycle");

-- CreateIndex
CREATE UNIQUE INDEX "ai_models_provider_id_provider_model_id_version_key" ON "ai_models"("provider_id", "provider_model_id", "version");

-- CreateIndex
CREATE INDEX "ai_model_prices_model_id_effective_from_idx" ON "ai_model_prices"("model_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "ai_model_prices_model_id_price_version_unit_conditions_key_key" ON "ai_model_prices"("model_id", "price_version", "unit", "conditions_key");

-- CreateIndex
CREATE INDEX "ai_configurations_task_type_scope_idx" ON "ai_configurations"("task_type", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "ai_configuration_fallbacks_configuration_id_position_key" ON "ai_configuration_fallbacks"("configuration_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ai_configuration_fallbacks_configuration_id_model_id_key" ON "ai_configuration_fallbacks"("configuration_id", "model_id");

-- CreateIndex
CREATE UNIQUE INDEX "prompt_templates_key_key" ON "prompt_templates"("key");

-- CreateIndex
CREATE UNIQUE INDEX "prompt_template_versions_template_id_version_key" ON "prompt_template_versions"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ai_budgets_scope_key_key" ON "ai_budgets"("scope_key");

-- CreateIndex
CREATE INDEX "ai_budgets_scope_period_start_idx" ON "ai_budgets"("scope", "period_start");

-- CreateIndex
CREATE INDEX "ai_budget_reservations_job_id_idx" ON "ai_budget_reservations"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_budget_reservations_budget_id_job_id_attempt_no_key" ON "ai_budget_reservations"("budget_id", "job_id", "attempt_no");

-- CreateIndex
CREATE UNIQUE INDEX "generation_jobs_idempotency_key_key" ON "generation_jobs"("idempotency_key");

-- CreateIndex
CREATE INDEX "generation_jobs_status_priority_queued_at_idx" ON "generation_jobs"("status", "priority", "queued_at");

-- CreateIndex
CREATE INDEX "generation_jobs_project_id_created_at_idx" ON "generation_jobs"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "generation_jobs_scene_id_idx" ON "generation_jobs"("scene_id");

-- CreateIndex
CREATE INDEX "generation_jobs_selected_model_id_created_at_idx" ON "generation_jobs"("selected_model_id", "created_at");

-- CreateIndex
CREATE INDEX "generation_jobs_status_next_attempt_at_idx" ON "generation_jobs"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "generation_attempts_status_last_status_check_at_idx" ON "generation_attempts"("status", "last_status_check_at");

-- CreateIndex
CREATE INDEX "generation_attempts_model_id_created_at_idx" ON "generation_attempts"("model_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "generation_attempts_job_id_attempt_no_key" ON "generation_attempts"("job_id", "attempt_no");

-- CreateIndex
CREATE UNIQUE INDEX "generation_attempts_provider_id_provider_request_id_key" ON "generation_attempts"("provider_id", "provider_request_id");

-- CreateIndex
CREATE INDEX "generation_cost_lines_project_id_created_at_idx" ON "generation_cost_lines"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "generation_cost_lines_episode_id_idx" ON "generation_cost_lines"("episode_id");

-- CreateIndex
CREATE INDEX "generation_cost_lines_model_id_created_at_idx" ON "generation_cost_lines"("model_id", "created_at");

-- CreateIndex
CREATE INDEX "generation_cost_lines_created_at_idx" ON "generation_cost_lines"("created_at");

-- CreateIndex
CREATE INDEX "generation_results_job_id_idx" ON "generation_results"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_projects_series_id_key" ON "production_projects"("series_id");

-- CreateIndex
CREATE INDEX "production_projects_owner_id_status_idx" ON "production_projects"("owner_id", "status");

-- CreateIndex
CREATE INDEX "project_members_user_id_idx" ON "project_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_members_project_id_user_id_key" ON "project_members"("project_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "story_bibles_project_id_key" ON "story_bibles"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "story_bible_versions_bible_id_version_key" ON "story_bible_versions"("bible_id", "version");

-- CreateIndex
CREATE INDEX "episode_summaries_project_id_idx" ON "episode_summaries"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "episode_summaries_episode_id_version_key" ON "episode_summaries"("episode_id", "version");

-- CreateIndex
CREATE INDEX "locations_project_id_idx" ON "locations"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "location_references_location_id_asset_id_key" ON "location_references"("location_id", "asset_id");

-- CreateIndex
CREATE INDEX "characters_project_id_idx" ON "characters"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "character_relationships_from_id_to_id_kind_key" ON "character_relationships"("from_id", "to_id", "kind");

-- CreateIndex
CREATE INDEX "character_references_character_id_kind_idx" ON "character_references"("character_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "character_references_character_id_identity_version_id_asset_key" ON "character_references"("character_id", "identity_version_id", "asset_id");

-- CreateIndex
CREATE INDEX "character_provider_assets_expires_at_idx" ON "character_provider_assets"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "character_provider_assets_character_id_provider_id_asset_ty_key" ON "character_provider_assets"("character_id", "provider_id", "asset_type", "provider_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "voice_profiles_provider_id_provider_voice_id_key" ON "voice_profiles"("provider_id", "provider_voice_id");

-- CreateIndex
CREATE UNIQUE INDEX "character_voice_assignments_character_id_language_code_vers_key" ON "character_voice_assignments"("character_id", "language_code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "scripts_episode_id_key" ON "scripts"("episode_id");

-- CreateIndex
CREATE INDEX "scripts_project_id_idx" ON "scripts"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "script_versions_script_id_version_key" ON "script_versions"("script_id", "version");

-- CreateIndex
CREATE INDEX "scenes_episode_id_status_idx" ON "scenes"("episode_id", "status");

-- CreateIndex
CREATE INDEX "scenes_project_id_idx" ON "scenes"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "scenes_script_version_id_scene_number_key" ON "scenes"("script_version_id", "scene_number");

-- CreateIndex
CREATE INDEX "scene_characters_character_id_idx" ON "scene_characters"("character_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_references_scene_id_asset_id_kind_key" ON "scene_references"("scene_id", "asset_id", "kind");

-- CreateIndex
CREATE INDEX "dialogue_lines_scene_id_idx" ON "dialogue_lines"("scene_id");

-- CreateIndex
CREATE UNIQUE INDEX "dialogue_lines_script_version_id_line_no_key" ON "dialogue_lines"("script_version_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "shots_scene_id_shot_number_key" ON "shots"("scene_id", "shot_number");

-- CreateIndex
CREATE UNIQUE INDEX "shot_references_shot_id_asset_id_kind_key" ON "shot_references"("shot_id", "asset_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "storyboards_episode_id_version_key" ON "storyboards"("episode_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "storyboard_frames_storyboard_id_position_key" ON "storyboard_frames"("storyboard_id", "position");

-- CreateIndex
CREATE INDEX "production_stage_runs_project_id_stage_state_idx" ON "production_stage_runs"("project_id", "stage", "state");

-- CreateIndex
CREATE INDEX "production_stage_runs_episode_id_stage_idx" ON "production_stage_runs"("episode_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "production_stage_runs_stage_subject_key_attempt_key" ON "production_stage_runs"("stage", "subject_key", "attempt");

-- CreateIndex
CREATE INDEX "gate_approvals_artifact_type_artifact_id_gate_idx" ON "gate_approvals"("artifact_type", "artifact_id", "gate");

-- CreateIndex
CREATE INDEX "gate_approvals_episode_id_gate_idx" ON "gate_approvals"("episode_id", "gate");

-- CreateIndex
CREATE UNIQUE INDEX "rights_checklists_episode_id_version_key" ON "rights_checklists"("episode_id", "version");

-- CreateIndex
CREATE INDEX "studio_comments_entity_type_entity_id_idx" ON "studio_comments"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "studio_comments_project_id_created_at_idx" ON "studio_comments"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "localization_jobs_episode_id_target_language_code_status_idx" ON "localization_jobs"("episode_id", "target_language_code", "status");

-- CreateIndex
CREATE INDEX "localization_jobs_status_created_at_idx" ON "localization_jobs"("status", "created_at");

-- CreateIndex
CREATE INDEX "translations_episode_id_language_code_idx" ON "translations"("episode_id", "language_code");

-- CreateIndex
CREATE UNIQUE INDEX "translations_dialogue_line_id_language_code_version_key" ON "translations"("dialogue_line_id", "language_code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "glossary_terms_series_id_language_code_source_term_key" ON "glossary_terms"("series_id", "language_code", "source_term");

-- CreateIndex
CREATE INDEX "localization_auto_publish_policies_series_id_language_code__idx" ON "localization_auto_publish_policies"("series_id", "language_code", "track_type");

-- CreateIndex
CREATE INDEX "security_events_account_key_hash_occurred_at_idx" ON "security_events"("account_key_hash", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_ip_hash_occurred_at_idx" ON "security_events"("ip_hash", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_user_id_occurred_at_idx" ON "security_events"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_type_occurred_at_idx" ON "security_events"("type", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_occurred_at_idx" ON "security_events" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "upload_scans_asset_id_scanned_at_idx" ON "upload_scans"("asset_id", "scanned_at");

-- CreateIndex
CREATE INDEX "reconciliation_items_status_created_at_idx" ON "reconciliation_items"("status", "created_at");

-- CreateIndex
CREATE INDEX "reconciliation_items_run_id_idx" ON "reconciliation_items"("run_id");

-- CreateIndex
CREATE INDEX "dead_letter_jobs_status_created_at_idx" ON "dead_letter_jobs"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "dead_letter_jobs_queue_boss_job_id_key" ON "dead_letter_jobs"("queue", "boss_job_id");

-- CreateIndex
CREATE INDEX "metric_samples_metric_sampled_at_idx" ON "metric_samples"("metric", "sampled_at");

-- CreateIndex
CREATE UNIQUE INDEX "metric_samples_metric_dimensions_key_sampled_at_is_test_key" ON "metric_samples"("metric", "dimensions_key", "sampled_at", "is_test");

-- CreateIndex
CREATE INDEX "seo_pages_review_state_content_changed_at_idx" ON "seo_pages"("review_state", "content_changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "seo_pages_entity_type_entity_key_language_code_key" ON "seo_pages"("entity_type", "entity_key", "language_code");

-- CreateIndex
CREATE UNIQUE INDEX "seo_pages_entity_type_language_code_slug_key" ON "seo_pages"("entity_type", "language_code", "slug");

-- CreateIndex
CREATE INDEX "slug_redirects_seo_page_id_idx" ON "slug_redirects"("seo_page_id");

-- CreateIndex
CREATE INDEX "editorial_pages_kind_status_published_at_idx" ON "editorial_pages"("kind", "status", "published_at");

-- CreateIndex
CREATE INDEX "search_performance_daily_seo_page_id_date_idx" ON "search_performance_daily"("seo_page_id", "date");

-- CreateIndex
CREATE INDEX "search_performance_daily_date_idx" ON "search_performance_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "search_performance_daily_source_date_dimensions_key_key" ON "search_performance_daily"("source", "date", "dimensions_key");

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_platform_handle_key" ON "social_accounts"("platform", "handle");

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_platform_external_account_id_key" ON "social_accounts"("platform", "external_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_campaigns_key_key" ON "marketing_campaigns"("key");

-- CreateIndex
CREATE INDEX "marketing_campaigns_status_starts_at_idx" ON "marketing_campaigns"("status", "starts_at");

-- CreateIndex
CREATE INDEX "marketing_campaigns_project_id_idx" ON "marketing_campaigns"("project_id");

-- CreateIndex
CREATE INDEX "marketing_campaigns_series_id_idx" ON "marketing_campaigns"("series_id");

-- CreateIndex
CREATE INDEX "marketing_automation_grants_campaign_id_idx" ON "marketing_automation_grants"("campaign_id");

-- CreateIndex
CREATE INDEX "marketing_automation_grants_social_account_id_idx" ON "marketing_automation_grants"("social_account_id");

-- CreateIndex
CREATE INDEX "marketing_posts_planned_for_idx" ON "marketing_posts"("planned_for");

-- CreateIndex
CREATE INDEX "marketing_posts_campaign_id_idx" ON "marketing_posts"("campaign_id");

-- CreateIndex
CREATE INDEX "marketing_post_variants_post_id_idx" ON "marketing_post_variants"("post_id");

-- CreateIndex
CREATE INDEX "marketing_post_variants_status_scheduled_at_idx" ON "marketing_post_variants"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "marketing_post_variants_social_account_id_scheduled_at_idx" ON "marketing_post_variants"("social_account_id", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_post_variants_platform_external_post_id_key" ON "marketing_post_variants"("platform", "external_post_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_links_code_key" ON "marketing_links"("code");

-- CreateIndex
CREATE INDEX "marketing_links_campaign_id_idx" ON "marketing_links"("campaign_id");

-- CreateIndex
CREATE INDEX "attribution_touches_visitor_key_occurred_at_idx" ON "attribution_touches"("visitor_key", "occurred_at");

-- CreateIndex
CREATE INDEX "attribution_touches_campaign_id_occurred_at_idx" ON "attribution_touches"("campaign_id", "occurred_at");

-- CreateIndex
CREATE INDEX "attribution_touches_link_id_occurred_at_idx" ON "attribution_touches"("link_id", "occurred_at");

-- CreateIndex
CREATE INDEX "attribution_touches_occurred_at_idx" ON "attribution_touches" USING BRIN ("occurred_at");

-- CreateIndex
CREATE INDEX "attribution_conversions_campaign_id_occurred_at_idx" ON "attribution_conversions"("campaign_id", "occurred_at");

-- CreateIndex
CREATE INDEX "attribution_conversions_channel_occurred_at_idx" ON "attribution_conversions"("channel", "occurred_at");

-- CreateIndex
CREATE INDEX "attribution_conversions_user_id_idx" ON "attribution_conversions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "attribution_conversions_type_subject_id_model_key" ON "attribution_conversions"("type", "subject_id", "model");

-- CreateIndex
CREATE INDEX "social_metrics_daily_social_account_id_date_idx" ON "social_metrics_daily"("social_account_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "social_metrics_daily_post_variant_id_date_key" ON "social_metrics_daily"("post_variant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "experiments_key_key" ON "experiments"("key");

-- CreateIndex
CREATE INDEX "experiments_status_started_at_idx" ON "experiments"("status", "started_at");

-- CreateIndex
CREATE INDEX "experiments_campaign_id_idx" ON "experiments"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "experiment_variants_experiment_id_key_key" ON "experiment_variants"("experiment_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "experiment_results_variant_id_date_metric_key" ON "experiment_results"("variant_id", "date", "metric");

-- CreateIndex
CREATE UNIQUE INDEX "character_identity_versions_character_id_version_key" ON "character_identity_versions"("character_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "character_identity_versions_character_id_id_key" ON "character_identity_versions"("character_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "character_outfits_character_id_id_key" ON "character_outfits"("character_id", "id");

-- CreateIndex
CREATE INDEX "character_identity_checks_identity_version_id_created_at_idx" ON "character_identity_checks"("identity_version_id", "created_at");

-- CreateIndex
CREATE INDEX "character_identity_checks_scene_id_idx" ON "character_identity_checks"("scene_id");

-- CreateIndex
CREATE INDEX "character_identity_checks_shot_id_idx" ON "character_identity_checks"("shot_id");

-- CreateIndex
CREATE INDEX "quality_reviews_episode_id_stage_created_at_idx" ON "quality_reviews"("episode_id", "stage", "created_at");

-- CreateIndex
CREATE INDEX "quality_reviews_scene_id_created_at_idx" ON "quality_reviews"("scene_id", "created_at");

-- CreateIndex
CREATE INDEX "quality_reviews_shot_id_created_at_idx" ON "quality_reviews"("shot_id", "created_at");

-- CreateIndex
CREATE INDEX "quality_reviews_benchmark_result_id_idx" ON "quality_reviews"("benchmark_result_id");

-- CreateIndex
CREATE UNIQUE INDEX "benchmark_suites_key_version_key" ON "benchmark_suites"("key", "version");

-- CreateIndex
CREATE UNIQUE INDEX "benchmark_prompts_suite_id_key_key" ON "benchmark_prompts"("suite_id", "key");

-- CreateIndex
CREATE INDEX "benchmark_runs_model_id_started_at_idx" ON "benchmark_runs"("model_id", "started_at");

-- CreateIndex
CREATE INDEX "benchmark_runs_suite_id_started_at_idx" ON "benchmark_runs"("suite_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "benchmark_results_run_id_prompt_id_sample_no_key" ON "benchmark_results"("run_id", "prompt_id", "sample_no");

-- CreateIndex
CREATE INDEX "model_recommendations_task_type_recommended_on_idx" ON "model_recommendations"("task_type", "recommended_on");

-- CreateIndex
CREATE UNIQUE INDEX "brand_kits_project_id_key" ON "brand_kits"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_kit_versions_brand_kit_id_version_key" ON "brand_kit_versions"("brand_kit_id", "version");

-- CreateIndex
CREATE INDEX "brand_assets_status_kind_idx" ON "brand_assets"("status", "kind");

-- CreateIndex
CREATE INDEX "brand_assets_project_id_kind_idx" ON "brand_assets"("project_id", "kind");

-- CreateIndex
CREATE INDEX "brand_assets_campaign_id_idx" ON "brand_assets"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_assets_lineage_id_version_key" ON "brand_assets"("lineage_id", "version");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_token_id_fkey" FOREIGN KEY ("replaced_by_token_id") REFERENCES "refresh_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_sessions" ADD CONSTRAINT "guest_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_sessions" ADD CONSTRAINT "guest_sessions_merged_into_user_id_fkey" FOREIGN KEY ("merged_into_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dev_mailbox" ADD CONSTRAINT "dev_mailbox_outbox_id_fkey" FOREIGN KEY ("outbox_id") REFERENCES "email_outbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_legal_document_id_fkey" FOREIGN KEY ("legal_document_id") REFERENCES "legal_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_export_asset_id_fkey" FOREIGN KEY ("export_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tester_allowlist" ADD CONSTRAINT "tester_allowlist_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genre_translations" ADD CONSTRAINT "genre_translations_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genre_translations" ADD CONSTRAINT "genre_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_genres" ADD CONSTRAINT "series_genres_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_genres" ADD CONSTRAINT "series_genres_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_translations" ADD CONSTRAINT "collection_translations_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_translations" ADD CONSTRAINT "collection_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series" ADD CONSTRAINT "series_original_language_code_fkey" FOREIGN KEY ("original_language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series" ADD CONSTRAINT "series_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series" ADD CONSTRAINT "series_poster_asset_id_fkey" FOREIGN KEY ("poster_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series" ADD CONSTRAINT "series_cover_asset_id_fkey" FOREIGN KEY ("cover_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_translations" ADD CONSTRAINT "series_translations_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_translations" ADD CONSTRAINT "series_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_country_ratings" ADD CONSTRAINT "series_country_ratings_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_bundle_translations" ADD CONSTRAINT "content_bundle_translations_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "content_bundles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_bundle_translations" ADD CONSTRAINT "content_bundle_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_bundle_items" ADD CONSTRAINT "content_bundle_items_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "content_bundles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_bundle_items" ADD CONSTRAINT "content_bundle_items_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "seasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_original_language_code_fkey" FOREIGN KEY ("original_language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_current_video_asset_id_fkey" FOREIGN KEY ("current_video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_poster_asset_id_fkey" FOREIGN KEY ("poster_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_translations" ADD CONSTRAINT "episode_translations_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_translations" ADD CONSTRAINT "episode_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_assets" ADD CONSTRAINT "episode_assets_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_assets" ADD CONSTRAINT "episode_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_assets" ADD CONSTRAINT "episode_assets_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_assets" ADD CONSTRAINT "video_assets_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_assets" ADD CONSTRAINT "video_assets_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_renditions" ADD CONSTRAINT "video_renditions_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_tracks" ADD CONSTRAINT "audio_tracks_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_tracks" ADD CONSTRAINT "audio_tracks_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_tracks" ADD CONSTRAINT "audio_tracks_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_tracks" ADD CONSTRAINT "audio_tracks_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audio_tracks" ADD CONSTRAINT "audio_tracks_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_stage_run_id_fkey" FOREIGN KEY ("stage_run_id") REFERENCES "production_stage_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_audio_track_id_fkey" FOREIGN KEY ("audio_track_id") REFERENCES "audio_tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_subtitle_track_id_fkey" FOREIGN KEY ("subtitle_track_id") REFERENCES "subtitle_tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_reports" ADD CONSTRAINT "qc_reports_render_job_id_fkey" FOREIGN KEY ("render_job_id") REFERENCES "render_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_history" ADD CONSTRAINT "watch_history_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_sessions" ADD CONSTRAINT "playback_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_sessions" ADD CONSTRAINT "playback_sessions_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_sessions" ADD CONSTRAINT "playback_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_sessions" ADD CONSTRAINT "playback_sessions_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playback_sessions" ADD CONSTRAINT "playback_sessions_video_asset_id_fkey" FOREIGN KEY ("video_asset_id") REFERENCES "video_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "likes" ADD CONSTRAINT "likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "likes" ADD CONSTRAINT "likes_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "likes" ADD CONSTRAINT "likes_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "likes" ADD CONSTRAINT "likes_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_feedback" ADD CONSTRAINT "feed_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_feedback" ADD CONSTRAINT "feed_feedback_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_feedback" ADD CONSTRAINT "feed_feedback_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_genre_affinities" ADD CONSTRAINT "user_genre_affinities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_genre_affinities" ADD CONSTRAINT "user_genre_affinities_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_genre_affinities" ADD CONSTRAINT "user_genre_affinities_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_wallets" ADD CONSTRAINT "coin_wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_lots" ADD CONSTRAINT "coin_lots_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "coin_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_lots" ADD CONSTRAINT "coin_lots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_lots" ADD CONSTRAINT "coin_lots_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_lots" ADD CONSTRAINT "coin_lots_origin_lot_id_fkey" FOREIGN KEY ("origin_lot_id") REFERENCES "coin_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_lots" ADD CONSTRAINT "coin_lots_created_by_operation_id_fkey" FOREIGN KEY ("created_by_operation_id") REFERENCES "coin_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_operations" ADD CONSTRAINT "coin_operations_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "coin_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_operations" ADD CONSTRAINT "coin_operations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "coin_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "coin_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "coin_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_reversed_entry_id_fkey" FOREIGN KEY ("reversed_entry_id") REFERENCES "coin_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_episode_unlock_id_fkey" FOREIGN KEY ("episode_unlock_id") REFERENCES "episode_unlocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_debt_ledger" ADD CONSTRAINT "wallet_debt_ledger_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "coin_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_debt_ledger" ADD CONSTRAINT "wallet_debt_ledger_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_debt_ledger" ADD CONSTRAINT "wallet_debt_ledger_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "coin_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_debt_ledger" ADD CONSTRAINT "wallet_debt_ledger_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_unlocks" ADD CONSTRAINT "episode_unlocks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_unlocks" ADD CONSTRAINT "episode_unlocks_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_unlocks" ADD CONSTRAINT "episode_unlocks_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_unlocks" ADD CONSTRAINT "episode_unlocks_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "coin_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_unlocks" ADD CONSTRAINT "episode_unlocks_promo_redemption_id_fkey" FOREIGN KEY ("promo_redemption_id") REFERENCES "promo_redemptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_grants" ADD CONSTRAINT "guest_grants_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_grants" ADD CONSTRAINT "guest_grants_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemption_attempts" ADD CONSTRAINT "promo_redemption_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referee_user_id_fkey" FOREIGN KEY ("referee_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_check_ins" ADD CONSTRAINT "daily_check_ins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_check_ins" ADD CONSTRAINT "daily_check_ins_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_translations" ADD CONSTRAINT "task_translations_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_translations" ADD CONSTRAINT "task_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "ad_placements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sessions" ADD CONSTRAINT "ad_sessions_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "daily_reward_counters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_reward_counters" ADD CONSTRAINT "daily_reward_counters_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "content_bundles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_ad_session_id_fkey" FOREIGN KEY ("ad_session_id") REFERENCES "ad_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "rewarded_unlock_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "daily_reward_counters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plan_translations" ADD CONSTRAINT "subscription_plan_translations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plan_translations" ADD CONSTRAINT "subscription_plan_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_content_items" ADD CONSTRAINT "plan_content_items_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_content_items" ADD CONSTRAINT "plan_content_items_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_content_items" ADD CONSTRAINT "plan_content_items_genre_id_fkey" FOREIGN KEY ("genre_id") REFERENCES "genres"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_content_items" ADD CONSTRAINT "plan_content_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_store_skus" ADD CONSTRAINT "product_store_skus_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_points" ADD CONSTRAINT "price_points_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_clawback_operation_id_fkey" FOREIGN KEY ("clawback_operation_id") REFERENCES "coin_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_superseded_by_id_fkey" FOREIGN KEY ("superseded_by_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_saved_payment_method_id_fkey" FOREIGN KEY ("saved_payment_method_id") REFERENCES "saved_payment_methods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlement_events" ADD CONSTRAINT "entitlement_events_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "entitlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_routes" ADD CONSTRAINT "payment_routes_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "payment_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_payment_methods" ADD CONSTRAINT "saved_payment_methods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_event_states" ADD CONSTRAINT "webhook_event_states_webhook_event_id_fkey" FOREIGN KEY ("webhook_event_id") REFERENCES "webhook_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "notification_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_push_token_id_fkey" FOREIGN KEY ("push_token_id") REFERENCES "push_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_guest_session_id_fkey" FOREIGN KEY ("reporter_guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_moderation_case_id_fkey" FOREIGN KEY ("moderation_case_id") REFERENCES "moderation_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "moderation_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_appeals" ADD CONSTRAINT "moderation_appeals_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "moderation_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_appeals" ADD CONSTRAINT "moderation_appeals_appellant_user_id_fkey" FOREIGN KEY ("appellant_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_records" ADD CONSTRAINT "copyright_records_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_records" ADD CONSTRAINT "copyright_records_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_records" ADD CONSTRAINT "copyright_records_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_records" ADD CONSTRAINT "copyright_records_document_asset_id_fkey" FOREIGN KEY ("document_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_notices" ADD CONSTRAINT "copyright_notices_parent_notice_id_fkey" FOREIGN KEY ("parent_notice_id") REFERENCES "copyright_notices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_notices" ADD CONSTRAINT "copyright_notices_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_notices" ADD CONSTRAINT "copyright_notices_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_notices" ADD CONSTRAINT "copyright_notices_moderation_case_id_fkey" FOREIGN KEY ("moderation_case_id") REFERENCES "moderation_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_strikes" ADD CONSTRAINT "copyright_strikes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copyright_strikes" ADD CONSTRAINT "copyright_strikes_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "copyright_notices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_consents" ADD CONSTRAINT "voice_consents_document_asset_id_fkey" FOREIGN KEY ("document_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "likeness_releases" ADD CONSTRAINT "likeness_releases_document_asset_id_fkey" FOREIGN KEY ("document_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_flags" ADD CONSTRAINT "risk_flags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_records" ADD CONSTRAINT "expense_records_document_asset_id_fkey" FOREIGN KEY ("document_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_imports" ADD CONSTRAINT "finance_imports_file_asset_id_fkey" FOREIGN KEY ("file_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_settlements" ADD CONSTRAINT "provider_settlements_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "finance_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_settlement_lines" ADD CONSTRAINT "provider_settlement_lines_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "provider_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_settlement_lines" ADD CONSTRAINT "provider_settlement_lines_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_settlement_lines" ADD CONSTRAINT "provider_settlement_lines_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "finance_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "provider_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expense_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_exports" ADD CONSTRAINT "staff_exports_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "report_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_stats_daily" ADD CONSTRAINT "series_stats_daily_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_stats_daily" ADD CONSTRAINT "episode_stats_daily_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_models" ADD CONSTRAINT "ai_models_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_model_prices" ADD CONSTRAINT "ai_model_prices_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_model_circuits" ADD CONSTRAINT "ai_model_circuits_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_configurations" ADD CONSTRAINT "ai_configurations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_configurations" ADD CONSTRAINT "ai_configurations_default_model_id_fkey" FOREIGN KEY ("default_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_configuration_fallbacks" ADD CONSTRAINT "ai_configuration_fallbacks_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "ai_configurations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_configuration_fallbacks" ADD CONSTRAINT "ai_configuration_fallbacks_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prompt_template_versions" ADD CONSTRAINT "prompt_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "prompt_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_budgets" ADD CONSTRAINT "ai_budgets_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_budgets" ADD CONSTRAINT "ai_budgets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_budget_reservations" ADD CONSTRAINT "ai_budget_reservations_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "ai_budgets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_budget_reservations" ADD CONSTRAINT "ai_budget_reservations_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "generation_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_shot_id_fkey" FOREIGN KEY ("shot_id") REFERENCES "shots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_stage_run_id_fkey" FOREIGN KEY ("stage_run_id") REFERENCES "production_stage_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "ai_configurations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_selected_model_id_fkey" FOREIGN KEY ("selected_model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_prompt_template_version_id_fkey" FOREIGN KEY ("prompt_template_version_id") REFERENCES "prompt_template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_attempts" ADD CONSTRAINT "generation_attempts_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "generation_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_attempts" ADD CONSTRAINT "generation_attempts_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_attempts" ADD CONSTRAINT "generation_attempts_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_cost_lines" ADD CONSTRAINT "generation_cost_lines_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "generation_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_cost_lines" ADD CONSTRAINT "generation_cost_lines_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "generation_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_cost_lines" ADD CONSTRAINT "generation_cost_lines_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_cost_lines" ADD CONSTRAINT "generation_cost_lines_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_results" ADD CONSTRAINT "generation_results_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "generation_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_results" ADD CONSTRAINT "generation_results_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "generation_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_results" ADD CONSTRAINT "generation_results_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_projects" ADD CONSTRAINT "production_projects_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_projects" ADD CONSTRAINT "production_projects_original_language_code_fkey" FOREIGN KEY ("original_language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_projects" ADD CONSTRAINT "production_projects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "story_bibles" ADD CONSTRAINT "story_bibles_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "story_bible_versions" ADD CONSTRAINT "story_bible_versions_bible_id_fkey" FOREIGN KEY ("bible_id") REFERENCES "story_bibles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_summaries" ADD CONSTRAINT "episode_summaries_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "episode_summaries" ADD CONSTRAINT "episode_summaries_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_references" ADD CONSTRAINT "location_references_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_references" ADD CONSTRAINT "location_references_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "characters" ADD CONSTRAINT "characters_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "characters" ADD CONSTRAINT "characters_likeness_release_id_fkey" FOREIGN KEY ("likeness_release_id") REFERENCES "likeness_releases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_relationships" ADD CONSTRAINT "character_relationships_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_relationships" ADD CONSTRAINT "character_relationships_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_references" ADD CONSTRAINT "character_references_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_references" ADD CONSTRAINT "character_references_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_references" ADD CONSTRAINT "character_references_generation_result_id_fkey" FOREIGN KEY ("generation_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_references" ADD CONSTRAINT "character_references_character_id_identity_version_id_fkey" FOREIGN KEY ("character_id", "identity_version_id") REFERENCES "character_identity_versions"("character_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_references" ADD CONSTRAINT "character_references_character_id_outfit_id_fkey" FOREIGN KEY ("character_id", "outfit_id") REFERENCES "character_outfits"("character_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_provider_assets" ADD CONSTRAINT "character_provider_assets_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_provider_assets" ADD CONSTRAINT "character_provider_assets_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "voice_consents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_sample_asset_id_fkey" FOREIGN KEY ("sample_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_voice_assignments" ADD CONSTRAINT "character_voice_assignments_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_voice_assignments" ADD CONSTRAINT "character_voice_assignments_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_voice_assignments" ADD CONSTRAINT "character_voice_assignments_voice_profile_id_fkey" FOREIGN KEY ("voice_profile_id") REFERENCES "voice_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scripts" ADD CONSTRAINT "scripts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scripts" ADD CONSTRAINT "scripts_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "scripts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_story_bible_version_id_fkey" FOREIGN KEY ("story_bible_version_id") REFERENCES "story_bible_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_prompt_template_version_id_fkey" FOREIGN KEY ("prompt_template_version_id") REFERENCES "prompt_template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_versions" ADD CONSTRAINT "script_versions_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_script_version_id_fkey" FOREIGN KEY ("script_version_id") REFERENCES "script_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_selected_model_id_fkey" FOREIGN KEY ("selected_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_approved_result_id_fkey" FOREIGN KEY ("approved_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_characters" ADD CONSTRAINT "scene_characters_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_characters" ADD CONSTRAINT "scene_characters_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_characters" ADD CONSTRAINT "scene_characters_character_id_identity_version_id_fkey" FOREIGN KEY ("character_id", "identity_version_id") REFERENCES "character_identity_versions"("character_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_characters" ADD CONSTRAINT "scene_characters_character_id_outfit_id_fkey" FOREIGN KEY ("character_id", "outfit_id") REFERENCES "character_outfits"("character_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_references" ADD CONSTRAINT "scene_references_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_references" ADD CONSTRAINT "scene_references_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dialogue_lines" ADD CONSTRAINT "dialogue_lines_script_version_id_fkey" FOREIGN KEY ("script_version_id") REFERENCES "script_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dialogue_lines" ADD CONSTRAINT "dialogue_lines_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dialogue_lines" ADD CONSTRAINT "dialogue_lines_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shots" ADD CONSTRAINT "shots_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shots" ADD CONSTRAINT "shots_selected_model_id_fkey" FOREIGN KEY ("selected_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shots" ADD CONSTRAINT "shots_selected_result_id_fkey" FOREIGN KEY ("selected_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shot_references" ADD CONSTRAINT "shot_references_shot_id_fkey" FOREIGN KEY ("shot_id") REFERENCES "shots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shot_references" ADD CONSTRAINT "shot_references_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storyboards" ADD CONSTRAINT "storyboards_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storyboard_frames" ADD CONSTRAINT "storyboard_frames_storyboard_id_fkey" FOREIGN KEY ("storyboard_id") REFERENCES "storyboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storyboard_frames" ADD CONSTRAINT "storyboard_frames_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storyboard_frames" ADD CONSTRAINT "storyboard_frames_shot_id_fkey" FOREIGN KEY ("shot_id") REFERENCES "shots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storyboard_frames" ADD CONSTRAINT "storyboard_frames_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_stage_runs" ADD CONSTRAINT "production_stage_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_stage_runs" ADD CONSTRAINT "production_stage_runs_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_approvals" ADD CONSTRAINT "gate_approvals_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_approvals" ADD CONSTRAINT "gate_approvals_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rights_checklists" ADD CONSTRAINT "rights_checklists_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_comments" ADD CONSTRAINT "studio_comments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_comments" ADD CONSTRAINT "studio_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "studio_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_jobs" ADD CONSTRAINT "localization_jobs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_jobs" ADD CONSTRAINT "localization_jobs_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_jobs" ADD CONSTRAINT "localization_jobs_source_language_code_fkey" FOREIGN KEY ("source_language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_jobs" ADD CONSTRAINT "localization_jobs_target_language_code_fkey" FOREIGN KEY ("target_language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_dialogue_line_id_fkey" FOREIGN KEY ("dialogue_line_id") REFERENCES "dialogue_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_localization_job_id_fkey" FOREIGN KEY ("localization_job_id") REFERENCES "localization_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_auto_publish_policies" ADD CONSTRAINT "localization_auto_publish_policies_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_auto_publish_policies" ADD CONSTRAINT "localization_auto_publish_policies_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upload_scans" ADD CONSTRAINT "upload_scans_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "reconciliation_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_pages" ADD CONSTRAINT "seo_pages_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_pages" ADD CONSTRAINT "seo_pages_image_asset_id_fkey" FOREIGN KEY ("image_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_seo_page_id_fkey" FOREIGN KEY ("seo_page_id") REFERENCES "seo_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editorial_pages" ADD CONSTRAINT "editorial_pages_hero_asset_id_fkey" FOREIGN KEY ("hero_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editorial_page_translations" ADD CONSTRAINT "editorial_page_translations_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "editorial_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editorial_page_translations" ADD CONSTRAINT "editorial_page_translations_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_brand_kit_version_id_fkey" FOREIGN KEY ("brand_kit_version_id") REFERENCES "brand_kit_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_automation_grants" ADD CONSTRAINT "marketing_automation_grants_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_automation_grants" ADD CONSTRAINT "marketing_automation_grants_social_account_id_fkey" FOREIGN KEY ("social_account_id") REFERENCES "social_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_posts" ADD CONSTRAINT "marketing_posts_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_posts" ADD CONSTRAINT "marketing_posts_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_posts" ADD CONSTRAINT "marketing_posts_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_post_variants" ADD CONSTRAINT "marketing_post_variants_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "marketing_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_post_variants" ADD CONSTRAINT "marketing_post_variants_social_account_id_fkey" FOREIGN KEY ("social_account_id") REFERENCES "social_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_post_variants" ADD CONSTRAINT "marketing_post_variants_language_code_fkey" FOREIGN KEY ("language_code") REFERENCES "languages"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_post_variants" ADD CONSTRAINT "marketing_post_variants_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "marketing_links"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_post_variants" ADD CONSTRAINT "marketing_post_variants_automation_grant_id_fkey" FOREIGN KEY ("automation_grant_id") REFERENCES "marketing_automation_grants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_links" ADD CONSTRAINT "marketing_links_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_metrics_daily" ADD CONSTRAINT "social_metrics_daily_social_account_id_fkey" FOREIGN KEY ("social_account_id") REFERENCES "social_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_metrics_daily" ADD CONSTRAINT "social_metrics_daily_post_variant_id_fkey" FOREIGN KEY ("post_variant_id") REFERENCES "marketing_post_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiment_variants" ADD CONSTRAINT "experiment_variants_experiment_id_fkey" FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiment_variants" ADD CONSTRAINT "experiment_variants_brand_asset_id_fkey" FOREIGN KEY ("brand_asset_id") REFERENCES "brand_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiment_variants" ADD CONSTRAINT "experiment_variants_post_variant_id_fkey" FOREIGN KEY ("post_variant_id") REFERENCES "marketing_post_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiment_results" ADD CONSTRAINT "experiment_results_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "experiment_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_sheet_asset_id_fkey" FOREIGN KEY ("sheet_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_creation_model_id_fkey" FOREIGN KEY ("creation_model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_based_on_version_id_fkey" FOREIGN KEY ("based_on_version_id") REFERENCES "character_identity_versions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_superseded_by_version_id_fkey" FOREIGN KEY ("superseded_by_version_id") REFERENCES "character_identity_versions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "character_identity_versions" ADD CONSTRAINT "character_identity_versions_source_script_version_id_fkey" FOREIGN KEY ("source_script_version_id") REFERENCES "script_versions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_outfits" ADD CONSTRAINT "character_outfits_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_identity_version_id_fkey" FOREIGN KEY ("identity_version_id") REFERENCES "character_identity_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_shot_id_fkey" FOREIGN KEY ("shot_id") REFERENCES "shots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_generation_result_id_fkey" FOREIGN KEY ("generation_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_identity_checks" ADD CONSTRAINT "character_identity_checks_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_shot_id_fkey" FOREIGN KEY ("shot_id") REFERENCES "shots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_benchmark_result_id_fkey" FOREIGN KEY ("benchmark_result_id") REFERENCES "benchmark_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_generation_result_id_fkey" FOREIGN KEY ("generation_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_qc_report_id_fkey" FOREIGN KEY ("qc_report_id") REFERENCES "qc_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_reviewer_model_id_fkey" FOREIGN KEY ("reviewer_model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_reviews" ADD CONSTRAINT "quality_reviews_regeneration_job_id_fkey" FOREIGN KEY ("regeneration_job_id") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_review_scores" ADD CONSTRAINT "quality_review_scores_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "quality_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_prompts" ADD CONSTRAINT "benchmark_prompts_suite_id_fkey" FOREIGN KEY ("suite_id") REFERENCES "benchmark_suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_runs" ADD CONSTRAINT "benchmark_runs_suite_id_fkey" FOREIGN KEY ("suite_id") REFERENCES "benchmark_suites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_runs" ADD CONSTRAINT "benchmark_runs_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_results" ADD CONSTRAINT "benchmark_results_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "benchmark_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_results" ADD CONSTRAINT "benchmark_results_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "benchmark_prompts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_results" ADD CONSTRAINT "benchmark_results_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benchmark_results" ADD CONSTRAINT "benchmark_results_generation_result_id_fkey" FOREIGN KEY ("generation_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_recommendations" ADD CONSTRAINT "model_recommendations_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_recommendations" ADD CONSTRAINT "model_recommendations_benchmark_run_id_fkey" FOREIGN KEY ("benchmark_run_id") REFERENCES "benchmark_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_kit_versions" ADD CONSTRAINT "brand_kit_versions_brand_kit_id_fkey" FOREIGN KEY ("brand_kit_id") REFERENCES "brand_kits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_kit_versions" ADD CONSTRAINT "brand_kit_versions_book_asset_id_fkey" FOREIGN KEY ("book_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "production_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_brand_kit_version_id_fkey" FOREIGN KEY ("brand_kit_version_id") REFERENCES "brand_kit_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "brand_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_creation_model_id_fkey" FOREIGN KEY ("creation_model_id") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_generation_result_id_fkey" FOREIGN KEY ("generation_result_id") REFERENCES "generation_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

