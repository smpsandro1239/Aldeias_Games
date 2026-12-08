import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const SEED_EMAILS = [
  'admin@teste.pt',
  'admin@aldeias.pt',
  'aldeia@gmail.com',
  'vendedor@gmail.com',
  'smpsandro1239@gmail.com',
  'admin.valeazinha@aldeias.pt',
  'vendedor1@valeazinha.pt',
  'jogador1@valeazinha.pt',
  'admin.valeazenha@gmail.com',
  'carlos@montealto.pt',
  'jogador@gmail.com',
  'pedro@gmail.com',
] as const;

// SEED_LEDGER_EMAILS permite isolar fixtures no teste; sem override, reconcilia a lista completa.
const seedEmails = (process.env.SEED_LEDGER_EMAILS ?? SEED_EMAILS.join(','))
  .split(',')
  .map((email) => email.trim())
  .filter(Boolean);

type Candidate = {
  id: string;
  email: string;
  saldoCents: number;
  createdAt: Date;
};

async function main() {
  const mode = process.argv[2];
  if (mode !== '--dry-run' && mode !== '--apply') {
    throw new Error('Utilização: tsx scripts/reconcile-seed-ledger.ts --dry-run|--apply');
  }
  if (process.env.SEED_LEDGER_RECONCILE_ALLOW !== '1') {
    throw new Error('Operação bloqueada. Define SEED_LEDGER_RECONCILE_ALLOW=1 após confirmar a base de dados de seed.');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('O reconciliador de seeds não pode ser executado com NODE_ENV=production.');
  }

  const users = await prisma.user.findMany({
    where: {
      email: { in: seedEmails },
      saldoCents: { gt: 0 },
    },
    select: { id: true, email: true, saldoCents: true, createdAt: true },
  });

  const missing: Candidate[] = [];
  for (const user of users) {
    const referencia = `seed_inicial_${user.id}`;
    const existing = await prisma.transacao.findFirst({
      where: { userId: user.id, tipo: 'saldo_inicial', referencia },
      select: { id: true },
    });
    if (!existing) missing.push(user);
  }

  if (mode === '--dry-run') {
    console.log(JSON.stringify({
      mode,
      eligibleSeedUsers: users.length,
      missingLedgerEntries: missing.length,
      candidates: missing.map(({ id, email, saldoCents }) => ({ id, email, saldoCents })),
      writes: 0,
    }, null, 2));
    return;
  }

  const applied = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      CREATE UNIQUE INDEX IF NOT EXISTS "transacoes_saldo_inicial_referencia_unique"
      ON "transacoes" ("referencia")
      WHERE "tipo" = 'saldo_inicial' AND "referencia" IS NOT NULL
    `;

    let created = 0;
    for (const user of missing) {
      const referencia = `seed_inicial_${user.id}`;
      const inserted = await tx.$executeRaw`
        INSERT INTO "transacoes"
          ("id", "userId", "tipo", "valorCents", "estado", "referencia", "createdAt")
        VALUES
          (${`seed-saldo-inicial-${user.id}`}, ${user.id}, 'saldo_inicial',
           ${user.saldoCents}, 'concluido', ${referencia}, ${user.createdAt})
        ON CONFLICT ("referencia")
          WHERE "tipo" = 'saldo_inicial' AND "referencia" IS NOT NULL
        DO NOTHING
      `;
      if (inserted === 0) continue;

      const ledger = await tx.transacao.findFirst({
        where: { userId: user.id, tipo: 'saldo_inicial', referencia },
        select: { id: true },
      });
      if (!ledger) throw new Error(`Ledger não encontrado após INSERT: ${user.id}`);

      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'seed.ledger.reconciled',
          resource: 'Transacao',
          resourceId: ledger.id,
          ip: '127.0.0.1',
          metadata: {
            referencia,
            saldoCents: user.saldoCents,
            origem: 'reconcile-seed-ledger',
          },
        },
      });
      created += 1;
    }
    return created;
  }, { timeout: 30_000, maxWait: 5_000 });

  console.log(JSON.stringify({
    mode,
    eligibleSeedUsers: users.length,
    initiallyMissing: missing.length,
    created: applied,
    auditLogsCreated: applied,
  }, null, 2));
}

main()
  .catch((error) => {
    console.error('Erro na reconciliação do ledger de seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
