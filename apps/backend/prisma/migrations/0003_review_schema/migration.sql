-- 0003_review_schema: columns, tables and enum values of the architecture review of 2026-12-17 (ARCHITECTURE.md, "Review log").
-- The rules for them are in 0004, in a second transaction: a new enum value cannot be used in the one that adds it.
SET lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "fiscal_receipt_kind" AS ENUM ('SALE', 'REFUND');

-- CreateEnum
CREATE TYPE "fiscal_receipt_status" AS ENUM ('PENDING', 'ISSUED', 'FAILED');

-- AlterEnum
ALTER TYPE "approval_action" ADD VALUE 'ACCESS_GRANT';

-- AlterEnum
ALTER TYPE "reward_failure_code" ADD VALUE 'WEEKLY_LIMIT_REACHED';
ALTER TYPE "reward_failure_code" ADD VALUE 'TITLE_LIMIT_REACHED';
ALTER TYPE "reward_failure_code" ADD VALUE 'COOLDOWN';

-- AlterEnum
ALTER TYPE "webhook_source" ADD VALUE 'APPLIXIR_SSV';

-- AlterTable
ALTER TABLE "checkout_sessions" ADD COLUMN     "extra_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "form_fields" JSONB,
ADD COLUMN     "is_first_purchase_offer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "redirect_url" VARCHAR(2048),
ADD COLUMN     "renewal_amount_minor" INTEGER,
ADD COLUMN     "replaces_subscription_id" UUID,
ADD COLUMN     "withdrawal_waiver_at" TIMESTAMPTZ(3),
ADD COLUMN     "withdrawal_waiver_version" VARCHAR(16);

-- AlterTable
ALTER TABLE "coin_operations" ADD COLUMN     "credited_amount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "guest_sessions" ADD COLUMN     "preferences" JSONB;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "coins_clawed_back" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refund_reference" VARCHAR(64),
ALTER COLUMN "provider_refund_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "rewarded_unlocks" ADD COLUMN     "cooldown_seconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "provider_event_at" TIMESTAMPTZ(3),
ADD COLUMN     "title_daily_limit" INTEGER,
ADD COLUMN     "weekly_limit" INTEGER;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "authenticated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "next_plan_id" UUID,
ADD COLUMN     "period_value_minor" INTEGER,
ADD COLUMN     "renewal_amount_minor" INTEGER,
ADD COLUMN     "renewal_currency" CHAR(3),
ADD COLUMN     "renewal_terms_version" VARCHAR(16);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "reward_country_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reward_country_code" CHAR(2),
ADD COLUMN     "reward_timezone_next" VARCHAR(64),
ADD COLUMN     "reward_timezone_next_from" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "fiscal_receipts" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "refund_id" UUID,
    "kind" "fiscal_receipt_kind" NOT NULL,
    "status" "fiscal_receipt_status" NOT NULL DEFAULT 'PENDING',
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "number" VARCHAR(120),
    "url" VARCHAR(512),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error_message" VARCHAR(1000),
    "is_test" BOOLEAN NOT NULL DEFAULT false,
    "issued_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fiscal_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_operations" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "route_id" VARCHAR(96) NOT NULL,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_operations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fiscal_receipts_status_created_at_idx" ON "fiscal_receipts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_receipts_refund_id_key" ON "fiscal_receipts"("refund_id");

-- CreateIndex
CREATE INDEX "staff_operations_created_at_idx" ON "staff_operations"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_operations_actor_id_route_id_idempotency_key_key" ON "staff_operations"("actor_id", "route_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "coin_operations_approval_id_user_id_key" ON "coin_operations"("approval_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_refund_reference_key" ON "refunds"("refund_reference");

-- AddForeignKey
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coin_operations" ADD CONSTRAINT "coin_operations_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewarded_unlocks" ADD CONSTRAINT "rewarded_unlocks_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_receipts" ADD CONSTRAINT "fiscal_receipts_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_next_plan_id_fkey" FOREIGN KEY ("next_plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_replaces_subscription_id_fkey" FOREIGN KEY ("replaces_subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_campaigns" ADD CONSTRAINT "notification_campaigns_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "localization_auto_publish_policies" ADD CONSTRAINT "localization_auto_publish_policies_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
