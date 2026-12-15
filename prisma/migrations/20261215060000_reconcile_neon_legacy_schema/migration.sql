-- Reconciliacao do schema legado da Neon com a cadeia local de migrations.
--
-- Contexto (diagnostico de producao, 2026-12-15):
-- A base Neon foi migrada com uma cadeia antiga (20260528..20261203, 24
-- migrations) DISJUNTA da cadeia local rebaseada (00000000_baseline..).
-- Resultado: colunas/tabelas/enums esperados pelo codigo actual nao existem
-- na Neon (P2022 em /api/aldeias, /api/jogos, /api/eventos, /api/auth/login).
--
-- Esta migration e GUARDED/IDEMPOTENTE por desenho:
--  * Num deploy FROM-ZERO da cadeia local e um NO-OP (todos os objectos ja
--    existem na forma final; os blocos DO saltam os renames antigos).
--  * Na Neon LEGADA aplica exactamente o delta em falta SEM perda de dados:
--    renames Float->Cents com ROUND(x*100) (nunca DROP+ADD), colunas novas
--    com IF NOT EXISTS, tabelas de patrocinio em falta, enums em falta.
--  * NUNCA faz DROP de colunas/tabelas/indices: objectos extra na Neon
--    (ex.: aldeias.isPublic, indice sorteios_jogoId_idx) ficam intactos;
--    o Prisma client ignora colunas que nao estao no schema.
--
-- NOTA DE EXECUCAO (nao e automatico): na Neon esta migration SO deve ser
-- aplicada depois de reconciliar o historico _prisma_migrations (ver plano
-- de execucao aprovado pelo proprietario). Um `migrate deploy` directo na
-- Neon falha no 00000000_baseline (CREATE TABLE sobre tabelas existentes).
-- Executar statement-a-statement (migrate deploy / psql sem BEGIN unico):
-- o ALTER TYPE ... ADD VALUE nao pode correr dentro de uma transaccao.

