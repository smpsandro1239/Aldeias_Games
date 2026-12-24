const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
async function main() {
  const admin = await p.user.findFirst({ where: { email: 'admin@aldeias.pt' } });
  if (admin) {
    const tfa = await p.twoFactorAuth.findUnique({ where: { userId: admin.id }, select: { enabled: true, secret: true } });
    console.log('ADMIN:', admin.id, admin.email, admin.role);
    console.log('TFA:', tfa ? 'enabled=' + tfa.enabled : 'not found');
    if (tfa) console.log('secret:', tfa.secret);
  }
  const users = await p.user.findMany({ select: { id: true, email: true, role: true } });
  for (const u of users) {
    const tfa = await p.twoFactorAuth.findUnique({ where: { userId: u.id }, select: { enabled: true } });
    console.log(u.email, '| role:', u.role, '| tfa:', tfa ? tfa.enabled : 'none');
  }
  const eventos = await p.evento.findMany({ select: { id: true, nome: true, estado: true, dataFim: true } });
  for (const e of eventos) console.log('EVENTO:', e.id, e.nome, e.estado, e.dataFim && e.dataFim.toISOString());
  await p.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
