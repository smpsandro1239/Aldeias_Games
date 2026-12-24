const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
async function main() {
  const u = await p.user.findFirst({ where: { email: 'admin@aldeias.pt' } });
  const tfa = await p.twoFactorAuth.findUnique({ where: { userId: u.id } });
  console.log('secret:', tfa.secret);
  console.log('lastUsedToken:', tfa.lastUsedToken);
  await p.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
