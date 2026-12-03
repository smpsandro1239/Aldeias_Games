-- Uma referência de transação MB WAY identifica exactamente uma participação.
-- Stripe pode partilhar uma sessão entre várias participações, pelo que o índice
-- é deliberadamente parcial e limitado ao método MB WAY.
CREATE UNIQUE INDEX IF NOT EXISTS "participacoes_mbway_referencia_unique"
ON "participacoes" ("referenciaPagamento")
WHERE "metodoPagamento" = 'mbway'
  AND "referenciaPagamento" IS NOT NULL;
