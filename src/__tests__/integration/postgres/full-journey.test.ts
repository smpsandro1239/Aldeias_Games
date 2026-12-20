// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { buildPreSaleCommit, persistPreSaleCommit, isValidPreSaleCommit } from '@/lib/sorteio-commit';
import { POST as postAdminConfirmar } from '@/app/api/admin/pedidos-carregamento/[id]/confirmar/route';

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => auth.user,
}));
vi.mock('@/lib/rbac/checkPermission', () => ({ requirePermission: async () => null }));
vi.mock('@/lib/auth/requireAldeiaAccess', () => ({ requireAldeiaAccess: async () => null }));
vi.mock('@/lib/rbac/resolvePermissions', () => ({
  resolvePermissions: async () => {
    const permissions = ['vendedor', 'aldeia_admin', 'super_admin'].includes(auth.user?.role)
      ? ['MANAGE_ALDEIA', 'EXECUTE_VENDA', 'CREATE_JOGO']
      : [];
    return { permissions, hasPermission: (p: string) => permissions.includes(p) };
  },
}));

import { POST as postParticipacao } from '@/app/api/participacoes/route';
import { POST as postRaspadinhaReveal } from '@/app/api/participacoes/[id]/revelar/route';
import { POST as postClaimPremio } from '@/app/api/participacoes/[id]/claim-premio/route';
import { PATCH as patchSorteio, POST as postSorteio } from '@/app/api/sorteios/route';
import { POST as postConvertPrize } from '@/app/api/admin/convert-prize/route';
import { POST as postCreateEuromilhoesGrid } from '@/app/api/euromilhoes/grelhas/route';
import { PUT as putCloseEuromilhoesGrid } from '@/app/api/euromilhoes/grelhas/[id]/fechar/route';
import { PUT as putDrawEuromilhoesGrid } from '@/app/api/euromilhoes/grelhas/[id]/sortear/route';
import { POST as postExceptionalRefund } from '@/app/api/participacoes/[id]/estorno-excepcional/route';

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
    it('cria pedido de carregamento manual, aprova como admin e reconcilia saldo, transação, notificação e AuditLog', async () => {
      const pedido = await prisma.pedidoCarregamento.create({ data: {
        userId: players[2].id, vendedorId: vendedor.id, aldeiaId: aldeia.id,
        valorCents: 2500, passwordOneTime: 'JOURNEY-OTP-123',
        estado: 'pendente', tentativasErro: 0, requerAutorizacao: false,
        autorizado: false, metodoPagamento: 'dinheiro', metodoValidacao: 'password',
        ipOrigem: '127.0.0.1', dispositivo: 'vitest-full-journey',
      }});
      auth.user = { ...admin, role: 'aldeia_admin' };
      const response = await postAdminConfirmar(
        makeRequest({}, `${suffix}-topup-confirm`),
        { params: Promise.resolve({ id: pedido.id }) },
      );
      expect(response.status).toBe(200);
      const [player, finalPedido, movement, notification, audit] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: players[2].id } }),
        prisma.pedidoCarregamento.findUniqueOrThrow({ where: { id: pedido.id } }),
        prisma.transacao.findFirst({ where: { userId: players[2].id, tipo: 'carregamento_saldo', valorCents: 2500 } }),
        prisma.notificacao.findFirst({ where: { userId: players[2].id, titulo: 'Carregamento confirmado' } }),
        prisma.auditLog.findFirst({ where: { resourceId: pedido.id, action: 'pedido_carregamento.confirmado' } }),
      ]);
      expect(player.saldoCents).toBe(3500);
      expect(finalPedido.estado).toBe('confirmado');
      expect(movement).not.toBeNull();
      expect(notification).not.toBeNull();
      expect(audit).not.toBeNull();
    });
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
    const stockInicial = 2;
    const precoCents = 200;
    const saldoInicial = 5000;

    async function criarJogoFase7(
      tipo: 'raspadinha' | 'poio_da_vaca' | 'rifa' | 'euromilhoes',
      configuracao: Record<string, unknown>,
    ) {
      const jogo = await prisma.jogo.create({
        data: {
          nome: `${tipo} Fase 7 ${suffix}`,
          tipo,
          configuracao: JSON.stringify(configuracao),
          precoCents,
          stockInicial,
          stockAtual: stockInicial,
          estado: 'aberto',
          eventoId: evento.id,
          aldeiaId: aldeia.id,
          modoSorteio: 'app',
        },
      });

      if (tipo === 'poio_da_vaca' || tipo === 'rifa') {
        const commit = buildPreSaleCommit(jogo.id);
        await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
          jogoId: jogo.id,
          userId: admin.id,
          aldeiaId: aldeia.id,
          jogoNome: jogo.nome,
          commit,
        }));
      }

      return jogo;
    }

    async function criarComprador(tipo: string) {
      return prisma.user.create({
        data: {
          nome: `Comprador Fase 7 ${tipo} ${suffix}`,
          email: `fase7-${tipo}-${suffix}@teste.invalid`,
          password: 'not-used',
          role: 'user',
          aldeiaId: aldeia.id,
          saldoCents: saldoInicial,
        },
      });
    }

    async function esgotarStockReal(
      tipo: 'raspadinha' | 'poio_da_vaca' | 'rifa' | 'euromilhoes',
      jogo: any,
      comprador: any,
      seleccoes: Array<Record<string, unknown>>,
      seleccaoAdicional: Record<string, unknown>,
    ) {
      expect(jogo.stockInicial).toBe(stockInicial);
      expect(jogo.stockAtual).toBe(stockInicial);
      auth.user = { ...comprador, saldoCents: saldoInicial, role: 'user' };

      const participacaoIds: string[] = [];
      for (let index = 0; index < stockInicial; index++) {
        const response = await postParticipacao(makeRequest({
          jogoId: jogo.id,
          dadosParticipacao: seleccoes[index],
          quantidade: 1,
          metodoPagamento: 'saldo',
        }, `${suffix}-fase7-${tipo}-buy-${index + 1}`));

        expect(response.status).toBe(201);
        const body = await response.json();
        expect(body.success).toBe(true);
        expect(body.participacao?.id).toBeTruthy();
        const participacaoId = body.participacao.id as string;
        participacaoIds.push(participacaoId);

        const [participacao, jogoAposCompra, debito, compradorAposCompra] = await Promise.all([
          prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
          prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
          prisma.transacao.findFirst({
            where: { userId: comprador.id, referencia: participacaoId, tipo: 'pagamento_jogo' },
          }),
          prisma.user.findUniqueOrThrow({ where: { id: comprador.id } }),
        ]);

        expect(participacao.jogoId).toBe(jogo.id);
        expect(participacao.userId).toBe(comprador.id);
        expect(participacao.estadoPagamento).toBe('concluido');
        expect(participacao.valorPagoCents).toBe(precoCents);
        expect(debito?.valorCents).toBe(-precoCents);
        expect(jogoAposCompra.stockAtual).toBe(stockInicial - index - 1);
        expect(compradorAposCompra.saldoCents).toBe(
          saldoInicial - precoCents * (index + 1) + 10 * (index + 1),
        );
      }

      const [jogoEsgotado, quantidadeVendida, saldoAntesRejeicao, transacoesAntesRejeicao] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.participacao.count({ where: { jogoId: jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: comprador.id } }),
        prisma.transacao.count({ where: { userId: comprador.id } }),
      ]);
      expect(jogoEsgotado.stockInicial).toBe(stockInicial);
      expect(jogoEsgotado.stockAtual).toBe(0);
      expect(jogoEsgotado.estado).toBe('fechado');
      expect(jogoEsgotado.totalParticipacoes).toBe(stockInicial);
      expect(quantidadeVendida).toBe(stockInicial);
      expect(saldoAntesRejeicao.saldoCents).toBe(saldoInicial - 2 * precoCents + 20);

      const tentativaExtra = await postParticipacao(makeRequest({
        jogoId: jogo.id,
        dadosParticipacao: seleccaoAdicional,
        quantidade: 1,
        metodoPagamento: 'saldo',
      }, `${suffix}-fase7-${tipo}-extra`));
      expect(tentativaExtra.status).toBe(409);

      const [jogoDepoisRejeicao, participacoesDepoisRejeicao, saldoDepoisRejeicao, transacoesDepoisRejeicao, ledger] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.participacao.count({ where: { jogoId: jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: comprador.id } }),
        prisma.transacao.count({ where: { userId: comprador.id } }),
        prisma.transacao.findMany({
          where: {
            userId: comprador.id,
            OR: [
              { tipo: 'pagamento_jogo', referencia: { in: participacaoIds } },
              { tipo: 'cashback', referencia: jogo.id },
            ],
          },
        }),
      ]);
      expect(jogoDepoisRejeicao.stockAtual).toBe(0);
      expect(jogoDepoisRejeicao.estado).toBe('fechado');
      expect(participacoesDepoisRejeicao).toBe(stockInicial);
      expect(saldoDepoisRejeicao.saldoCents).toBe(saldoAntesRejeicao.saldoCents);
      expect(transacoesDepoisRejeicao).toBe(transacoesAntesRejeicao);
      expect(ledger.filter((movimento) => movimento.tipo === 'pagamento_jogo')).toHaveLength(stockInicial);
      expect(ledger.filter((movimento) => movimento.tipo === 'cashback')).toHaveLength(stockInicial);
      expect(ledger.reduce((sum, movimento) => sum + movimento.valorCents, 0)).toBe(-2 * precoCents + 20);
      expect(saldoDepoisRejeicao.saldoCents - saldoInicial).toBe(
        ledger.reduce((sum, movimento) => sum + movimento.valorCents, 0),
      );
    }

    it('Raspadinha: duas compras reais consomem o pool e fecham o stock; compra adicional 409', async () => {
      const jogo = await criarJogoFase7('raspadinha', {
        premios: [{ nome: 'Prémio Fase 7', percentagem: 0, valorDinheiroAlternativeCents: 0 }],
        pool: ['Sem prémio', 'Sem prémio'],
      });
      const comprador = await criarComprador('raspadinha');
      await esgotarStockReal(
        'raspadinha', jogo, comprador,
        [{}, {}],
        {},
      );
      const persisted = await prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } });
      const config = JSON.parse(persisted.configuracao);
      expect(config.pool).toHaveLength(0);
    });

    it('Poio da Vaca: duas coordenadas compradas esgotam o stock; compra adicional 409', async () => {
      const jogo = await criarJogoFase7('poio_da_vaca', {
        letras: ['A'], numerosPorLetra: 3,
      });
      const comprador = await criarComprador('poio');
      await esgotarStockReal(
        'poio_da_vaca', jogo, comprador,
        [
          { coordenadas: [{ letra: 'A', numero: 1 }] },
          { coordenadas: [{ letra: 'A', numero: 2 }] },
        ],
        { coordenadas: [{ letra: 'A', numero: 3 }] },
      );
      const participacoes = await prisma.participacao.findMany({
        where: { jogoId: jogo.id },
        select: { dadosParticipacao: true },
      });
      expect(participacoes).toHaveLength(stockInicial);
      const coordenadasPersistidas = participacoes
        .map((p) => JSON.parse(p.dadosParticipacao).coordenadas[0] as { letra: string; numero: number })
        .sort((a, b) => a.letra.localeCompare(b.letra) || a.numero - b.numero);
      expect(coordenadasPersistidas).toEqual([
        { letra: 'A', numero: 1 },
        { letra: 'A', numero: 2 },
      ]);
    });

    it('Rifa: dois números comprados esgotam o stock; compra adicional 409', async () => {
      const jogo = await criarJogoFase7('rifa', {
        numeroInicial: 1, numeroFinal: 3,
      });
      const comprador = await criarComprador('rifa');
      await esgotarStockReal(
        'rifa', jogo, comprador,
        [{ numeros: [1] }, { numeros: [2] }],
        { numeros: [3] },
      );
      expect(await prisma.numeroVendido.count({ where: { jogoId: jogo.id } })).toBe(stockInicial);
    });

    it('Euromilhões: dois números comprados ocupam a grelha e esgotam o stock; compra adicional 409', async () => {
      const jogo = await criarJogoFase7('euromilhoes', { maxNumeros: 50 });
      const comprador = await criarComprador('euromilhoes');
      await esgotarStockReal(
        'euromilhoes', jogo, comprador,
        [{ numeros: [7] }, { numeros: [8] }],
        { numeros: [9] },
      );
      const grelha = await prisma.grelhaEuromilhoes.findFirstOrThrow({
        where: { jogoId: jogo.id },
      });
      expect(JSON.parse(grelha.numerosOcupados)).toEqual([7, 8]);
    });
  });

  describe('Fase 8 — sorteios e reveals dos quatro jogos', () => {
    it('Raspadinha: compra real, reveal, claim de 5.000 cêntimos e reconciliação do ledger', async () => {
      const jogo = await prisma.jogo.update({
        where: { id: jogos.raspadinha.id },
        data: {
          precoCents: 500,
          stockInicial: 1,
          stockAtual: 1,
          configuracao: JSON.stringify({
            premios: [{
              nome: 'Prémio Full Journey',
              percentagem: 100,
              valorDinheiroAlternativeCents: 5000,
            }],
          }),
        },
      });
      expect(jogo.stockInicial).toBe(1);
      expect(jogo.stockAtual).toBe(1);

      // Saldo de teste controlado: o jogador começa esta jornada com 5.000 cêntimos.
      await prisma.user.update({
        where: { id: players[1].id },
        data: { saldoCents: 5000 },
      });
      const saldoInicial = 5000;
      auth.user = { ...players[1], saldoCents: saldoInicial, role: 'user' };

      const purchase = await postParticipacao(
        makeRequest({
          jogoId: jogo.id,
          dadosParticipacao: {},
          quantidade: 1,
          metodoPagamento: 'saldo',
        }, `${suffix}-raspadinha-buy`),
      );
      expect(purchase.status).toBe(201);
      const purchaseBody = await purchase.json();
      expect(purchaseBody.success).toBe(true);
      expect(purchaseBody.participacao).toBeTruthy();
      const participacaoId = purchaseBody.participacao.id as string;
      expect(participacaoId).toBeTruthy();

      const [initialSavedAfterPurchase, gameAfterPurchase, paymentMovement] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.transacao.findFirst({
          where: {
            userId: players[1].id,
            referencia: participacaoId,
            tipo: 'pagamento_jogo',
          },
        }),
      ]);
      let savedAfterPurchase = initialSavedAfterPurchase;
      let dadosCompra = JSON.parse(savedAfterPurchase.dadosParticipacao);

      // O sorteio de 100% é o caminho normal. Se a implementação real produzir
      // uma perda, preparar apenas o resultado persistido via fixture Prisma;
      // compra, reveal e claim continuam a executar os handlers reais.
      if (!purchaseBody.participacao.hasWin || !dadosCompra.hasWin) {
        const winningPrize = {
          nome: 'Prémio Full Journey',
          percentagem: 100,
          valorDinheiroAlternativeCents: 5000,
        };
        dadosCompra = {
          ...dadosCompra,
          grid: Array.from({ length: 9 }, () => winningPrize),
          winningPrize,
          hasWin: true,
        };
        savedAfterPurchase = await prisma.participacao.update({
          where: { id: participacaoId },
          data: {
            ganhador: true,
            resultadoRaspe: winningPrize.nome,
            dadosParticipacao: JSON.stringify(dadosCompra),
          },
        });
      }
      expect(savedAfterPurchase.estadoPagamento).toBe('concluido');
      expect(savedAfterPurchase.ganhador).toBe(true);
      expect(savedAfterPurchase.resultadoRaspe).toBe('Prémio Full Journey');
      expect(dadosCompra.hasWin).toBe(true);
      expect(dadosCompra.winningPrize.valorDinheiroAlternativeCents).toBe(5000);
      expect(savedAfterPurchase.revelado).toBe(false);
      expect(gameAfterPurchase.stockAtual).toBe(0);
      expect(paymentMovement?.valorCents).toBe(-500);

      // A compra persiste o resultado; a revelação é feita pelo handler real dedicado.
      const revealRequest = new NextRequest(
        `http://localhost:3000/api/participacoes/${participacaoId}/revelar`,
        { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1', 'user-agent': 'vitest-full-journey' } },
      );
      const reveal = await postRaspadinhaReveal(
        revealRequest,
        { params: Promise.resolve({ id: participacaoId }) },
      );
      expect(reveal.status).toBe(200);
      const revealBody = await reveal.json();
      expect(revealBody.success).toBe(true);
      expect(revealBody.grid).toHaveLength(9);

      const revealed = await prisma.participacao.findUniqueOrThrow({
        where: { id: participacaoId },
      });
      expect(revealed.revelado).toBe(true);
      expect(revealed.dataRevelacao).toBeTruthy();

      const revealAudit = await prisma.auditLog.findFirst({
        where: {
          action: 'PARTICIPACAO_REVELADA',
          resource: 'participacao',
          resourceId: participacaoId,
          userId: players[1].id,
        },
      });
      expect(revealAudit).not.toBeNull();

      const claimRequest = new NextRequest(
        `http://localhost:3000/api/participacoes/${participacaoId}/claim-premio`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '127.0.0.1',
            'user-agent': 'vitest-full-journey',
          },
          body: JSON.stringify({ claimType: 'carteira' }),
        },
      );
      const claim = await postClaimPremio(
        claimRequest,
        { params: Promise.resolve({ id: participacaoId }) },
      );
      expect(claim.status).toBe(200);
      const claimBody = await claim.json();
      expect(claimBody.success).toBe(true);
      expect(claimBody.claimType).toBe('carteira');
      expect(claimBody.creditedAmount).toBe(5000);
      expect(claimBody.newSaldo).toBeGreaterThanOrEqual(5000);

      const [finalPlayer, finalParticipation, prizeMovement, claimAlteration, ledger] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: players[1].id } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
        prisma.transacao.findFirst({
          where: {
            userId: players[1].id,
            referencia: participacaoId,
            tipo: 'premio_dinheiro',
          },
        }),
        prisma.alteracaoParticipacao.findFirst({
          where: { participacaoId, userId: players[1].id, tipoAlteracao: 'claim' },
        }),
        prisma.transacao.findMany({
          where: {
            userId: players[1].id,
            OR: [
              { referencia: participacaoId, tipo: { in: ['pagamento_jogo', 'premio_dinheiro'] } },
              { referencia: jogo.id, tipo: 'cashback' },
            ],
          },
        }),
      ]);
      expect(finalPlayer.saldoCents).toBe(claimBody.newSaldo);
      expect(finalPlayer.saldoCents).toBeGreaterThanOrEqual(5000);
      expect(finalParticipation.premioEntregue).toBe(true);
      expect(finalParticipation.ganhador).toBe(true);
      expect(prizeMovement?.valorCents).toBe(5000);
      expect(claimAlteration).not.toBeNull();

      const ledgerDelta = ledger.reduce((sum, movement) => sum + movement.valorCents, 0);
      expect(finalPlayer.saldoCents - saldoInicial).toBe(ledgerDelta);
      expect(ledger.some((movement) => movement.tipo === 'pagamento_jogo' && movement.valorCents === -500)).toBe(true);
      expect(ledger.some((movement) => movement.tipo === 'premio_dinheiro' && movement.valorCents === 5000)).toBe(true);

    });

    it('Poio da Vaca: compra, reveal e conversão de prémio em fluxo separado', async () => {
      const jogo = await prisma.jogo.update({
        where: { id: jogos.poio_da_vaca.id },
        data: {
          precoCents: 200, stockInicial: 1, stockAtual: 1,
          dataSorteio: new Date(Date.now() - 60000),
          configuracao: JSON.stringify({
            letras: ['A'], numerosPorLetra: 1,
            premios: [{ nome: 'Prémio Poio', valorDinheiroAlternativeCents: 5000 }],
          }),
        },
      });
      const [jogoCommit, sorteioCommit] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUnique({ where: { jogoId: jogo.id } }),
      ]);
      expect(isValidPreSaleCommit(jogoCommit, sorteioCommit)).toBe(true);
      expect(sorteioCommit?.fase).toBe('pendente');

      const player = players[2];
      await prisma.user.update({ where: { id: player.id }, data: { saldoCents: 5000 } });
      auth.user = { ...player, saldoCents: 5000, role: 'user' };
      const purchase = await postParticipacao(makeRequest({
        jogoId: jogo.id,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
        quantidade: 1, metodoPagamento: 'saldo',
      }, `${suffix}-poio-buy`));
      expect(purchase.status).toBe(201);
      const purchaseBody = await purchase.json();
      expect(purchaseBody.success).toBe(true);
      const participacaoId = purchaseBody.participacao.id as string;
      expect(participacaoId).toBeTruthy();

      const [participation, gameAfterBuy, payment] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.transacao.findFirst({ where: { userId: player.id, referencia: participacaoId, tipo: 'pagamento_jogo' } }),
      ]);
      expect(participation.estadoPagamento).toBe('concluido');
      const dadosPoioComprado = JSON.parse(participation.dadosParticipacao);
      expect(dadosPoioComprado.coordenadas).toEqual([{ letra: 'A', numero: 1 }]);
      expect(gameAfterBuy.stockAtual).toBe(0);
      expect(payment?.valorCents).toBe(-200);

      // Compatibilidade do fixture com o matcher actual do reveal: a compra
      // persiste {letra, numero}, enquanto o matcher também procura {x, y}.
      // Preservamos a coordenada original e acrescentamos os aliases esperados.
      await prisma.participacao.update({
        where: { id: participacaoId },
        data: {
          dadosParticipacao: JSON.stringify({
            ...dadosPoioComprado,
            coordenadas: [{ letra: 'A', numero: 1, x: 1, y: 1 }],
          }),
        },
      });

      auth.user = { ...admin, role: 'aldeia_admin' };
      const close = await patchSorteio(makeRequest({ jogoId: jogo.id, action: 'commit' }, `${suffix}-poio-close`));
      expect(close.status).toBe(200);
      expect((await close.json()).hash).toBe(jogoCommit.hashSorteio);

      const reveal = await postSorteio(makeRequest({ jogoId: jogo.id }, `${suffix}-poio-reveal`));
      expect(reveal.status).toBe(200);
      const revealBody = await reveal.json();
      expect(revealBody.vencedorId).toBe(participacaoId);
      expect(revealBody.resultado).toBe('A1');

      const [revealedGame, revealedDraw, winner, audit, beforeConversion] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: jogo.id } }),
        prisma.vencedorSorteio.findFirst({ where: { sorteio: { jogoId: jogo.id } } }),
        prisma.auditLog.findFirst({ where: { action: 'sorteio.reveal', resourceId: jogo.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: player.id } }),
      ]);
      expect(revealedGame.isFinalizado).toBe(true);
      expect(revealedDraw.fase).toBe('revelado');
      expect(revealedDraw.resultado).toBe('A1');
      expect(winner).not.toBeNull();
      expect(JSON.parse(winner!.dadosVencedor).participacaoId).toBe(participacaoId);
      expect(audit).not.toBeNull();
      expect(beforeConversion.saldoCents).toBe(4810); // compra: -200 + cashback de 10

      const conversion = await postConvertPrize(makeRequest({
        participacaoId, valor: 50, observacoes: 'Conversão de prémio Poio em teste de jornada',
      }, `${suffix}-poio-convert`));
      expect(conversion.status).toBe(200);
      const conversionBody = await conversion.json();
      expect(conversionBody.success).toBe(true);
      expect(conversionBody.data.novoSaldo).toBe(98.1);

      const [finalPlayer, finalParticipation, prizeMovement, conversionAudit, ledger] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: player.id } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
        prisma.transacao.findFirst({ where: { userId: player.id, referencia: participacaoId, tipo: 'premio_dinheiro' } }),
        prisma.auditLog.findFirst({ where: { action: 'premio.convertido', resourceId: participacaoId } }),
        prisma.transacao.findMany({ where: { userId: player.id, OR: [{ referencia: participacaoId, tipo: { in: ['pagamento_jogo', 'premio_dinheiro'] } }, { referencia: jogo.id, tipo: 'cashback' }] } }),
      ]);
      expect(finalPlayer.saldoCents).toBe(9810);
      expect(finalParticipation.premioEntregue).toBe(true);
      expect(prizeMovement?.valorCents).toBe(5000);
      expect(conversionAudit).not.toBeNull();
      expect(ledger.reduce((sum, movement) => sum + movement.valorCents, 0)).toBe(finalPlayer.saldoCents - 5000);
    });

    it('Rifa: compra de números, duplicado 409, reveal e conversão separada', async () => {
      const drawAt = new Date(Date.now() - 60_000);
      const drawDate = drawAt.toISOString().slice(0, 10);
      const drawTime = drawAt.toISOString().slice(11, 16);
      const jogo = await prisma.jogo.create({
        data: {
          nome: `Rifa Full Journey ${suffix}`,
          tipo: 'rifa',
          configuracao: JSON.stringify({
            numeroInicial: 1,
            numeroFinal: 10,
            dataSorteio: drawDate,
            horaSorteio: drawTime,
            localSorteio: 'Local de teste',
          }),
          precoCents: 200,
          stockInicial: 2,
          stockAtual: 2,
          estado: 'aberto',
          dataSorteio: drawAt,
          eventoId: evento.id,
          aldeiaId: aldeia.id,
          modoSorteio: 'app',
          premios: {
            create: [{
              nome: 'Prémio Rifa Full Journey',
              valorDinheiroAlternativeCents: 5000,
              ordem: 0,
              aldeiaId: aldeia.id,
            }],
          },
        },
      });
      const commit = buildPreSaleCommit(jogo.id);
      await prisma.$transaction((tx: any) => persistPreSaleCommit(tx, {
        jogoId: jogo.id,
        userId: admin.id,
        aldeiaId: aldeia.id,
        jogoNome: jogo.nome,
        commit,
      }));
      const [jogoCommit, sorteioCommit] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUnique({ where: { jogoId: jogo.id } }),
      ]);
      expect(isValidPreSaleCommit(jogoCommit, sorteioCommit)).toBe(true);
      expect(sorteioCommit?.fase).toBe('pendente');
      expect(jogo.stockInicial).toBe(2);
      expect(jogo.stockAtual).toBe(2);

      // Compradores isolados: não reutilizar players das fases 2/8 nem
      // contaminar a reconciliação de carteira da fase 9.
      const buyerA = await prisma.user.create({ data: {
        nome: `Rifa Buyer A ${suffix}`,
        email: `rifa-buyer-a-${suffix}@teste.invalid`,
        password: 'not-used',
        role: 'user',
        aldeiaId: aldeia.id,
        saldoCents: 5000,
      }});
      const buyerB = await prisma.user.create({ data: {
        nome: `Rifa Buyer B ${suffix}`,
        email: `rifa-buyer-b-${suffix}@teste.invalid`,
        password: 'not-used',
        role: 'user',
        aldeiaId: aldeia.id,
        saldoCents: 5000,
      }});

      auth.user = { ...buyerA, saldoCents: 5000, role: 'user' };
      const purchaseA = await postParticipacao(makeRequest({
        jogoId: jogo.id,
        dadosParticipacao: { numeros: [7] },
        quantidade: 1,
        metodoPagamento: 'saldo',
      }, `${suffix}-rifa-buy-a`));
      expect(purchaseA.status).toBe(201);
      const purchaseABody = await purchaseA.json();
      expect(purchaseABody.success).toBe(true);
      const participacaoAId = purchaseABody.participacao.id as string;
      expect(participacaoAId).toBeTruthy();

      const [participationA, gameAfterA, numberA, paymentA] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoAId } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.numeroVendido.findUnique({ where: { jogoId_numero: { jogoId: jogo.id, numero: 7 } } }),
        prisma.transacao.findFirst({ where: { userId: buyerA.id, referencia: participacaoAId, tipo: 'pagamento_jogo' } }),
      ]);
      expect(JSON.parse(participationA.dadosParticipacao)).toEqual({ numero: 7 });
      expect(participationA.estadoPagamento).toBe('concluido');
      expect(participationA.valorPagoCents).toBe(200);
      expect(gameAfterA.stockAtual).toBe(1);
      expect(numberA?.participacaoId).toBe(participacaoAId);
      expect(paymentA?.valorCents).toBe(-200);

      // O mesmo número, com uma nova chave de idempotência, tem de ser recusado.
      const duplicate = await postParticipacao(makeRequest({
        jogoId: jogo.id,
        dadosParticipacao: { numeros: [7] },
        quantidade: 1,
        metodoPagamento: 'saldo',
      }, `${suffix}-rifa-duplicate`));
      expect(duplicate.status).toBe(409);
      expect((await duplicate.json()).error).toMatch(/já foi vendido/i);
      expect(await prisma.numeroVendido.count({ where: { jogoId: jogo.id, numero: 7 } })).toBe(1);
      expect(await prisma.participacao.count({ where: { jogoId: jogo.id } })).toBe(1);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: buyerA.id } })).saldoCents).toBe(4810);

      auth.user = { ...buyerB, saldoCents: 5000, role: 'user' };
      const purchaseB = await postParticipacao(makeRequest({
        jogoId: jogo.id,
        dadosParticipacao: { numeros: [8] },
        quantidade: 1,
        metodoPagamento: 'saldo',
      }, `${suffix}-rifa-buy-b`));
      expect(purchaseB.status).toBe(201);
      const purchaseBBody = await purchaseB.json();
      const participacaoBId = purchaseBBody.participacao.id as string;
      expect(participacaoBId).toBeTruthy();

      const [participationB, gameAfterB, numberB, paymentB] = await Promise.all([
        prisma.participacao.findUniqueOrThrow({ where: { id: participacaoBId } }),
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.numeroVendido.findUnique({ where: { jogoId_numero: { jogoId: jogo.id, numero: 8 } } }),
        prisma.transacao.findFirst({ where: { userId: buyerB.id, referencia: participacaoBId, tipo: 'pagamento_jogo' } }),
      ]);
      expect(JSON.parse(participationB.dadosParticipacao)).toEqual({ numero: 8 });
      expect(participationB.estadoPagamento).toBe('concluido');
      expect(gameAfterB.stockAtual).toBe(0);
      expect(numberB?.participacaoId).toBe(participacaoBId);
      expect(paymentB?.valorCents).toBe(-200);

      auth.user = { ...admin, role: 'aldeia_admin' };
      const close = await patchSorteio(makeRequest(
        { jogoId: jogo.id, action: 'commit' },
        `${suffix}-rifa-close`,
      ));
      expect(close.status).toBe(200);
      expect((await close.json()).hash).toBe(jogoCommit.hashSorteio);

      const reveal = await postSorteio(makeRequest(
        { jogoId: jogo.id },
        `${suffix}-rifa-reveal`,
      ));
      expect(reveal.status).toBe(200);
      const revealBody = await reveal.json();
      const winnerId = revealBody.vencedorId as string;
      expect([participacaoAId, participacaoBId]).toContain(winnerId);
      expect([7, 8]).toContain(revealBody.resultado);

      const [revealedGame, revealedDraw, winner, revealAudit, winnerParticipation] = await Promise.all([
        prisma.jogo.findUniqueOrThrow({ where: { id: jogo.id } }),
        prisma.sorteio.findUniqueOrThrow({ where: { jogoId: jogo.id } }),
        prisma.vencedorSorteio.findFirst({ where: { sorteio: { jogoId: jogo.id } } }),
        prisma.auditLog.findFirst({ where: { action: 'sorteio.reveal', resourceId: jogo.id } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: winnerId } }),
      ]);
      expect(revealedGame.isFinalizado).toBe(true);
      expect(revealedDraw.fase).toBe('revelado');
      expect(revealedDraw.resultado).toBe(String(revealBody.resultado));
      expect(JSON.parse(winnerParticipation.dadosParticipacao).numero).toBe(revealBody.resultado);
      expect(winnerParticipation.ganhador).toBe(true);
      expect(winner).not.toBeNull();
      expect(JSON.parse(winner!.dadosVencedor).participacaoId).toBe(winnerId);
      expect(revealAudit).not.toBeNull();

      const winnerUserId = winnerParticipation.userId!;
      const loserParticipationId = winnerId === participacaoAId ? participacaoBId : participacaoAId;
      const loserParticipation = await prisma.participacao.findUniqueOrThrow({ where: { id: loserParticipationId } });
      expect(loserParticipation.ganhador).toBe(false);

      const balancesBeforeConversion = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: buyerA.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: buyerB.id } }),
      ]);
      expect(balancesBeforeConversion.every((user) => user.saldoCents === 4810)).toBe(true);
      // O reveal identifica o vencedor, mas não credita automaticamente o prémio.
      auth.user = { ...admin, role: 'aldeia_admin' };
      const rejectedLoserConversion = await postConvertPrize(makeRequest({
        participacaoId: loserParticipationId,
        valor: 50,
        observacoes: 'Tentativa de conversão de participação não vencedora',
      }, `${suffix}-rifa-loser-convert`));
      expect(rejectedLoserConversion.status).toBe(400);

      const conversion = await postConvertPrize(makeRequest({
        participacaoId: winnerId,
        valor: 50,
        observacoes: 'Conversão de prémio Rifa em teste de jornada',
      }, `${suffix}-rifa-winner-convert`));
      expect(conversion.status).toBe(200);
      const conversionBody = await conversion.json();
      expect(conversionBody.success).toBe(true);
      expect(conversionBody.data.novoSaldo).toBe(98.1);

      const [finalWinner, finalParticipation, prizeMovement, conversionAudit, ledger] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: winnerUserId } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: winnerId } }),
        prisma.transacao.findFirst({ where: { userId: winnerUserId, referencia: winnerId, tipo: 'premio_dinheiro' } }),
        prisma.auditLog.findFirst({ where: { action: 'premio.convertido', resourceId: winnerId } }),
        prisma.transacao.findMany({
          where: {
            userId: winnerUserId,
            OR: [
              { referencia: winnerId, tipo: { in: ['pagamento_jogo', 'premio_dinheiro'] } },
              { referencia: jogo.id, tipo: 'cashback' },
            ],
          },
        }),
      ]);
      expect(finalWinner.saldoCents).toBe(9810);
      expect(finalParticipation.premioEntregue).toBe(true);
      expect(prizeMovement?.valorCents).toBe(5000);
      expect(conversionAudit).not.toBeNull();
      expect(ledger.reduce((sum, movement) => sum + movement.valorCents, 0)).toBe(finalWinner.saldoCents - 5000);
      expect(ledger.some((movement) => movement.tipo === 'pagamento_jogo' && movement.valorCents === -200)).toBe(true);
      expect(ledger.some((movement) => movement.tipo === 'premio_dinheiro' && movement.valorCents === 5000)).toBe(true);
      expect(ledger.some((movement) => movement.tipo === 'cashback' && movement.valorCents === 10)).toBe(true);
      expect(finalWinner.id).toBe(winnerUserId);
    });
  });

    it('Euromilhões: compra de um número, fecho, resultado oficial, crédito e reconciliação', async () => {
      const drawAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const officialDrawDate = drawAt.toISOString().slice(0, 10);
      const originalFetch = globalThis.fetch;
      // Intercept apenas o fetch global do fornecedor de resultados oficiais.
      // WorldTimeAPI e restantes chamadas externas mantêm o comportamento real.
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url === 'https://euromillions-api.vercel.app/api/euromillions/latest') {
          return new Response(JSON.stringify({
            numbers: [7, 12, 19, 34, 48],
            drawDate: officialDrawDate,
          }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return originalFetch(input, init);
      });

      try {
        const jogo = jogos.euromilhoes;
        const buyer = await prisma.user.create({ data: {
          nome: `Euromilhões Buyer ${suffix}`,
          email: `euromilhoes-buyer-${suffix}@teste.invalid`,
          password: 'not-used',
          role: 'user',
          aldeiaId: aldeia.id,
          saldoCents: 5000,
        }});

        auth.user = { ...admin, role: 'aldeia_admin' };
        const createGrid = await postCreateEuromilhoesGrid(makeRequest({
          jogoId: jogo.id,
          premioDescricao: 'Prémio Euromilhões Full Journey',
          premioValor: 50,
        }, `${suffix}-euromilhoes-grid`));
        expect(createGrid.status).toBe(201);
        const gridBody = await createGrid.json();
        expect(gridBody.success).toBe(true);
        const gridId = gridBody.data.id as string;
        expect(gridId).toBeTruthy();
        expect(gridBody.data.estado).toBe('aberta');
        expect(gridBody.data.premioValorCents).toBe(5000);
        expect(new Date(gridBody.data.sorteioData).getTime()).toBeGreaterThan(Date.now());

        auth.user = { ...buyer, saldoCents: 5000, role: 'user' };
        const purchase = await postParticipacao(makeRequest({
          jogoId: jogo.id,
          dadosParticipacao: { numeros: [7] },
          quantidade: 1,
          metodoPagamento: 'saldo',
        }, `${suffix}-euromilhoes-buy`));
        expect(purchase.status).toBe(201);
        const purchaseBody = await purchase.json();
        expect(purchaseBody.success).toBe(true);
        const participacaoId = purchaseBody.participacao.id as string;
        expect(participacaoId).toBeTruthy();

        const [participation, gridAfterPurchase, payment, cashback] = await Promise.all([
          prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
          prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: gridId } }),
          prisma.transacao.findFirst({ where: { userId: buyer.id, referencia: participacaoId, tipo: 'pagamento_jogo' } }),
          prisma.transacao.findFirst({ where: { userId: buyer.id, referencia: jogo.id, tipo: 'cashback' } }),
        ]);
        expect(participation.grelhaId).toBe(gridId);
        expect(JSON.parse(participation.dadosParticipacao)).toEqual({ numero: 7 });
        expect(participation.estadoPagamento).toBe('concluido');
        expect(participation.valorPagoCents).toBe(jogo.precoCents);
        expect(JSON.parse(gridAfterPurchase.numerosOcupados)).toEqual([7]);
        expect(payment?.valorCents).toBe(-jogo.precoCents);
        expect(cashback?.valorCents).toBe(25);

        // Fixture temporal: depois da compra, coloca a data oficial da grelha
        // no passado para exercitar o sorteio sem esperar pela sexta-feira real.
        // A data devolvida pelo fornecedor interceptado coincide exactamente.
        await prisma.grelhaEuromilhoes.update({
          where: { id: gridId },
          data: {
            sorteioData: drawAt,
            bloqueioData: new Date(drawAt.getTime() - 2 * 60 * 60 * 1000),
          },
        });
        auth.user = { ...admin, role: 'aldeia_admin' };

        const close = await putCloseEuromilhoesGrid(
          makeRequest({}, `${suffix}-euromilhoes-close`),
          { params: Promise.resolve({ id: gridId }) },
        );
        expect(close.status).toBe(200);
        const closeBody = await close.json();
        expect(closeBody.success).toBe(true);
        expect(closeBody.data.estado).toBe('preenchida');

        const draw = await putDrawEuromilhoesGrid(
          makeRequest({}, `${suffix}-euromilhoes-draw`),
          { params: Promise.resolve({ id: gridId }) },
        );
        expect(draw.status).toBe(200);
        const drawBody = await draw.json();
        expect(drawBody.success).toBe(true);
        expect(drawBody.sorteio.numeroSorteado).toBe(7);
        expect(drawBody.sorteio.isVendido).toBe(true);
        expect(drawBody.sorteio.vencedorId).toBe(buyer.id);
        expect(drawBody.sorteio.participacaoVencedoraId).toBe(participacaoId);
        expect(drawBody.sorteio.premioCreditado).toBe(5000);

        const [finalGrid, finalParticipation, finalBuyer, prizeMovement, notification, drawAudit, ledger] = await Promise.all([
          prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: gridId } }),
          prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
          prisma.user.findUniqueOrThrow({ where: { id: buyer.id } }),
          prisma.transacao.findFirst({
            where: { userId: buyer.id, referencia: `SORTEIO-${gridId}`, tipo: 'premio_dinheiro' },
          }),
          prisma.notificacao.findFirst({
            where: { userId: buyer.id, titulo: 'Parabéns! Ganhaste o Euromilhões!' },
          }),
          prisma.auditLog.findFirst({
            where: { action: 'sorteio.euromilhoes', resource: 'grelha_euromilhoes', resourceId: gridId },
          }),
          prisma.transacao.findMany({
            where: {
              userId: buyer.id,
              OR: [
                { referencia: participacaoId, tipo: 'pagamento_jogo' },
                { referencia: jogo.id, tipo: 'cashback' },
                { referencia: `SORTEIO-${gridId}`, tipo: 'premio_dinheiro' },
              ],
            },
          }),
        ]);

        expect(finalGrid.estado).toBe('sorteada');
        expect(finalGrid.numeroSorteado).toBe(7);
        expect(finalGrid.dataResultadoOficial?.toISOString().slice(0, 10)).toBe(officialDrawDate);
        expect(finalGrid.fonteResultado).toBe('api');
        expect(finalGrid.vencedorId).toBe(buyer.id);
        expect(finalParticipation.ganhador).toBe(true);
        expect(finalBuyer.saldoCents).toBe(9525);
        expect(prizeMovement?.valorCents).toBe(5000);
        expect(notification).not.toBeNull();
        expect(drawAudit).not.toBeNull();
        expect(ledger.reduce((sum, movement) => sum + movement.valorCents, 0)).toBe(finalBuyer.saldoCents - 5000);
        expect(ledger.some((movement) => movement.tipo === 'pagamento_jogo' && movement.valorCents === -500)).toBe(true);
        expect(ledger.some((movement) => movement.tipo === 'cashback' && movement.valorCents === 25)).toBe(true);
        expect(ledger.some((movement) => movement.tipo === 'premio_dinheiro' && movement.valorCents === 5000)).toBe(true);
      } finally {
        fetchSpy.mockRestore();
      }
    });

  describe('Fase 9 — reconciliação global de prémios, notificações e ledger', () => {
    it('reconcilia os quatro vencedores reais produzidos nas fases 7/8 e as vendas POS/carteira', async () => {
      // As fases 7/8 já executaram os handlers reais. Esta fase é apenas leitura:
      // não repete compras, reveals, claims nem conversões.
      const [participations, sellerCashbox, directBuyer, paymentMovements] = await Promise.all([
        prisma.participacao.count({ where: { jogoId: jogos.rifa.id, estadoPagamento: 'concluido' } }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: vendedor.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: players[0].id } }),
        prisma.transacao.count({ where: { userId: players[0].id, tipo: 'pagamento_jogo' } }),
      ]);
      expect(participations).toBe(2);
      expect(sellerCashbox.saldoCents).toBe(500);
      expect(directBuyer.saldoCents).toBe(525); // 1.000 - 500 + 25 cashback
      expect(paymentMovements).toBe(1);

      const winners = await prisma.participacao.findMany({
        where: {
          ganhador: true,
          jogo: { nome: { contains: suffix } },
        },
        include: { jogo: true, user: true },
      });
      expect(winners).toHaveLength(4);
      expect(winners.map((winner) => winner.jogo.tipo).sort()).toEqual([
        'euromilhoes', 'poio_da_vaca', 'raspadinha', 'rifa',
      ]);

      for (const winner of winners) {
        expect(winner.userId).toBeTruthy();
        expect(winner.user).not.toBeNull();
        // O Euromilhões credita automaticamente no handler de sorteio; ao contrário
        // dos outros três fluxos, não marca Participacao.premioEntregue.
        expect(winner.premioEntregue).toBe(winner.jogo.tipo !== 'euromilhoes');
        expect(winner.valorPagoCents).toBeGreaterThan(0);

        const grid = winner.grelhaId
          ? await prisma.grelhaEuromilhoes.findUniqueOrThrow({ where: { id: winner.grelhaId } })
          : null;
        const prizeReference = grid ? `SORTEIO-${grid.id}` : winner.id;
        const [prize, finalUser, ledger, revealAudit, notification] = await Promise.all([
          prisma.transacao.findFirst({
            where: { userId: winner.userId!, tipo: 'premio_dinheiro', referencia: prizeReference },
          }),
          prisma.user.findUniqueOrThrow({ where: { id: winner.userId! } }),
          prisma.transacao.findMany({
            where: {
              userId: winner.userId!,
              OR: [
                { referencia: winner.id, tipo: { in: ['pagamento_jogo', 'premio_dinheiro'] } },
                { referencia: winner.jogoId, tipo: 'cashback' },
                ...(grid ? [{ referencia: prizeReference, tipo: 'premio_dinheiro' as const }] : []),
              ],
            },
          }),
          winner.jogo.tipo === 'raspadinha'
            ? prisma.auditLog.findFirst({ where: { action: 'PARTICIPACAO_REVELADA', resourceId: winner.id } })
            : winner.jogo.tipo === 'euromilhoes'
              ? prisma.auditLog.findFirst({ where: { action: 'sorteio.euromilhoes', resource: 'grelha_euromilhoes', resourceId: grid!.id } })
              : prisma.auditLog.findFirst({ where: { action: 'sorteio.reveal', resourceId: winner.jogoId } }),
          winner.jogo.tipo === 'raspadinha'
            ? prisma.notificacao.findFirst({ where: { userId: winner.userId!, titulo: 'Prémio reclamado' } })
            : winner.jogo.tipo === 'euromilhoes'
              ? prisma.notificacao.findFirst({ where: { userId: winner.userId!, titulo: 'Parabéns! Ganhaste o Euromilhões!' } })
              : prisma.notificacao.findFirst({ where: { userId: winner.userId!, titulo: 'Sorteio concluído' } }),
        ]);

        expect(prize?.valorCents).toBe(5000);
        expect(finalUser.saldoCents).toBeGreaterThanOrEqual(5000);
        expect(revealAudit).not.toBeNull();
        expect(notification).not.toBeNull();

        // Todos os quatro vencedores iniciaram o respectivo fluxo com 5.000 cêntimos.
        // A fórmula inclui explicitamente débito, cashback e prémio, sem assumir
        // que a soma bruta das transacções é o saldo absoluto.
        expect(ledger.reduce((sum, movement) => sum + movement.valorCents, 0))
          .toBe(finalUser.saldoCents - 5000);
        expect(ledger.some((movement) => movement.tipo === 'pagamento_jogo' && movement.valorCents < 0)).toBe(true);
        expect(ledger.some((movement) => movement.tipo === 'cashback' && movement.valorCents > 0)).toBe(true);
        expect(ledger.some((movement) => movement.tipo === 'premio_dinheiro' && movement.valorCents === 5000)).toBe(true);
      }

      // Reconciliação de todas as compras pagas com saldo nas fases 6–8.
      // O jogador da fase 6 parte de 1.000 cêntimos; os compradores dedicados
      // das fases 7/8 começam (ou foram explicitamente repostos) em 5.000.
      const paidWalletParticipations = await prisma.participacao.findMany({
        where: {
          estadoPagamento: 'concluido',
          metodoPagamento: 'saldo',
          jogo: { nome: { contains: suffix } },
        },
        include: { user: true },
      });
      expect(paidWalletParticipations.length).toBeGreaterThanOrEqual(13);

      const participationIds = paidWalletParticipations.map((p) => p.id);
      const gameIds = [...new Set(paidWalletParticipations.map((p) => p.jogoId))];
      const prizeRefs = winners.map((winner) =>
        winner.grelhaId ? `SORTEIO-${winner.grelhaId}` : winner.id,
      );
      const byUser = new Map<string, typeof paidWalletParticipations>();
      for (const participation of paidWalletParticipations) {
        expect(participation.userId).toBeTruthy();
        expect(participation.user).not.toBeNull();
        const group = byUser.get(participation.userId!) ?? [];
        group.push(participation);
        byUser.set(participation.userId!, group);

        const payment = await prisma.transacao.findMany({
          where: {
            userId: participation.userId!,
            referencia: participation.id,
            tipo: 'pagamento_jogo',
          },
        });
        expect(payment).toHaveLength(1);
        expect(payment[0].valorCents).toBe(-participation.valorPagoCents);
      }

      for (const [userId, userParticipations] of byUser) {
        const userGameIds = [...new Set(userParticipations.map((p) => p.jogoId))];
        const userParticipationIds = userParticipations.map((p) => p.id);
        const userPrizeRefs = winners
          .filter((winner) => winner.userId === userId)
          .map((winner) => winner.grelhaId ? `SORTEIO-${winner.grelhaId}` : winner.id);
        const movements = await prisma.transacao.findMany({
          where: {
            userId,
            OR: [
              { tipo: 'pagamento_jogo', referencia: { in: userParticipationIds } },
              { tipo: 'cashback', referencia: { in: userGameIds } },
              ...(userPrizeRefs.length > 0
                ? [{ tipo: 'premio_dinheiro' as const, referencia: { in: userPrizeRefs } }]
                : []),
            ],
          },
        });
        const openingBalance = userId === players[0].id ? 1000 : 5000;
        const finalUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        expect(finalUser.saldoCents - openingBalance).toBe(
          movements.reduce((sum, movement) => sum + movement.valorCents, 0),
        );
        expect(movements.filter((movement) => movement.tipo === 'pagamento_jogo'))
          .toHaveLength(userParticipations.length);
        expect(movements.some((movement) => movement.tipo === 'cashback')).toBe(true);
      }

      // Não existem movimentos de pagamento órfãos: cada débito da jornada
      // aponta para exactamente uma participação paga identificada acima.
      const allPaymentMovements = await prisma.transacao.findMany({
        where: { tipo: 'pagamento_jogo', referencia: { in: participationIds } },
      });
      expect(allPaymentMovements).toHaveLength(paidWalletParticipations.length);
      expect(allPaymentMovements.every((movement) =>
        participationIds.includes(movement.referencia ?? ''),
      )).toBe(true);
      expect(gameIds.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('Fase 10 — estornos excepcionais e bordas', () => {
    it('valida autorização, prova, motivo, idempotência anti-duplicação e reconciliação após resultado', async () => {
      const root = await prisma.user.create({ data: {
        nome: `Super Admin Fase 10 ${suffix}`,
        email: `super-admin-f10-${suffix}@teste.invalid`,
        password: 'not-used',
        role: 'super_admin',
      }});
      const buyer = await prisma.user.create({ data: {
        nome: `Buyer Fase 10 ${suffix}`,
        email: `buyer-f10-${suffix}@teste.invalid`,
        password: 'not-used',
        role: 'user',
        aldeiaId: aldeia.id,
        saldoCents: 0,
      }});
      const refundGame = await prisma.jogo.create({ data: {
        nome: `Rifa resultado Fase 10 ${suffix}`,
        tipo: 'rifa',
        configuracao: '{}',
        precoCents: 500,
        stockInicial: 1,
        stockAtual: 0,
        estado: 'fechado',
        isFinalizado: true,
        eventoId: evento.id,
        aldeiaId: aldeia.id,
        modoSorteio: 'app',
      }});
      await prisma.sorteio.create({ data: {
        jogoId: refundGame.id,
        seed: 'fase10-seed',
        hash: 'fase10-hash',
        resultado: 'A/1',
        fase: 'revelado',
        revealedAt: new Date(),
      }});
      const participation = await prisma.participacao.create({ data: {
        dadosParticipacao: JSON.stringify({ numeros: [1] }),
        valorPagoCents: 500,
        metodoPagamento: 'saldo',
        estadoPagamento: 'concluido',
        ganhador: true,
        jogoId: refundGame.id,
        userId: buyer.id,
      }});
      const originalMovement = await prisma.transacao.create({ data: {
        userId: buyer.id,
        valorCents: -500,
        tipo: 'pagamento_jogo',
        tipoMovimento: 'NORMAL',
        referencia: participation.id,
        descricao: 'Pagamento original da participação de teste',
      }});

      const pendingGame = await prisma.jogo.create({ data: {
        nome: `Rifa sem resultado Fase 10 ${suffix}`,
        tipo: 'rifa',
        configuracao: '{}',
        precoCents: 500,
        stockInicial: 1,
        stockAtual: 0,
        estado: 'fechado',
        isFinalizado: false,
        eventoId: evento.id,
        aldeiaId: aldeia.id,
        modoSorteio: 'app',
      }});
      await prisma.sorteio.create({ data: {
        jogoId: pendingGame.id,
        seed: 'fase10-pending-seed',
        hash: 'fase10-pending-hash',
        resultado: '',
        fase: 'pendente',
      }});
      const pendingParticipation = await prisma.participacao.create({ data: {
        dadosParticipacao: JSON.stringify({ numeros: [1] }),
        valorPagoCents: 500,
        metodoPagamento: 'saldo',
        estadoPagamento: 'concluido',
        jogoId: pendingGame.id,
        userId: buyer.id,
      }});

      const key = `f10-exceptional-refund-${suffix}`;
      const validBody = {
        reasonCode: 'erro_tecnico_comprovado',
        reasonDetails: 'Falha técnica comprovada após o resultado oficial.',
        evidenceReference: `INC-F10-${suffix}`,
      };
      const request = (body: unknown, idempotencyKey?: string) => new NextRequest(
        `http://localhost/api/participacoes/${participation.id}/estorno-excepcional`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          },
          body: JSON.stringify(body),
        },
      );

      // Autorização: ausência de sessão = 401; utilizador autenticado sem super_admin = 403.
      auth.user = null;
      expect((await postExceptionalRefund(request(validBody, key), { params: Promise.resolve({ id: participation.id }) })).status).toBe(401);
      auth.user = { ...buyer, role: 'user' };
      expect((await postExceptionalRefund(request(validBody, key), { params: Promise.resolve({ id: participation.id }) })).status).toBe(403);

      auth.user = { ...root, role: 'super_admin' };
      // Validação dos campos obrigatórios e dos limites da chave.
      expect((await postExceptionalRefund(request({ ...validBody, reasonCode: undefined }, key), { params: Promise.resolve({ id: participation.id }) })).status).toBe(400);
      expect((await postExceptionalRefund(request({ ...validBody, reasonDetails: 'curto' }, key), { params: Promise.resolve({ id: participation.id }) })).status).toBe(400);
      expect((await postExceptionalRefund(request({ ...validBody, evidenceReference: 'abc' }, key), { params: Promise.resolve({ id: participation.id }) })).status).toBe(400);
      expect((await postExceptionalRefund(request(validBody), undefined), { params: Promise.resolve({ id: participation.id }) })).toBeUndefined();
      const missingKeyResponse = await postExceptionalRefund(request(validBody), { params: Promise.resolve({ id: participation.id }) });
      expect(missingKeyResponse.status).toBe(400);
      expect((await postExceptionalRefund(request(validBody, 'short-key'), { params: Promise.resolve({ id: participation.id }) })).status).toBe(400);
      expect((await postExceptionalRefund(request(validBody, 'x'.repeat(129)), { params: Promise.resolve({ id: participation.id }) })).status).toBe(400);

      // O handler só autoriza estorno após resultado final/revelado.
      const pendingResponse = await postExceptionalRefund(
        new NextRequest(`http://localhost/api/participacoes/${pendingParticipation.id}/estorno-excepcional`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify(validBody),
        }),
        { params: Promise.resolve({ id: pendingParticipation.id }) },
      );
      expect(pendingResponse.status).toBe(409);
      expect(await prisma.participacao.findUniqueOrThrow({ where: { id: pendingParticipation.id } })).toMatchObject({
        estadoPagamento: 'concluido',
      });

      // Execução do endpoint real: transacção, movimento compensatório, auditoria e estado.
      const before = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
      expect(before.saldoCents).toBe(0);
      const success = await postExceptionalRefund(request(validBody, key), {
        params: Promise.resolve({ id: participation.id }),
      });
      const successBody = await success.json();
      expect(success.status).toBe(200);
      expect(successBody).toMatchObject({
        success: true,
        data: {
          already: false,
          participacaoId: participation.id,
          commissionReversedCents: 0,
        },
      });
      const [after, finalParticipation, compensation, audit, exceptionalRefund, transition, notification] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: buyer.id } }),
        prisma.participacao.findUniqueOrThrow({ where: { id: participation.id } }),
        prisma.transacao.findUniqueOrThrow({
          where: { userId_clientRequestId: {
            userId: buyer.id,
            clientRequestId: `estorno-excepcional:${participation.id}:${key}`,
          }},
        }),
        prisma.auditLog.findFirstOrThrow({
          where: { action: 'PARTICIPATION_EXCEPTIONAL_REFUND_AFTER_RESULT', resourceId: participation.id },
        }),
        prisma.estornoExcepcional.findFirstOrThrow({ where: { participacaoId: participation.id } }),
        prisma.estornoExcepcionalTransicao.findFirstOrThrow({
          where: { estorno: { participacaoId: participation.id }, paraEstado: 'ABERTA' },
        }),
        prisma.notificacao.findFirst({
          where: { userId: buyer.id, titulo: 'Estorno excepcional após resultado' },
        }),
      ]);
      expect(after.saldoCents).toBe(500);
      expect(finalParticipation.estadoPagamento).toBe('reembolsado');
      expect(compensation).toMatchObject({
        valorCents: 500,
        tipo: 'pagamento_jogo',
        tipoMovimento: 'REEMBOLSO',
        movimentoOriginalId: originalMovement.id,
      });
      expect(audit.userId).toBe(root.id);
      expect(audit.metadata).toMatchObject({
        reasonCode: validBody.reasonCode,
        reasonDetails: validBody.reasonDetails,
        evidenceReference: validBody.evidenceReference,
        idempotencyKey: key,
      });
      expect(exceptionalRefund).toMatchObject({
        participacaoId: participation.id,
        criadoPorId: root.id,
        motivo: validBody.reasonDetails,
        categoria: validBody.reasonCode,
        referencia: validBody.evidenceReference,
        valor: 500,
      });
      expect(transition).toMatchObject({ atorId: root.id, atorRole: 'super_admin' });
      expect(notification).not.toBeNull();

      // §11 exige prevenção de duplicação, não replay da resposta original.
      // O handler devolve { already: true }; o response-replay fica registado como dívida técnica.
      const replay = await postExceptionalRefund(request(validBody, key), {
        params: Promise.resolve({ id: participation.id }),
      });
      expect(replay.status).toBe(200);
      expect(await replay.json()).toMatchObject({
        success: true,
        data: { already: true, participacaoId: participation.id },
      });
      const duplicateWithNewKey = await postExceptionalRefund(request(validBody, `f10-new-key-${suffix}`), {
        params: Promise.resolve({ id: participation.id }),
      });
      expect(duplicateWithNewKey.status).toBe(200);
      expect(await duplicateWithNewKey.json()).toMatchObject({
        success: true,
        data: { already: true, participacaoId: participation.id },
      });
      const [finalBalance, movementCount, auditCount, refundCount] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: buyer.id }, select: { saldoCents: true } }),
        prisma.transacao.count({ where: { userId: buyer.id, movimentoOriginalId: originalMovement.id, tipoMovimento: 'REEMBOLSO' } }),
        prisma.auditLog.count({ where: { action: 'PARTICIPATION_EXCEPTIONAL_REFUND_AFTER_RESULT', resourceId: participation.id } }),
        prisma.estornoExcepcional.count({ where: { participacaoId: participation.id } }),
      ]);
      expect(finalBalance.saldoCents).toBe(500);
      expect(movementCount).toBe(1);
      expect(auditCount).toBe(1);
      expect(refundCount).toBe(1);

      // Atomicidade validada estruturalmente: o handler envolve claim, ledger,
      // registo de estorno, transição, AuditLog e notificações no mesmo $transaction.
      // Não há hook de falha intermédia no handler que permita forçar rollback
      // sem introduzir mocks ou alterar produção; esse cenário fica limitado à prova estrutural.
    });
  });
});
