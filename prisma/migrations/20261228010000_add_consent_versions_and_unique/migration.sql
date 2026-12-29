-- Versão do texto de consentimento, timestamp de atualização e unicidade (userId, tipo).
ALTER TABLE "consentimentos"
ADD COLUMN IF NOT EXISTS "versaoTexto" TEXT NOT NULL DEFAULT 'v1';

ALTER TABLE "consentimentos"
ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Deduplicar registos antigos (manter o mais recente por userId + tipo) antes do índice único.
DELETE FROM "consentimentos" c
USING "consentimentos" newer
WHERE c."userId" IS NOT NULL
  AND c."userId" = newer."userId"
  AND c."tipo" = newer."tipo"
  AND (
    newer."createdAt" > c."createdAt"
    OR (newer."createdAt" = c."createdAt" AND newer."id" > c."id")
  );

CREATE UNIQUE INDEX IF NOT EXISTS "consentimentos_userId_tipo_key"
ON "consentimentos"("userId", "tipo");
