import { Prisma, PrismaClient } from '@prisma/client';

export async function ensureInitialLedgerIndex(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`
    CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_saldo_inicial_referencia_unique"
    ON "transacoes" ("referencia")
    WHERE "tipo" = 'saldo_inicial' AND "referencia" IS NOT NULL
  `;
}

type SeedLedgerUser = {
  id: string;
  saldo: number;
  createdAt: Date;
};

export async function createInitialLedgerEntries(
  tx: Prisma.TransactionClient,
  users: SeedLedgerUser[],
): Promise<void> {
  let created = 0;
  for (const user of users) {
    if (user.saldo <= 0) continue;
    const referencia = `seed_inicial_${user.id}`;
    const existing = await tx.transacao.findFirst({
      where: { userId: user.id, tipo: 'saldo_inicial', referencia },
      select: { id: true },
    });
    if (existing) continue;

    const inserted = await tx.$executeRaw`
      INSERT INTO "transacoes"
        ("id", "userId", "tipo", "valor", "estado", "referencia", "createdAt")
      VALUES
        (${`seed-saldo-inicial-${user.id}`}, ${user.id}, 'saldo_inicial',
         ${user.saldo}, 'concluido', ${referencia}, ${user.createdAt})
      ON CONFLICT ("referencia")
        WHERE "tipo" = 'saldo_inicial' AND "referencia" IS NOT NULL
      DO NOTHING
    `;
    if (inserted > 0) created += 1;
  }
  console.log(`Ledger inicial: ${created} entradas criadas.`);
}
