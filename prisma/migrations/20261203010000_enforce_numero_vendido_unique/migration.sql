-- Backfill the database-level invariant missing from environments where the
-- original 20260504172718 migration was marked applied without executing SQL.
-- IF NOT EXISTS keeps fresh installations safe (the original migration creates
-- the same index) while repairing existing PostgreSQL databases.
CREATE UNIQUE INDEX IF NOT EXISTS "numeros_vendidos_jogoId_numero_key"
ON "numeros_vendidos" ("jogoId", "numero");
