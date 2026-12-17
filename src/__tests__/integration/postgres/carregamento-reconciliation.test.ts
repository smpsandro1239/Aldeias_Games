// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { POST as postAdminConfirmar } from '@/app/api/admin/pedidos-carregamento/[id]/confirmar/route';

const mocks = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: async () => mocks.user }));
vi.mock('@/lib/rbac/checkPermission', () => ({ requirePermission: async () => null }));

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — reconciliação financeira (S1.5)',
  () => {
    let sequence = 0;
    beforeAll(async () => { await prisma.$connect(); });
    afterAll(async () => { await prisma.$disconnect(); });

    it('reconciliação por delta após confirmação', async () => {
      sequence += 1;
      const aldeia = await prisma.aldeia.create({ data: {
        nome: `S1.5 Reconciliação ${sequence}`,
        slug: `s15-reconciliacao-${sequence}`,
        tipoOrganizacao: 'aldeia',
        telefone: '912345678',
        email: `s15-reconciliacao-${sequence}@teste.pt`,
        morada: 'Rua S1.5, 1',
      } });
      const jogadorInicial = await prisma.user.create({ data: {
        nome: `Jogador S1.5 ${sequence}`,
        email: `s15-jogador-${sequence}@teste.pt`,
        password: 'fixture-hash',
        role: 'user',
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 500,
      } });
      const admin = await prisma.user.create({ data: {
        nome: `Admin S1.5 ${sequence}`,
        email: `s15-admin-${sequence}@teste.pt`,
        password: 'fixture-hash',
        role: 'super_admin',
        saldoCents: 0,
      } });
      const pedido = await prisma.pedidoCarregamento.create({ data: {
        userId: jogadorInicial.id,
        aldeiaId: aldeia.id,
        valorCents: 1000,
        estado: 'pendente',
        passwordOneTime: 'S15-SECRET',
        tentativasErro: 0,
        requerAutorizacao: false,
        autorizado: false,
        metodoPagamento: 'dinheiro',
        metodoValidacao: 'password',
        ipOrigem: '127.0.0.1',
        dispositivo: 'vitest-s1.5',
      } });
      mocks.user = { id: admin.id, role: 'super_admin', aldeiaId: null };

      const saldoAntes = jogadorInicial.saldoCents;
      const transacoesAntes = await prisma.transacao.count({ where: { userId: jogadorInicial.id } });
      const testStartTime = new Date();
      const url = `http://localhost:3000/api/admin/pedidos-carregamento/${pedido.id}/confirmar`;
      const response = await postAdminConfirmar(new NextRequest(url, { method: 'POST' }), {
        params: Promise.resolve({ id: pedido.id }),
      });
      expect(response.status).toBe(200);

      const [jogadorDepois, novasTransacoes, pedidoFinal, transacoesDepois] = await Promise.all([
        prisma.user.findUnique({ where: { id: jogadorInicial.id } }),
        prisma.transacao.findMany({
          where: { userId: jogadorInicial.id, tipo: 'carregamento_saldo', createdAt: { gte: testStartTime } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.pedidoCarregamento.findUnique({ where: { id: pedido.id } }),
        prisma.transacao.count({ where: { userId: jogadorInicial.id } }),
      ]);

      expect(jogadorDepois).not.toBeNull();
      expect(jogadorDepois!.saldoCents - saldoAntes).toBe(pedido.valorCents);
      expect(transacoesDepois - transacoesAntes).toBe(1);
      expect(novasTransacoes).toHaveLength(1);
      expect(novasTransacoes[0].tipo).toBe('carregamento_saldo');
      expect(novasTransacoes[0].valorCents).toBe(1000);
      expect(pedidoFinal?.estado).toBe('confirmado');
      expect(pedidoFinal?.pagamentoConfirmado).toBe(true);

      const saldoFinalEsperado = saldoAntes
        + novasTransacoes.reduce((sum, movimento) => sum + movimento.valorCents, 0);
      expect(jogadorDepois!.saldoCents).toBe(saldoFinalEsperado);
    });
  },
);
