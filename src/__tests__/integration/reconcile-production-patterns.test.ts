import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reconcileGameTotals } from '@/lib/reconcile-game-totals';

const prisma = new PrismaClient();
const eventSlug = 'ag004-production-patterns';
const suite = process.env.DATABASE_URL ? describe : describe.skip;
const fixtureIds = [
  'ag004-prod-poio',
  'ag004-prod-rifa',
  'ag004-prod-raspadinha',
  'ag004-prod-euromilhoes',
];

suite('AG-004 — padrões exactos de produção', () => {
  beforeAll(async () => {
    await prisma.participacao.deleteMany({ where: { jogoId: { in: fixtureIds } } });
    await prisma.jogo.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.auditLog.deleteMany({
      where: { resource: 'jogo', resourceId: { in: fixtureIds } },
    });
    await prisma.evento.deleteMany({ where: { slug: eventSlug } });

    const aldeia = await prisma.aldeia.findFirst();
    if (!aldeia) throw new Error('O teste requer uma aldeia criada pelo seed.');
    const evento = await prisma.evento.create({
      data: {
        nome: 'AG-004 production patterns',
        slug: eventSlug,
        dataInicio: new Date('2026-01-01'),
        dataFim: new Date('2027-01-01'),
        estado: 'ativo',
        publico: false,
        aldeiaId: aldeia.id,
        totalAngariado: 0,
        totalParticipacoes: 0,
      },
    });

    const fixtures = [
      { id: fixtureIds[0], nome: 'Poio', total: 0, count: 0, amounts: [30] },
      { id: fixtureIds[1], nome: 'Rifa', total: 0, count: 0, amounts: [4] },
      { id: fixtureIds[2], nome: 'Raspadinha', total: 4.5, count: 4, amounts: [1.5, 1.5, 1.5, 1.5] },
      { id: fixtureIds[3], nome: 'Euromilhões', total: 20, count: 3, amounts: [5, 5, 5] },
    ];

    for (const fixture of fixtures) {
      await prisma.jogo.create({
        data: {
          id: fixture.id,
          nome: fixture.nome,
          tipo: 'rifa',
          configuracao: '{}',
          preco: 1,
          stockInicial: 100,
          stockAtual: 100,
          eventoId: evento.id,
          aldeiaId: aldeia.id,
          totalAngariado: fixture.total,
          totalParticipacoes: fixture.count,
          participacoes: {
            create: fixture.amounts.map((valorPago) => ({
              dadosParticipacao: '{}',
              valorPago,
              metodoPagamento: 'saldo',
              estadoPagamento: 'concluido',
            })),
          },
        },
      });
    }
  }, 60000);

  afterAll(async () => {
    if (process.env.AG004_KEEP_FIXTURES !== '1') {
      await prisma.participacao.deleteMany({ where: { jogoId: { in: fixtureIds } } });
    await prisma.jogo.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.auditLog.deleteMany({
      where: { resource: 'jogo', resourceId: { in: fixtureIds } },
    });
      await prisma.evento.deleteMany({ where: { slug: eventSlug } });
    }
    await prisma.$disconnect();
  });

  it('classifica os quatro padrões exactos e confirma o dry-run sem escrita', async () => {
    const before = await prisma.jogo.findMany({
      where: { id: { in: fixtureIds } }, orderBy: { id: 'asc' },
      select: { id: true, totalAngariado: true, totalParticipacoes: true },
    });
    const report = await reconcileGameTotals(prisma, true);
      totalJogos: number;
      jogosDivergentes: number;
      porTipo: Record<string, number>;
      detalhes: Array<{
        jogoId: string;
        nome: string;
        tipo: string;
        antes: { totalAngariado: number; totalParticipacoes: number };
        depois: { totalAngariado: number; totalParticipacoes: number };
        corrigivel: boolean;
      }>;
    };

    const productionDetails = report.detalhes.filter((detail) => fixtureIds.includes(detail.jogoId));
    const byId = new Map(productionDetails.map((detail) => [detail.jogoId, detail]));
    expect(byId.get(fixtureIds[0])).toMatchObject({
      nome: 'Poio',
      tipo: 'backfill_historico',
      antes: { totalAngariado: 0, totalParticipacoes: 0 },
      depois: { totalAngariado: 30, totalParticipacoes: 1 },
      corrigivel: true,
    });
    expect(byId.get(fixtureIds[1])).toMatchObject({
      nome: 'Rifa',
      tipo: 'backfill_historico',
      antes: { totalAngariado: 0, totalParticipacoes: 0 },
      depois: { totalAngariado: 4, totalParticipacoes: 1 },
      corrigivel: true,
    });
    expect(byId.get(fixtureIds[2])).toMatchObject({
      nome: 'Raspadinha',
      tipo: 'soma_em_falta',
      antes: { totalAngariado: 4.5, totalParticipacoes: 4 },
      depois: { totalAngariado: 6, totalParticipacoes: 4 },
      corrigivel: true,
    });
    expect(byId.get(fixtureIds[3])).toMatchObject({
      nome: 'Euromilhões',
      tipo: 'soma_divergente',
      antes: { totalAngariado: 20, totalParticipacoes: 3 },
      depois: { totalAngariado: 20, totalParticipacoes: 3 },
      corrigivel: false,
    });

    expect(productionDetails).toHaveLength(4);
    expect(productionDetails.filter((detail) => detail.tipo === 'backfill_historico')).toHaveLength(2);
    expect(productionDetails.filter((detail) => detail.tipo === 'soma_em_falta')).toHaveLength(1);
    expect(productionDetails.filter((detail) => detail.tipo === 'soma_divergente')).toHaveLength(1);
    const after = await prisma.jogo.findMany({
      where: { id: { in: fixtureIds } }, orderBy: { id: 'asc' },
      select: { id: true, totalAngariado: true, totalParticipacoes: true },
    });
    expect(after).toEqual(before);
    expect(after).toEqual(expect.arrayContaining([
      { id: fixtureIds[0], totalAngariado: 0, totalParticipacoes: 0 },
      { id: fixtureIds[1], totalAngariado: 0, totalParticipacoes: 0 },
      { id: fixtureIds[2], totalAngariado: 4.5, totalParticipacoes: 4 },
      { id: fixtureIds[3], totalAngariado: 20, totalParticipacoes: 3 },
    ]));
  }, 60000);
});
