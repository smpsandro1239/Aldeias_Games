CREATE TYPE "PosicaoPatrocinio" AS ENUM ('TOPO', 'RODAPE', 'LATERAL');
CREATE TYPE "EstadoPatrocinio" AS ENUM ('PENDENTE', 'ATIVO', 'SUSPENSO', 'REMOVIDO');
CREATE TYPE "CategoriaPatrocinador" AS ENUM (
  'RESTAURACAO', 'CAFE_BAR', 'MERCEARIA', 'PADARIA', 'FARMACIA',
  'SERVICOS_LOCAIS', 'BANCO', 'SEGUROS', 'TELECOMUNICACOES',
  'AUTOMOVEL', 'MODA', 'TECNOLOGIA', 'EDUCACAO', 'SAUDE',
  'DESPORTO', 'OUTRO_PERMITIDO', 'TABACO', 'BEBIDAS_ALCOOLICAS',
  'MEDICAMENTOS_SUJEITOS_RECEITA', 'JOGOS_AZAR', 'PARTIDOS_POLITICOS',
  'CRIPTOMOEDAS', 'CONTEUDO_ADULTO', 'ARMAS', 'OUTRO_PROIBIDO'
);

ALTER TABLE "aldeias"
  ADD COLUMN "patrocinioEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "patrocinadores_jogo" (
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
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "patrocinadores_jogo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "patrocinadores_jogo_jogoId_fkey"
    FOREIGN KEY ("jogoId") REFERENCES "jogos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "patrocinadores_jogo_aldeiaId_fkey"
    FOREIGN KEY ("aldeiaId") REFERENCES "aldeias"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "patrocinadores_jogo_jogoId_estado_idx" ON "patrocinadores_jogo"("jogoId", "estado");
CREATE INDEX "patrocinadores_jogo_aldeiaId_estado_idx" ON "patrocinadores_jogo"("aldeiaId", "estado");
CREATE INDEX "patrocinadores_jogo_categoria_idx" ON "patrocinadores_jogo"("categoria");
CREATE INDEX "patrocinadores_jogo_feePaga_createdAt_idx" ON "patrocinadores_jogo"("feePaga", "createdAt");

CREATE TABLE "configuracao_plataforma" (
  "id" TEXT NOT NULL DEFAULT 'global',
  "feePercentagem" DOUBLE PRECISION NOT NULL DEFAULT 15.0,
  "feeMinimoCents" INTEGER NOT NULL DEFAULT 1000,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "configuracao_plataforma_pkey" PRIMARY KEY ("id")
);

INSERT INTO "configuracao_plataforma" ("id", "feePercentagem", "feeMinimoCents", "updatedAt")
VALUES ('global', 15.0, 1000, CURRENT_TIMESTAMP);
