// Dump user memberships for userA in aldeia A
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });

async function main() {
  const aldeiaId = 'cmxyosakn0000288sphov7fj7';
  const userId = 'cmxyosap8000d288s3mutgl6b';

  const membership = await prisma.userAldeiaRole.findFirst({
    where: { aldeiaId, userId },
    include: { role: true, user: { select: { id: true, email: true, nome: true } } },
  });
  console.log('MEMBERSHIP:', JSON.stringify(membership, null, 2));

  // Also check aldeia admins
  const aldeia = await prisma.aldeia.findUnique({
    where: { id: aldeiaId },
    include: {
      admins: { select: { id: true, email: true, nome: true } },
      aldeiaRoles: { select: { id: true, name: true } },
    },
  });
  console.log('ALDEIA:', JSON.stringify(aldeia, null, 2));

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });