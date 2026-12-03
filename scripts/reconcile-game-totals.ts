import { writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { reconcileGameTotals } from '../src/lib/reconcile-game-totals';

const prisma = new PrismaClient();

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const apply = args.includes('--apply');

  if (dryRun && apply) {
    throw new Error('Escolhe apenas um modo: --dry-run ou --apply.');
  }
  if (args.some((arg) => !['--dry-run', '--apply'].includes(arg))) {
    throw new Error('Argumento inválido. Utiliza --dry-run ou --apply.');
  }

  // Segurança por omissão: sem --apply, nunca escreve na base de dados.
  const report = await reconcileGameTotals(prisma, !apply);
  const json = JSON.stringify(report, null, 2);
  writeFileSync('reconcile-dry-run-output.json', `${json}\n`, 'utf8');
  process.stdout.write(`${json}\n`);
}

main()
  .catch((error: unknown) => {
    console.error('[AG-004] Falha na reconciliação:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
