-- Referência externa do comprovativo de transferência bancária manual.
ALTER TABLE "vault_transactions" ADD COLUMN "comprovativoRef" TEXT;
