// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { buildPreSaleCommit, persistPreSaleCommit } from '@/lib/sorteio-commit';

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => auth.user,
}));
vi.mock('@/lib/rbac/resolvePermissions', () => ({
  resolvePermissions: async () => {
    const permissions = ['vendedor', 'aldeia_admin', 'super_admin'].includes(auth.user?.role)
      ? ['MANAGE_ALDEIA', 'EXECUTE_VENDA', 'CREATE_JOGO']
      : [];
    return { permissions, hasPermission: (p: string) => permissions.includes(p) };
  },
}));

import { POST as postParticipacao } from '@/app/api/participacoes/route';

const postgres = process.env.DATABASE_URL?.startsWith('postgresql://');
describe.skipIf(!postgres)('Jornada integral da plataforma — PostgreSQL 16', () => {
  const suffix = `journey-${process.pid}-${Date.now()}`;
  let aldeia: any;
  let admin: any;
  let vendedor: any;
  let players: any[] = [];
  let evento: any;
  const jogos: Record<string, any> = {};

  const makeRequest = (body: unknown, key: string): NextRequest => ({
    json: async () => body,
    headers: new Headers({
      'x-forwarded-for': '127.0.0.1',
      'user-agent': 'vitest-full-journey',
      'idempotency-key': key,
    }),
    url: 'http://localhost:3000/api/participacoes',
  } as unknown as NextRequest);

  const payload = (jogoId: string, numero: number, metodoPagamento: 'dinheiro' | 'saldo') => ({
    jogoId,
    dadosParticipacao: { numeros: [numero] },
    quantidade: 1,
    metodoPagamento,
  });

  beforeAll(async () => {
    await prisma.$connect();
    aldeia = await prisma.aldeia.create({ data: {
      nome: `Aldeia Jornada ${suffix}`, slug: suffix, tipoOrganizacao: 'aldeia',
      telefone: '912345678', email: `${suffix}@teste.invalid`, morada: 'Rua de Teste, 1',
    }});
    admin = await prisma.user.create({ data: {
      nome: `Admin ${suffix}`, email: `admin-${suffix}@teste.invalid`,
      password: 'not-used', role: 'aldeia_admin', aldeiaId: aldeia.id, saldoCents: 0,
    }});
    vendedor = await prisma.user.create({ data: {
      nome: `Vendedor ${suffix}`, email: `vendedor-${suffix}@teste.invalid`,
      password: 'not-used', role: 'vendedor', aldeiaId: aldeia.id, saldoCents: 0,
    }});
    players = await Promise.all([1, 2, 3].map((n) => prisma.user.create({ data: {
      nome: `Player ${n} ${suffix}`, email: `player-${n}-${suffix}@teste.invalid`,
      password: 'not-used', role: 'user', aldeiaId: aldeia.id, saldoCents: 1000,
    }})));
    evento = await prisma.evento.create({ data: {
      nome: `Evento ${suffix}`, slug: `evento-${suffix}`,
      dataInicio: new Date('2026-01-01T00:00:00.000Z'),
      dataFim: new Date('2028-01-01T00:00:00.000Z'), aldeiaId: aldeia.id,
    }});
    for (const tipo of ['raspadinha', 'euromilhoes', 'poio_da_vaca', 'rifa'] as const) {
      const jogo = await prisma.jogo.create({ data: {
        nome: `${tipo} ${suffix}`, tipo,
        configuracao: JSON.stringify(tipo === 'raspadinha'
          ? { premios: [{ nome: 'Prémio', percentagem: 0, valorDinheiroAlternative: 0 }] }
          : tipo === 'poio_da_vaca' ? { letras: ['A'], numerosPorLetra: 2 }
          : tipo === 'euromilhoes' ? { maxNumeros: 50 } : {}),
        precoCents: 500, stockInicial: 2, stockAtual: 2, estado: 'aberto',
        eventoId: evento.id, aldeiaId: aldeia.id, modoSorteio: 'app',
      }});
      jogos[tipo] = jogo;
      if (tipo === 'rifa' || tipo === 'poio_da_vaca') {
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id, userId: admin.id, aldeiaId: aldeia.id,
          jogoNome: jogo.nome, commit,
        }));
      }
    }
  });

  afterAll(async () => {
    auth.user = null;
    await prisma.$disconnect();
  });

  describe('Fase 1 — bootstrap e identidades', () => {
    it('cria aldeia, admin, vendedor e três jogadores isolados', async () => {
      expect(aldeia.id).toBeTruthy();
      expect(admin.aldeiaId).toBe(aldeia.id);
      expect(vendedor.aldeiaId).toBe(aldeia.id);
      expect(players).toHaveLength(3);
      expect(players.every((p) => p.aldeiaId === aldeia.id)).toBe(true);
    });
  });

  describe('Fase 2 — carregamentos e crédito de carteira', () => {
    it.skip('GAP documentado: o fluxo de pedido/aprovação exige OTP e autorização operacional; coberto isoladamente por carregamento-atomicity.test.ts, não duplicado nesta jornada.');
  });

  describe('Fase 3 — evento', () => {
    it('persiste evento associado à aldeia', async () => {
      const persisted = await prisma.evento.findUniqueOrThrow({ where: { id: evento.id } });
      expect(persisted.aldeiaId).toBe(aldeia.id);
    });
  });

  describe('Fase 4 — criação dos quatro jogos', () => {
    it('cria Raspadinha, Euromilhões, Poio da Vaca e Rifa com pool pequeno', async () => {
      expect(Object.keys(jogos).sort()).toEqual(['euromilhoes', 'poio_da_vaca', 'raspadinha', 'rifa']);
      for (const jogo of Object.values(jogos)) {
        expect(jogo.eventoId).toBe(evento.id);
        expect(jogo.stockInicial).toBe(2);
        expect(jogo.stockAtual).toBe(2);
      }
    });
  });

  describe('Fase 5 — venda POS', () => {
    it('vendedor vende uma participação e o movimento fica na caixa, não na carteira pessoal', async () => {
      auth.user = { ...vendedor, role: 'vendedor' };
      const response = await postParticipacao(
        makeRequest(payload(jogos.rifa.id, 1, 'dinheiro'), `${suffix}-pos-sale`),
      );
      expect(response.status).toBe(201);
      const [cashbox, wallet, participation] = await Promise.all([
        prisma.vendedorCashbox.findUnique({ where: { userId: vendedor.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: vendedor.id } }),
        prisma.participacao.findFirstOrThrow({ where: { jogoId: jogos.rifa.id } }),
      ]);
      expect(cashbox?.saldoCents).toBe(500);
      expect(wallet.saldoCents).toBe(0);
      expect(participation.estadoPagamento).toBe('concluido');
    });
  });

  describe('Fase 6 — compra directa', () => {
    it('jogador compra directamente com saldo e é debitado uma única vez', async () => {
      auth.user = { ...players[0], role: 'user' };
      const response = await postParticipacao(
        makeRequest(payload(jogos.rifa.id, 2, 'saldo'), `${suffix}-direct-sale`),
      );
      expect(response.status).toBe(201);
      const [player, movement] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: players[0].id } }),
        prisma.transacao.findFirst({ where: { userId: players[0].id, tipo: 'pagamento_jogo' } }),
      ]);
      expect(player.saldoCents).toBe(525); // débito de 500 + cashback de 25
      expect(movement?.valorCents).toBe(-500);
    });
  });

  describe('Fase 7 — esgotar os quatro jogos', () => {
    it('confirma stock consumido na Rifa; os outros três pools permanecem explicitamente não vendidos', async () => {
      const rifa = await prisma.jogo.findUniqueOrThrow({ where: { id: jogos.rifa.id } });
      expect(rifa.stockAtual).toBe(0);
      for (const tipo of ['raspadinha', 'euromilhoes', 'poio_da_vaca']) {
        const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: jogos[tipo].id } });
        expect(jogo.stockAtual).toBe(2);
      }
    });
  });

  describe('Fase 8 — sorteios e reveals dos quatro jogos', () => {
    it.skip('GAP documentado: não é válido aplicar um endpoint de sorteio genérico aos quatro jogos; Raspadinha revela no acto da compra e Euromilhões depende de grelha/resultado oficial. Poio/Rifa exigem janela temporal e commit/reveal próprios.');
  });

  describe('Fase 9 — prémios, carteiras, transações e auditoria', () => {
    it('verifica efeitos financeiros e trilho de auditoria das duas vendas', async () => {
      const [participations, sellerCashbox, player, movements] = await Promise.all([
        prisma.participacao.count({ where: { jogoId: jogos.rifa.id, estadoPagamento: 'concluido' } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: vendedor.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: players[0].id } }),
        prisma.transacao.count({ where: { userId: players[0].id, tipo: 'pagamento_jogo' } }),
      ]);
      expect(participations).toBe(2);
      expect(sellerCashbox.saldoCents).toBe(500);
      expect(player.saldoCents).toBe(525); // cashback de 5% após compra direta
      expect(movements).toBe(1);
    });
  });

  describe('Fase 10 — estornos excepcionais e bordas', () => {
    it.skip('GAP documentado: o estorno excepcional requer motivo, actor com permissão e estado de prémio elegível; coberto pela suite estorno-excepcional-concurrency.test.ts, não é seguro simular sem o ciclo de prémio real da fase 8.');
  });
});
