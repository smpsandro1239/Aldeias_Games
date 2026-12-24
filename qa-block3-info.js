const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  const users = await p.user.findMany({ select: { id: true, email: true, nome: true, aldeiaId: true, saldoCents: true } });
  console.log('=== USERS ===');
  users.forEach((u) => console.log(u.email, '|', u.nome, '| aldeia:', u.aldeiaId, '| saldoCents:', u.saldoCents));

  const aldeias = await p.aldeia.findMany({ select: { id: true, nome: true, slug: true } });
  console.log('=== ALDEIAS ===');
  aldeias.forEach((a) => console.log(a.id, '|', a.nome, '|', a.slug));

  try {
    const roles = await p.role.findMany({ select: { id: true, nome: true } });
    console.log('=== ROLES ===');
    roles.forEach((r) => console.log(r.id, '|', r.nome));
  } catch (e) {
    console.log('roles err', e.message);
  }

  try {
    const join = await p.userAldeiaRole.findMany();
    console.log('=== USER_ALDEIA_ROLE join ===');
    join.forEach((j) => console.log(j.userId, '->', j.aldeiaId, '| roleId:', j.roleId));
  } catch (e) {
    console.log('join err', e.message);
  }

  try {
    const gjoin = await p.userGlobalRole.findMany();
    console.log('=== USER_GLOBAL_ROLE join ===');
    gjoin.forEach((g) => console.log(g.userId, '->', g.roleId));
  } catch (e) {
    console.log('global join err', e.message);
  }

  try {
    const ev = await p.evento.findMany();
    console.log('=== EVENTOS ===');
    ev.forEach((e) => console.log(JSON.stringify(e).slice(0, 400)));
  } catch (e) {
    console.log('evento err', e.message);
  }

  try {
    const js = await p.jogo.findMany();
    console.log('=== JOGOS ===');
    js.forEach((j) => console.log(JSON.stringify(j).slice(0, 400)));
  } catch (e) {
    console.log('jogo err', e.message);
  }

  try {
    const ps = await p.participacao.findMany({ take: 50 });
    console.log('=== PARTICIPACOES (up to 50) ===');
    ps.forEach((x) => console.log(JSON.stringify(x).slice(0, 400)));
  } catch (e) {
    console.log('part err', e.message);
  }

  await p.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
