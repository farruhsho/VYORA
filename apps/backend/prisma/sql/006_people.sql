-- =============================================================================
-- DASTOVIA 006_people.sql  (PostgreSQL 17, review of the users directory of 2026-12-21)
-- -----------------------------------------------------------------------------
-- Indexes for the staff directory of accounts (A02, ADM-004) and for the cron that ends timed suspensions. Prisma
-- cannot describe an index on an expression, so they live here. Each expression is written exactly as the query in
-- apps/backend/src/modules/admin/people/people-directory.service.ts writes it: PostgreSQL uses an expression index
-- only when the query repeats the expression, so a change to one is a change to both, in a migration.
-- Idempotent like 001 to 005.
-- =============================================================================

-- The order by the last sign-in of the list of accounts (PeopleDirectoryService.list), with its keyset tie-break on the
-- id. The order by creation, the end of suspensions and the provider ids are plain indexes in schema.prisma.
CREATE INDEX IF NOT EXISTS ix_users_last_sign_in_id ON users ((COALESCE(last_login_at, created_at)), id);

-- The start of an address (only staff who may see addresses search by it) and the start of a display name.
CREATE INDEX IF NOT EXISTS ix_users_email_trgm ON users USING GIN (lower(email::text) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_profiles_display_name_trgm ON profiles USING GIN (lower(display_name::text) gin_trgm_ops);
