-- A game can have only one commit/reveal record. Draw retries update that record.
CREATE UNIQUE INDEX IF NOT EXISTS "sorteios_jogoId_key"
  ON "sorteios"("jogoId");
