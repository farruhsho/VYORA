-- 0011_genre_anime: reference data only. The founder asked for an «Аниме» category (2026-12-20). The seed has the
-- same row (prisma/seed/catalog-data.ts), so an empty database gets it from the seed; this adds it to a database that
-- was already seeded. The viewer lists a genre only while a published title has it, so the category stays hidden until
-- staff tag a title that really is anime. Never edit this file after it was applied.
INSERT INTO genres (id, slug, sort_order, is_active, updated_at)
SELECT gen_random_uuid(), 'anime', MAX(sort_order) + 1, true, CURRENT_TIMESTAMP FROM genres HAVING COUNT(*) > 0
ON CONFLICT (slug) DO NOTHING;

INSERT INTO genre_translations (genre_id, language_code, name, updated_at)
SELECT g.id, t.language_code, t.name, CURRENT_TIMESTAMP
FROM genres g
CROSS JOIN (VALUES ('en-US', 'Anime'), ('ru', 'Аниме')) AS t(language_code, name)
JOIN languages l ON l.code = t.language_code
WHERE g.slug = 'anime'
ON CONFLICT DO NOTHING;
