-- A coluna purpose foi aplicada previamente na Neon por operação controlada.
-- IF NOT EXISTS torna a migration segura tanto em bases novas como na Neon já preparada.
ALTER TABLE "password_resets"
ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'password_reset';
