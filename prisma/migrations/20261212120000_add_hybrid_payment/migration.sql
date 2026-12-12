CREATE TYPE "TipoPagamento" AS ENUM ('AGREGADOR', 'DIRETO');

ALTER TABLE "aldeias"
  ADD COLUMN "nif" TEXT,
  ADD COLUMN "tipoPagamento" "TipoPagamento" NOT NULL DEFAULT 'AGREGADOR',
  ADD COLUMN "stripeAccountId" TEXT;
