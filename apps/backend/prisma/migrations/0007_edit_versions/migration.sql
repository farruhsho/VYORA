-- 0007_edit_versions: optimistic lock of the edit forms of series and episodes (K-011, W1-2 acceptance 5).
-- Every save raises `version` under the row lock it holds; a save that names an older version gets VERSION_CONFLICT.
-- The readable source is prisma/schema.prisma. Never edit this file after it was applied.
SET lock_timeout = '5s';

-- AlterTable
ALTER TABLE "series" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "episodes" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
