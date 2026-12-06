-- Generated from scripts/refactor-money/schema-metadata.json.
-- Converts monetary Float values (euros) to integer cents.
-- Nullable source columns remain nullable; required columns remain NOT NULL.

ALTER TABLE "users" RENAME COLUMN "saldo" TO "saldoCents";
ALTER TABLE "users" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
ALTER TABLE "users" ALTER COLUMN "saldoCents" SET NOT NULL;

ALTER TABLE "users" RENAME COLUMN "comissaoTotal" TO "comissaoTotalCents";
ALTER TABLE "users" ALTER COLUMN "comissaoTotalCents" TYPE INTEGER USING ROUND("comissaoTotalCents" * 100)::INTEGER;
ALTER TABLE "users" ALTER COLUMN "comissaoTotalCents" SET NOT NULL;

ALTER TABLE "transacoes" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "transacoes" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "transacoes" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "vendedor_cashbox" RENAME COLUMN "saldo" TO "saldoCents";
ALTER TABLE "vendedor_cashbox" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
ALTER TABLE "vendedor_cashbox" ALTER COLUMN "saldoCents" SET NOT NULL;

ALTER TABLE "vendedor_cashbox_transactions" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "vendedor_cashbox_transactions" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "vendedor_cashbox_transactions" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "vaults" RENAME COLUMN "saldo" TO "saldoCents";
ALTER TABLE "vaults" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
ALTER TABLE "vaults" ALTER COLUMN "saldoCents" SET NOT NULL;

ALTER TABLE "vault_transactions" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "vault_transactions" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "vault_transactions" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "participacoes" RENAME COLUMN "valorPago" TO "valorPagoCents";
ALTER TABLE "participacoes" ALTER COLUMN "valorPagoCents" TYPE INTEGER USING ROUND("valorPagoCents" * 100)::INTEGER;
ALTER TABLE "participacoes" ALTER COLUMN "valorPagoCents" SET NOT NULL;

ALTER TABLE "jogos" RENAME COLUMN "preco" TO "precoCents";
ALTER TABLE "jogos" ALTER COLUMN "precoCents" TYPE INTEGER USING ROUND("precoCents" * 100)::INTEGER;
ALTER TABLE "jogos" ALTER COLUMN "precoCents" SET NOT NULL;

ALTER TABLE "pedidos_deposito_cofre" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "pedidos_deposito_cofre" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "pedidos_deposito_cofre" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "comissoes" RENAME COLUMN "bonusMeta" TO "bonusMetaCents";
ALTER TABLE "comissoes" ALTER COLUMN "bonusMetaCents" TYPE INTEGER USING ROUND("bonusMetaCents" * 100)::INTEGER;

ALTER TABLE "jogos" RENAME COLUMN "custoQuadrado" TO "custoQuadradoCents";
ALTER TABLE "jogos" ALTER COLUMN "custoQuadradoCents" TYPE INTEGER USING ROUND("custoQuadradoCents" * 100)::INTEGER;

ALTER TABLE "jogos" RENAME COLUMN "valorPremioVaca" TO "valorPremioVacaCents";
ALTER TABLE "jogos" ALTER COLUMN "valorPremioVacaCents" TYPE INTEGER USING ROUND("valorPremioVacaCents" * 100)::INTEGER;

ALTER TABLE "jogos" RENAME COLUMN "custoPremioDinheiro" TO "custoPremioDinheiroCents";
ALTER TABLE "jogos" ALTER COLUMN "custoPremioDinheiroCents" TYPE INTEGER USING ROUND("custoPremioDinheiroCents" * 100)::INTEGER;

ALTER TABLE "jogos" RENAME COLUMN "valorCompraVaca" TO "valorCompraVacaCents";
ALTER TABLE "jogos" ALTER COLUMN "valorCompraVacaCents" TYPE INTEGER USING ROUND("valorCompraVacaCents" * 100)::INTEGER;

ALTER TABLE "premios" RENAME COLUMN "valorDinheiroAlternative" TO "valorDinheiroAlternativeCents";
ALTER TABLE "premios" ALTER COLUMN "valorDinheiroAlternativeCents" TYPE INTEGER USING ROUND("valorDinheiroAlternativeCents" * 100)::INTEGER;

ALTER TABLE "vendas" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "vendas" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "vendas" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "vendas" RENAME COLUMN "comissao" TO "comissaoCents";
ALTER TABLE "vendas" ALTER COLUMN "comissaoCents" TYPE INTEGER USING ROUND("comissaoCents" * 100)::INTEGER;
ALTER TABLE "vendas" ALTER COLUMN "comissaoCents" SET NOT NULL;

ALTER TABLE "PedidoCarregamento" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "PedidoCarregamento" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "PedidoCarregamento" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "EntregaSaldo" RENAME COLUMN "valor" TO "valorCents";
ALTER TABLE "EntregaSaldo" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
ALTER TABLE "EntregaSaldo" ALTER COLUMN "valorCents" SET NOT NULL;

ALTER TABLE "grelhas_euromilhoes" RENAME COLUMN "premioValor" TO "premioValorCents";
ALTER TABLE "grelhas_euromilhoes" ALTER COLUMN "premioValorCents" TYPE INTEGER USING ROUND("premioValorCents" * 100)::INTEGER;

ALTER TABLE "planos" RENAME COLUMN "precoMensal" TO "precoMensalCents";
ALTER TABLE "planos" ALTER COLUMN "precoMensalCents" TYPE INTEGER USING ROUND("precoMensalCents" * 100)::INTEGER;
ALTER TABLE "planos" ALTER COLUMN "precoMensalCents" SET NOT NULL;
