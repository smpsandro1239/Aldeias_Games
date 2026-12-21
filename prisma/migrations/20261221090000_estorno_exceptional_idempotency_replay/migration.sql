-- Persist successful response replay for exceptional refunds.
ALTER TABLE "EstornoExcepcional"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "responseStatus" INTEGER,
  ADD COLUMN "responseBody" TEXT;

CREATE UNIQUE INDEX "EstornoExcepcional_participacaoId_idempotencyKey_key"
  ON "EstornoExcepcional"("participacaoId", "idempotencyKey");
