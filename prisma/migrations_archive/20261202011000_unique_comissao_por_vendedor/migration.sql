-- One commission configuration per seller.
-- Precondition checked before applying: no duplicate vendedorId values.
-- IF NOT EXISTS allows safe reconciliation when the index was applied manually.
CREATE UNIQUE INDEX IF NOT EXISTS "comissoes_vendedorId_key"
ON "comissoes" ("vendedorId");
