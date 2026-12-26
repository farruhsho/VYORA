-- =============================================================================
-- DASTOVIA 005_search.sql  (PostgreSQL 17, search review of 2026-12-20)
-- -----------------------------------------------------------------------------
-- Trigram indexes for the title search (SRCH-001, CatalogReadService.searchTitles). Prisma cannot describe an index
-- on an expression, so they live here. Each expression is written exactly as the query writes it: PostgreSQL uses an
-- expression index only when the query repeats the expression, so a change to one is a change to both, in a migration.
-- Idempotent like 001 to 004.
-- =============================================================================

-- The words of a title: small letters in every alphabet, «ё» as «е», anything but a letter or a digit as one space.
CREATE INDEX IF NOT EXISTS ix_series_translations_title_words_trgm ON series_translations USING GIN (
  (' ' || btrim(regexp_replace(translate(lower(title COLLATE "und-x-icu"), 'ё', 'е'), '[^[:alnum:]]+', ' ', 'g')) || ' ')
  gin_trgm_ops);

-- Tagline and synopsis, folded the same way.
CREATE INDEX IF NOT EXISTS ix_series_translations_text_trgm ON series_translations USING GIN (
  translate(lower((coalesce(tagline, '') || ' ' || coalesce(synopsis, '')) COLLATE "und-x-icu"), 'ё', 'е')
  gin_trgm_ops);
