-- PostgreSQL-only invariant: at most one pending erasure request per user.
-- Historical processed/rejected requests remain preserved; only pending rows participate.
-- Before applying to an existing database, inspect duplicates (the migration intentionally
-- fails rather than silently deleting or changing any historical request).
CREATE UNIQUE INDEX IF NOT EXISTS "direito_esquecimento_one_pending_per_user"
ON "direito_esquecimento" ("userId")
WHERE "estado" = 'pendente';
