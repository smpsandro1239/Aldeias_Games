// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { PUT as putCarregamento } from '@/app/api/carregamento/[id]/route';
import { PATCH as patchPedidosCarregamento } from '@/app/api/pedidos-carregamento/route';
import { POST as postAdminConfirmar } from '@/app/api/admin/pedidos-carregamento/[id]/confirmar/route';
import { GET as getAdminPedidos } from '@/app/api/admin/pedidos-carregamento/route';
import type { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ user: null as any }));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: async () => mocks.user,
  verifyToken: async () =>
    mocks.user
      ? { userId: mocks.user.id, role: mocks.user.role, aldeiaId: mocks.user.aldeiaId ?? null }
      : null,
}));

vi.mock('@/lib/rbac/checkPermission', () => ({
  requirePermission: async () => null,
  requireAnyOfPermissions: async () => null,
}));

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))('PostgreSQL 16 — atomicidade de carregamentos e pedidos de carregamento', () => {
  let sequence = 0;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function criarCenario(valorCents = 2500) {
    sequence += 1;
    const aldeia = await prisma.aldeia.create({
      data: {
        nome: `Aldeia Carregamento ${sequence}`,
        slug: `carregamento-${sequence}`,
        tipoOrganizacao: 'aldeia',
        telefone: '912345678',
        email: `carregamento-${sequence}@aldeia.pt`,
        morada: 'Rua dos Carregamentos, 1',
      },
    });
    const jogador = await prisma.user.create({
      data: {
        nome: `Jogador Carregamento ${sequence}`,
        email: `jogador-carregamento-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'user',
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 0,
      },
    });
    const vendedor = await prisma.user.create({
      data: {
        nome: `Vendedor Carregamento ${sequence}`,
        email: `vendedor-carregamento-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'vendedor',
        aldeia: { connect: { id: aldeia.id } },
        saldoCents: 0,
      },
    });
    const pedido = await prisma.pedidoCarregamento.create({
      data: {
        userId: jogador.id,
        vendedorId: vendedor.id,
        aldeiaId: aldeia.id,
        valorCents,
        passwordOneTime: 'SECRET123',
        estado: 'pendente',
        tentativasErro: 0,
        requerAutorizacao: false,
        autorizado: false,
        metodoPagamento: 'dinheiro',
        metodoValidacao: 'password',
        ipOrigem: '127.0.0.1',
        dispositivo: 'vitest',
      },
    });

    return { aldeiaId: aldeia.id, jogadorId: jogador.id, vendedorId: vendedor.id, pedidoId: pedido.id };
  }

  function makeRequest(body: unknown, url: string): NextRequest {
    return {
      json: async () => body,
      headers: new Headers({ 'x-forwarded-for': '127.0.0.1', 'user-agent': 'vitest-carregamento' }),
      nextUrl: new URL(url),
      url,
    } as unknown as NextRequest;
  }

  /**
   * Barreira de teste: cada chamada executa a leitura real em PostgreSQL,
   * mas nenhuma prossegue para o claim até todas terem observado "pendente".
   */
  async function comBarreiraDeLeituraPendente<T>(
    pedidoId: string,
    leiturasEsperadas: number,
    executar: () => Promise<T>,
  ): Promise<{ resultado: T; estadosObservados: boolean[] }> {
    const findUniqueOriginal = prisma.pedidoCarregamento.findUnique.bind(prisma.pedidoCarregamento);
    const estadosObservados: boolean[] = [];
    let leiturasConcluidas = 0;
    let libertarBarreira!: () => void;
    const barreira = new Promise<void>((resolve) => {
      libertarBarreira = resolve;
    });
    const timeoutBarreira = setTimeout(libertarBarreira, 15000);

    const findUniqueSpy = vi.spyOn(prisma.pedidoCarregamento, 'findUnique')
      .mockImplementation(async (args) => {
        const pedido = await findUniqueOriginal(args);
        if (args.where?.id === pedidoId) {
          estadosObservados.push(pedido?.estado === 'pendente');
          leiturasConcluidas += 1;
          if (leiturasConcluidas === leiturasEsperadas) libertarBarreira();
          await barreira;
        }
        return pedido;
      });

    try {
      const resultado = await executar();
      return { resultado, estadosObservados };
    } finally {
      clearTimeout(timeoutBarreira);
      findUniqueSpy.mockRestore();
    }
  }

  it('GET /api/admin/pedidos-carregamento — devolve euros para a UI e mantém valorCents canónico', async () => {
    const cenario = await criarCenario(2501);
    const admin = await prisma.user.create({
      data: {
        nome: `Admin Carregamento GET ${sequence}`,
        email: `admin-carregamento-get-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'aldeia_admin',
        aldeia: { connect: { id: cenario.aldeiaId } },
        saldoCents: 0,
      },
    });
    mocks.user = { id: admin.id, role: 'aldeia_admin', aldeiaId: cenario.aldeiaId };

    const response = await getAdminPedidos(
      makeRequest({}, 'http://localhost:3000/api/admin/pedidos-carregamento'),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const pedido = body.data.find((item: any) => item.id === cenario.pedidoId);
    expect(pedido.valorCents).toBe(2501);
    expect(pedido.valor).toBe(25.01);
  });

  it('PUT /api/carregamento/[id] — rejeita pedido legado com valor não positivo sem alterar saldos', async () => {
    const cenario = await criarCenario(0);
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/carregamento/${cenario.pedidoId}`;

    const response = await putCarregamento(
      makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url),
      { params: Promise.resolve({ id: cenario.pedidoId }) },
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Valor de carregamento inválido');
    const [jogador, cashbox, pedido] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.vendedorCashbox.findUnique({ where: { userId: cenario.vendedorId } }),
      prisma.pedidoCarregamento.findUnique({ where: { id: cenario.pedidoId } }),
    ]);
    expect(jogador?.saldoCents).toBe(0);
    expect(cashbox).toBeNull();
    expect(pedido?.estado).toBe('pendente');
    expect(pedido?.tentativaUsada).toBe(false);
  });

  it('PATCH /api/pedidos-carregamento — rejeita confirmação de valor com valor não positivo', async () => {
    const cenario = await criarCenario(0);
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };

    const response = await patchPedidosCarregamento(
      makeRequest({ pedidoId: cenario.pedidoId, acao: 'confirmar' }, 'http://localhost:3000/api/pedidos-carregamento'),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Valor de carregamento inválido');
    const [jogador, pedido, movimentos] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.pedidoCarregamento.findUnique({ where: { id: cenario.pedidoId } }),
      prisma.transacao.count({ where: { userId: cenario.jogadorId, tipo: 'carregamento_saldo' } }),
    ]);
    expect(jogador?.saldoCents).toBe(0);
    expect(pedido?.estado).toBe('pendente');
    expect(movimentos).toBe(0);
  });

  it('PUT /api/carregamento/[id] — confirmação concorrente aplica um único crédito', async () => {
    const cenario = await criarCenario();
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/carregamento/${cenario.pedidoId}`;

    const corrida = await comBarreiraDeLeituraPendente(cenario.pedidoId, 2, () => Promise.allSettled([
      putCarregamento(makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url), { params: Promise.resolve({ id: cenario.pedidoId }) }),
      putCarregamento(makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url), { params: Promise.resolve({ id: cenario.pedidoId }) }),
    ]));
    const resultados = corrida.resultado;
    expect(corrida.estadosObservados).toEqual([true, true]);
    expect(resultados).toHaveLength(2);
    const estadosHttp = resultados
      .filter((resultado) => resultado.status === 'fulfilled')
      .map((resultado) => resultado.value.status);
    expect(estadosHttp.filter((status) => status === 200)).toHaveLength(1);
    expect(estadosHttp.filter((status) => status === 400)).toHaveLength(1);

    const [jogador, cashbox, movimentosCarteira] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.vendedorCashbox.findUnique({ where: { userId: cenario.vendedorId } }),
      prisma.transacao.findMany({
        where: {
          userId: cenario.jogadorId,
          tipo: 'carregamento_saldo',
          referencia: cenario.pedidoId,
        },
      }),
    ]);

    expect(jogador?.saldoCents).toBe(2500);
    expect(cashbox?.saldoCents).toBe(2500);
    expect(await prisma.vendedorCashboxTransaction.count({
      where: { cashboxId: cashbox!.id, tipo: 'RECEBIDO_DO_JOGADOR' },
    })).toBe(1);
    expect(movimentosCarteira).toHaveLength(1);
    expect(movimentosCarteira[0]).toMatchObject({
      valorCents: 2500,
      tipo: 'carregamento_saldo',
      estado: 'concluido',
      metodoPagamento: 'dinheiro',
      referencia: cenario.pedidoId,
    });

    const pedidoFinal = await prisma.pedidoCarregamento.findUnique({ where: { id: cenario.pedidoId } });
    expect(pedidoFinal?.tentativaUsada).toBe(true);
    expect(pedidoFinal?.estado).toBe('confirmado');
  });

  it('PUT /api/carregamento/[id] — repetição com a mesma password após confirmação não recredite', async () => {
    const cenario = await criarCenario();
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/carregamento/${cenario.pedidoId}`;

    const primeira = await putCarregamento(makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url), { params: Promise.resolve({ id: cenario.pedidoId }) });
    const segunda = await putCarregamento(makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url), { params: Promise.resolve({ id: cenario.pedidoId }) });

    const bodyPrimeira = await primeira.json();
    const bodySegunda = await segunda.json();

    expect(primeira.status).toBe(200);
    expect(bodyPrimeira.success).toBe(true);
    expect(segunda.status).toBe(400);
    expect(bodySegunda.error).toBe('Este código já foi utilizado');

    const [jogador, movimentosCarteira] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.transacao.findMany({
        where: {
          userId: cenario.jogadorId,
          tipo: 'carregamento_saldo',
          referencia: cenario.pedidoId,
        },
      }),
    ]);
    expect(jogador?.saldoCents).toBe(2500);
    expect(movimentosCarteira).toHaveLength(1);
  });

  it('PUT /api/carregamento/[id] — notificação usa o jogador e não altera o resultado financeiro', async () => {
    const cenario = await criarCenario();
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/carregamento/${cenario.pedidoId}`;

    const response = await putCarregamento(makeRequest({ pedidoId: cenario.pedidoId, password: 'SECRET123' }, url), { params: Promise.resolve({ id: cenario.pedidoId }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);

    const jogador = await prisma.user.findUnique({ where: { id: cenario.jogadorId } });
    expect(jogador?.saldoCents).toBe(2500);

    const pedidoFinal = await prisma.pedidoCarregamento.findUnique({ where: { id: cenario.pedidoId } });
    expect(pedidoFinal?.estado).toBe('confirmado');
    expect(await prisma.notificacao.count({
      where: { userId: cenario.jogadorId, titulo: 'Saldo Carregado' },
    })).toBe(1);
  });

  it('PATCH /api/pedidos-carregamento — repetição de confirmação não recreda o crédito', async () => {
    const cenario = await criarCenario();
    mocks.user = { id: cenario.vendedorId, role: 'vendedor', aldeiaId: cenario.aldeiaId };

    const primeira = await patchPedidosCarregamento(makeRequest({ pedidoId: cenario.pedidoId, acao: 'confirmar' }, 'http://localhost:3000/api/pedidos-carregamento'));
    const bodyPrimeira = await primeira.json();
    expect(primeira.status).toBe(200);

    const segunda = await patchPedidosCarregamento(makeRequest({ pedidoId: cenario.pedidoId, acao: 'confirmar' }, 'http://localhost:3000/api/pedidos-carregamento'));
    const bodySegunda = await segunda.json();

    expect(segunda.status).toBe(400);
    expect(bodySegunda.error).toBe('Pedido já processado');

    const jogador = await prisma.user.findUnique({ where: { id: cenario.jogadorId } });
    expect(jogador?.saldoCents).toBe(2500);
    expect(await prisma.transacao.count({
      where: { userId: cenario.jogadorId, tipo: 'carregamento_saldo' },
    })).toBe(1);
  });

  it('POST /api/admin/pedidos-carregamento/[id]/confirmar — rejeita pedido legado com valor não positivo', async () => {
    const cenario = await criarCenario(0);
    const admin = await prisma.user.create({
      data: {
        nome: `Admin Carregamento Inválido ${sequence}`,
        email: `admin-carregamento-invalido-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'aldeia_admin',
        aldeia: { connect: { id: cenario.aldeiaId } },
        saldoCents: 0,
      },
    });
    mocks.user = { id: admin.id, role: 'aldeia_admin', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/admin/pedidos-carregamento/${cenario.pedidoId}/confirmar`;

    const response = await postAdminConfirmar(
      makeRequest({}, url),
      { params: Promise.resolve({ id: cenario.pedidoId }) },
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Valor de carregamento inválido');
    const [jogador, pedido, movimentos, notificacoes, auditLogs] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.pedidoCarregamento.findUnique({ where: { id: cenario.pedidoId } }),
      prisma.transacao.count({ where: { userId: cenario.jogadorId, tipo: 'carregamento_saldo' } }),
      prisma.notificacao.count({ where: { userId: cenario.jogadorId, titulo: 'Carregamento confirmado' } }),
      prisma.auditLog.count({ where: { resourceId: cenario.pedidoId, action: 'pedido_carregamento.confirmado' } }),
    ]);
    expect(jogador?.saldoCents).toBe(0);
    expect(pedido?.estado).toBe('pendente');
    expect(movimentos).toBe(0);
    expect(notificacoes).toBe(0);
    expect(auditLogs).toBe(0);
  });

  it('POST /api/admin/pedidos-carregamento/[id]/confirmar — duas confirmações concorrentes produzem uma única confirmação e um único crédito', async () => {
    const cenario = await criarCenario(2501);
    const admin = await prisma.user.create({
      data: {
        nome: `Admin Carregamento ${sequence}`,
        email: `admin-carregamento-${sequence}@teste.pt`,
        password: '$2b$10$fakehash',
        role: 'aldeia_admin',
        aldeia: { connect: { id: cenario.aldeiaId } },
        saldoCents: 0,
      },
    });

    mocks.user = { id: admin.id, role: 'aldeia_admin', aldeiaId: cenario.aldeiaId };
    const url = `http://localhost:3000/api/admin/pedidos-carregamento/${cenario.pedidoId}/confirmar`;

    const testStartTime = new Date();
    const corrida = await comBarreiraDeLeituraPendente(cenario.pedidoId, 2, () => Promise.allSettled([
      postAdminConfirmar(makeRequest({}, url), { params: Promise.resolve({ id: cenario.pedidoId }) }),
      postAdminConfirmar(makeRequest({}, url), { params: Promise.resolve({ id: cenario.pedidoId }) }),
    ]));
    const resultados = corrida.resultado;
    expect(corrida.estadosObservados).toEqual([true, true]);
    expect(resultados).toHaveLength(2);

    const sucessos = resultados.filter((resultado) => resultado.status === 'fulfilled' && resultado.value.status === 200);
    expect(sucessos).toHaveLength(1);

    const [jogador, movimento, notificacoes, auditLogs] = await Promise.all([
      prisma.user.findUnique({ where: { id: cenario.jogadorId } }),
      prisma.transacao.findFirst({ where: { userId: cenario.jogadorId, tipo: 'carregamento_saldo' } }),
      prisma.notificacao.count({ where: { userId: cenario.jogadorId, titulo: 'Carregamento confirmado' } }),
      prisma.auditLog.findMany({ where: { resourceId: cenario.pedidoId, action: 'pedido_carregamento.confirmado' } }),
    ]);
    expect(jogador?.saldoCents).toBe(2501);
    expect(movimento?.valorCents).toBe(2501);
    const transacaoCount = await prisma.transacao.count({
      where: {
        userId: cenario.jogadorId,
        tipo: 'carregamento_saldo',
        createdAt: { gte: testStartTime },
      },
    });
    expect(transacaoCount).toBe(1);
    expect(notificacoes).toBe(1);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].metadata).toMatchObject({
      userId: cenario.jogadorId,
      valorCents: 2501,
      estadoAnterior: 'pendente',
      estadoNovo: 'confirmado',
    });
  });
});
