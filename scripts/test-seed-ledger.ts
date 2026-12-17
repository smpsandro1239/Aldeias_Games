import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { createInitialLedgerEntries } from '../prisma/seed-ledger';

const prisma = new PrismaClient();

function runReconcile(mode: '--dry-run' | '--apply') {
  const output = execFileSync(
    'npx',
    ['tsx', 'scripts/reconcile-seed-ledger.ts', mode],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        SEED_LEDGER_RECONCILE_ALLOW: '1',
        SEED_LEDGER_EMAILS: 'admin@aldeias.pt',
      },
    },
  );
  return JSON.parse(output) as Record<string, unknown>;
}

async function main() {
  if (process.env.SEED_LEDGER_TEST !== '1' || process.env.NODE_ENV === 'production') {
    throw new Error('Teste destrutivo apenas em base descartável: define SEED_LEDGER_TEST=1.');
  }

  const user = await prisma.user.findFirst({
    where: { email: 'admin@aldeias.pt' },
    select: { id: true, email: true, saldoCents: true, createdAt: true },
  });
  if (!user || user.saldoCents <= 0) throw new Error('Fixture admin@aldeias.pt inexistente ou sem saldo.');

  const referencia = `seed_inicial_${user.id}`;
  await prisma.transacao.deleteMany({
    where: { userId: user.id, tipo: 'saldo_inicial', referencia },
  });
  await prisma.auditLog.deleteMany({
    where: { userId: user.id, action: 'seed.ledger.reconciled' },
  });

  const dryRun = runReconcile('--dry-run');
  if (dryRun.missingLedgerEntries !== 1) {
    throw new Error(`Dry-run devia detectar 1 ledger em falta: ${JSON.stringify(dryRun)}`);
  }
  const dryRunLedgerCount = await prisma.transacao.count({
    where: { userId: user.id, tipo: 'saldo_inicial', referencia },
  });
  const dryRunAuditCount = await prisma.auditLog.count({
    where: { userId: user.id, action: 'seed.ledger.reconciled' },
  });
  if (dryRunLedgerCount !== 0 || dryRunAuditCount !== 0) {
    throw new Error('Dry-run escreveu dados; devia ser estritamente read-only.');
  }
  console.log('PASS: dry-run detecta 1 falta e não escreve.');

  const apply = runReconcile('--apply');
  if (apply.created !== 1 || apply.auditLogsCreated !== 1) {
    throw new Error(`Apply devia criar 1 ledger e 1 audit log: ${JSON.stringify(apply)}`);
  }
  console.log('PASS: apply cria ledger e AuditLog.');

  const afterApply = runReconcile('--dry-run');
  if (afterApply.missingLedgerEntries !== 0) {
    throw new Error(`Dry-run posterior devia detectar 0 faltas: ${JSON.stringify(afterApply)}`);
  }
  console.log('PASS: segundo dry-run detecta 0 faltas.');

  await prisma.transacao.deleteMany({
    where: { userId: user.id, tipo: 'saldo_inicial', referencia },
  });
  await Promise.all([
    prisma.$transaction((tx) => createInitialLedgerEntries(tx, [user])),
    prisma.$transaction((tx) => createInitialLedgerEntries(tx, [user])),
  ]);

  const concurrentCount = await prisma.transacao.count({
    where: { userId: user.id, tipo: 'saldo_inicial', referencia },
  });
  if (concurrentCount !== 1) {
    throw new Error(`Duas execuções concorrentes criaram ${concurrentCount} linhas; esperado 1.`);
  }
  await prisma.$transaction((tx) => createInitialLedgerEntries(tx, [user]));
  const idempotentCount = await prisma.transacao.count({
    where: { userId: user.id, tipo: 'saldo_inicial', referencia },
  });
  if (idempotentCount !== 1) throw new Error('Reexecução duplicou o ledger.');
  console.log('PASS: duas execuções concorrentes + rerun mantêm exactamente 1 ledger.');

  const auditCount = await prisma.auditLog.count({
    where: { userId: user.id, action: 'seed.ledger.reconciled' },
  });
  if (auditCount !== 1) throw new Error(`Esperado 1 AuditLog de reconciliação, encontrado ${auditCount}.`);
  console.log('PASS: AuditLog de reconciliação persistido.');
}

main()
  .catch((error) => {
    console.error('Falha nos testes de seed ledger:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
