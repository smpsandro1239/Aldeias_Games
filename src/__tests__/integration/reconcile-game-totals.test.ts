import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reconcileGameTotals } from '@/lib/reconcile-game-totals';
import { toCents } from '@/lib/money';

const databaseConfigured = Boolean(process.env.DATABASE_URL);
const suite = databaseConfigured ? describe : describe.skip;
const prisma = new PrismaClient();
const eventSlug = 'ag004-reconciliation-test';
const aldeiaSlug = 'ag004-reconciliation-test-aldeia';
let aldeiaId: string | null = null;
const fixtureIds = ['ag004-test-backfill', 'ag004-test-shortfall', 'ag004-test-surplus', 'ag004-test-count'];

suite('AG-004 — reconciliação de totais', () => {
  beforeAll(async () => {
    await prisma.participacao.deleteMany({ where: { jogoId: { in: fixtureIds } } });
    await prisma.jogo.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.auditLog.deleteMany({ where: { resource: 'jogo', resourceId: { in: fixtureIds } } });
    await prisma.evento.deleteMany({ where: { slug: eventSlug } });
    await prisma.aldeia.deleteMany({ where: { slug: aldeiaSlug } });

    const aldeia = await prisma.aldeia.create({
      data: { nome: 'AG-004 test aldeia', slug: aldeiaSlug },
    });
    aldeiaId = aldeia.id;
    const evento = await prisma.evento.create({
      data: {
        nome: 'AG-004 test event',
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
      { id: fixtureIds[0], nome: 'backfill', totalAngariado: 0, totalParticipacoes: 0, paid: 10 },
      { id: fixtureIds[1], nome: 'shortfall', totalAngariado: 5, totalParticipacoes: 1, paid: 10 },
      { id: fixtureIds[2], nome: 'surplus', totalAngariado: 15, totalParticipacoes: 1, paid: 10 },
      { id: fixtureIds[3], nome: 'count', totalAngariado: 10, totalParticipacoes: 0, paid: 10 },
    ];

    for (const fixture of fixtures) {
      await prisma.jogo.create({
        data: {
          id: fixture.id, nome: fixture.nome, tipo: 'rifa', configuracao: '{}',
          precoCents: 1000, stockInicial: 10, stockAtual: 10, eventoId: evento.id,
          aldeiaId: aldeia.id, totalAngariado: fixture.totalAngariado,
          totalParticipacoes: fixture.totalParticipacoes,
          participacoes: { create: [
          {
            dadosParticipacao: '{}', valorPagoCents: toCents(fixture.paid),
            metodoPagamento: 'saldo', estadoPagamento: 'concluido',
          },
          ...(fixture.id === fixtureIds[0] ? [{
            dadosParticipacao: '{}', valorPagoCents: toCents(99),
            metodoPagamento: 'mbway' as const, estadoPagamento: 'pendente' as const,
          }] : []),
        ] },
        },
      });
    }
  }, 60000);

  afterAll(async () => {
    await prisma.participacao.deleteMany({ where: { jogoId: { in: fixtureIds } } });
    await prisma.jogo.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.auditLog.deleteMany({ where: { resource: 'jogo', resourceId: { in: fixtureIds } } });
    await prisma.evento.deleteMany({ where: { slug: eventSlug } });
    if (aldeiaId) await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    await prisma.$disconnect();
  });

  it('classifica os quatro padrões sem corrigir no dry-run', async () => {
    const before = await prisma.jogo.findMany({
      where: { id: { in: fixtureIds } }, orderBy: { id: 'asc' },
      select: { id: true, totalAngariado: true, totalParticipacoes: true },
    });
    const report = await reconcileGameTotals(prisma, true);
    const details = report.detalhes.filter((item) => fixtureIds.includes(item.jogoId));
    expect(details).toHaveLength(4);
    expect(details.map((item) => item.tipo).sort()).toEqual([
      'backfill_historico', 'contagem_divergente', 'soma_divergente', 'soma_em_falta',
    ]);
    const after = await prisma.jogo.findMany({
      where: { id: { in: fixtureIds } }, orderBy: { id: 'asc' },
      select: { id: true, totalAngariado: true, totalParticipacoes: true },
    });
    expect(after).toEqual(before);
  });

  it('corrige apenas padrões elegíveis e audita cada divergência', async () => {
    await reconcileGameTotals(prisma, false);
    const jogos = await prisma.jogo.findMany({ where: { id: { in: fixtureIds } } });
    const byId = new Map(jogos.map((jogo) => [jogo.id, jogo]));
    expect(byId.get(fixtureIds[0])?.totalAngariado).toBe(10);
    expect(byId.get(fixtureIds[0])?.totalParticipacoes).toBe(2);
    expect(byId.get(fixtureIds[1])?.totalAngariado).toBe(10);
    expect(byId.get(fixtureIds[1])?.totalParticipacoes).toBe(1);
    expect(byId.get(fixtureIds[2])?.totalAngariado).toBe(15);
    expect(byId.get(fixtureIds[2])?.totalParticipacoes).toBe(1);
    expect(byId.get(fixtureIds[3])?.totalAngariado).toBe(10);
    expect(byId.get(fixtureIds[3])?.totalParticipacoes).toBe(1);
    const logs = await prisma.auditLog.findMany({
      where: { resource: 'jogo', resourceId: { in: fixtureIds } },
    });
    expect(logs).toHaveLength(4);
    expect(logs.map((log) => (log.metadata as { tipo: string }).tipo).sort()).toEqual([
      'backfill_historico', 'contagem_divergente', 'soma_divergente', 'soma_em_falta',
    ]);
  });

  it('é idempotente: a segunda execução não altera jogos nem cria logs', async () => {
    const logsBefore = await prisma.auditLog.count({
      where: { resource: 'jogo', resourceId: { in: fixtureIds } },
    });
    const second = await reconcileGameTotals(prisma, false);
    const remaining = second.detalhes.filter((item) => fixtureIds.includes(item.jogoId));
    expect(remaining).toHaveLength(1);
    expect(remaining[0].tipo).toBe('soma_divergente');
    expect(remaining[0].corrigivel).toBe(false);
    const logsAfter = await prisma.auditLog.count({
      where: { resource: 'jogo', resourceId: { in: fixtureIds } },
    });
    expect(logsAfter).toBe(logsBefore);
  });
}, 60000);
