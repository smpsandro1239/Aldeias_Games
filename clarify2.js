const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });

async function main() {
  console.log('=== Aldeia B ===');
  const aldeiaB = await prisma.aldeia.findUnique({ where: { id: 'cmxyosal20001288sfthg593m' }, select: { id: true, nome: true, slug: true } });
  console.log(JSON.stringify(aldeiaB, null, 2));

  console.log('\n=== Evento B ===');
  const eventoB = await prisma.evento.findUnique({ where: { id: 'cmxyosate000j288swu0jn0lh' }, select: { id: true, nome: true, aldeiaId: true, publico: true, estado: true } });
  console.log(JSON.stringify(eventoB, null, 2));

  console.log('\n=== Evento A (cmy014mcn000528uoalggu0dp) ===');
  const eventoA = await prisma.evento.findUnique({ where: { id: 'cmy014mcn000528uoalggu0dp' }, select: { id: true, nome: true, aldeiaId: true, publico: true, estado: true } });
  console.log(JSON.stringify(eventoA, null, 2));

  console.log('\n=== userA membership in aldeia A ===');
  const uar = await prisma.userAldeiaRole.findFirst({
    where: { userId: 'cmxyosap8000d288s3mutgl6b', aldeiaId: 'cmxyosakn0000288sphov7fj7' },
    include: { role: true },
  });
  console.log(JSON.stringify(uar, null, 2));

  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
