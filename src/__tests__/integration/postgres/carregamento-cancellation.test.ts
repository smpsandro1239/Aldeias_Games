// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { PATCH as patchPedido } from '@/app/api/pedidos-carregamento/route';

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => mocks.user,
}));

vi.mock('@/lib/rbac/checkPermission', () => ({
  requireAnyOfPermissions: async () => null,
}));

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — cancelamento vs confirmação (S1.4)',
  () => {
    let sequence = 0;

    beforeAll(async () => {
      await prisma.$connect();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    async function criarCenario(valorCents = 1000) {
      sequence += 1;
      const aldeia = await prisma.aldeia.create({
        data: {
          nome: `S1.4 Carregamento ${sequence}`,
          slug: `s14-carregamento-${sequence}`,
          tipoOrganizacao: 'aldeia',
          telefone: '912345678',
          email: `s14-carregamento-${sequence}@teste.pt`,
          morada: 'Rua S1.4, 1',
        },
      });
      const jogador = await prisma.user.create({
        data: {
          nome: `Jogador S1.4 ${sequence}`,
          email: `s14-jogador-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'user',
          aldeia: { connect: { id: aldeia.id } },
          saldoCents: 0,
        },
      });
      const admin = await prisma.user.create({
        data: {
          nome: `Admin S1.4 ${sequence}`,
          email: `s14-admin-${sequence}@teste.pt`,
          password: '$2b$10$fakehash',
          role: 'super_admin',
          saldoCents: 0,
        },
      });
      const pedido = await prisma.pedidoCarregamento.create({
        data: {
          userId: jogador.id,
          aldeiaId: aldeia.id,
          valorCents,
          estado: 'pendente',
          passwordOneTime: 'S14-SECRET',
          tentativasErro: 0,
          requerAutorizacao: false,
          autorizado: false,
          metodoPagamento: 'dinheiro',
          metodoValidacao: 'password',
          ipOrigem: '127.0.0.1',
          dispositivo: 'vitest-s1.4',
        },
      });
      mocks.user = { id: admin.id, role: 'super_admin', aldeiaId: null };
      return { jogador, pedido, valorCents };
    }

    function request(pedidoId: string, acao: 'confirmar' | 'rejeitar') {
      return new NextRequest('http://localhost:3000/api/pedidos-carregamento', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pedidoId, acao }),
      });
    }

    async function comBarreiraDeLeituraPendente<T>(pedidoId: string, executar: () => Promise<T>) {
      const original = prisma.pedidoCarregamento.findUnique.bind(prisma.pedidoCarregamento);
      let leituras = 0;
      let libertar!: () => void;
      const barreira = new Promise<void>((resolve) => { libertar = resolve; });
      const timeout = setTimeout(libertar, 15000);
      const spy = vi.spyOn(prisma.pedidoCarregamento, 'findUnique').mockImplementation(async (args) => {
        const pedido = await original(args);
        if (args.where?.id === pedidoId) {
          leituras += 1;
          if (leituras === 2) libertar();
          await barreira;
        }
        return pedido;
      });
      try {
        return await executar();
      } finally {
        clearTimeout(timeout);
        spy.mockRestore();
      }
    }

    it('cancelar pedido pendente não credita carteira', async () => {
      const { jogador, pedido } = await criarCenario();
      const response = await patchPedido(request(pedido.id, 'rejeitar'));
      expect(response.status).toBe(200);

      const [pedidoFinal, jogadorFinal, transacoes, auditConfirmacoes] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: pedido.id } }),
        prisma.user.findUnique({ where: { id: jogador.id } }),
        prisma.transacao.count({ where: { userId: jogador.id, tipo: 'carregamento_saldo' } }),
        prisma.auditLog.count({ where: { resourceId: pedido.id, action: 'pedido_carregamento.confirmado' } }),
      ]);
      expect(pedidoFinal?.estado).toBe('cancelado');
      expect(jogadorFinal?.saldoCents).toBe(0);
      expect(transacoes).toBe(0);
      expect(auditConfirmacoes).toBe(0);
    });

    it('cancelar pedido já confirmado é rejeitado', async () => {
      const { jogador, pedido, valorCents } = await criarCenario();
      const confirmar = await patchPedido(request(pedido.id, 'confirmar'));
      expect(confirmar.status).toBe(200);
      const cancelar = await patchPedido(request(pedido.id, 'rejeitar'));
      expect(cancelar.status).toBe(400);

      const [pedidoFinal, jogadorFinal, transacoes] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: pedido.id } }),
        prisma.user.findUnique({ where: { id: jogador.id } }),
        prisma.transacao.count({ where: { userId: jogador.id, tipo: 'carregamento_saldo' } }),
      ]);
      expect(pedidoFinal?.estado).toBe('confirmado');
      expect(jogadorFinal?.saldoCents).toBe(valorCents);
      expect(transacoes).toBe(1);
    });

    it('confirmar pedido cancelado é rejeitado', async () => {
      const { jogador, pedido } = await criarCenario();
      const cancelar = await patchPedido(request(pedido.id, 'rejeitar'));
      expect(cancelar.status).toBe(200);
      const confirmar = await patchPedido(request(pedido.id, 'confirmar'));
      expect(confirmar.status).toBe(400);

      const [pedidoFinal, jogadorFinal, transacoes] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: pedido.id } }),
        prisma.user.findUnique({ where: { id: jogador.id } }),
        prisma.transacao.count({ where: { userId: jogador.id, tipo: 'carregamento_saldo' } }),
      ]);
      expect(pedidoFinal?.estado).toBe('cancelado');
      expect(jogadorFinal?.saldoCents).toBe(0);
      expect(transacoes).toBe(0);
    });

    it('confirmar e cancelar em paralelo — exactamente uma operação ganha', async () => {
      const { jogador, pedido, valorCents } = await criarCenario();
      const respostas = await comBarreiraDeLeituraPendente(pedido.id, () => Promise.all([
        patchPedido(request(pedido.id, 'confirmar')),
        patchPedido(request(pedido.id, 'rejeitar')),
      ]));
      const estados = respostas.map((response) => response.status);
      expect(estados.filter((status) => status >= 200 && status < 300)).toHaveLength(1);
      expect(estados.filter((status) => status >= 400 && status < 600)).toHaveLength(1);

      const [pedidoFinal, jogadorFinal, transacoes] = await Promise.all([
        prisma.pedidoCarregamento.findUnique({ where: { id: pedido.id } }),
        prisma.user.findUnique({ where: { id: jogador.id } }),
        prisma.transacao.count({ where: { userId: jogador.id, tipo: 'carregamento_saldo' } }),
      ]);
      if (pedidoFinal?.estado === 'confirmado') {
        expect(jogadorFinal?.saldoCents).toBe(valorCents);
        expect(transacoes).toBe(1);
      } else {
        expect(pedidoFinal?.estado).toBe('cancelado');
        expect(jogadorFinal?.saldoCents).toBe(0);
        expect(transacoes).toBe(0);
      }
    });
  },
);
