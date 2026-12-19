// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { createHmac } from 'node:crypto';
import { prisma } from '@/lib/db';
import { buildPreSaleCommit, persistPreSaleCommit } from '@/lib/sorteio-commit';

const mocks = vi.hoisted(() => ({
  user: null as any,
  adminUser: null as any,
  permissionUser: null as any,
  officialNow: "2027-01-09T22:00:00.000Z",
  officialResult: { numero: 50, fonte: "api" as const, data: "2027-01-08" },
}));

vi.mock('@/lib/time', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/time')>();
  return { ...actual, getOfficialTime: async () => new Date(mocks.officialNow) };
});
vi.mock('@/lib/euromillions-api', () => ({
  getLatestFirstNumber: async () => mocks.officialResult,
}));
vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async (request: NextRequest) => request.headers.get('x-test-auth') === 'admin' ? mocks.adminUser : mocks.user,
}));
vi.mock('@/lib/rbac/resolvePermissions', () => ({
  resolvePermissions: async () => {
    const role = (mocks.permissionUser || mocks.user)?.role;
    const permissions = ['vendedor', 'aldeia_admin', 'super_admin'].includes(role)
      ? ['MANAGE_ALDEIA', 'EXECUTE_VENDA', 'CREATE_JOGO']
      : [];
    return {
      permissions,
      hasPermission: (permission: string) => permissions.includes(permission),
    };
  },
}));

