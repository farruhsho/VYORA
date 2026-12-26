-- 0017_board_marks_nullable: 0015 made script_versions.removed_from_board NOT NULL, but Prisma describes every list column
-- as nullable, so the migrations and schema.prisma built different databases and `db:verify` failed. The default stays.
SET lock_timeout = '5s';

ALTER TABLE "script_versions" ALTER COLUMN "removed_from_board" DROP NOT NULL;
