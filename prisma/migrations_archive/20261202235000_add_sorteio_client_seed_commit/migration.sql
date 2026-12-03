-- Keep the PostgreSQL schema aligned with the Prisma fields used by
-- the commit/reveal flow. Existing rows remain NULL for backwards compatibility.
ALTER TABLE "jogos"
  ADD COLUMN IF NOT EXISTS "clientSeedCommit" TEXT;

ALTER TABLE "sorteios"
  ADD COLUMN IF NOT EXISTS "clientSeedCommit" TEXT;