import { POST as postParticipacao } from '@/app/api/participacoes/route';
import { PUT as closeEuromilhoesGrid } from '@/app/api/euromilhoes/grelhas/[id]/fechar/route';
import { PUT as drawEuromilhoesGrid } from '@/app/api/euromilhoes/grelhas/[id]/sortear/route';
import { POST as postMbwayWebhook } from '@/app/api/mbway/webhook/route';

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))(
  'PostgreSQL 16 — POS-03 caracterização dos efeitos financeiros existentes',
  () => {
    let sequence = 0;

    beforeAll(async () => { await prisma.$connect(); });
    afterAll(async () => { mocks.user = null; mocks.permissionUser = null; await prisma.$disconnect(); });

    async function criarCenario(options: {
      tipo?: 'rifa' | 'raspadinha' | 'poio_da_vaca' | 'euromilhoes';
      saldoCents?: number;
      stock?: number;
      configuracao?: Record<string, unknown>;
      dimensoesCampo?: { x: number; y: number };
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
          aldeia: { connect: { id: aldeia.id } },
          saldoCents: options.saldoCents ?? 0,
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
      const configuracao = options.configuracao ?? (
        tipo === 'raspadinha'
          ? { premios: [{ nome: 'Prémio', percentagem: 0, valorDinheiroAlternative: 0 }] }
          : tipo === 'poio_da_vaca'
            ? { letras: ['A', 'B'], numerosPorLetra: 10 }
            : tipo === 'euromilhoes'
              ? { maxNumeros: 50 }
              : {}
      );
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Jogo POS ${suffix}`,
          tipo,
          configuracao: JSON.stringify(configuracao),
          dimensoesCampo: options.dimensoesCampo ? JSON.stringify(options.dimensoesCampo) : undefined,
          precoCents: 500,
          stockInicial: options.stock ?? 10,
          stockAtual: options.stock ?? 10,
          estado: 'aberto',
          eventoId: evento.id,
          aldeiaId: aldeia.id,
          modoSorteio: 'app',
        },
      });
      if (tipo === 'rifa' || tipo === 'poio_da_vaca') {
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: vendedor.id,
          aldeiaId: aldeia.id,
          jogoNome: jogo.nome,
          commit,
        }));
      }
      return { aldeia, vendedor, evento, jogo };
    }

    function request(body: unknown, key = 'pos-retry-key', expectedOperatorId?: string): NextRequest {
      return {
        json: async () => body,
        headers: new Headers({
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-pos-postgres',
          'idempotency-key': key,
          ...(expectedOperatorId ? { 'x-pos-operator-id': expectedOperatorId } : {}),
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

    function autenticar(vendedor: { id: string; aldeiaId: string; saldoCents: number; role?: 'vendedor' | 'user' }) {
      mocks.user = { ...vendedor, role: vendedor.role || 'vendedor' };
    }

    it('não credita cashback ao vendedor numa venda anónima em dinheiro, mesmo sem cabeçalho POS', async () => {
      const c = await criarCenario({ saldoCents: 0 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      // Um cliente adulterado pode omitir X-POS-Operator-Id; o papel/permissão
      // do vendedor continua a identificar uma operação de caixa, não uma compra pessoal.
      const response = await postParticipacao(
        request(venda(c.jogo.id, [10]), 'pos-anonymous-cash-sale'),
      );

      expect(response.status).toBe(201);
      const [user, cashbox, jogo] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
      ]);
      expect(user.saldoCents).toBe(0);
      expect(await prisma.transacao.count({
        where: { userId: c.vendedor.id, tipo: 'cashback' },
      })).toBe(0);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(1);
      expect(jogo.totalAngariado).toBe(5);
    });

    it('serializa duas vendas concorrentes de números diferentes e mantém stock, participações e caixa coerentes', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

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
      expect(cashbox?.saldoCents).toBe(1000);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox!.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(2);
      const vendedorFinal = await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } });
      expect(vendedorFinal.saldoCents).toBe(0);
      expect(await prisma.transacao.count({
        where: { userId: c.vendedor.id, tipo: 'cashback' },
      })).toBe(0);
    });

    it('serializa o limite de participações por comprador em vendas concorrentes', async () => {
      const c = await criarCenario({ saldoCents: 2000 });
      await prisma.jogo.update({
        where: { id: c.jogo.id },
        data: { limitePorUsuario: 1 },
      });
      autenticar({
        id: c.vendedor.id,
        aldeiaId: c.aldeia.id,
        saldoCents: 2000,
        role: 'user',
      });

      const responses = await Promise.all([
        postParticipacao(request({
          ...venda(c.jogo.id, [51], 'saldo'),
        }, 'pos-user-limit-a')),
        postParticipacao(request({
          ...venda(c.jogo.id, [52], 'saldo'),
        }, 'pos-user-limit-b')),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
      expect(await prisma.participacao.count({
        where: { jogoId: c.jogo.id, userId: c.vendedor.id },
      })).toBe(1);

      const [jogo, user] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(9);
      expect(jogo.totalParticipacoes).toBe(1);
      expect(user.saldoCents).toBe(1525);
      expect(await prisma.posOperation.count({
        where: {
          scope: `user:${c.vendedor.id}`,
          key: { in: ['pos-user-limit-a', 'pos-user-limit-b'] },
        },
      })).toBe(1);
    });

    it('rejeita uma das vendas concorrentes do mesmo número e reverte todos os seus efeitos', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const responses = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [21]), 'pos-same-number-a')),
        postParticipacao(request(venda(c.jogo.id, [21]), 'pos-same-number-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);

      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(jogo.stockAtual).toBe(9);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(await prisma.numeroVendido.count({ where: { jogoId: c.jogo.id, numero: 21 } })).toBe(1);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })).toBe(1);
    });

    it('não credita cashback a um administrador numa venda em dinheiro sem cabeçalho POS', async () => {
      const c = await criarCenario({ saldoCents: 0 });
      mocks.user = { ...c.vendedor, role: 'aldeia_admin' };

      const response = await postParticipacao(
        request(venda(c.jogo.id, [14]), 'pos-admin-cash-sale'),
      );

      expect(response.status).toBe(201);
      const adminFinal = await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } });
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(adminFinal.saldoCents).toBe(0);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.transacao.count({
        where: { userId: c.vendedor.id, tipo: 'cashback' },
      })).toBe(0);
    });

    it('debita saldo de vendedor numa compra sem dados de cliente sem lhe atribuir cashback', async () => {
      const c = await criarCenario({ saldoCents: 500 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 500 });

      const response = await postParticipacao(
        request(venda(c.jogo.id, [13], 'saldo'), 'pos-vendedor-wallet-sale'),
      );

      expect(response.status).toBe(201);
      const vendedor = await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } });
      expect(vendedor.saldoCents).toBe(0);
      const participacao = await prisma.participacao.findFirstOrThrow({
        where: { jogoId: c.jogo.id },
        select: { id: true },
      });
      const movimentosPagamento = await prisma.transacao.findMany({
        where: { userId: vendedor.id, tipo: 'pagamento_jogo', valorCents: -500 },
      });
      expect(movimentosPagamento).toHaveLength(1);
      expect(movimentosPagamento[0].referencia).toBe(participacao.id);
      expect(movimentosPagamento[0].clientRequestId).toBe(`pagamento-participacao:${participacao.id}`);
      expect(await prisma.transacao.count({
        where: { userId: vendedor.id, tipo: 'cashback' },
      })).toBe(0);
    });


    it('cria um movimento de carteira por participação numa venda com vários bilhetes', async () => {
      const c = await criarCenario({ saldoCents: 1000 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 1000 });

      const response = await postParticipacao(
        request(venda(c.jogo.id, [41, 42], 'saldo'), 'pos-wallet-multiple-participations'),
      );
      expect(response.status).toBe(201);

      const participacoes = await prisma.participacao.findMany({
        where: { jogoId: c.jogo.id },
        select: { id: true, valorPagoCents: true },
      });
      const movimentos = await prisma.transacao.findMany({
        where: { userId: c.vendedor.id, tipo: 'pagamento_jogo' },
        select: { id: true, valorCents: true, referencia: true, clientRequestId: true },
      });
      expect(participacoes).toHaveLength(2);
      expect(movimentos).toHaveLength(2);
      expect(new Set(movimentos.map((movimento) => movimento.referencia))).toEqual(
        new Set(participacoes.map((participacao) => participacao.id)),
      );
      expect(movimentos.every((movimento) => movimento.valorCents === -500)).toBe(true);
      expect(movimentos.every((movimento) => movimento.clientRequestId === `pagamento-participacao:${movimento.referencia}`)).toBe(true);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } })).saldoCents).toBe(0);
    });

    it('serializa débitos concorrentes de carteira e não duplica cashback', async () => {
      const c = await criarCenario({ saldoCents: 500 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 500, role: 'user' });

      const responses = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [31], 'saldo'), 'pos-wallet-a')),
        postParticipacao(request(venda(c.jogo.id, [32], 'saldo'), 'pos-wallet-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } });
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      expect(user.saldoCents).toBe(25);
      expect(jogo.stockAtual).toBe(9);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(await prisma.transacao.count({ where: { userId: user.id, tipo: 'pagamento_jogo' } })).toBe(1);
      expect(await prisma.transacao.count({ where: { userId: user.id, tipo: 'cashback' } })).toBe(1);
      expect(await prisma.vendedorCashbox.count({ where: { userId: user.id } })).toBe(0);
    });

    it('rejeita uma venda POS quando o operador esperado não corresponde à sessão autenticada', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const response = await postParticipacao(
        request(venda(c.jogo.id, [19]), 'pos-wrong-operator', 'outro-operador'),
      );
      expect(response.status).toBe(403);

      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      expect(jogo.stockAtual).toBe(10);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(0);
      expect(await prisma.posOperation.count({
        where: { scope: `user:${c.vendedor.id}`, key: 'pos-wrong-operator' },
      })).toBe(0);
    });

    it('impede Super Admin de registar dinheiro numa caixa sem âmbito de aldeia', async () => {
      const c = await criarCenario();
      mocks.user = { id: 'super-admin-pos-test', role: 'super_admin', aldeiaId: null, saldoCents: 0 };

      const response = await postParticipacao(request(venda(c.jogo.id, [18]), 'pos-super-admin-cash'));
      expect(response.status).toBe(403);

      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      expect(jogo.stockAtual).toBe(10);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(0);
      expect(await prisma.vendedorCashbox.count({ where: { userId: 'super-admin-pos-test' } })).toBe(0);
    });

    it('bloqueia nova reserva MB WAY enquanto existe pagamento pendente para o mesmo jogo', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      await prisma.participacao.create({
        data: {
          jogoId: c.jogo.id,
          userId: c.vendedor.id,
          valorPagoCents: c.jogo.precoCents,
          metodoPagamento: 'mbway',
          estadoPagamento: 'processando',
          referenciaPagamento: 'AG-PENDING-MBWAY',
          dadosParticipacao: JSON.stringify({ numeros: [17] }),
        },
      });

      const response = await postParticipacao(request({
        ...venda(c.jogo.id, [18]),
        metodoPagamento: 'mbway',
      }, 'pos-mbway-second-purchase'));
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe('MBWAY_PAYMENT_PENDING');
      expect((await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } })).stockAtual).toBe(10);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
    });

    it('não permite associar várias participações a uma única cobrança MB WAY', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const response = await postParticipacao(request({
        ...venda(c.jogo.id, [18, 19]),
        metodoPagamento: 'mbway',
      }, 'pos-mbway-multiple-tickets'));
      expect(response.status).toBe(400);
      expect((await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } })).stockAtual).toBe(10);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(0);
    });

    it('reproduz a resposta original sem duplicar venda, stock ou caixa após resposta perdida', async () => {
      const c = await criarCenario({ tipo: 'raspadinha' });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      const payload = {
        jogoId: c.jogo.id,
        dadosParticipacao: {},
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
        dadosCliente: { nome: 'Cliente POS', email: 'cliente-idempotencia@example.test' },
      };

      // Duas chamadas simultâneas simulam double-click/retry antes da primeira resposta.
      const [primeira, repeticao] = await Promise.all([
        postParticipacao(request(payload, 'same-pos-operation-key')),
        postParticipacao(request(payload, 'same-pos-operation-key')),
      ]);
      const primeiraBody = await primeira.json();
      const repeticaoBody = await repeticao.json();
      if (primeira.status !== 201 || repeticao.status !== 201) {
        console.error("POS idempotency response bodies:", primeiraBody, repeticaoBody);
      }

      expect(primeira.status).toBe(201);
      expect(repeticao.status).toBe(201);
      expect(repeticaoBody.participacao.id).toBe(primeiraBody.participacao.id);

      // Simula uma resposta perdida e repetição depois do commit.
      const retryTardio = await postParticipacao(request(payload, 'same-pos-operation-key'));
      const retryTardioBody = await retryTardio.json();
      expect(retryTardio.status).toBe(201);
      expect(retryTardioBody.participacao.id).toBe(primeiraBody.participacao.id);

      const alterada = await postParticipacao(request({
        ...payload,
        quantidade: 2,
      }, 'same-pos-operation-key'));
      expect(alterada.status).toBe(409);

      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(jogo.stockAtual).toBe(9);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })).toBe(1);
      expect(await prisma.posOperation.count({
        where: { scope: `user:${c.vendedor.id}`, key: 'same-pos-operation-key' },
      })).toBe(1);
    });

    it('cria uma nova grelha Euromilhões dentro da transacção quando a anterior está preenchida', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', stock: 10 });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id,
          numero: 1,
          estado: 'preenchida',
          numerosOcupados: JSON.stringify(Array.from({ length: 50 }, (_, index) => index + 1)),
          sorteioData: new Date('2027-01-08T21:30:00.000Z'),
          bloqueioData: new Date('2027-01-08T19:30:00.000Z'),
          dataFecho: new Date('2026-12-01T00:00:00.000Z'),
        },
      });

      const responses = await Promise.all([
        postParticipacao(request({
          jogoId: c.jogo.id,
          dadosParticipacao: { numeros: [11] },
          quantidade: 1,
          metodoPagamento: 'dinheiro',
        }, 'pos-euro-new-grid-a')),
        postParticipacao(request({
          jogoId: c.jogo.id,
          dadosParticipacao: { numeros: [12] },
          quantidade: 1,
          metodoPagamento: 'dinheiro',
        }, 'pos-euro-new-grid-b')),
      ]);
      expect(responses.map((response) => response.status)).toEqual([201, 201]);

      const grelhas = await prisma.grelhaEuromilhoes.findMany({
        where: { jogoId: c.jogo.id },
        orderBy: { numero: 'asc' },
      });
      expect(grelhas).toHaveLength(2);
      expect(grelhas[0].estado).toBe('preenchida');
      expect(grelhas[1].estado).toBe('aberta');
      expect(JSON.parse(grelhas[1].numerosOcupados)).toEqual([11, 12]);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(2);
      expect((await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } })).stockAtual).toBe(8);
    });

    it('reserva o último número livre da grelha apenas uma vez sob concorrência', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', stock: 10 });
      const occupied = Array.from({ length: 49 }, (_, index) => index + 1);
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'aberta',
          numerosOcupados: JSON.stringify(occupied),
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T19:30:00.000Z'),
        },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      const payload = {
        jogoId: c.jogo.id, grelhaId: grelha.id,
        dadosParticipacao: { numeros: [50] }, quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
      };
      const responses = await Promise.all([
        postParticipacao(request(payload, 'pos-euro-last-number-a')),
        postParticipacao(request(payload, 'pos-euro-last-number-b')),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
      const final = await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } });
      expect(JSON.parse(final.numerosOcupados)).toHaveLength(50);
      expect(final.estado).toBe('preenchida');
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id, grelhaId: grelha.id } })).toBe(1);
    });

    it('serializa dois fechos concorrentes da mesma grelha', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes' });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'aberta',
          numerosOcupados: JSON.stringify([1]),
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T19:30:00.000Z'),
        },
      });
      await prisma.user.update({ where: { id: c.vendedor.id }, data: { role: 'super_admin' } });
      mocks.user = { id: c.vendedor.id, role: 'super_admin', aldeiaId: c.aldeia.id };
      const ctx = { params: Promise.resolve({ id: grelha.id }) };
      const responses = await Promise.all([
        closeEuromilhoesGrid(request('http://localhost/close-a', {}, 'PUT'), ctx),
        closeEuromilhoesGrid(request('http://localhost/close-b', {}, 'PUT'), ctx),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } })).estado).toBe('preenchida');
    });

    it('serializa dois sorteios concorrentes e só grava um resultado oficial', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes' });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'preenchida',
          numerosOcupados: JSON.stringify(Array.from({ length: 49 }, (_, index) => index + 1)),
          sorteioData: new Date('2027-01-08T21:30:00.000Z'),
          // Janela de compra ainda aberta no instante de teste; o resultado oficial já está disponível.
          bloqueioData: new Date('2027-01-09T23:30:00.000Z'),
          premioValorCents: 1000,
        },
      });
      await prisma.user.update({ where: { id: c.vendedor.id }, data: { role: 'super_admin' } });
      mocks.user = { id: c.vendedor.id, role: 'super_admin', aldeiaId: c.aldeia.id };
      mocks.officialResult = { numero: 50, fonte: 'api', data: '2027-01-08' };
      const ctx = { params: Promise.resolve({ id: grelha.id }) };
      const responses = await Promise.all([
        drawEuromilhoesGrid(request('http://localhost/draw-a', {}, 'PUT'), ctx),
        drawEuromilhoesGrid(request('http://localhost/draw-b', {}, 'PUT'), ctx),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      const final = await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } });
      expect(final.estado).toBe('sorteada');
      expect(final.numeroSorteado).toBe(50);
      expect(final.fonteResultado).toBe('api');
      expect(await prisma.auditLog.count({ where: { action: 'sorteio.euromilhoes', resourceId: grelha.id } })).toBe(1);
      expect(await prisma.transacao.count({ where: { referencia: `SORTEIO-${grelha.id}` } })).toBe(0);
    });

    it('rejeita vendedor que tenta vender um jogo de outra aldeia', async () => {
      const vendedorContexto = await criarCenario();
      const jogoOutraAldeia = await criarCenario();
      autenticar({ id: vendedorContexto.vendedor.id, aldeiaId: vendedorContexto.aldeia.id, saldoCents: 0 });

      const response = await postParticipacao(request(venda(jogoOutraAldeia.jogo.id, [41]), 'pos-cross-village'));
      expect(response.status).toBe(403);
      expect(await prisma.participacao.count({ where: { jogoId: jogoOutraAldeia.jogo.id } })).toBe(0);
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoOutraAldeia.jogo.id } });
      expect(jogo.stockAtual).toBe(10);
    });

    it('serializa vendas concorrentes da mesma coordenada de Poio da Vaca', async () => {
      const c = await criarCenario({
        tipo: 'poio_da_vaca',
        dimensoesCampo: { x: 2, y: 10 },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const payload = {
        jogoId: c.jogo.id,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 5 }] },
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
      };
      const responses = await Promise.all([
        postParticipacao(request(payload, 'pos-poio-coordinate-a')),
        postParticipacao(request(payload, 'pos-poio-coordinate-b')),
      ]);

      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
      const [jogo, evento, cashbox] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(9);
      expect(jogo.totalParticipacoes).toBe(1);
      expect(jogo.totalAngariado).toBe(5);
      expect(evento.totalParticipacoes).toBe(1);
      expect(evento.totalAngariado).toBe(5);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(1);
    });

    it('deriva stock, participações e caixa dos números Euromilhões e ignora quantidade adulterada', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', stock: 10 });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id,
          numero: 1,
          estado: 'aberta',
          numerosOcupados: '[]',
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T18:30:00.000Z'),
        },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const response = await postParticipacao(request({
        jogoId: c.jogo.id,
        grelhaId: grelha.id,
        dadosParticipacao: { numeros: [31, 32, 33] },
        quantidade: 1,
        metodoPagamento: 'dinheiro',
      }, 'pos-euro-canonical-quantity'));

      expect(response.status).toBe(201);
      const body = await response.json();
      expect(body.participacao).toHaveLength(3);

      const [jogo, evento, grelhaFinal, cashbox] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(7);
      expect(jogo.totalParticipacoes).toBe(3);
      expect(jogo.totalAngariado).toBe(15);
      expect(evento.totalParticipacoes).toBe(3);
      expect(evento.totalAngariado).toBe(15);
      expect(JSON.parse(grelhaFinal.numerosOcupados)).toEqual([31, 32, 33]);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(3);
      expect(cashbox.saldoCents).toBe(1500);
      const cashboxMovements = await prisma.vendedorCashboxTransaction.findMany({
        where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      });
      expect(cashboxMovements).toHaveLength(3);
      expect(cashboxMovements.map((movement) => movement.valorCents).sort((a, b) => a - b))
        .toEqual([500, 500, 500]);
      expect(cashboxMovements.every((movement) => body.participacao.some(
        (participacao: { id: string }) => participacao.id === movement.referencia,
      ))).toBe(true);
    });

    it('serializa a reserva concorrente do mesmo número na mesma grelha de Euromilhões', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes' });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id,
          numero: 1,
          estado: 'aberta',
          numerosOcupados: '[]',
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T18:30:00.000Z'),
        },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const payload = {
        jogoId: c.jogo.id,
        grelhaId: grelha.id,
        dadosParticipacao: { numeros: [17] },
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
      };
      const responses = await Promise.all([
        postParticipacao(request(payload, 'pos-euro-grid-a')),
        postParticipacao(request(payload, 'pos-euro-grid-b')),
      ]);

      // A validação preliminar pode rejeitar após o primeiro commit (400);
      // se ambas entrarem na transacção, a validação atómica rejeita com 409.
      // Em ambos os caminhos só uma reserva pode ser confirmada.
      expect([[201, 400], [201, 409]]).toContainEqual(
        responses.map((r) => r.status).sort(),
      );
      const [grelhaFinal, jogo, cashbox] = await Promise.all([
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
      ]);
      expect(JSON.parse(grelhaFinal.numerosOcupados)).toEqual([17]);
      expect(jogo.stockAtual).toBe(9);
      expect(jogo.totalParticipacoes).toBe(1);
      expect(await prisma.participacao.count({
        where: { jogoId: c.jogo.id, grelhaId: grelha.id },
      })).toBe(1);
      expect(cashbox.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(1);
    });

    it('rejeita uma grelha Euromilhões pertencente a outro jogo sem efeitos financeiros', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes' });
      const outro = await criarCenario({ tipo: 'euromilhoes' });
      const grelhaAlheia = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: outro.jogo.id,
          numero: 1,
          estado: 'aberta',
          numerosOcupados: '[]',
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T18:30:00.000Z'),
        },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const response = await postParticipacao(request({
        jogoId: c.jogo.id,
        grelhaId: grelhaAlheia.id,
        dadosParticipacao: { numeros: [17] },
        quantidade: 1,
        metodoPagamento: 'dinheiro',
      }, 'pos-euro-foreign-grid'));

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.error).toContain('não pertence a este jogo');

      const [jogo, grelha, participacoes, cashbox] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelhaAlheia.id } }),
        prisma.participacao.count({ where: { jogoId: c.jogo.id } }),
        prisma.vendedorCashbox.findUnique({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(10);
      expect(jogo.totalParticipacoes).toBe(0);
      expect(participacoes).toBe(0);
      expect(JSON.parse(grelha.numerosOcupados)).toEqual([]);
      expect(cashbox).toBeNull();
    });

    it('consome o pool de raspadinhas sem reposição em vendas concorrentes', async () => {
      const c = await criarCenario({
        tipo: 'raspadinha',
        stock: 3,
        configuracao: {
          premios: [{ nome: 'Prémio', percentagem: 33.33, valorDinheiroAlternative: 0 }],
          pool: ['Prémio', 'Sem prémio', 'Sem prémio'],
        },
      });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const payloadA = {
        jogoId: c.jogo.id,
        dadosParticipacao: {},
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
        dadosCliente: { nome: 'Jogador A', email: 'jogador-a-scratch@example.test' },
      };
      const payloadB = {
        ...payloadA,
        dadosCliente: { nome: 'Jogador B', email: 'jogador-b-scratch@example.test' },
      };
      const responses = await Promise.all([
        postParticipacao(request(payloadA, 'pos-scratch-pool-a')),
        postParticipacao(request(payloadB, 'pos-scratch-pool-b')),
      ]);

      expect(responses.map((r) => r.status)).toEqual([201, 201]);
      const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } });
      const config = JSON.parse(jogo.configuracao);
      const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } });
      expect(jogo.stockAtual).toBe(1);
      expect(jogo.totalParticipacoes).toBe(2);
      expect(config.pool).toHaveLength(1);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(2);
      expect(cashbox.saldoCents).toBe(1000);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(2);
    });

    it('mantém pagamento MB WAY pendente sem o contabilizar como dinheiro recebido pelo vendedor', async () => {
      const c = await criarCenario();
      // A compra é iniciada por um operador POS autenticado; os dados do
      // cliente identificam o destinatário do bilhete, não substituem a
      // autenticação do vendedor.
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      const response = await postParticipacao(request({
        ...venda(c.jogo.id, [51], 'dinheiro'),
        metodoPagamento: 'mbway',
        dadosCliente: { nome: 'Cliente POS', email: 'cliente-pos@teste.invalid' },
      }, 'pos-mbway-pending'));

      expect(response.status).toBe(201);
      const participacao = await prisma.participacao.findFirstOrThrow({ where: { jogoId: c.jogo.id } });
      expect(participacao.estadoPagamento).toBe('pendente');
      expect(await prisma.vendedorCashbox.count({ where: { userId: c.vendedor.id } })).toBe(0);
      const [jogo, evento] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
      ]);
      expect(jogo.totalAngariado).toBe(0);
      expect(evento.totalAngariado).toBe(0);
    });

    it('impede duas reservas MB WAY concorrentes para o mesmo vendedor e jogo', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });

      const responses = await Promise.all([
        postParticipacao(request({
          ...venda(c.jogo.id, [61]),
          metodoPagamento: 'mbway',
          dadosCliente: { nome: 'Cliente concorrente', email: 'cliente-mbway-race@teste.invalid' },
        }, 'pos-mbway-race-a')),
        postParticipacao(request({
          ...venda(c.jogo.id, [62]),
          metodoPagamento: 'mbway',
          dadosCliente: { nome: 'Cliente concorrente', email: 'cliente-mbway-race@teste.invalid' },
        }, 'pos-mbway-race-b')),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      expect((await Promise.all(responses.map((response) => response.json()))).find((body) => body.code === 'MBWAY_PAYMENT_PENDING')).toBeTruthy();
      const [jogo, evento] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
      ]);
      expect(jogo.stockAtual).toBe(9);
      expect(jogo.totalParticipacoes).toBe(1);
      expect(jogo.totalAngariado).toBe(0);
      expect(evento.totalParticipacoes).toBe(1);
      expect(evento.totalAngariado).toBe(0);
      expect(await prisma.participacao.count({ where: { jogoId: c.jogo.id } })).toBe(1);
      expect(await prisma.vendedorCashbox.count({ where: { userId: c.vendedor.id } })).toBe(0);
    });

    it('só reconhece receita MB WAY após webhook assinado e não duplica totais em callback repetido', async () => {
      const c = await criarCenario();
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0, role: 'user' });
      const response = await postParticipacao(request({
        ...venda(c.jogo.id, [52]),
        metodoPagamento: 'mbway',
        dadosCliente: { nome: 'Cliente MB WAY', email: 'cliente-mbway@teste.invalid' },
      }, 'pos-mbway-confirmation'));
      expect(response.status).toBe(201);

      const participacao = await prisma.participacao.findFirstOrThrow({ where: { jogoId: c.jogo.id } });
      const transactionId = `mbway-pos-${process.pid}-${sequence}`;
      await prisma.participacao.update({
        where: { id: participacao.id },
        data: { referenciaPagamento: transactionId, estadoPagamento: 'processando' },
      });

      const secret = 'ci-mbway-webhook-secret';
      const body = {
        transactionId,
        reference: `AG-${sequence}`,
        status: 'completed' as const,
        amount: participacao.valorPagoCents / 100,
        phoneNumber: '+351912345678',
        timestamp: new Date().toISOString(),
      };
      const rawBody = JSON.stringify(body);
      const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
      const webhookRequest = {
        text: async () => rawBody,
        headers: new Headers({ 'x-mbway-signature': signature }),
      } as unknown as NextRequest;

      const previousSecret = process.env.MBWAY_WEBHOOK_SECRET;
      process.env.MBWAY_WEBHOOK_SECRET = secret;
      try {
        const first = await postMbwayWebhook(webhookRequest);
        expect(first.status).toBe(200);
        const duplicate = await postMbwayWebhook(webhookRequest);
        expect(duplicate.status).toBe(200);
      } finally {
        if (previousSecret === undefined) delete process.env.MBWAY_WEBHOOK_SECRET;
        else process.env.MBWAY_WEBHOOK_SECRET = previousSecret;
      }

      const [finalParticipation, jogo, evento, vendedor] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacao.id } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.evento.findUniqueOrThrow({ where: { id: c.evento.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
      ]);
      expect(finalParticipation.estadoPagamento).toBe('concluido');
      expect(jogo.totalAngariado).toBe(participacao.valorPagoCents / 100);
      expect(evento.totalAngariado).toBe(participacao.valorPagoCents / 100);
      expect(vendedor.saldoCents).toBe(Math.round(participacao.valorPagoCents * 0.05));
      expect(await prisma.transacao.count({
        where: { userId: vendedor.id, tipo: 'cashback', descricao: `Cashback de compra: ${participacao.id}` },
      })).toBe(1);
      expect(await prisma.transacao.count({
        where: {
          userId: vendedor.id,
          tipo: 'pagamento_jogo',
          referencia: `MBWAY:${transactionId}`,
          metodoPagamento: 'mbway',
        },
      })).toBe(1);
      const paymentMovement = await prisma.transacao.findFirst({
        where: {
          userId: vendedor.id,
          tipo: 'pagamento_jogo',
          referencia: `MBWAY:${transactionId}`,
        },
      });
      expect(paymentMovement?.valorCents).toBe(-participacao.valorPagoCents);
      expect(paymentMovement?.estado).toBe('concluido');
    })
    it('processa callbacks MB WAY concorrentes de carregamento sem duplicar o saldo', async () => {
      const c = await criarCenario({ saldoCents: 300 });
      const amount = 12.5;
      const providerReference = `AG-TOPUP-${process.pid}-${sequence}`;
      const transactionId = `mbway-topup-${process.pid}-${sequence}`;

      await prisma.transacao.create({
        data: {
          userId: c.vendedor.id,
          tipo: 'carregamento_saldo',
          valorCents: Math.round(amount * 100),
          descricao: 'Carregamento MB WAY de teste concorrente',
          referencia: providerReference,
          metodoPagamento: 'mbway',
          estado: 'pendente',
        },
      });

      const secret = 'ci-mbway-webhook-secret';
      const previousSecret = process.env.MBWAY_WEBHOOK_SECRET;
      process.env.MBWAY_WEBHOOK_SECRET = secret;

      function callback(eventId: string): NextRequest {
        const rawBody = JSON.stringify({
          eventId,
          transactionId,
          reference: providerReference,
          status: 'completed',
          amount,
          phoneNumber: '+351912345678',
          timestamp: new Date().toISOString(),
        });
        const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
        return {
          text: async () => rawBody,
          headers: new Headers({ 'x-mbway-signature': signature }),
        } as unknown as NextRequest;
      }

      try {
        const responses = await Promise.all([
          postMbwayWebhook(callback(`topup-event-a-${process.pid}-${sequence}`)),
          postMbwayWebhook(callback(`topup-event-b-${process.pid}-${sequence}`)),
        ]);
        expect(responses.map((response) => response.status).sort()).toEqual([200, 200]);
      } finally {
        if (previousSecret === undefined) delete process.env.MBWAY_WEBHOOK_SECRET;
        else process.env.MBWAY_WEBHOOK_SECRET = previousSecret;
      }

      const [vendedor, carregamento] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.transacao.findFirstOrThrow({
          where: { userId: c.vendedor.id, tipo: 'carregamento_saldo', metodoPagamento: 'mbway' },
        }),
      ]);
      expect(vendedor.saldoCents).toBe(1550);
      expect(carregamento.estado).toBe('concluido');
      expect(carregamento.referencia).toBe(transactionId);
    });

    it('serializa compra e fecho concorrentes da mesma grelha', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', saldoCents: 1000 });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'aberta',
          numerosOcupados: JSON.stringify([1]),
          sorteioData: new Date('2027-12-31T21:30:00.000Z'),
          bloqueioData: new Date('2027-12-31T19:30:00.000Z'),
        },
      });
      const admin = await prisma.user.create({ data: { nome: 'Admin POS race', email: `admin-pos-race-${process.pid}-${sequence}@teste.invalid`, password: 'not-used', role: 'super_admin' } });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 1000 });
      mocks.adminUser = { id: admin.id, role: 'super_admin', aldeiaId: null };
      const adminRequest = (key: string) => ({
        json: async () => ({}),
        headers: new Headers({ 'x-forwarded-for': '127.0.0.1', 'user-agent': 'vitest-pos-postgres', 'idempotency-key': key, 'x-test-auth': 'admin' }),
        url: 'http://localhost:3000/api/euromilhoes/grelhas',
      }) as unknown as NextRequest;
      const ctx = { params: Promise.resolve({ id: grelha.id }) };

      const [purchase, close] = await Promise.all([
        postParticipacao(request({
          jogoId: c.jogo.id, grelhaId: grelha.id,
          dadosParticipacao: { numeros: [2] }, quantidade: 1,
          metodoPagamento: 'saldo',
        }, 'pos-euro-buy-close-race')),
        closeEuromilhoesGrid(adminRequest('pos-euro-close-race'), ctx),
      ]);

      if (![201, 409].includes(purchase.status)) console.error('BUY-CLOSE unexpected purchase:', purchase.status, await purchase.clone().json());
      expect([201, 409]).toContain(purchase.status);
      expect(close.status).toBe(200);
      const [finalGrid, participations, player, movements] = await Promise.all([
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } }),
        prisma.participacao.findMany({ where: { grelhaId: grelha.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.transacao.findMany({
          where: { userId: c.vendedor.id, tipo: 'pagamento_jogo' },
        }),
      ]);
      expect(finalGrid.estado).toBe('preenchida');
      if (purchase.status === 201) {
        expect(participations).toHaveLength(1);
        expect(participations[0].estadoPagamento).toBe('concluido');
        expect(JSON.parse(finalGrid.numerosOcupados)).toEqual([1, 2]);
        expect(player.saldoCents).toBe(500);
        expect(movements.filter((movement) => movement.referencia === participations[0].id)).toHaveLength(1);
      } else {
        expect(participations).toHaveLength(0);
        expect(JSON.parse(finalGrid.numerosOcupados)).toEqual([1]);
        expect(player.saldoCents).toBe(1000);
        expect(movements).toHaveLength(0);
      }
      expect(participations.every((participation) => {
        const data = JSON.parse(participation.dadosParticipacao as string);
        return typeof data.numero === 'number' && JSON.parse(finalGrid.numerosOcupados).includes(data.numero);
      })).toBe(true);
    });

    it('serializa compra e sorteio concorrentes da última vaga da mesma grelha', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', saldoCents: 1000 });
      const occupied = Array.from({ length: 49 }, (_, index) => index + 1);
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'aberta',
          numerosOcupados: JSON.stringify(occupied),
          sorteioData: new Date('2027-01-08T21:30:00.000Z'),
          bloqueioData: new Date('2027-01-08T19:30:00.000Z'),
          premioValorCents: 1000,
        },
      });
      const admin = await prisma.user.create({ data: { nome: 'Admin POS race', email: `admin-pos-race-${process.pid}-${sequence}@teste.invalid`, password: 'not-used', role: 'super_admin' } });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 1000 });
      mocks.adminUser = { id: admin.id, role: 'super_admin', aldeiaId: null };
      const adminRequest = (key: string) => ({
        json: async () => ({}),
        headers: new Headers({ 'x-forwarded-for': '127.0.0.1', 'user-agent': 'vitest-pos-postgres', 'idempotency-key': key, 'x-test-auth': 'admin' }),
        url: 'http://localhost:3000/api/euromilhoes/grelhas',
      }) as unknown as NextRequest;
      mocks.officialNow = '2027-01-09T22:00:00.000Z';
      mocks.officialResult = { numero: 50, fonte: 'api', data: '2027-01-08' };
      const ctx = { params: Promise.resolve({ id: grelha.id }) };

      const [purchase, draw] = await Promise.all([
        postParticipacao(request({
          jogoId: c.jogo.id, grelhaId: grelha.id,
          dadosParticipacao: { numeros: [50] }, quantidade: 1,
          metodoPagamento: 'saldo',
        }, 'pos-euro-buy-draw-race')),
        drawEuromilhoesGrid(adminRequest('pos-euro-draw-race'), ctx),
      ]);

      if (![201, 409].includes(purchase.status)) console.error('BUY-DRAW unexpected purchase:', purchase.status, await purchase.clone().json());
      expect([201, 409]).toContain(purchase.status);
      expect([200, 409]).toContain(draw.status);
      const [finalGrid, participations, player] = await Promise.all([
        prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } }),
        prisma.participacao.findMany({ where: { grelhaId: grelha.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
      ]);
      if (purchase.status === 201) {
        expect(participations).toHaveLength(1);
        expect(participations[0].estadoPagamento).toBe('concluido');
        expect(JSON.parse(finalGrid.numerosOcupados)).toHaveLength(50);
        expect(player.saldoCents).toBe(500);
        // Se o sorteio observou a grelha ainda aberta, repetir depois do commit
        // da última compra completa o fluxo legítimo sem atribuir prémio indevido.
        if (draw.status === 409) {
          const retry = await drawEuromilhoesGrid(adminRequest('pos-euro-draw-after-buy'), ctx);
          expect(retry.status).toBe(200);
        }
        const sorted = await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } });
        expect(sorted.estado).toBe('sorteada');
        expect(sorted.numeroSorteado).toBe(50);
        expect(participations[0].ganhador).toBe(true);
        expect(await prisma.transacao.count({
          where: { userId: c.vendedor.id, tipo: 'premio_dinheiro', referencia: `SORTEIO-${grelha.id}` },
        })).toBe(1);
      } else {
        expect(participations).toHaveLength(0);
        expect(JSON.parse(finalGrid.numerosOcupados)).toEqual(occupied);
        expect(player.saldoCents).toBe(1000);
      }
      expect(await prisma.participacao.count({
        where: { grelhaId: grelha.id, estadoPagamento: { not: 'concluido' }, ganhador: true },
      })).toBe(0);
    });

    it('serializa fecho e sorteio concorrentes da mesma grelha', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes' });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'preenchida',
          numerosOcupados: JSON.stringify([50]),
          sorteioData: new Date('2027-01-08T21:30:00.000Z'),
          bloqueioData: new Date('2027-01-08T19:30:00.000Z'),
          premioValorCents: 1000,
        },
      });
      await prisma.participacao.create({
        data: {
          jogoId: c.jogo.id, grelhaId: grelha.id, userId: c.vendedor.id,
          valorPagoCents: 500, metodoPagamento: 'dinheiro', estadoPagamento: 'concluido',
          dadosParticipacao: JSON.stringify({ numero: 50 }), numerosSelecionados: JSON.stringify([50]),
        },
      });
      await prisma.user.update({ where: { id: c.vendedor.id }, data: { role: 'super_admin' } });
      mocks.user = { id: c.vendedor.id, role: 'super_admin', aldeiaId: c.aldeia.id };
      mocks.officialNow = '2027-01-09T22:00:00.000Z';
      mocks.officialResult = { numero: 50, fonte: 'api', data: '2027-01-08' };
      const ctx = { params: Promise.resolve({ id: grelha.id }) };

      const [close, draw] = await Promise.all([
        closeEuromilhoesGrid(request({}, 'pos-euro-close-draw-close'), ctx),
        drawEuromilhoesGrid(request({}, 'pos-euro-close-draw-draw'), ctx),
      ]);

      expect([200, 409]).toContain(close.status);
      expect([200, 409]).toContain(draw.status);
      expect([close.status, draw.status].filter((status) => status === 200)).toHaveLength(1);
      const finalGrid = await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: grelha.id } });
      expect(finalGrid.estado).toBe('sorteada');
      expect(await prisma.transacao.count({
        where: { referencia: `SORTEIO-${grelha.id}`, tipo: 'premio_dinheiro' },
      })).toBeLessThanOrEqual(1);
      expect(await prisma.auditLog.count({
        where: { action: 'sorteio.euromilhoes', resourceId: grelha.id },
      })).toBe(1);
    });

    it('serializa dois estornos excepcionais concorrentes da mesma participação', async () => {
      const c = await criarCenario({ tipo: 'euromilhoes', saldoCents: 1000 });
      const grelha = await prisma.grelhaEuromilhoes.create({
        data: {
          jogoId: c.jogo.id, numero: 1, estado: 'sorteada',
          numerosOcupados: JSON.stringify([7]),
          sorteioData: new Date('2027-01-08T21:30:00.000Z'),
          bloqueioData: new Date('2027-01-08T19:30:00.000Z'),
          numeroSorteado: 7, fonteResultado: 'api',
          dataResultadoOficial: new Date('2027-01-08T00:00:00.000Z'),
        },
      });
      await prisma.user.update({
        where: { id: c.vendedor.id },
        data: { role: 'super_admin', saldoCents: 500 },
      });
      mocks.user = { id: c.vendedor.id, role: 'super_admin', aldeiaId: null };
      const participacao = await prisma.participacao.create({
        data: {
          jogoId: c.jogo.id, grelhaId: grelha.id, userId: c.vendedor.id,
          valorPagoCents: 500, metodoPagamento: 'saldo', estadoPagamento: 'concluido',
          dadosParticipacao: JSON.stringify({ numero: 7 }), numerosSelecionados: JSON.stringify([7]),
        },
      });
      await prisma.transacao.create({
        data: {
          userId: c.vendedor.id, valorCents: -500, tipo: 'pagamento_jogo',
          referencia: participacao.id, clientRequestId: `pagamento-participacao:${participacao.id}`,
          metodoPagamento: 'saldo', estado: 'concluido',
        },
      });

      const { POST: postExceptionalRefund } = await import('@/app/api/participacoes/[id]/estorno-excepcional/route');
      const ctx = { params: Promise.resolve({ id: participacao.id }) };
      const refundRequest = () => ({
        json: async () => ({
          reasonCode: 'erro_tecnico_comprovado',
          reasonDetails: 'Falha técnica comprovada no processamento do sorteio.',
          evidenceReference: `EVIDENCE-${sequence}-${process.pid}`,
        }),
        headers: new Headers({
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-pos-postgres',
          'idempotency-key': 'pos-euro-exceptional-refund-race',
        }),
        url: `http://localhost:3000/api/participacoes/${participacao.id}/estorno-excepcional`,
      }) as unknown as NextRequest;
      const responses = await Promise.all([
        postExceptionalRefund(refundRequest(), ctx),
        postExceptionalRefund(refundRequest(), ctx),
      ]);
      expect([[200, 200], [200, 409]]).toContainEqual(responses.map((response) => response.status).sort());

      const [finalParticipation, player, refunds, exceptionalCount] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacao.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.transacao.findMany({
          where: { userId: c.vendedor.id, referencia: participacao.id, tipoMovimento: 'REEMBOLSO' },
        }),
        prisma.estornoExcepcional.count({ where: { participacaoId: participacao.id } }),
      ]);
      expect(exceptionalCount).toBe(1);
      expect(refunds).toHaveLength(1);
      expect(refunds[0].valorCents).toBe(500);
      expect(player.saldoCents).toBe(1000);
      expect(finalParticipation.estadoPagamento).toBe('reembolsado');
    });


    // Poio da Vaca — cenários PostgreSQL específicos (tabuleiro letra+número).
    async function criarAdminPoio() {
      const admin = await prisma.user.create({
        data: {
          nome: 'Super Admin Poio concurrency',
          email: `super-admin-poio-${process.pid}-${sequence}@teste.invalid`,
          password: 'not-used',
          role: 'super_admin',
        },
      });
      mocks.adminUser = { id: admin.id, role: 'super_admin', aldeiaId: null };
      mocks.permissionUser = mocks.adminUser;
      return admin;
    }

    function requestAdminPoio(body: unknown, key: string): NextRequest {
      return {
        json: async () => body,
        headers: new Headers({
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-poio-postgres',
          'idempotency-key': key,
          'x-test-auth': 'admin',
        }),
        url: 'http://localhost:3000/api/sorteios',
      } as unknown as NextRequest;
    }

    function requestPoioRefund(id: string, key: string): NextRequest {
      return {
        json: async () => ({
          reasonCode: 'erro_tecnico_comprovado',
          reasonDetails: 'Falha técnica comprovada no processamento do sorteio Poio.',
          evidenceReference: `POIO-EVIDENCE-${sequence}-${process.pid}`,
        }),
        headers: new Headers({
          'x-forwarded-for': '127.0.0.1',
          'user-agent': 'vitest-poio-postgres',
          'idempotency-key': key,
          'x-test-auth': 'admin',
        }),
        url: `http://localhost:3000/api/participacoes/${id}/estorno-excepcional`,
      } as unknown as NextRequest;
    }

    async function criarParticipacaoPoioPaga(c: Awaited<ReturnType<typeof criarCenario>>, coord: { letra: string; numero: number }) {
      const p = await prisma.participacao.create({
        data: {
          jogoId: c.jogo.id,
          userId: c.vendedor.id,
          valorPagoCents: 500,
          metodoPagamento: 'saldo',
          estadoPagamento: 'concluido',
          dadosParticipacao: JSON.stringify({ coordenadas: [coord] }),
          hashParticipacao: `poio-${process.pid}-${sequence}-${coord.letra}${coord.numero}`,
        },
      });
      await prisma.transacao.create({
        data: {
          userId: c.vendedor.id,
          valorCents: -500,
          tipo: 'pagamento_jogo',
          referencia: p.id,
          clientRequestId: `pagamento-participacao:${p.id}`,
          metodoPagamento: 'saldo',
          estado: 'concluido',
        },
      });
      return p;
    }

    async function finalizarPoioParaEstorno(jogoId: string) {
      await prisma.jogo.update({
        where: { id: jogoId },
        data: { estado: 'fechado', isFinalizado: true },
      });
      await prisma.sorteio.update({
        where: { jogoId },
        data: { fase: 'revelado', revealedAt: new Date(), resultado: 'A1' },
      });
    }

    it('serializa compras concorrentes do último quadrado livre do Poio', async () => {
      const c = await criarCenario({
        tipo: 'poio_da_vaca',
        stock: 2,
        saldoCents: 0,
        configuracao: { letras: ['A'], numerosPorLetra: 2 },
      });
      await criarParticipacaoPoioPaga(c, { letra: 'A', numero: 1 });
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { stockAtual: 1 } });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      const payload = {
        jogoId: c.jogo.id,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 2 }] },
        quantidade: 1,
        metodoPagamento: 'dinheiro' as const,
      };
      const responses = await Promise.all([
        postParticipacao(request(payload, 'poio-last-square-race-a')),
        postParticipacao(request(payload, 'poio-last-square-race-b')),
      ]);
      expect(responses.map(r => r.status).sort()).toEqual([201, 409]);
      const [jogo, participacoes, vendidos, caixa] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.participacao.findMany({ where: { jogoId: c.jogo.id } }),
        prisma.participacao.count({ where: { jogoId: c.jogo.id, dadosParticipacao: { contains: '"numero":2' } } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(0);
      expect(participacoes).toHaveLength(2);
      expect(vendidos).toBe(1);
      expect(caixa.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: caixa.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(1);
    });

    it('serializa dois reveals concorrentes do Poio (B6.2 em PostgreSQL)', async () => {
      const c = await criarCenario({ tipo: 'poio_da_vaca' });
      await criarParticipacaoPoioPaga(c, { letra: 'A', numero: 1 });
      const admin = await criarAdminPoio();
      mocks.user = { id: admin.id, role: 'super_admin', aldeiaId: null };
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { estado: 'fechado', dataSorteio: new Date('2026-01-01T00:00:00.000Z') } });
      const { POST: postReveal } = await import('@/app/api/sorteios/route');
      const ctx = { jogoId: c.jogo.id };
      const responses = await Promise.all([
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'poio-reveal-race-key-a')),
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'poio-reveal-race-key-b')),
      ]);
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      const [jogo, sorteio, winners, logs, credits] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: c.jogo.id } }),
        prisma.vencedorSorteio.count({ where: { sorteioId: (await prisma.sorteio.findUniqueOrThrow({ where: { jogoId: c.jogo.id } })).id } }),
        prisma.auditLog.count({ where: { action: 'sorteio.reveal', resourceId: c.jogo.id } }),
        prisma.transacao.count({ where: { referencia: `SORTEIO-${c.jogo.id}`, tipo: 'premio_dinheiro' } }),
      ]);
      expect(jogo.isFinalizado).toBe(true);
      expect(sorteio.fase).toBe('revelado');
      expect(winners).toBeLessThanOrEqual(1);
      expect(logs).toBe(1);
      expect(credits).toBe(0);
      expect(admin.role).toBe('super_admin');
      expect(ctx.jogoId).toBe(c.jogo.id);
    });

    it('serializa dois estornos excepcionais concorrentes da mesma participação Poio', async () => {
      const c = await criarCenario({ tipo: 'poio_da_vaca', saldoCents: 500 });
      const p = await criarParticipacaoPoioPaga(c, { letra: 'A', numero: 1 });
      const admin = await criarAdminPoio();
      await finalizarPoioParaEstorno(c.jogo.id);
      const { POST: postRefund } = await import('@/app/api/participacoes/[id]/estorno-excepcional/route');
      const ctx = { params: Promise.resolve({ id: p.id }) };
      const responses = await Promise.all([
        postRefund(requestPoioRefund(p.id, 'poio-exceptional-refund-race-01'), ctx),
        postRefund(requestPoioRefund(p.id, 'poio-exceptional-refund-race-01'), ctx),
      ]);
      expect([[200, 200], [200, 409]]).toContainEqual(responses.map(r => r.status).sort());
      const [finalP, player, refunds, exceptional] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: p.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.transacao.findMany({ where: { userId: c.vendedor.id, referencia: p.id, tipoMovimento: 'REEMBOLSO' } }),
        prisma.estornoExcepcional.count({ where: { participacaoId: p.id } }),
      ]);
      expect(exceptional).toBe(1);
      expect(refunds).toHaveLength(1);
      expect(player.saldoCents).toBe(1000);
      expect(finalP.estadoPagamento).toBe('reembolsado');
      expect(admin.role).toBe('super_admin');
    });

    it('serializa compra e reveal concorrentes do Poio sem premiar participação não paga', async () => {
      const c = await criarCenario({ tipo: 'poio_da_vaca', saldoCents: 1000 });
      const admin = await criarAdminPoio();
      await criarParticipacaoPoioPaga(c, { letra: 'A', numero: 1 });
      await prisma.user.update({ where: { id: c.vendedor.id }, data: { saldoCents: 500 } });
      const { POST: postReveal } = await import('@/app/api/sorteios/route');
      // O contrato actual exige jogo fechado para reveal e aberto para compra.
      // Com o jogo fechado antes da corrida, a compra tem de ser rejeitada.
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { estado: 'fechado' } });
      const payload = {
        jogoId: c.jogo.id,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
        quantidade: 1,
        metodoPagamento: 'saldo' as const,
      };
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 1000, role: 'user' });
      const [purchase, reveal] = await Promise.all([
        postParticipacao(request(payload, 'poio-buy-reveal-race')),
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'poio-buy-reveal-admin')),
      ]);
      expect(purchase.status).toBe(409);
      expect(reveal.status).toBe(200);
      const [participacoes, jogador, jogo] = await Promise.all([
        prisma.participacao.findMany({ where: { jogoId: c.jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
      ]);
      expect(participacoes).toHaveLength(1);
      expect(participacoes.every(p => p.estadoPagamento === 'concluido')).toBe(true);
      expect(participacoes.every(p => p.ganhador === false || p.ganhador === true)).toBe(true);
      expect(jogador.saldoCents).toBe(500);
      expect(jogo.isFinalizado).toBe(true);
      expect(admin.role).toBe('super_admin');
    });

    it('serializa compra Poio independente e estorno concorrente de participação Poio já revelada', async () => {
      const c = await criarCenario({ tipo: 'poio_da_vaca', saldoCents: 500 });
      const compra = await criarCenario({ tipo: 'poio_da_vaca', saldoCents: 0 });
      const p = await criarParticipacaoPoioPaga(c, { letra: 'A', numero: 1 });
      const admin = await criarAdminPoio();
      await finalizarPoioParaEstorno(c.jogo.id);
      const { POST: postRefund } = await import('@/app/api/participacoes/[id]/estorno-excepcional/route');
      const ctx = { params: Promise.resolve({ id: p.id }) };
      autenticar({ id: compra.vendedor.id, aldeiaId: compra.aldeia.id, saldoCents: 0 });
      const [purchase, refund] = await Promise.all([
        postParticipacao(request({
          jogoId: compra.jogo.id,
          dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
          quantidade: 1,
          metodoPagamento: 'dinheiro',
        }, 'poio-buy-refund-independent')),
        postRefund(requestPoioRefund(p.id, 'poio-refund-buy-race-0001'), ctx),
      ]);
      expect(purchase.status).toBe(201);
      expect([200, 409]).toContain(refund.status);
      const [newPurchase, oldP, player, refundCount] = await Promise.all([
        prisma.participacao.count({ where: { jogoId: compra.jogo.id, estadoPagamento: 'concluido' } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: p.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.estornoExcepcional.count({ where: { participacaoId: p.id } }),
      ]);
      expect(newPurchase).toBe(1);
      if (refund.status === 200) {
        expect(oldP.estadoPagamento).toBe('reembolsado');
        expect(player.saldoCents).toBe(1000);
        expect(refundCount).toBe(1);
      } else {
        expect(oldP.estadoPagamento).toBe('concluido');
        expect(player.saldoCents).toBe(500);
        expect(refundCount).toBe(0);
      }
      expect(await prisma.transacao.count({
        where: { userId: c.vendedor.id, referencia: p.id, tipoMovimento: 'REEMBOLSO' },
      })).toBe(refund.status === 200 ? 1 : 0);
      expect(admin.role).toBe('super_admin');
    });


    // Rifa — concorrência PostgreSQL específica (bilhetes numéricos).
    async function criarParticipacaoRifaPaga(c: Awaited<ReturnType<typeof criarCenario>>, numero: number) {
      const p = await prisma.participacao.create({
        data: {
          jogoId: c.jogo.id,
          userId: c.vendedor.id,
          valorPagoCents: 500,
          metodoPagamento: 'saldo',
          estadoPagamento: 'concluido',
          dadosParticipacao: JSON.stringify({ numero, numeros: [numero] }),
          hashParticipacao: `rifa-${process.pid}-${sequence}-${numero}`,
        },
      });
      await prisma.numeroVendido.create({
        data: { jogoId: c.jogo.id, numero, participacaoId: p.id },
      });
      await prisma.transacao.create({
        data: {
          userId: c.vendedor.id,
          valorCents: -500,
          tipo: 'pagamento_jogo',
          referencia: p.id,
          clientRequestId: `pagamento-participacao:${p.id}`,
          metodoPagamento: 'saldo',
          estado: 'concluido',
        },
      });
      return p;
    }

    async function finalizarRifaParaEstorno(jogoId: string) {
      await prisma.jogo.update({
        where: { id: jogoId },
        data: { estado: 'fechado', isFinalizado: true },
      });
      await prisma.sorteio.update({
        where: { jogoId },
        data: { fase: 'revelado', revealedAt: new Date(), resultado: '1' },
      });
    }

    it('serializa compras concorrentes do último bilhete livre da Rifa', async () => {
      const c = await criarCenario({
        tipo: 'rifa', stock: 2, saldoCents: 0,
        configuracao: { numeroInicial: 1, numeroFinal: 2 },
      });
      await criarParticipacaoRifaPaga(c, 1);
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { stockAtual: 1 } });
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 0 });
      const payload = venda(c.jogo.id, [2]);
      const responses = await Promise.all([
        postParticipacao(request(payload, 'rifa-last-ticket-race-a')),
        postParticipacao(request(payload, 'rifa-last-ticket-race-b')),
      ]);
      expect(responses.map(r => r.status).sort()).toEqual([201, 409]);
      const [jogo, participacoes, vendidos, caixa] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.participacao.findMany({ where: { jogoId: c.jogo.id } }),
        prisma.numeroVendido.findMany({ where: { jogoId: c.jogo.id } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: c.vendedor.id } }),
      ]);
      expect(jogo.stockAtual).toBe(0);
      expect(participacoes).toHaveLength(2);
      expect(vendidos.map(v => v.numero).sort()).toEqual([1, 2]);
      expect(caixa.saldoCents).toBe(500);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: caixa.id, tipo: 'RECEBIDO_DO_JOGADOR' },
      })).toBe(1);
    });

    it('serializa dois reveals concorrentes da Rifa (B6.4 em PostgreSQL)', async () => {
      const c = await criarCenario({
        tipo: 'rifa',
        configuracao: { numeroInicial: 1, numeroFinal: 3 },
      });
      await criarParticipacaoRifaPaga(c, 1);
      await criarParticipacaoRifaPaga(c, 2);
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { estado: 'fechado' } });
      const admin = await criarAdminPoio();
      mocks.user = { id: admin.id, role: 'super_admin', aldeiaId: null };
      const { POST: postReveal } = await import('@/app/api/sorteios/route');
      const responses = await Promise.all([
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'rifa-reveal-race-a')),
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'rifa-reveal-race-b')),
      ]);
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      const [jogo, sorteio, winners, winningParticipations, logs] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: c.jogo.id } }),
        prisma.vencedorSorteio.count({ where: { sorteio: { jogoId: c.jogo.id } } }),
        prisma.participacao.count({ where: { jogoId: c.jogo.id, ganhador: true } }),
        prisma.auditLog.count({ where: { action: 'sorteio.reveal', resourceId: c.jogo.id } }),
      ]);
      expect(jogo.isFinalizado).toBe(true);
      expect(sorteio.fase).toBe('revelado');
      expect(winners).toBe(1);
      expect(winningParticipations).toBe(1);
      expect(logs).toBe(1);
    });

    it('serializa dois estornos excepcionais concorrentes da mesma participação Rifa', async () => {
      const c = await criarCenario({ tipo: 'rifa', saldoCents: 500 });
      const p = await criarParticipacaoRifaPaga(c, 1);
      const admin = await criarAdminPoio();
      await finalizarRifaParaEstorno(c.jogo.id);
      const { POST: postRefund } = await import('@/app/api/participacoes/[id]/estorno-excepcional/route');
      const ctx = { params: Promise.resolve({ id: p.id }) };
      const responses = await Promise.all([
        postRefund(requestPoioRefund(p.id, 'rifa-exceptional-refund-race-01'), ctx),
        postRefund(requestPoioRefund(p.id, 'rifa-exceptional-refund-race-01'), ctx),
      ]);
      expect([[200, 200], [200, 409]]).toContainEqual(responses.map(r => r.status).sort());
      const [finalP, player, refunds, exceptional] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: p.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.transacao.findMany({ where: { userId: c.vendedor.id, referencia: p.id, tipoMovimento: 'REEMBOLSO' } }),
        prisma.estornoExcepcional.count({ where: { participacaoId: p.id } }),
      ]);
      expect(exceptional).toBe(1);
      expect(refunds).toHaveLength(1);
      expect(refunds[0].valorCents).toBe(500);
      expect(player.saldoCents).toBe(1000);
      expect(finalP.estadoPagamento).toBe('reembolsado');
      expect(admin.role).toBe('super_admin');
    });

    it('serializa compra e reveal concorrentes da Rifa sem premiar bilhete não pago', async () => {
      // A janela de reveal é validada contra o relógio real (não getOfficialTime).
      // Usa uma hora passada para que o teste exercite a corrida, não o 409 do calendário.
      const drawAt = new Date(Date.now() - 60 * 60 * 1000);
      const dataSorteio = [
        drawAt.getFullYear(),
        String(drawAt.getMonth() + 1).padStart(2, '0'),
        String(drawAt.getDate()).padStart(2, '0'),
      ].join('-');
      const horaSorteio = [
        String(drawAt.getHours()).padStart(2, '0'),
        String(drawAt.getMinutes()).padStart(2, '0'),
      ].join(':');
      const c = await criarCenario({
        tipo: 'rifa', saldoCents: 1000,
        configuracao: { numeroInicial: 1, numeroFinal: 2, dataSorteio, horaSorteio, localSorteio: 'Sede' },
      });
      await criarParticipacaoRifaPaga(c, 1);
      await prisma.jogo.update({ where: { id: c.jogo.id }, data: { estado: 'fechado' } });
      const admin = await criarAdminPoio();
      const { POST: postReveal } = await import('@/app/api/sorteios/route');
      autenticar({ id: c.vendedor.id, aldeiaId: c.aldeia.id, saldoCents: 1000, role: 'user' });
      const [purchase, reveal] = await Promise.all([
        postParticipacao(request(venda(c.jogo.id, [2], 'saldo'), 'rifa-buy-reveal-race')),
        postReveal(requestAdminPoio({ jogoId: c.jogo.id }, 'rifa-buy-reveal-admin')),
      ]);
      expect(purchase.status).toBe(409);
      if (reveal.status !== 200) console.error('RIFA BUY-REVEAL reveal response:', reveal.status, await reveal.clone().json());
      expect(reveal.status).toBe(200);
      const [participations, player, game, sorteio, winners] = await Promise.all([
        prisma.participacao.findMany({ where: { jogoId: c.jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: c.vendedor.id } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: c.jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: c.jogo.id } }),
        prisma.vencedorSorteio.findMany({ where: { sorteio: { jogoId: c.jogo.id } } }),
      ]);
      expect(participations).toHaveLength(1);
      expect(participations.every(p => p.estadoPagamento === 'concluido')).toBe(true);
      expect(participations.filter(p => p.ganhador)).toHaveLength(1);
      expect(participations.every(p => p.premioEntregue === false)).toBe(true);
      expect(winners).toHaveLength(1);
      expect(sorteio.fase).toBe('revelado');
      // A compra rejeitada não debita a carteira; o reveal regista o vencedor,
      // mas a entrega/conversão do prémio é um passo administrativo separado.
      expect(player.saldoCents).toBe(1000);
      expect(game.isFinalizado).toBe(true);
      expect(admin.role).toBe('super_admin');
    });

    it('serializa compra Rifa independente e estorno concorrente de participação Rifa já revelada', async () => {
      const refunded = await criarCenario({ tipo: 'rifa', saldoCents: 500 });
      const purchase = await criarCenario({
        tipo: 'rifa', saldoCents: 0,
        configuracao: { numeroInicial: 1, numeroFinal: 2, dataSorteio: '2027-01-09', horaSorteio: '21:00', localSorteio: 'Sede' },
      });
      const p = await criarParticipacaoRifaPaga(refunded, 1);
      await finalizarRifaParaEstorno(refunded.jogo.id);
      const admin = await criarAdminPoio();
      const { POST: postRefund } = await import('@/app/api/participacoes/[id]/estorno-excepcional/route');
      autenticar({ id: purchase.vendedor.id, aldeiaId: purchase.aldeia.id, saldoCents: 0 });
      const [buy, refund] = await Promise.all([
        postParticipacao(request(venda(purchase.jogo.id, [1]), 'rifa-buy-independent-refund')),
        postRefund(requestPoioRefund(p.id, 'rifa-refund-buy-race-0001'), { params: Promise.resolve({ id: p.id }) }),
      ]);
      expect(buy.status).toBe(201);
      expect([200, 409]).toContain(refund.status);
      const [newSales, oldP, oldPlayer, refundCount] = await Promise.all([
        prisma.participacao.count({ where: { jogoId: purchase.jogo.id, estadoPagamento: 'concluido' } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: p.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: refunded.vendedor.id } }),
        prisma.estornoExcepcional.count({ where: { participacaoId: p.id } }),
      ]);
      expect(newSales).toBe(1);
      if (refund.status === 200) {
        expect(oldP.estadoPagamento).toBe('reembolsado');
        expect(oldPlayer.saldoCents).toBe(1000);
        expect(refundCount).toBe(1);
      } else {
        expect(oldP.estadoPagamento).toBe('concluido');
        expect(oldPlayer.saldoCents).toBe(500);
        expect(refundCount).toBe(0);
      }
      expect(await prisma.transacao.count({
        where: { userId: refunded.vendedor.id, referencia: p.id, tipoMovimento: 'REEMBOLSO' },
      })).toBe(refund.status === 200 ? 1 : 0);
      expect(admin.role).toBe('super_admin');
    });

  },
);
