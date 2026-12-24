const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  const aldeiaBId = 'cmxyosal20001288sfthg593m';
  // events of B
  const evB = await p.evento.findMany({ where: { aldeiaId: aldeiaBId }, select: { id: true, nome: true, slug: true, estado: true } });
  console.log('=== EVENTOS of B ===');
  console.log(JSON.stringify(evB, null, 2));

  // jogos of B via evento relation
  const jogosB = await p.jogo.findMany({ where: { evento: { aldeiaId: aldeiaBId } }, select: { id: true, nome: true, tipo: true, precoCents: true, stockAtual: true, eventoId: true, aldeiaId: true } });
  console.log('=== JOGOS of B ===');
  console.log(JSON.stringify(jogosB, null, 2));

  // participacoes of B
  if (jogosB.length > 0) {
    const jIds = jogosB.map(j => j.id);
    const parts = await p.participacao.findMany({ where: { jogo: { id: { in: jIds } } }, select: { id: true, createdAt: true, dadosParticipacao: true, estadoPagamento: true, user: { select: { email: true, nome: true } } }, take: 30 });
    console.log('=== PARTICIPACOES of Jogos B (up to 30) ===');
    console.log(JSON.stringify(parts, null, 2));
  } else {
    // fallback: try find participacoes linked to any jogo with aldeiaId B directly
    const parts = await p.participacao.findMany({ where: { jogo: { aldeiaId: aldeiaBId } }, select: { id: true, createdAt: true, dadosParticipacao: true, estadoPagamento: true, user: { select: { email: true, nome: true } } }, take: 20 });
    console.log('=== PARTICIPACOES direct (aldeiaId fallback) ===');
    console.log(JSON.stringify(parts, null, 2));
  }
  await p.$disconnect();
}
main().catch(e=>{console.error(e); process.exit(1);});
