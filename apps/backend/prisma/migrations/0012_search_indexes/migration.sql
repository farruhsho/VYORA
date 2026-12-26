-- 0012_search_indexes: the title search folds capital letters, «ё» and punctuation in SQL (SRCH-001), which the
-- trigram index on the raw title cannot serve. These indexes are built on the folded expressions, so a search reads
-- the matching titles instead of every title. The readable source is prisma/sql/005_search.sql. Never edit this file
-- after it was applied.
SET lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS ix_series_translations_title_words_trgm ON series_translations USING GIN (
  (' ' || btrim(regexp_replace(translate(lower(title COLLATE "und-x-icu"), 'ё', 'е'), '[^[:alnum:]]+', ' ', 'g')) || ' ')
  gin_trgm_ops);

CREATE INDEX IF NOT EXISTS ix_series_translations_text_trgm ON series_translations USING GIN (
  translate(lower((coalesce(tagline, '') || ' ' || coalesce(synopsis, '')) COLLATE "und-x-icu"), 'ё', 'е')
  gin_trgm_ops);
