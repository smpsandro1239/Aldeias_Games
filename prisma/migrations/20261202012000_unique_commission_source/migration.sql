-- Impede a criação concorrente de mais de uma comissão para a mesma transacção de origem.
-- A verificação de dados duplicados foi executada na branch Neon consultada antes da criação.
CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_comissao_referencia_unique"
ON "transacoes" ("referencia")
WHERE "tipo" = 'comissao' AND "referencia" IS NOT NULL;
