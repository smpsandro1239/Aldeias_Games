CREATE UNIQUE INDEX IF NOT EXISTS
  "transacoes_saldo_inicial_referencia_unique"
ON "transacoes" ("referencia")
WHERE "tipo" = 'saldo_inicial'
  AND "referencia" IS NOT NULL;
