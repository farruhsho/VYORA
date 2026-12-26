-- 0016_upgrade_credit (0009 on the branch wave2-extras; every statement can run again on a database that has that one): the extra days of an upgrade (BR-613) get columns of their own on the new subscription instead of
-- keys in payments.verification_facts, so a refund or dispute of the old plan takes back exactly those days (BR-715).
-- Only additions: three columns with a constant default or NULL, a foreign key and a CHECK. Dev data from before keeps
-- its credit in verification_facts and is not moved (no production database exists).
-- The readable sources are prisma/schema.prisma and prisma/sql/003_monetization.sql. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "upgrade_credit_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "upgrade_credit_payment_id" UUID,
ADD COLUMN IF NOT EXISTS "upgrade_credit_taken_ms" BIGINT NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT IF EXISTS "subscriptions_upgrade_credit_payment_id_fkey";
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_upgrade_credit_payment_id_fkey" FOREIGN KEY ("upgrade_credit_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- >>>>> changed statements of prisma/sql/003_monetization.sql
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS ck_subscriptions_upgrade_credit;
ALTER TABLE subscriptions ADD CONSTRAINT ck_subscriptions_upgrade_credit CHECK (
  upgrade_credit_days >= 0 AND upgrade_credit_taken_ms >= 0
  AND (upgrade_credit_payment_id IS NOT NULL OR (upgrade_credit_days = 0 AND upgrade_credit_taken_ms = 0)));
