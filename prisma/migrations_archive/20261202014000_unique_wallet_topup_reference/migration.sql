-- Uma cobrança de carregamento externo só pode originar um movimento.
-- A referência de cada sessão Stripe/transacção MB WAY é única por tipo.
CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_carregamento_referencia_unique"
ON "transacoes" ("referencia")
WHERE "tipo" = 'carregamento_saldo'
  AND "referencia" IS NOT NULL;
