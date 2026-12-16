#!/usr/bin/env python3
from pathlib import Path

ledger = Path("prisma/seed-ledger.ts")
ledger.write_text("""import { Prisma, PrismaClient } from '@prisma/client';

export async function ensureInitialLedgerIndex(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`
    CREATE UNIQUE INDEX IF NOT EXISTS \"transacoes_saldo_inicial_referencia_unique\"
    ON \"transacoes\" (\"referencia\")
    WHERE \"tipo\" = 'saldo_inicial' AND \"referencia\" IS NOT NULL
  `;
}

type SeedLedgerUser = {
  id: string;
  saldoCents: number;
  createdAt: Date;
};

export async function createInitialLedgerEntries(
  tx: Prisma.TransactionClient,
  users: SeedLedgerUser[],
): Promise<void> {
  let created = 0;
  for (const user of users) {
    if (user.saldoCents <= 0) continue;
    const referencia = `seed_inicial_${user.id}`;
    const existing = await tx.transacao.findFirst({
      where: { userId: user.id, tipo: 'saldo_inicial', referencia },
      select: { id: true },
    });
    if (existing) continue;

    const inserted = await tx.$executeRaw`
      INSERT INTO \"transacoes\"
        (\"id\", \"userId\", \"tipo\", \"valorCents\", \"tipoMovimento\", \"estado\", \"referencia\", \"createdAt\")
      VALUES
        (${`seed-saldo-inicial-${user.id}`}, ${user.id}, 'saldo_inicial',
         ${user.saldoCents}, 'NORMAL', 'concluido', ${referencia}, ${user.createdAt})
      ON CONFLICT (\"referencia\")
        WHERE \"tipo\" = 'saldo_inicial' AND \"referencia\" IS NOT NULL
      DO NOTHING
    `;
    if (inserted > 0) created += 1;
  }
  console.log(`Ledger inicial: ${created} entradas criadas.`);
}
""")
print("seed-ledger written")

def fix(path: str):
    p = Path(path)
    t = p.read_text()
    reps = [
        ("precoMensal: 0", "precoMensalCents: 0"),
        ("precoMensal: 29.99", "precoMensalCents: 2999"),
        ("precoMensal: 79.99", "precoMensalCents: 7999"),
        ("saldo: 1000", "saldoCents: 100000"),
        ("saldo: 500", "saldoCents: 50000"),
        ("saldo: 200", "saldoCents: 20000"),
        ("saldo: 150", "saldoCents: 15000"),
        ("saldo: 100", "saldoCents: 10000"),
        ("saldo: 50", "saldoCents: 5000"),
        ("saldo: 0,", "saldoCents: 0,"),
        ("preco: 5,", "precoCents: 500,"),
        ("preco: 2,", "precoCents: 200,"),
        ("preco: 3,", "precoCents: 300,"),
        ("valorDinheiroAlternative: 150", "valorDinheiroAlternativeCents: 15000"),
        ("valorPago: 2,", "valorPagoCents: 200,"),
        ("valorPago: 5,", "valorPagoCents: 500,"),
        ("saldo: 350", "saldoCents: 35000"),
        ("saldo: 120", "saldoCents: 12000"),
        ("saldo: 45", "saldoCents: 4500"),
        ("saldo: 30", "saldoCents: 3000"),
    ]
    for a, b in reps:
        t = t.replace(a, b)
    p.write_text(t)
    print(path, "done")

for f in ["prisma/seed.ts", "prisma/seed-minimal.ts", "prisma/seed-full.ts"]:
    if Path(f).exists():
        fix(f)
print("ALL OK")
