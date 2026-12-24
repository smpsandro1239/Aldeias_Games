const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
async function main() {
  const adminB = await p.user.findFirst({ where: { email: 'admin-b-p0-13-1797942907964-40kv84@audit.test' } });
  if (!adminB) { console.log('Not found'); return; }
  const tfa = await p.twoFactorAuth.findUnique({ where: { userId: adminB.id }, select: { enabled: true } });
  console.log('adminB user:', adminB.email, 'role:', adminB.role);
  console.log('TFA enabled:', tfa ? 'yes' : 'no');
  const tfaRecord = await p.twoFactorAuth.findUnique({ where: { userId: adminB.id } });
  console.log('TFA record:', tfaRecord);
  await p.$disconnect();
}
main().catch(e => console.error(e));
