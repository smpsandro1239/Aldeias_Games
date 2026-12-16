ALTER TYPE "PosicaoPatrocinio" ADD VALUE IF NOT EXISTS 'ALL';

ALTER TABLE "patrocinadores_jogo"
  ADD COLUMN "dataInicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "dataFim" TIMESTAMP(3) NOT NULL DEFAULT TIMESTAMP '2099-12-31 23:59:59';

ALTER TABLE "patrocinadores_jogo"
  ALTER COLUMN "dataInicio" DROP DEFAULT,
  ALTER COLUMN "dataFim" DROP DEFAULT;

CREATE TABLE "patrocinador_logo_cleanup" (
  "id" TEXT NOT NULL,
  "patrocinadorId" TEXT NOT NULL,
  "blobKey" TEXT NOT NULL,
  "deleteAfter" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "patrocinador_logo_cleanup_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "patrocinador_logo_cleanup_patrocinadorId_fkey"
    FOREIGN KEY ("patrocinadorId") REFERENCES "patrocinadores_jogo"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "patrocinador_logo_cleanup_deleteAfter_idx"
  ON "patrocinador_logo_cleanup"("deleteAfter");
CREATE INDEX "patrocinador_logo_cleanup_patrocinadorId_idx"
  ON "patrocinador_logo_cleanup"("patrocinadorId");
