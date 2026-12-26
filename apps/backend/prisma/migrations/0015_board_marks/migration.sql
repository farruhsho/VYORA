-- 0015_board_marks: what a person decided about the board of an episode, so that the board does not ask for it again.
-- Both columns are in schema.prisma. Existing rows get the default: nothing was taken away, nothing was refused. Never edit
-- this file after it was applied.
SET lock_timeout = '5s';

-- Scenes ("2") and shots ("2.3") of this version that a person removed from the board.
ALTER TABLE "script_versions" ADD COLUMN IF NOT EXISTS "removed_from_board" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
-- The safety check refused the words for this shot, and nobody has saved other ones yet.
ALTER TABLE "shots" ADD COLUMN IF NOT EXISTS "is_prompt_refused" BOOLEAN NOT NULL DEFAULT false;
