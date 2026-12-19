-- 0007_wave2_integration: change requests of wave 2. Only additions: new columns with a constant default or NULL, a foreign
-- key, a CHECK and three indexes.
--   K-011: series.version and episodes.version, the optimistic lock of the edit forms (catalog/edit-versions.ts).
--   W2-3: the upgrade credit of a subscription (BR-613), so a refund of the upgrade payment ends only its extra days (BR-715).
--   W1-X finding 8: indexes for the hourly rollup, which reads time ranges of episode_unlocks, rewarded_unlocks and
--   watch_history.
--   W3-2: series_stats_daily.saves (favorites per day, plan section 2).
-- The indexes are built in the transaction of this migration and not CONCURRENTLY: no production database exists yet, so the
-- tables are small. Once one exists, a new index on a large table goes alone into its own migration (DATABASE.md 6.2).
-- The readable sources are schema.prisma and prisma/sql/003_monetization.sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- >>>>> schema.prisma
-- AlterTable
ALTER TABLE "episodes" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "series" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "series_stats_daily" ADD COLUMN     "saves" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "upgrade_credit_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "upgrade_credit_payment_id" UUID,
ADD COLUMN     "upgrade_credit_taken_ms" BIGINT NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "ix_episode_unlocks_created_at" ON "episode_unlocks" USING BRIN ("created_at");

-- CreateIndex
CREATE INDEX "ix_watch_history_started_at" ON "watch_history" USING BRIN ("started_at");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_upgrade_credit_payment_id_fkey" FOREIGN KEY ("upgrade_credit_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- <<<<<

-- >>>>> changed statements of prisma/sql/003_monetization.sql
-- the credit of the last upgrade (BR-613): whole days and the time taken over from the older period, never negative
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_upgrade_credit;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_upgrade_credit CHECK (
  upgrade_credit_days >= 0 AND upgrade_credit_taken_ms >= 0);
-- the hourly rollup reads the unlocks of a time range (W1-X finding 8). unlocked_at is set by a later update, so the rows are
-- not in its order on disk and a BRIN index would not fit; episode_unlocks and watch_history have BRIN indexes in schema.prisma
CREATE INDEX IF NOT EXISTS ix_rewarded_unlocks_unlocked_at_p ON rewarded_unlocks (unlocked_at) WHERE unlocked_at IS NOT NULL;
-- <<<<<
