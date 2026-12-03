import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const fixtureIds = [
  'ag004-backfill',
  'ag004-soma-falta',
  'ag004-soma-divergente',
  'ag004-contagem',
  'ag004-clean-1',
  'ag004-clean-2',
  'ag004-clean-3',
];

async function main() {
  const evento = await prisma.evento.findUnique({ where: { slug: 'evento-teste' } });
  if (!evento) throw new Error('O seed base não criou o evento-teste esperado.');

  await prisma.participacao.deleteMany({ where: { jogoId: { in: fixtureIds } } });
  await prisma.jogo.deleteMany({ where: { id: { in: fixtureIds } } });

  const fixtures = [
    { id: 'ag004-backfill', nome: 'AG004 — backfill histórico', totalAngariado: 0, totalParticipacoes: 0, valorPago: 10, esperado: true },
    { id: 'ag004-soma-falta', nome: 'AG004 — soma em falta', totalAngariado: 5, totalParticipacoes: 1, valorPago: 10, esperado: true },
    { id: 'ag004-soma-divergente', nome: 'AG004 — soma divergente', totalAngariado: 15, totalParticipacoes: 1, valorPago: 10, esperado: true },
    { id: 'ag004-contagem', nome: 'AG004 — contagem divergente', totalAngariado: 10, totalParticipacoes: 0, valorPago: 10, esperado: true },
    { id: 'ag004-clean-1', nome: 'AG004 — sem divergência 1', totalAngariado: 10, totalParticipacoes: 1, valorPago: 10, esperado: false },
    { id: 'ag004-clean-2', nome: 'AG004 — sem divergência 2', totalAngariado: 0, totalParticipacoes: 0, valorPago: null, esperado: false },
    { id: 'ag004-clean-3', nome: 'AG004 — sem divergência 3', totalAngariado: 5, totalParticipacoes: 1, valorPago: 5, esperado: false },
  ];

  for (const fixture of fixtures) {
    await prisma.jogo.create({
      data: {
        id: fixture.id,
        nome: fixture.nome,
        tipo: 'rifa',
        configuracao: '{}',
        preco: 10,
        stockInicial: 100,
        stockAtual: 100,
        eventoId: evento.id,
        aldeiaId: evento.aldeiaId,
        totalAngariado: fixture.totalAngariado,
        totalParticipacoes: fixture.totalParticipacoes,
        ...(fixture.valorPago === null
          ? {}
          : {
              participacoes: {
                create: {
                  dadosParticipacao: '{}',
                  valorPago: fixture.valorPago,
                  metodoPagamento: 'saldo',
                  estadoPagamento: 'concluido',
                },
              },
            }),
      },
    });

    // A reserva pendente incrementa totalParticipacoes, mas não representa
    // receita reconhecida e por isso fica fora da soma de totalAngariado.
    if (fixture.id === 'ag004-backfill') {
      await prisma.participacao.create({
        data: {
          jogoId: fixture.id,
          dadosParticipacao: '{}',
          valorPago: 99,
          metodoPagamento: 'mbway',
          estadoPagamento: 'pendente',
        },
      });
    }
  }

  const jogos = await prisma.jogo.count();
  if (jogos !== 8) {
    throw new Error(`Esperava 8 jogos no total após fixtures AG-004; encontrei ${jogos}.`);
  }
  console.log('AG-004 fixtures: 7 criados; 4 padrões divergentes e 3 jogos sem divergência; total de jogos=8.');
}

main()
  .catch((error: unknown) => {
    console.error('[AG-004 fixtures] Falha:', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
