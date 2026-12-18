// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';

const mocks = vi.hoisted(() => ({ user: null as { id: string; role: string; aldeiaId: string | null } | null }));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: async () => mocks.user }));

import { PATCH } from '@/app/api/participacoes/[id]/estorno-excepcional/estado/route';

const enabled = process.env.DATABASE_URL?.startsWith('postgresql://') === true;
describe.skipIf(!enabled)('PostgreSQL — concorrência CAS de estados de estorno excepcional', () => {
  let aldeiaId = '';
  let adminId = '';
  let rootId = '';
  let participacaoAnaliseId = '';
  let participacaoEncerrarId = '';
  const prefix = `estorno-cas-${Date.now()}`;

  function makeRequest(paraEstado: string, extra: Record<string, unknown> = {}) {
    const url = 'http://localhost/api/participacoes/test/estorno-excepcional/estado';
    return new NextRequest(url, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paraEstado, ...extra }),
    });
  }

  async function createParticipation(suffix: string) {
    const evento = await prisma.evento.create({
      data: {
        nome: `${prefix} evento ${suffix}`,
        slug: `${prefix}-evento-${suffix}`,
        dataInicio: new Date('2026-01-01T00:00:00Z'),
        dataFim: new Date('2026-12-31T00:00:00Z'),
        aldeiaId,
      },
    });
    const jogo = await prisma.jogo.create({
      data: {
        nome: `${prefix} jogo ${suffix}`,
        tipo: 'rifa',
        configuracao: '{}',
        precoCents: 100,
        stockInicial: 10,
        stockAtual: 10,
        eventoId: evento.id,
        aldeiaId,
      },
    });
    const participacao = await prisma.participacao.create({
      data: {
        dadosParticipacao: '{}',
        valorPagoCents: 100,
        metodoPagamento: 'dinheiro',
        estadoPagamento: 'concluido',
        jogoId: jogo.id,
      },
    });
    return { id: participacao.id, eventoId: evento.id, jogoId: jogo.id };
  }

  beforeAll(async () => {
    await prisma.$connect();
    const aldeia = await prisma.aldeia.create({
      data: { nome: `${prefix} aldeia`, slug: prefix },
    });
    aldeiaId = aldeia.id;
    const admin = await prisma.user.create({
      data: { nome: 'Admin CAS', email: `${prefix}-admin@test.pt`, password: 'not-used', role: 'aldeia_admin', aldeiaId },
    });
    adminId = admin.id;
    const root = await prisma.user.create({
      data: { nome: 'Super Admin CAS', email: `${prefix}-root@test.pt`, password: 'not-used', role: 'super_admin' },
    });
    rootId = root.id;

    const first = await createParticipation('analysis');
    participacaoAnaliseId = first.id;
    await prisma.estornoExcepcional.create({
      data: {
        participacaoId: first.id, aldeiaId, motivo: 'Concorrência de análise',
        categoria: 'erro_tecnico_comprovado', valor: 100, criadoPorId: rootId,
      },
    });

    const second = await createParticipation('close');
    participacaoEncerrarId = second.id;
    await prisma.estornoExcepcional.create({
      data: {
        participacaoId: second.id, aldeiaId, motivo: 'Concorrência de encerramento',
        categoria: 'erro_tecnico_comprovado', valor: 100, criadoPorId: rootId,
        estado: 'RESOLVIDA', responsavelResolucaoId: adminId,
        medidasCorretivas: 'Medida já aplicada', resolvidoEm: new Date(),
      },
    });
  });

  afterAll(async () => {
    if (aldeiaId) {
      await prisma.auditLog.deleteMany({ where: { aldeiaId } });
      await prisma.estornoExcepcional.deleteMany({ where: { aldeiaId } });
      await prisma.participacao.deleteMany({ where: { jogo: { aldeiaId } } });
      await prisma.jogo.deleteMany({ where: { aldeiaId } });
      await prisma.evento.deleteMany({ where: { aldeiaId } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    }
    await prisma.$disconnect();
  });

  it('duas transições ABERTA → EM_ANALISE concorrentes produzem 1×200 e 1×409', async () => {
    mocks.user = { id: adminId, role: 'aldeia_admin', aldeiaId };
    const results = await Promise.all([
      PATCH(makeRequest('EM_ANALISE'), { params: Promise.resolve({ id: participacaoAnaliseId }) }),
      PATCH(makeRequest('EM_ANALISE'), { params: Promise.resolve({ id: participacaoAnaliseId }) }),
    ]);
    const statuses = results.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(await prisma.estornoExcepcionalTransicao.count({
      where: { estorno: { participacaoId: participacaoAnaliseId }, paraEstado: 'EM_ANALISE' },
    })).toBe(1);
    expect(await prisma.auditLog.count({
      where: { action: 'EXCEPTIONAL_REFUND_STATE_CHANGED', resourceId: { not: null }, aldeiaId },
    })).toBe(1);
  });

  it('duas transições RESOLVIDA → ENCERRADA concorrentes produzem 1×200 e 1×409', async () => {
    mocks.user = { id: rootId, role: 'super_admin', aldeiaId: null };
    const body = { paraEstado: 'ENCERRADA', autorizacaoEncerramento: 'Aprovado em auditoria' };
    const results = await Promise.all([
      PATCH(makeRequest('ENCERRADA', body), { params: Promise.resolve({ id: participacaoEncerrarId }) }),
      PATCH(makeRequest('ENCERRADA', body), { params: Promise.resolve({ id: participacaoEncerrarId }) }),
    ]);
    const statuses = results.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(await prisma.estornoExcepcionalTransicao.count({
      where: { estorno: { participacaoId: participacaoEncerrarId }, paraEstado: 'ENCERRADA' },
    })).toBe(1);
  });
});
