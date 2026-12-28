-- Tokens de confirmação para alteração de email em dois passos.
CREATE TABLE IF NOT EXISTS "email_change_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "novoEmail" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_change_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "email_change_tokens_tokenHash_key"
    ON "email_change_tokens"("tokenHash");

CREATE INDEX IF NOT EXISTS "email_change_tokens_userId_idx"
    ON "email_change_tokens"("userId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'email_change_tokens_userId_fkey'
    ) THEN
        ALTER TABLE "email_change_tokens"
            ADD CONSTRAINT "email_change_tokens_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
