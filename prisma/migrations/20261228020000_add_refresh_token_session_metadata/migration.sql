-- Metadados de sessão ativa nos refresh tokens (dispositivo, IP e último uso).
-- Colunas adicionadas apenas se não existirem (migração idempotente).
ALTER TABLE "refresh_tokens"
ADD COLUMN IF NOT EXISTS "device" TEXT;

ALTER TABLE "refresh_tokens"
ADD COLUMN IF NOT EXISTS "ip" TEXT;

ALTER TABLE "refresh_tokens"
ADD COLUMN IF NOT EXISTS "lastUsedAt" TIMESTAMP(3);
