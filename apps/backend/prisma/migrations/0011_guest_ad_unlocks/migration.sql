-- 0011_guest_ad_unlocks: a guest may open a locked episode with one verified rewarded ad, behind the owner switch
-- `guest.rewarded_unlocks_enabled` (default off, BR-757, D-035). Never edit this file after it was applied.
SET lock_timeout = '5s';

CREATE TABLE "guest_ad_unlocks" (
    "id" UUID NOT NULL,
    "guest_session_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "platform" "client_platform" NOT NULL,
    "network" "ad_network" NOT NULL,
    "placement_id" UUID NOT NULL,
    "ad_unit_id" VARCHAR(200) NOT NULL,
    "scope" "unlock_scope" NOT NULL,
    "series_id" UUID NOT NULL,
    "season_id" UUID,
    "episode_id" UUID,
    "requested_episode_id" UUID NOT NULL,
    "status" "rewarded_unlock_status" NOT NULL DEFAULT 'AD_REQUESTED',
    "failure_code" "reward_failure_code",
    "policy_id" UUID NOT NULL,
    "daily_limit" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "ad_shown_at" TIMESTAMPTZ(3),
    "client_completed_at" TIMESTAMPTZ(3),
    "provider_transaction_id" VARCHAR(200),
    "reward_day" DATE,
    "unlocked_at" TIMESTAMPTZ(3),
    "access_expires_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "country_code" CHAR(2),
    "is_test" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guest_ad_unlocks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "guest_ad_unlocks_provider_transaction_id_key" ON "guest_ad_unlocks"("provider_transaction_id");
CREATE INDEX "guest_ad_unlocks_guest_session_id_status_idx" ON "guest_ad_unlocks"("guest_session_id", "status");
CREATE INDEX "guest_ad_unlocks_device_id_reward_day_idx" ON "guest_ad_unlocks"("device_id", "reward_day");
CREATE INDEX "guest_ad_unlocks_status_access_expires_at_idx" ON "guest_ad_unlocks"("status", "access_expires_at");
CREATE UNIQUE INDEX "guest_ad_unlocks_guest_session_id_idempotency_key_key" ON "guest_ad_unlocks"("guest_session_id", "idempotency_key");

ALTER TABLE "guest_ad_unlocks" ADD CONSTRAINT "guest_ad_unlocks_guest_session_id_fkey"
  FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity: a TEST ad is always a test row; an open row has its slot day; one running attempt per guest session.
ALTER TABLE "guest_ad_unlocks" ADD CONSTRAINT ck_guest_ad_unlocks_values CHECK (
  (network <> 'TEST_WEB' OR is_test)
  AND scope IN ('EPISODE', 'FILM')
  AND ((scope = 'EPISODE') = (episode_id IS NOT NULL))
  AND (status <> 'UNLOCKED' OR (unlocked_at IS NOT NULL AND reward_day IS NOT NULL))
  AND daily_limit BETWEEN 1 AND 1000);
CREATE UNIQUE INDEX ux_guest_ad_unlocks_starting ON "guest_ad_unlocks" (guest_session_id)
  WHERE status IN ('PENDING', 'AD_REQUESTED');
