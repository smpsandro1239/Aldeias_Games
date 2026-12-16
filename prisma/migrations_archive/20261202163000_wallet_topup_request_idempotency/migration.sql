ALTER TABLE "PedidoCarregamento"
  ADD COLUMN "clientRequestId" TEXT,
  ADD COLUMN "requestHash" TEXT;

CREATE UNIQUE INDEX "PedidoCarregamento_userId_clientRequestId_key"
  ON "PedidoCarregamento"("userId", "clientRequestId");
