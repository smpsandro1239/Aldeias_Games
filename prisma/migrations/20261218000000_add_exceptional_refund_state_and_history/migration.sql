-- CreateEnum
CREATE TYPE "EstornoExcepcionalEstado" AS ENUM ('ABERTA', 'EM_ANALISE', 'EM_CORRECCAO', 'RESOLVIDA', 'ENCERRADA');

-- CreateTable
CREATE TABLE "EstornoExcepcional" (
    "id" TEXT NOT NULL,
    "participacaoId" TEXT NOT NULL,
    "aldeiaId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "categoria" TEXT NOT NULL,
    "valor" INTEGER NOT NULL,
    "referencia" TEXT,
    "criadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "EstornoExcepcionalEstado" NOT NULL DEFAULT 'ABERTA',
    "estadoAtualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estadoAtualizadoPorId" TEXT,
    "responsavelResolucaoId" TEXT,
    "resolvidoEm" TIMESTAMP(3),
    "encerradoEm" TIMESTAMP(3),
    "encerradoPorId" TEXT,
    "medidasCorretivas" TEXT,
    "autorizacaoEncerramento" TEXT,

    CONSTRAINT "EstornoExcepcional_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstornoExcepcionalTransicao" (
    "id" TEXT NOT NULL,
    "estornoId" TEXT NOT NULL,
    "deEstado" "EstornoExcepcionalEstado",
    "paraEstado" "EstornoExcepcionalEstado" NOT NULL,
    "atorId" TEXT NOT NULL,
    "atorRole" TEXT NOT NULL,
    "justificacao" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EstornoExcepcionalTransicao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EstornoExcepcional_aldeiaId_idx" ON "EstornoExcepcional"("aldeiaId");

-- CreateIndex
CREATE INDEX "EstornoExcepcional_estado_idx" ON "EstornoExcepcional"("estado");

-- CreateIndex
CREATE INDEX "EstornoExcepcional_participacaoId_idx" ON "EstornoExcepcional"("participacaoId");

-- CreateIndex
CREATE INDEX "EstornoExcepcionalTransicao_estornoId_createdAt_idx" ON "EstornoExcepcionalTransicao"("estornoId", "createdAt");

-- AddForeignKey
ALTER TABLE "EstornoExcepcional" ADD CONSTRAINT "EstornoExcepcional_participacaoId_fkey" FOREIGN KEY ("participacaoId") REFERENCES "participacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstornoExcepcionalTransicao" ADD CONSTRAINT "EstornoExcepcionalTransicao_estornoId_fkey" FOREIGN KEY ("estornoId") REFERENCES "EstornoExcepcional"("id") ON DELETE CASCADE ON UPDATE CASCADE;

