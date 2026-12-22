-- 0014_people_directory_indexes: the list of accounts for staff reads indexes for its two orders and its searches, so
-- a page costs the same with a million accounts, and the cron users.lift-suspensions finds the suspensions that ended.
-- The plain indexes are in schema.prisma, the others in prisma/sql/006_people.sql. Never edit this file after it was
-- applied.
SET lock_timeout = '5s';

-- schema.prisma
CREATE INDEX IF NOT EXISTS "ix_users_created_at_id" ON "users"("created_at", "id");
CREATE INDEX IF NOT EXISTS "ix_users_status_suspended_until" ON "users"("status", "suspended_until");
CREATE INDEX IF NOT EXISTS "ix_payments_provider_transaction_id" ON "payments"("provider_transaction_id");
CREATE INDEX IF NOT EXISTS "ix_subscriptions_provider_subscription_id" ON "subscriptions"("provider_subscription_id");

-- prisma/sql/006_people.sql
-- The order by the last sign-in of the list of accounts (PeopleDirectoryService.list), with its keyset tie-break on the
-- id. The order by creation, the end of suspensions and the provider ids are plain indexes in schema.prisma.
CREATE INDEX IF NOT EXISTS ix_users_last_sign_in_id ON users ((COALESCE(last_login_at, created_at)), id);

-- The start of an address (only staff who may see addresses search by it) and the start of a display name.
CREATE INDEX IF NOT EXISTS ix_users_email_trgm ON users USING GIN (lower(email::text) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_profiles_display_name_trgm ON profiles USING GIN (lower(display_name::text) gin_trgm_ops);
