-- 0008_statistics_indexes_and_saves: the hourly statistics per title (S-7) read unlocks and watch sessions by time,
-- and count the titles saved to My List (plan section 2). The readable sources are prisma/schema.prisma and
-- prisma/sql/001_integrity.sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- AlterTable
ALTER TABLE "series_stats_daily" ADD COLUMN "saves" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "ix_episode_unlocks_created_at" ON "episode_unlocks" USING BRIN ("created_at");

-- CreateIndex
CREATE INDEX "ix_watch_history_started_at" ON "watch_history" USING BRIN ("started_at");

-- >>>>> changed statements of prisma/sql/001_integrity.sql
CREATE INDEX IF NOT EXISTS ix_rewarded_unlocks_unlocked_at ON rewarded_unlocks (unlocked_at) WHERE unlocked_at IS NOT NULL;
-- <<<<<
