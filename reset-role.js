const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });

async function main() {
  // Reset userA's role in aldeia A back to MEMBRO
  const uar = await prisma.userAldeiaRole.findFirst({
    where: { userId: 'cmxyosap8000d288s3mutgl6b', aldeiaId: 'cmxyosakn0000288sphov7fj7' },
  });
  if (uar) {
    await prisma.userAldeiaRole.update({
      where: { id: uar.id },
      data: { roleId: 'cmxgh00tf000p28w0w6ojvgfg' }, // MEMBRO roleId
    });
    console.log('Reset userA role to MEMBRO');
  } else {
    console.log('userA membership not found');
  }
  const check = await prisma.userAldeiaRole.findFirst({
    where: { userId: 'cmxyosap8000d288s3mutgl6b', aldeiaId: 'cmxyosakn0000288sphov7fj7' },
    include: { role: true },
  });
  console.log('Verified role:', check && check.role.name);
  
  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
