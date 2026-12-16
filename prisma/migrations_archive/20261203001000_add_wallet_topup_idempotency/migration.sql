-- Stable idempotency for manually requested wallet top-ups.
ALTER TABLE "transacoes"
  ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT,
  ADD COLUMN IF NOT EXISTS "requestHash" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_userId_clientRequestId_key"
  ON "transacoes"("userId", "clientRequestId");
