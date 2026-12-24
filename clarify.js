const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });

async function main() {
  console.log('=== JOGOS in Evento B (cmxyosate000j288swu0jn0lh) ===');
  const jogosB = await prisma.jogo.findMany({
    where: { eventoId: 'cmxyosate000j288swu0jn0lh' },
    select: { id: true, nome: true, tipo: true, eventoId: true, stockInicial: true, stockAtual: true, precoCents: true, ativo: true, createdAt: true, aldeiaId: true },
  });
  console.log(JSON.stringify(jogosB, null, 2));

  console.log('\n=== Any game named QA-Cross-Tenant-B ===');
  const jogosQA = await prisma.jogo.findMany({
    where: { nome: { contains: 'QA-Cross' } },
    select: { id: true, nome: true, tipo: true, eventoId: true, createdAt: true, aldeiaId: true,
      evento: { select: { id: true, nome: true, aldeiaId: true, aldeia: { select: { id: true, nome: true } } } } },
    orderBy: { createdAt: 'desc' }
  });
  console.log(JSON.stringify(jogosQA, null, 2));

  console.log('\n=== userA TwoFactorAuth ===');
  const tfa = await prisma.twoFactorAuth.findUnique({ where: { userId: 'cmxyosap8000d288s3mutgl6b' } });
  console.log(JSON.stringify(tfa, null, 2));

  console.log('\n=== Aldeia B ===');
  const aldeiaB = await prisma.aldeia.findUnique({ where: { id: 'cmxyosal20001288sfthg593m' }, select: { id: true, nome: true, slug: true, adminId: true } });
  console.log(JSON.stringify(aldeiaB, null, 2));

  console.log('\n=== Evento B ===');
  const eventoB = await prisma.evento.findUnique({ where: { id: 'cmxyosate000j288swu0jn0lh' }, select: { id: true, nome: true, aldeiaId: true, publico: true, estado: true } });
  console.log(JSON.stringify(eventoB, null, 2));

  console.log('\n=== Evento A (cmy014mcn000528uoalggu0dp) ===');
  const eventoA = await prisma.evento.findUnique({ where: { id: 'cmy014mcn000528uoalggu0dp' }, select: { id: true, nome: true, aldeiaId: true, publico: true, estado: true } });
  console.log(JSON.stringify(eventoA, null, 2));

  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