-- Enums em falta na Neon (no-op se ja existirem, via duplicate_object).
DO $$
BEGIN
  CREATE TYPE "TipoPagamento" AS ENUM ('AGREGADOR', 'DIRETO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "TipoMovimento" AS ENUM ('NORMAL', 'ESTORNO', 'CHARGEBACK', 'REEMBOLSO', 'COMPENSACAO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "PosicaoPatrocinio" AS ENUM ('TOPO', 'RODAPE', 'LATERAL', 'ALL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "EstadoPatrocinio" AS ENUM ('PENDENTE', 'ATIVO', 'SUSPENSO', 'REMOVIDO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "CategoriaPatrocinador" AS ENUM (
    'RESTAURACAO', 'CAFE_BAR', 'MERCEARIA', 'PADARIA', 'FARMACIA',
    'SERVICOS_LOCAIS', 'BANCO', 'SEGUROS', 'TELECOMUNICACOES',
    'AUTOMOVEL', 'MODA', 'TECNOLOGIA', 'EDUCACAO', 'SAUDE',
    'DESPORTO', 'OUTRO_PERMITIDO', 'TABACO', 'BEBIDAS_ALCOOLICAS',
    'MEDICAMENTOS_SUJEITOS_RECEITA', 'JOGOS_AZAR', 'PARTIDOS_POLITICOS',
    'CRIPTOMOEDAS', 'CONTEUDO_ADULTO', 'ARMAS', 'OUTRO_PROIBIDO'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TYPE "TipoTransacao" ADD VALUE IF NOT EXISTS 'saldo_inicial';

-- Renames Float -> Cents (mesma lista da 00000003), guardados: so actuam
-- quando a coluna antiga existe E a nova ainda nao (caminho Neon legada).
-- Pares NOT NULL: backfill defensivo NULL->0 antes do SET NOT NULL.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='saldo')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='saldoCents') THEN
    UPDATE "users" SET "saldo" = 0 WHERE "saldo" IS NULL;
    ALTER TABLE "users" RENAME COLUMN "saldo" TO "saldoCents";
    ALTER TABLE "users" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
    ALTER TABLE "users" ALTER COLUMN "saldoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='comissaoTotal')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='comissaoTotalCents') THEN
    UPDATE "users" SET "comissaoTotal" = 0 WHERE "comissaoTotal" IS NULL;
    ALTER TABLE "users" RENAME COLUMN "comissaoTotal" TO "comissaoTotalCents";
    ALTER TABLE "users" ALTER COLUMN "comissaoTotalCents" TYPE INTEGER USING ROUND("comissaoTotalCents" * 100)::INTEGER;
    ALTER TABLE "users" ALTER COLUMN "comissaoTotalCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='transacoes' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='transacoes' AND column_name='valorCents') THEN
    UPDATE "transacoes" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "transacoes" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "transacoes" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "transacoes" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendedor_cashbox' AND column_name='saldo')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendedor_cashbox' AND column_name='saldoCents') THEN
    UPDATE "vendedor_cashbox" SET "saldo" = 0 WHERE "saldo" IS NULL;
    ALTER TABLE "vendedor_cashbox" RENAME COLUMN "saldo" TO "saldoCents";
    ALTER TABLE "vendedor_cashbox" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
    ALTER TABLE "vendedor_cashbox" ALTER COLUMN "saldoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendedor_cashbox_transactions' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendedor_cashbox_transactions' AND column_name='valorCents') THEN
    UPDATE "vendedor_cashbox_transactions" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "vendedor_cashbox_transactions" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "vendedor_cashbox_transactions" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "vendedor_cashbox_transactions" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vaults' AND column_name='saldo')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vaults' AND column_name='saldoCents') THEN
    UPDATE "vaults" SET "saldo" = 0 WHERE "saldo" IS NULL;
    ALTER TABLE "vaults" RENAME COLUMN "saldo" TO "saldoCents";
    ALTER TABLE "vaults" ALTER COLUMN "saldoCents" TYPE INTEGER USING ROUND("saldoCents" * 100)::INTEGER;
    ALTER TABLE "vaults" ALTER COLUMN "saldoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vault_transactions' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vault_transactions' AND column_name='valorCents') THEN
    UPDATE "vault_transactions" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "vault_transactions" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "vault_transactions" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "vault_transactions" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='participacoes' AND column_name='valorPago')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='participacoes' AND column_name='valorPagoCents') THEN
    UPDATE "participacoes" SET "valorPago" = 0 WHERE "valorPago" IS NULL;
    ALTER TABLE "participacoes" RENAME COLUMN "valorPago" TO "valorPagoCents";
    ALTER TABLE "participacoes" ALTER COLUMN "valorPagoCents" TYPE INTEGER USING ROUND("valorPagoCents" * 100)::INTEGER;
    ALTER TABLE "participacoes" ALTER COLUMN "valorPagoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='preco')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='precoCents') THEN
    UPDATE "jogos" SET "preco" = 0 WHERE "preco" IS NULL;
    ALTER TABLE "jogos" RENAME COLUMN "preco" TO "precoCents";
    ALTER TABLE "jogos" ALTER COLUMN "precoCents" TYPE INTEGER USING ROUND("precoCents" * 100)::INTEGER;
    ALTER TABLE "jogos" ALTER COLUMN "precoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pedidos_deposito_cofre' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pedidos_deposito_cofre' AND column_name='valorCents') THEN
    UPDATE "pedidos_deposito_cofre" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "pedidos_deposito_cofre" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "pedidos_deposito_cofre" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "pedidos_deposito_cofre" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendas' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendas' AND column_name='valorCents') THEN
    UPDATE "vendas" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "vendas" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "vendas" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "vendas" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendas' AND column_name='comissao')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vendas' AND column_name='comissaoCents') THEN
    UPDATE "vendas" SET "comissao" = 0 WHERE "comissao" IS NULL;
    ALTER TABLE "vendas" RENAME COLUMN "comissao" TO "comissaoCents";
    ALTER TABLE "vendas" ALTER COLUMN "comissaoCents" TYPE INTEGER USING ROUND("comissaoCents" * 100)::INTEGER;
    ALTER TABLE "vendas" ALTER COLUMN "comissaoCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PedidoCarregamento' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PedidoCarregamento' AND column_name='valorCents') THEN
    UPDATE "PedidoCarregamento" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "PedidoCarregamento" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "PedidoCarregamento" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "PedidoCarregamento" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='EntregaSaldo' AND column_name='valor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='EntregaSaldo' AND column_name='valorCents') THEN
    UPDATE "EntregaSaldo" SET "valor" = 0 WHERE "valor" IS NULL;
    ALTER TABLE "EntregaSaldo" RENAME COLUMN "valor" TO "valorCents";
    ALTER TABLE "EntregaSaldo" ALTER COLUMN "valorCents" TYPE INTEGER USING ROUND("valorCents" * 100)::INTEGER;
    ALTER TABLE "EntregaSaldo" ALTER COLUMN "valorCents" SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='planos' AND column_name='precoMensal')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='planos' AND column_name='precoMensalCents') THEN
    UPDATE "planos" SET "precoMensal" = 0 WHERE "precoMensal" IS NULL;
    ALTER TABLE "planos" RENAME COLUMN "precoMensal" TO "precoMensalCents";
    ALTER TABLE "planos" ALTER COLUMN "precoMensalCents" TYPE INTEGER USING ROUND("precoMensalCents" * 100)::INTEGER;
    ALTER TABLE "planos" ALTER COLUMN "precoMensalCents" SET NOT NULL;
  END IF;
