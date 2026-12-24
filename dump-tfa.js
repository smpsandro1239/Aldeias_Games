const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
async function main() {
  const tfas = await prisma.twoFactorAuth.findMany({
    select: { userId: true, enabled: true, secret: true },
    where: { userId: { contains: 'user-a-p0' } },
  });
  console.log(JSON.stringify(tfas, null, 2));
  // find user by email
  const u = await prisma.user.findFirst({ where: { email: 'user-a-p0-13-1797942907964-40kv84@audit.test' } });
  console.log('USER:', JSON.stringify(u));
  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
