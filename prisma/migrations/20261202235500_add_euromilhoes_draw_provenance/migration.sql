-- Preserve the exact official draw date used to settle each Euromilhões grid.
ALTER TABLE "grelhas_euromilhoes"
  ADD COLUMN IF NOT EXISTS "dataResultadoOficial" TIMESTAMP(3);
