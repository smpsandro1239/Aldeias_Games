// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => mocks.user,
}));
vi.mock('@/lib/rbac/resolvePermissions', () => ({
  resolvePermissions: async () => ({ hasPermission: () => true }),
}));

import { POST as postParticipacao } from '@/app/api/participacoes/route';

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — POS-03 caracterização dos efeitos financeiros existentes',
  () => {
    let sequence = 0;

    beforeAll(async () => { await prisma.$connect(); });
    afterAll(async () => { mocks.user = null; await prisma.$disconnect(); });

    async function criarCenario(options: {
      tipo?: 'rifa' | 'raspadinha';
      saldo?: number;
      stock?: number;
    } = {}) {
      sequence += 1;
      const suffix = `${process.pid}-${sequence}`;
      const aldeia = await prisma.aldeia.create({
        data: {
          nome: `Aldeia POS ${suffix}`,
          slug: `pos-${suffix}`,
          tipoOrganizacao: 'aldeia',
          telefone: '912345678',
          email: `pos-${suffix}@teste.invalid`,
          morada: 'Rua POS, 1',
        },
      });
      const vendedor = await prisma.user.create({
        data: {
          nome: `Vendedor POS ${suffix}`,
          email: `vendedor-pos-${suffix}@teste.invalid`,
          password: 'not-used',
          role: 'vendedor',
          aldeiaId: aldeia.id,
          saldo: options.saldo ?? 0,
        },
      });
      const evento = await prisma.evento.create({
        data: {
          nome: `Evento POS ${suffix}`,
          slug: `evento-pos-${suffix}`,
          dataInicio: new Date('2026-01-01T00:00:00.000Z'),
          dataFim: new Date('2027-01-01T00:00:00.000Z'),
          aldeiaId: aldeia.id,
        },
      });
      const tipo = options.tipo ?? 'rifa';
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Jogo POS ${suffix}`,
          tipo,
          configuracao: tipo === 'raspadinha'
            ? JSON.stringify({ premios: [{ nome: 'Prémio', percentagem: 0, valorDinheiroAlternative: 0 }] })
            : '{}',
          preco: 5,
          stockInicial: options.stock ?? 10,
          stockAtual: options.stock ?? 10,
          estado: 'aberto',
          eventoId: evento.id,
          aldeiaId: aldeia.id,
        },
      });
      return { aldeia, vendedor, evento, jogo };
    }

    function request(body: unknown, key = 'pos-retry-key'): NextRequest {
      return {
        json: async () => body,
        headers: new Headers({
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-pos-postgres',
          'idempotency-key': key,
        }),
        url: 'http://localhost:3000/api/participacoes',
      } as unknown as NextRequest;
    }

    function venda(jogoId: string, numeros: number[], metodoPagamento: 'dinheiro' | 'saldo' = 'dinheiro') {
      return {
        jogoId,
        dadosParticipacao: { numeros },
        quantidade: numeros.length,
        metodoPagamento,
      };
    }

    function autenticar(vendedor: { id: string; aldeiaId: string; saldo: number }) {
      mocks.user = { ...vendedor, role: 'vendedor' };
    }

    it('serializa duas vendas concorrentes de números diferentes e mantém stock, participações e caixa coerentes', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldo: 0 });

      const responses = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [11]), 'pos-concurrent-a')),
        postParticipacao(request(venda(c.jogo.id, [12]), 'pos-concurrent-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 201]);

      const [jogo, evento, cashbox] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
        prisma.vendedorCashbox.findUnique({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(8);
      expect(jogo.totalParticipacoes).toBe(2);
      expect(jogo.totalAngariado).toBe(10);
      expect(evento.totalParticipacoes).toBe(2);
      expect(evento.totalAngariado).toBe(10);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(2);
      expect(await prisma.numeroVendido.count({ where: { jogoId: c.jogo.id } })).toBe(2);
      expect(cashbox?.saldo).toBe(10);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox!.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(2);
    });

    it('rejeita uma das vendas concorrentes do mesmo número e reverte todos os seus efeitos', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldo: 0 });

      const responses = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [21]), 'pos-same-number-a')),
        postParticipacao(request(venda(c.jogo.id, [21]), 'pos-same-number-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);

      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(jogo.stockAtual).toBe(9);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(await prisma.numeroVendido.count({ where: { jogoId: c.jogo.id, numero: 21 } })).toBe(1);
      expect(cashbox.saldo).toBe(5);
      expect(await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })).toBe(1);
    });

    it('serializa débitos concorrentes de carteira e não duplica cashback', async () => {
      const c = await criarCenario({ saldo: 5 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldo: 5 });

      const responses = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [31], 'saldo'), 'pos-wallet-a')),
        postParticipacao(request(venda(c.jogo.id, [32], 'saldo'), 'pos-wallet-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } });
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      expect(user.saldo).toBeCloseTo(0.25, 6);
      expect(jogo.stockAtual).toBe(9);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(await prisma.transacao.count({ where: { userId: user.id, tipo: 'pagamento_jogo' } })).toBe(1);
      expect(await prisma.transacao.count({ where: { userId: user.id, tipo: 'cashback' } })).toBe(1);
      expect(await prisma.vendedorCashbox.count({ where: { userId: user.id } })).toBe(0);
    });

    it('caracteriza a ausência de idempotência: resposta perdida e repetição criam duas vendas de raspadinha', async () => {
      const c = await criarCenario({ tipo: 'raspadinha' });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldo: 0 });
      const payload = {
        jogoId: c.jogo.id,
        dadosParticipacao: {},
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
      };

      const primeira = await postParticipacao(request(payload, 'same-pos-operation-key'));
      // Simula o cliente não receber a resposta HTTP após o commit.
      const repeticao = await postParticipacao(request(payload, 'same-pos-operation-key'));

      expect(primeira.status).toBe(201);
      expect(repeticao.status).toBe(201);
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(jogo.stockAtual).toBe(8);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(2);
      expect(cashbox.saldo).toBe(10);
      expect(await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })).toBe(2);
    });

    it('rejeita vendedor que tenta vender um jogo de outra aldeia', async () => {
      const vendedorContexto = await criarCenario();
      const jogoOutraAldeia = await criarCenario();
      autenticar({ id: vendedorContexto.vendedor.id, aldeiaId: vendedorContexto.aldeia.id, saldo: 0 });

      const response = await postParticipacao(request(venda(jogoOutraAldeia.jogo.id, [41]), 'pos-cross-village'));
      expect(response.status).toBe(403);
      expect(await prisma.participacao.count({ where: { jogoId: jogoOutraAldeia.jogo.id } })).toBe(0);
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoOutraAldeia.jogo.id } });
      expect(jogo.stockAtual).toBe(10);
    });

    it('mantém pagamento MB WAY pendente sem o contabilizar como dinheiro recebido pelo vendedor', async () => {
      const c = await criarCenario();
      mocks.user = null;
      const response = await postParticipacao(request({
        ...venda(c.jogo.id, [51], 'dinheiro'),
        metodoPagamento: 'mbway',
        dadosCliente: { nome: 'Cliente POS', email: 'cliente-pos@teste.invalid' },
      }, 'pos-mbway-pending'));

      expect(response.status).toBe(201);
      const participacao = await prisma.participacao.findFirstOrThrow({ where: { jogoId: c.jogo.id } });
      expect(participacao.estadoPagamento).toBe('pendente');
      expect(await prisma.vendedorCashbox.count({ where: { userId: c.vendedor.id } })).toBe(0);
    });
  },
);
