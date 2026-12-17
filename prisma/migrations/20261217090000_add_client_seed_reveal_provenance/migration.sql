-- Store the generated client seed until the draw is revealed.
-- Existing rows remain nullable for historical draws.
ALTER TABLE "sorteios"
  ADD COLUMN IF NOT EXISTS "clientSeed" TEXT,
  ADD COLUMN IF NOT EXISTS "algorithmVersion" TEXT NOT NULL DEFAULT 'sha256-v1';
