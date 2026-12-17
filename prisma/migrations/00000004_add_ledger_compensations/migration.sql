-- Ledger compensations (Fase 2 real)
CREATE TYPE "TipoMovimento" AS ENUM ('NORMAL', 'ESTORNO', 'CHARGEBACK', 'REEMBOLSO', 'COMPENSACAO');

ALTER TABLE "transacoes" ADD COLUMN "tipoMovimento" "TipoMovimento" NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "transacoes" ADD COLUMN "movimentoOriginalId" TEXT;
ALTER TABLE "transacoes" ADD CONSTRAINT "transacoes_movimentoOriginalId_fkey"
  FOREIGN KEY ("movimentoOriginalId") REFERENCES "transacoes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "transacoes_movimentoOriginalId_idx" ON "transacoes"("movimentoOriginalId");