END $$;

-- Pares anulaveis (sem SET NOT NULL), como na 00000003.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='comissoes' AND column_name='bonusMeta')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='comissoes' AND column_name='bonusMetaCents') THEN
    ALTER TABLE "comissoes" RENAME COLUMN "bonusMeta" TO "bonusMetaCents";
    ALTER TABLE "comissoes" ALTER COLUMN "bonusMetaCents" TYPE INTEGER USING ROUND("bonusMetaCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='custoQuadrado')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='custoQuadradoCents') THEN
    ALTER TABLE "jogos" RENAME COLUMN "custoQuadrado" TO "custoQuadradoCents";
    ALTER TABLE "jogos" ALTER COLUMN "custoQuadradoCents" TYPE INTEGER USING ROUND("custoQuadradoCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='valorPremioVaca')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='valorPremioVacaCents') THEN
    ALTER TABLE "jogos" RENAME COLUMN "valorPremioVaca" TO "valorPremioVacaCents";
    ALTER TABLE "jogos" ALTER COLUMN "valorPremioVacaCents" TYPE INTEGER USING ROUND("valorPremioVacaCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='custoPremioDinheiro')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='custoPremioDinheiroCents') THEN
    ALTER TABLE "jogos" RENAME COLUMN "custoPremioDinheiro" TO "custoPremioDinheiroCents";
    ALTER TABLE "jogos" ALTER COLUMN "custoPremioDinheiroCents" TYPE INTEGER USING ROUND("custoPremioDinheiroCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='valorCompraVaca')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='jogos' AND column_name='valorCompraVacaCents') THEN
    ALTER TABLE "jogos" RENAME COLUMN "valorCompraVaca" TO "valorCompraVacaCents";
    ALTER TABLE "jogos" ALTER COLUMN "valorCompraVacaCents" TYPE INTEGER USING ROUND("valorCompraVacaCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='premios' AND column_name='valorDinheiroAlternative')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='premios' AND column_name='valorDinheiroAlternativeCents') THEN
    ALTER TABLE "premios" RENAME COLUMN "valorDinheiroAlternative" TO "valorDinheiroAlternativeCents";
    ALTER TABLE "premios" ALTER COLUMN "valorDinheiroAlternativeCents" TYPE INTEGER USING ROUND("valorDinheiroAlternativeCents" * 100)::INTEGER;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='grelhas_euromilhoes' AND column_name='premioValor')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='grelhas_euromilhoes' AND column_name='premioValorCents') THEN
    ALTER TABLE "grelhas_euromilhoes" RENAME COLUMN "premioValor" TO "premioValorCents";
    ALTER TABLE "grelhas_euromilhoes" ALTER COLUMN "premioValorCents" TYPE INTEGER USING ROUND("premioValorCents" * 100)::INTEGER;
  END IF;
END $$;

-- Colunas novas em falta na Neon (IF NOT EXISTS = no-op na cadeia local).

ALTER TABLE "aldeias" ADD COLUMN IF NOT EXISTS "nif" TEXT;
ALTER TABLE "aldeias" ADD COLUMN IF NOT EXISTS "patrocinioEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "aldeias" ADD COLUMN IF NOT EXISTS "stripeAccountId" TEXT;
ALTER TABLE "aldeias" ADD COLUMN IF NOT EXISTS "tipoPagamento" "TipoPagamento" NOT NULL DEFAULT 'AGREGADOR';

ALTER TABLE "vault_transactions" ADD COLUMN IF NOT EXISTS "comprovativoRef" TEXT;

ALTER TABLE "transacoes" ADD COLUMN IF NOT EXISTS "tipoMovimento" "TipoMovimento" NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "transacoes" ADD COLUMN IF NOT EXISTS "movimentoOriginalId" TEXT;

-- Tabelas de patrocinio em falta na Neon (forma final; no-op se existirem).

CREATE TABLE IF NOT EXISTS "patrocinadores_jogo" (
    "id" TEXT NOT NULL,
    "jogoId" TEXT NOT NULL,
    "aldeiaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "categoria" "CategoriaPatrocinador" NOT NULL,
    "descricao" TEXT,
    "websiteUrl" TEXT,
    "logoUrl" TEXT,
    "logoBlobKey" TEXT,
    "posicao" "PosicaoPatrocinio" NOT NULL DEFAULT 'RODAPE',
    "estado" "EstadoPatrocinio" NOT NULL DEFAULT 'PENDENTE',
    "valorPagoCents" INTEGER NOT NULL,
    "feePercentagemAplicada" DOUBLE PRECISION NOT NULL,
    "feeMinimoAplicadoCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "feePaga" BOOLEAN NOT NULL DEFAULT false,
    "feePagaAt" TIMESTAMP(3),
    "feeReferencia" TEXT,
    "dataInicio" TIMESTAMP(3) NOT NULL,
    "dataFim" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "patrocinadores_jogo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "patrocinador_logo_cleanup" (
    "id" TEXT NOT NULL,
    "patrocinadorId" TEXT NOT NULL,
    "blobKey" TEXT NOT NULL,
    "deleteAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patrocinador_logo_cleanup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "configuracao_plataforma" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "feePercentagem" DOUBLE PRECISION NOT NULL DEFAULT 15.0,
    "feeMinimoCents" INTEGER NOT NULL DEFAULT 1000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "configuracao_plataforma_pkey" PRIMARY KEY ("id")
);

INSERT INTO "configuracao_plataforma" ("id", "feePercentagem", "feeMinimoCents", "updatedAt")
VALUES ('global', 15.0, 1000, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Indices (IF NOT EXISTS = no-op na cadeia local).

CREATE INDEX IF NOT EXISTS "patrocinadores_jogo_jogoId_estado_idx" ON "patrocinadores_jogo"("jogoId", "estado");
CREATE INDEX IF NOT EXISTS "patrocinadores_jogo_aldeiaId_estado_idx" ON "patrocinadores_jogo"("aldeiaId", "estado");
CREATE INDEX IF NOT EXISTS "patrocinadores_jogo_categoria_idx" ON "patrocinadores_jogo"("categoria");
CREATE INDEX IF NOT EXISTS "patrocinadores_jogo_feePaga_createdAt_idx" ON "patrocinadores_jogo"("feePaga", "createdAt");
CREATE INDEX IF NOT EXISTS "patrocinador_logo_cleanup_deleteAfter_idx" ON "patrocinador_logo_cleanup"("deleteAfter");
CREATE INDEX IF NOT EXISTS "patrocinador_logo_cleanup_patrocinadorId_idx" ON "patrocinador_logo_cleanup"("patrocinadorId");
CREATE INDEX IF NOT EXISTS "transacoes_movimentoOriginalId_idx" ON "transacoes"("movimentoOriginalId");

CREATE UNIQUE INDEX IF NOT EXISTS "numeros_vendidos_jogoId_numero_key" ON "numeros_vendidos"("jogoId", "numero");

CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_saldo_inicial_referencia_unique"
  ON "transacoes" ("referencia")
  WHERE "tipo" = 'saldo_inicial'
    AND "referencia" IS NOT NULL;

-- Foreign keys em falta na Neon (guardadas por nome; no-op se existirem).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transacoes_movimentoOriginalId_fkey') THEN
    ALTER TABLE "transacoes" ADD CONSTRAINT "transacoes_movimentoOriginalId_fkey"
      FOREIGN KEY ("movimentoOriginalId") REFERENCES "transacoes"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patrocinadores_jogo_jogoId_fkey') THEN
    ALTER TABLE "patrocinadores_jogo" ADD CONSTRAINT "patrocinadores_jogo_jogoId_fkey"
      FOREIGN KEY ("jogoId") REFERENCES "jogos"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patrocinadores_jogo_aldeiaId_fkey') THEN
    ALTER TABLE "patrocinadores_jogo" ADD CONSTRAINT "patrocinadores_jogo_aldeiaId_fkey"
      FOREIGN KEY ("aldeiaId") REFERENCES "aldeias"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patrocinador_logo_cleanup_patrocinadorId_fkey') THEN
    ALTER TABLE "patrocinador_logo_cleanup" ADD CONSTRAINT "patrocinador_logo_cleanup_patrocinadorId_fkey"
      FOREIGN KEY ("patrocinadorId") REFERENCES "patrocinadores_jogo"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
