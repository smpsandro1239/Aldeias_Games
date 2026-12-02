CREATE TABLE "pos_operations" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "response" JSONB,
    "statusCode" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_operations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pos_operations_scope_key_key" ON "pos_operations"("scope", "key");
CREATE INDEX "pos_operations_createdAt_idx" ON "pos_operations"("createdAt");
