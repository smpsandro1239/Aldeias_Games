-- Track whether a participation payment timestamp is exact or inferred from creation time.
ALTER TABLE "participacoes"
  ADD COLUMN IF NOT EXISTS "dataPagamentoOrigem" TEXT;
