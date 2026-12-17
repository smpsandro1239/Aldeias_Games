import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import {
  test,
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { loginAdmin, loginAs } from './helpers/auth';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `fase3-b1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const sellerEmail = `seller-${suffix}@audit.test`;
const sellerPassword = 'Fase3-Audit-123!';
const aldeiaId = 'aldeia-vale-azenha';
const playerId = 'user-jogador';

let sellerId = '';
let entregaAdminFixtureId = '';
let sellerContext: APIRequestContext;
let sellerToken = '';
let adminContext: APIRequestContext;
let dashboardPedidoId = '';
let eventoId = '';
let jogoId = '';
let depositoId = '';

async function loginSellerPage(page: Page) {
  const auth = await loginAs(page.context().request, sellerEmail, sellerPassword);
  await page.addInitScript(({ token, user }) => {
    if (window.location.pathname === '/vendedordashboard') {
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));
    }
  }, { token: auth.token, user: auth.user });
  await page.goto('/vendedordashboard', { timeout: 30_000 });
  return auth;
}

function bearerHeaders() {
  return { Authorization: `Bearer ${sellerToken}` };
}

test.describe('FASE 3 — BLOCO 1: auditoria do vendedor (V1–V6)', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const gestorRole = await prisma.role.findUnique({ where: { name: 'GESTOR' } });
    if (!gestorRole) throw new Error('Fixture seed-full inválida: role GESTOR inexistente.');

    const seller = await prisma.user.create({
      data: {
        email: sellerEmail,
        password: await bcrypt.hash(sellerPassword, 10),
        nome: 'Vendedor Auditoria Fase 3',
        role: 'vendedor',
        aldeiaId,
        emailVerificado: true,
        onboardingCompleted: true,
        saldoCents: 0,
        comissaoTotalCents: 0,
        comissaoPercentual: 10,
        comissaoAtiva: true,
      },
      select: { id: true },
    });
    sellerId = seller.id;

    // Administrador autenticável, persistido e scoped à mesma aldeia para V7.
    const aldeiaAdminRole = await prisma.role.upsert({
      where: { name: 'ALDEIA_ADMIN' },
      create: { name: 'ALDEIA_ADMIN', description: 'Administrador de aldeia — auditoria Fase 3' },
      update: {},
    });
    const entregaAdminPassword = 'Fase3-Admin-Audit-123!';
    const entregaAdmin = await prisma.user.create({
      data: {
        email: `aldeia-admin-${suffix}@audit.test`,
        password: await bcrypt.hash(entregaAdminPassword, 10),
        nome: 'Administrador Auditoria Fase 3',
        role: 'aldeia_admin',
        aldeiaId,
        emailVerificado: true,
        onboardingCompleted: true,
        saldoCents: 0,
      },
      select: { id: true },
    });
    entregaAdminFixtureId = entregaAdmin.id;
    await prisma.aldeia.update({
      where: { id: aldeiaId },
      data: { admins: { connect: { id: entregaAdminFixtureId } } },
    });
    await prisma.userGlobalRole.create({
      data: { userId: entregaAdminFixtureId, roleId: aldeiaAdminRole.id },
    });
    await prisma.userAldeiaRole.create({
      data: { userId: entregaAdminFixtureId, aldeiaId, roleId: aldeiaAdminRole.id },
    });

    // Replicar a associação global + associação de aldeia do seed-full: o resolver
    // de permissões usa a função global, enquanto os handlers também validam o tenant.
    await prisma.userGlobalRole.create({ data: { userId: sellerId, roleId: gestorRole.id } });
    await prisma.userAldeiaRole.create({
      data: { userId: sellerId, aldeiaId, roleId: gestorRole.id },
    });

    // V2 usa um pedido pendente dedicado para provar a presença operacional
    // no dashboard sem consumir o pedido usado em V3.
    const dashboardPedido = await prisma.pedidoCarregamento.create({
      data: {
        userId: playerId,
        vendedorId: sellerId,
        aldeiaId,
        valorCents: 100,
        estado: 'pendente',
        metodoPagamento: 'dinheiro',
        passwordOneTime: `DASH-${suffix}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        pagamentoConfirmado: false,
      },
      select: { id: true },
    });
    dashboardPedidoId = dashboardPedido.id;

    const evento = await prisma.evento.create({
      data: {
        nome: `Evento auditoria ${suffix}`,
        slug: `evento-${suffix}`,
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 86_400_000),
        estado: 'ativo',
        publico: true,
        aldeiaId,
      },
      select: { id: true },
    });
    eventoId = evento.id;

    // Modo externo evita introduzir no teste POS um cenário de pré-compromisso
    // de sorteio, que não faz parte dos critérios V4.
    const jogo = await prisma.jogo.create({
      data: {
        nome: `Rifa auditoria ${suffix}`,
        tipo: 'rifa',
        configuracao: JSON.stringify({
          numeroInicial: 1,
          numeroFinal: 10,
          numeroBlocos: 1,
          dataSorteio: '2027-12-20',
          horaSorteio: '20:00',
          localSorteio: 'Aldeia de teste',
        }),
        precoCents: 250,
        stockInicial: 10,
        stockAtual: 10,
        estado: 'aberto',
        dataAbertura: new Date(),
        eventoId,
        aldeiaId,
        modoSorteio: 'externo',
      },
      select: { id: true },
    });
    jogoId = jogo.id;

    sellerContext = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL },
    });
    const sellerAuth = await loginAs(sellerContext, sellerEmail, sellerPassword);
    sellerToken = sellerAuth.token;

    const adminRequest = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL },
    });
    try {
      await loginAdmin(adminRequest);
      adminContext = adminRequest;
    } catch (error) {
      await adminRequest.dispose();
      throw error;
    }
  });

  test.afterAll(async () => {
    await sellerContext?.dispose();
    await adminContext?.dispose();

    await prisma.$transaction(async (tx) => {
      if (depositoId) {
        await tx.vaultTransaction.deleteMany({ where: { referencia: depositoId } });
        await tx.auditLog.deleteMany({ where: { resourceId: depositoId } });
      }
      if (jogoId) {
        await tx.gameAnalytics.deleteMany({ where: { gameId: jogoId } });
        await tx.numeroVendido.deleteMany({ where: { jogoId } });
        await tx.participacao.deleteMany({ where: { jogoId } });
        await tx.sorteio.deleteMany({ where: { jogoId } });
        await tx.jogo.deleteMany({ where: { id: jogoId } });
      }
      if (eventoId) {
        await tx.evento.deleteMany({ where: { id: eventoId } });
      }
      if (sellerId) {
        await tx.posOperation.deleteMany({ where: { scope: `user:${sellerId}` } });
      }
    });

    const fixtureUserIds = [sellerId, entregaAdminFixtureId].filter(Boolean);
    if (fixtureUserIds.length > 0) {
      await cleanupTenantFixtures(prisma, fixtureUserIds, []);
    }
    await prisma.$disconnect();
  });

  test('V1 — login vendedor estabelece sessão autenticada e acesso POS', async ({ page }) => {
    const auth = await loginSellerPage(page);
    const cookie = auth.cookie;
    expect(auth.user?.id).toBe(sellerId);
    expect(auth.user?.role).toBe('vendedor');
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.secure).toBe(true);
    expect(cookie.path).toBe('/');

    const sessionResponse = await page.context().request.get('/api/auth/session');
    const session = await sessionResponse.json();
    expect(sessionResponse.status()).toBe(200);
    expect(session.user?.id).toBe(sellerId);
    expect(session.user?.role).toBe('vendedor');
    await expect(page).toHaveURL(/\/vendedordashboard$/);
    await expect(page.locator('button[role="tab"]', { hasText: 'Caixa' })).toBeVisible();
  });

  test('V2 — dashboard apresenta jogos, pedidos pendentes e caixa persistida', async ({ page }) => {
    await loginSellerPage(page);

    const jogosResponse = await page.context().request.get('/api/jogos?ativos=true');
    expect(jogosResponse.status()).toBe(200);
    const jogosBody = await jogosResponse.json();
    expect(Array.isArray(jogosBody.data)).toBe(true);
    expect(jogosBody.data.some((jogo: { id: string }) => jogo.id === 'rifa-solidaria-001')).toBe(true);

    const pedidosResponse = await page.context().request.get('/api/pedidos-carregamento?estado=pendente');
    expect(pedidosResponse.status()).toBe(200);
    const pedidosBody = await pedidosResponse.json();
    expect(pedidosBody.data.some((pedido: { id: string }) => pedido.id === dashboardPedidoId)).toBe(true);

    const cashboxResponse = await page.context().request.get('/api/vendedor/cashbox');
    expect(cashboxResponse.status()).toBe(200);
    const cashboxBody = await cashboxResponse.json();
    expect(cashboxBody.data.saldo).toBe(0);

    const cashbox = await prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: sellerId } });
    expect(cashbox.saldoCents).toBe(0);
    expect(await prisma.vendedorCashboxTransaction.count({ where: { cashboxId: cashbox.id } })).toBe(0);

    await page.locator('button[role="tab"]', { hasText: 'Caixa' }).click();
    await expect(page.getByText('Dinheiro físico em tua posse')).toBeVisible();
  });

  test('V3 — confirmar carregamento credita carteira e caixa uma única vez', async () => {
    const pedido = await prisma.pedidoCarregamento.create({
      data: {
        userId: playerId,
        vendedorId: sellerId,
        aldeiaId,
        valorCents: 500,
        estado: 'pendente',
        metodoPagamento: 'dinheiro',
        metodoValidacao: 'password',
        passwordOneTime: `LOAD-${suffix}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        pagamentoConfirmado: false,
        requerAutorizacao: false,
      },
      select: { id: true },
    });

    const playerBefore = await prisma.user.findUniqueOrThrow({
      where: { id: playerId },
      select: { saldoCents: true },
    });
    const sellerCashboxBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { id: true, saldoCents: true },
    });
    const otherSellerBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });

    const response = await sellerContext.put(`/api/carregamento/${pedido.id}`, {
      headers: bearerHeaders(),
      data: { pedidoId: pedido.id, password: `LOAD-${suffix}` },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).success).toBe(true);

    const after = await prisma.pedidoCarregamento.findUniqueOrThrow({ where: { id: pedido.id } });
    const playerAfter = await prisma.user.findUniqueOrThrow({
      where: { id: playerId },
      select: { saldoCents: true },
    });
    const sellerCashboxAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { saldoCents: true },
    });
    const movements = await prisma.vendedorCashboxTransaction.findMany({
      where: { cashboxId: sellerCashboxBefore.id, referencia: pedido.id },
    });
    const otherSellerAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });

    expect(after.estado).toBe('confirmado');
    expect(after.pagamentoConfirmado).toBe(true);
    expect(after.tentativaUsada).toBe(true);
    expect(after.confirmadoPorId).toBe(sellerId);
    expect(playerAfter.saldoCents - playerBefore.saldoCents).toBe(500);
    expect(sellerCashboxAfter.saldoCents - sellerCashboxBefore.saldoCents).toBe(500);
    expect(movements).toHaveLength(1);
    expect(movements[0].tipo).toBe('RECEBIDO_DO_JOGADOR');
    expect(movements[0].valorCents).toBe(500);
    expect(after.aldeiaId).toBe(aldeiaId);
    expect(otherSellerAfter.saldoCents).toBe(otherSellerBefore.saldoCents);

    const replay = await sellerContext.put(`/api/carregamento/${pedido.id}`, {
      headers: bearerHeaders(),
      data: { pedidoId: pedido.id, password: `LOAD-${suffix}` },
    });
    expect(replay.status()).toBe(400);
    expect(await prisma.vendedorCashboxTransaction.count({
      where: { cashboxId: sellerCashboxBefore.id, referencia: pedido.id },
    })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({
      where: { id: playerId },
      select: { saldoCents: true },
    })).saldoCents).toBe(playerAfter.saldoCents);
  });

  test('V4 — venda POS persiste participação, stock, evento, caixa e replay idempotente', async () => {
    const sellerBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { id: true, saldoCents: true },
    });
    const jogoBefore = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    const eventoBefore = await prisma.evento.findUniqueOrThrow({ where: { id: eventoId } });
    const otherCashboxBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });
    const otherJogoBefore = await prisma.jogo.findUniqueOrThrow({
      where: { id: 'rifa-natal-002' },
      select: { stockAtual: true, totalParticipacoes: true, totalAngariado: true },
    });
    const key = `fase3-v4-${suffix}`;
    const payload = {
      jogoId,
      quantidade: 1,
      metodoPagamento: 'dinheiro',
      dadosParticipacao: { numeros: [1] },
      numerosSelecionados: [1],
      dadosCliente: {
        nome: 'Cliente Auditoria',
        telefone: '912345678',
        email: `cliente-${suffix}@audit.test`,
      },
    };

    const response = await sellerContext.post('/api/participacoes', {
      headers: { ...bearerHeaders(), 'Idempotency-Key': key, 'X-POS-Operator-Id': sellerId },
      data: payload,
    });
    expect(response.status()).toBe(201);
    const responseBody = await response.json();
    expect(responseBody.success).toBe(true);

    const participacoes = await prisma.participacao.findMany({ where: { jogoId, vendedorId: sellerId } });
    expect(participacoes).toHaveLength(1);
    const participacao = participacoes[0];
    const jogoAfter = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    const eventoAfter = await prisma.evento.findUniqueOrThrow({ where: { id: eventoId } });
    const sellerAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { saldoCents: true },
    });
    const movement = await prisma.vendedorCashboxTransaction.findMany({
      where: { cashboxId: sellerBefore.id, referencia: participacao.id },
    });
    const operationCount = await prisma.posOperation.count({
      where: { scope: `user:${sellerId}`, key },
    });
    const otherCashboxAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });
    const otherJogoAfter = await prisma.jogo.findUniqueOrThrow({
      where: { id: 'rifa-natal-002' },
      select: { stockAtual: true, totalParticipacoes: true, totalAngariado: true },
    });

    expect(participacao.estadoPagamento).toBe('concluido');
    expect(participacao.valorPagoCents).toBe(250);
    expect(participacao.jogoId).toBe(jogoId);
    expect(participacao.vendedorId).toBe(sellerId);
    expect(jogoAfter.stockAtual).toBe(jogoBefore.stockAtual - 1);
    expect(jogoAfter.totalParticipacoes).toBe(jogoBefore.totalParticipacoes + 1);
    expect(jogoAfter.totalAngariado - jogoBefore.totalAngariado).toBe(2.5);
    expect(eventoAfter.totalParticipacoes).toBe(eventoBefore.totalParticipacoes + 1);
    expect(eventoAfter.totalAngariado - eventoBefore.totalAngariado).toBe(2.5);
    expect(sellerAfter.saldoCents - sellerBefore.saldoCents).toBe(250);
    expect(movement).toHaveLength(1);
    expect(movement[0].tipo).toBe('RECEBIDO_DO_JOGADOR');
    expect(movement[0].valorCents).toBe(250);
    expect(operationCount).toBe(1);
    expect(otherCashboxAfter.saldoCents).toBe(otherCashboxBefore.saldoCents);
    expect(otherJogoAfter).toEqual(otherJogoBefore);

    const replay = await sellerContext.post('/api/participacoes', {
      headers: { ...bearerHeaders(), 'Idempotency-Key': key, 'X-POS-Operator-Id': sellerId },
      data: payload,
    });
    expect(replay.status()).toBe(201);
    const replayBody = await replay.json();
    expect(replayBody.participacao.id).toBe(participacao.id);
    expect(await prisma.participacao.count({ where: { jogoId, vendedorId: sellerId } })).toBe(1);
    expect(await prisma.vendedorCashboxTransaction.count({
      where: { cashboxId: sellerBefore.id, referencia: participacao.id },
    })).toBe(1);
    expect((await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { saldoCents: true },
    })).saldoCents).toBe(sellerAfter.saldoCents);
  });

  test('V5 — comissão POS activa é reconhecida uma única vez na venda', async () => {
    const [seller, participacao, commissionTransactions] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { comissaoTotalCents: true, comissaoAtiva: true, comissaoPercentual: true },
      }),
      prisma.participacao.findFirstOrThrow({
        where: { jogoId, vendedorId: sellerId },
        select: { id: true, valorPagoCents: true },
      }),
      prisma.transacao.findMany({
        where: { userId: sellerId, tipo: 'comissao' },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    expect(seller.comissaoAtiva).toBe(true);
    expect(seller.comissaoPercentual).toBe(10);
    expect(participacao.valorPagoCents).toBe(250);
    expect(seller.comissaoTotalCents).toBe(25);
    expect(commissionTransactions).toHaveLength(1);
    expect(commissionTransactions[0].valorCents).toBe(25);
    expect(commissionTransactions[0].estado).toBe('pendente');
    expect(commissionTransactions[0].referencia).toBe(`COMISSAO:POS:${participacao.id}`);
    expect(commissionTransactions[0].dadosAdicionais).toMatchObject({
      origem: 'pos',
      participacaoIds: [participacao.id],
      baseComissaoCents: 250,
      percentual: 10,
    });
  });

  test('V6 — fecho de caixa debita vendedor e credita vault com reconciliação', async () => {
    const sellerBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { id: true, saldoCents: true },
    });
    const vaultBefore = await prisma.vault.findUniqueOrThrow({
      where: { aldeiaId },
      select: { id: true, saldoCents: true },
    });
    const otherVaultBefore = await prisma.vault.findUniqueOrThrow({
      where: { aldeiaId: 'aldeia-monte-alto' },
      select: { saldoCents: true },
    });
    const otherCashboxBefore = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });
    const valorCents = 250;

    const requestResponse = await sellerContext.post('/api/cofre/pedido-deposito', {
      headers: bearerHeaders(),
      data: { valor: valorCents / 100, descricao: `Fecho de caixa ${suffix}` },
    });
    expect(requestResponse.status()).toBe(201);
    const requestBody = await requestResponse.json();
    depositoId = requestBody.data.id;
    const pendingPedido = await prisma.pedidoDepositoCofre.findUniqueOrThrow({ where: { id: depositoId } });
    expect(pendingPedido.estado).toBe('pendente');
    expect(pendingPedido.vendedorId).toBe(sellerId);
    expect(pendingPedido.aldeiaId).toBe(aldeiaId);
    expect(pendingPedido.valorCents).toBe(valorCents);

    const confirmResponse = await adminContext.put(`/api/cofre/confirmar-deposito/${depositoId}`, {
      data: { acao: 'confirmar', observacoes: `Auditoria Fase 3 ${suffix}` },
    });
    expect(confirmResponse.status()).toBe(200);
    expect((await confirmResponse.json()).success).toBe(true);

    const pedido = await prisma.pedidoDepositoCofre.findUniqueOrThrow({ where: { id: depositoId } });
    const sellerAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: sellerId },
      select: { saldoCents: true },
    });
    const vaultAfter = await prisma.vault.findUniqueOrThrow({
      where: { aldeiaId },
      select: { saldoCents: true },
    });
    const cashboxMovement = await prisma.vendedorCashboxTransaction.findMany({
      where: { cashboxId: sellerBefore.id, referencia: depositoId },
    });
    const vaultMovement = await prisma.vaultTransaction.findMany({
      where: { vaultId: vaultBefore.id, referencia: depositoId },
    });
    const auditLog = await prisma.auditLog.findFirst({
      where: { resourceId: depositoId, action: 'deposito.confirmado' },
    });
    const otherVaultAfter = await prisma.vault.findUniqueOrThrow({
      where: { aldeiaId: 'aldeia-monte-alto' },
      select: { saldoCents: true },
    });
    const otherCashboxAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
      where: { userId: 'user-carlos-vendedor' },
      select: { saldoCents: true },
    });

    expect(pedido.estado).toBe('confirmado');
    expect(pedido.valorCents).toBe(valorCents);
    expect(sellerAfter.saldoCents - sellerBefore.saldoCents).toBe(-valorCents);
    expect(vaultAfter.saldoCents - vaultBefore.saldoCents).toBe(valorCents);
    expect(cashboxMovement).toHaveLength(1);
    expect(cashboxMovement[0].tipo).toBe('DEPOSITADO_NO_COFRE');
    expect(cashboxMovement[0].valorCents).toBe(valorCents);
    expect(vaultMovement).toHaveLength(1);
    expect(vaultMovement[0].tipo).toBe('deposito');
    expect(vaultMovement[0].valorCents).toBe(valorCents);
    expect(vaultMovement[0].estado).toBe('confirmado');
    expect(auditLog).not.toBeNull();
    expect(otherVaultAfter.saldoCents).toBe(otherVaultBefore.saldoCents);
    expect(otherCashboxAfter.saldoCents).toBe(otherCashboxBefore.saldoCents);
  });

  test.describe('FASE 3 — BLOCO 2: entrega, histórico e comissão (V7–V9)', () => {
    let entregaSaldoId = '';
    let entregaAdminId = '';
    let entregaTransacaoIds: string[] = [];
    let adminSaldoAntes: number | null = null;
    let comissaoAntes = 0;
    let comissaoTransacoesAntes = 0;
    let comissaoValorTransacoesAntes = 0;

    test('V7 — entrega ao admin persiste pedido, transição, transferência, movimentos e auditoria', async () => {
      // A venda de carregamento V3 disponibilizou 500 cêntimos para entrega.
      // O saldo de carteira do vendedor é preparado com o mesmo montante para
      // observar a transferência efectuada pelo serviço de entrega.
      await prisma.user.update({
        where: { id: sellerId },
        data: { saldoCents: 500 },
      });

      const sellerBefore = await prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { saldoCents: true, comissaoTotalCents: true },
      });
      const otherSellerBefore = await prisma.user.findUniqueOrThrow({
        where: { id: 'user-carlos-vendedor' },
        select: { saldoCents: true },
      });

      const requestResponse = await sellerContext.post('/api/vendedor/entrega-saldo', {
        headers: bearerHeaders(),
        data: { valor: 5, observacoes: `Entrega auditoria Fase 3 ${suffix}` },
      });
      expect(requestResponse.status()).toBe(201);
      const requestBody = await requestResponse.json();
      expect(requestBody.success).toBe(true);
      entregaSaldoId = requestBody.data.id;
      entregaAdminId = requestBody.data.adminId;

      const adminBefore = await prisma.user.findUniqueOrThrow({
        where: { id: entregaAdminId },
        select: { saldoCents: true },
      });
      adminSaldoAntes = adminBefore.saldoCents;
      comissaoAntes = sellerBefore.comissaoTotalCents;
      const commissionBefore = await prisma.transacao.findMany({
        where: { userId: sellerId, tipo: 'comissao' },
        select: { id: true, valorCents: true },
      });
      comissaoTransacoesAntes = commissionBefore.length;
      comissaoValorTransacoesAntes = commissionBefore.reduce((sum, item) => sum + item.valorCents, 0);

      const pending = await prisma.entregaSaldo.findUniqueOrThrow({
        where: { id: entregaSaldoId },
      });
      const requestAudit = await prisma.auditLog.findFirst({
        where: {
          resourceId: entregaSaldoId,
          action: 'entrega_saldo.solicitar',
          userId: sellerId,
        },
      });
      expect(pending.vendedorId).toBe(sellerId);
      expect(pending.adminId).toBe(entregaAdminId);
      expect(pending.aldeiaId).toBe(aldeiaId);
      expect(pending.valorCents).toBe(500);
      expect(pending.estado).toBe('solicitado');
      expect(requestAudit).not.toBeNull();

      const confirmResponse = await adminContext.patch('/api/admin/entregas-saldo', {
        data: {
          entregaId: entregaSaldoId,
          acao: 'confirmar',
          observacoes: `Confirmada na auditoria Fase 3 ${suffix}`,
        },
      });
      expect(confirmResponse.status()).toBe(200);
      expect((await confirmResponse.json()).success).toBe(true);

      const confirmed = await prisma.entregaSaldo.findUniqueOrThrow({
        where: { id: entregaSaldoId },
      });
      const sellerAfterConfirm = await prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { saldoCents: true },
      });
      const adminAfterConfirm = await prisma.user.findUniqueOrThrow({
        where: { id: entregaAdminId },
        select: { saldoCents: true },
      });
      const transfer = await prisma.transacao.findMany({
        where: {
          userId: { in: [sellerId, entregaAdminId] },
          tipo: { in: ['transferencia_vendedor_admin', 'recebimento_vendedor'] },
        },
      });
      const transferForDelivery = transfer.filter((item: any) =>
        (item.dadosAdicionais as any)?.entregaId === entregaSaldoId
      );
      entregaTransacaoIds = transferForDelivery.map((item: { id: string }) => item.id);
      const confirmAudit = await prisma.auditLog.findFirst({
        where: { resourceId: entregaSaldoId, action: 'entrega_saldo.confirmar' },
      });
      const otherSellerAfterConfirm = await prisma.user.findUniqueOrThrow({
        where: { id: 'user-carlos-vendedor' },
        select: { saldoCents: true },
      });

      expect(confirmed.estado).toBe('confirmado');
      expect(sellerAfterConfirm.saldoCents - sellerBefore.saldoCents).toBe(-500);
      expect(adminAfterConfirm.saldoCents - adminBefore.saldoCents).toBe(500);
      expect(transferForDelivery).toHaveLength(2);
      expect(transferForDelivery.some((item: any) =>
        item.userId === sellerId &&
        item.tipo === 'transferencia_vendedor_admin' &&
        item.valorCents === -500 &&
        item.estado === 'concluido'
      )).toBe(true);
      expect(transferForDelivery.some((item: any) =>
        item.userId === entregaAdminId &&
        item.tipo === 'recebimento_vendedor' &&
        item.valorCents === 500 &&
        item.estado === 'concluido'
      )).toBe(true);
      expect(confirmAudit).not.toBeNull();
      expect(otherSellerAfterConfirm.saldoCents).toBe(otherSellerBefore.saldoCents);

      const concludeResponse = await adminContext.patch('/api/admin/entregas-saldo', {
        data: {
          entregaId: entregaSaldoId,
          acao: 'concluir',
          observacoes: `Concluída na auditoria Fase 3 ${suffix}`,
        },
      });
      expect(concludeResponse.status()).toBe(200);
      const concluded = await prisma.entregaSaldo.findUniqueOrThrow({
        where: { id: entregaSaldoId },
      });
      const sellerAfterConclusion = await prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { saldoCents: true },
      });
      const adminAfterConclusion = await prisma.user.findUniqueOrThrow({
        where: { id: entregaAdminId },
        select: { saldoCents: true },
      });
      const concludeAudit = await prisma.auditLog.findFirst({
        where: { resourceId: entregaSaldoId, action: 'entrega_saldo.concluir' },
      });
      const transactionCountAfterConclusion = await prisma.transacao.count({
        where: { id: { in: entregaTransacaoIds } },
      });

      expect(concluded.estado).toBe('concluido');
      expect(concluded.dataConfirmacao).not.toBeNull();
      expect(concluded.dataConclusao).not.toBeNull();
      expect(sellerAfterConclusion.saldoCents).toBe(sellerAfterConfirm.saldoCents);
      expect(adminAfterConclusion.saldoCents).toBe(adminAfterConfirm.saldoCents);
      expect(transactionCountAfterConclusion).toBe(2);
      expect(concludeAudit).not.toBeNull();
    });

    test('V8 — histórico devolve origem, ordenação e apenas registos do vendedor autenticado', async () => {
      // Snapshot da persistência ANTES do request e de qualquer assert.
      // O contrato do GET limita a resposta aos 50 registos mais recentes.
      const databaseSnapshot = await prisma.entregaSaldo.findMany({
        where: { vendedorId: { in: [sellerId, 'user-carlos-vendedor'] } },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          vendedorId: true,
          aldeiaId: true,
          valorCents: true,
          estado: true,
          createdAt: true,
        },
      });
      const persistedOwn = databaseSnapshot
        .filter((item) => item.vendedorId === sellerId)
        .slice(0, 50);
      const persistedOtherSellerIds = new Set(
        databaseSnapshot
          .filter((item) => item.vendedorId === 'user-carlos-vendedor')
          .map((item) => item.id),
      );

      const response = await sellerContext.get('/api/vendedor/entrega-saldo', {
        headers: bearerHeaders(),
      });
      const body = await response.json();
      const ownHistory = Array.isArray(body?.data) ? body.data as Array<{
        id: string;
        vendedorId: string;
        aldeiaId: string;
        valorCents: number;
        estado: string;
        createdAt: string;
      }> : [];

      expect(response.status()).toBe(200);
      expect(Array.isArray(body?.data)).toBe(true);
      expect(ownHistory.some((item) => item.id === entregaSaldoId)).toBe(true);
      expect(ownHistory.every((item) => item.vendedorId === sellerId)).toBe(true);
      expect(ownHistory.every((item) => item.aldeiaId === aldeiaId)).toBe(true);
      expect(ownHistory.every((item) => !persistedOtherSellerIds.has(item.id))).toBe(true);
      expect(ownHistory.map((item) => item.id)).toEqual(persistedOwn.map((item) => item.id));
      expect(ownHistory.every((item) => databaseSnapshot.some((row) => row.id === item.id))).toBe(true);
      expect(ownHistory.length).toBeLessThanOrEqual(50);

      for (let index = 1; index < ownHistory.length; index += 1) {
        expect(new Date(ownHistory[index - 1].createdAt).getTime())
          .toBeGreaterThanOrEqual(new Date(ownHistory[index].createdAt).getTime());
      }
    });

    test('V9 — observar comissão antes/depois da entrega sem impor comportamento', async () => {
      const sellerAfter = await prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { comissaoTotalCents: true },
      });
      const commissionAfter = await prisma.transacao.findMany({
        where: { userId: sellerId, tipo: 'comissao' },
        select: { id: true, valorCents: true },
      });
      const commissionValueAfter = commissionAfter.reduce((sum, item) => sum + item.valorCents, 0);
      const deltaCommission = sellerAfter.comissaoTotalCents - comissaoAntes;
      const deltaTransactions = commissionAfter.length - comissaoTransacoesAntes;
      const deltaTransactionValue = commissionValueAfter - comissaoValorTransacoesAntes;

      let classification: 'PASS' | 'GAP-CONFIRMADO' | 'GAP-INCONSISTENTE';
      if (deltaCommission === 0 && deltaTransactions === 0 && deltaTransactionValue === 0) {
        classification = 'GAP-CONFIRMADO';
      } else if (
        deltaCommission > 0 &&
        deltaTransactions > 0 &&
        deltaTransactionValue === deltaCommission
      ) {
        classification = 'PASS';
      } else {
        classification = 'GAP-INCONSISTENTE';
      }

      console.log('V9 OBSERVAÇÃO', JSON.stringify({
        entregaSaldoId,
        comissaoAntes,
        comissaoDepois: sellerAfter.comissaoTotalCents,
        transacoesComissaoAntes: comissaoTransacoesAntes,
        transacoesComissaoDepois: commissionAfter.length,
        valorTransacoesAntes: comissaoValorTransacoesAntes,
        valorTransacoesDepois: commissionValueAfter,
        classificacao: classification,
      }));

      expect(classification).not.toBe('GAP-INCONSISTENTE');
      if (classification === 'GAP-CONFIRMADO') {
        expect(sellerAfter.comissaoTotalCents).toBe(comissaoAntes);
        expect(commissionAfter).toHaveLength(comissaoTransacoesAntes);
        expect(commissionValueAfter).toBe(comissaoValorTransacoesAntes);
      } else {
        expect(deltaCommission).toBeGreaterThan(0);
        expect(deltaTransactions).toBeGreaterThan(0);
        expect(deltaTransactionValue).toBe(deltaCommission);
      }
    });

    test('V5b — venda POS com várias participações individualiza caixa e comissão', async () => {
      const key = `fase3-v5b-${suffix}`;
      const payload = {
        jogoId,
        quantidade: 2,
        metodoPagamento: 'dinheiro',
        dadosParticipacao: { numeros: [2, 3] },
        numerosSelecionados: [2, 3],
        dadosCliente: {
          nome: 'Cliente Auditoria Multi',
          telefone: '912345679',
          email: `cliente-multi-${suffix}@audit.test`,
        },
      };

      const response = await sellerContext.post('/api/participacoes', {
        headers: { ...bearerHeaders(), 'Idempotency-Key': key, 'X-POS-Operator-Id': sellerId },
        data: payload,
      });
      expect(response.status()).toBe(201);
      const body = await response.json();
      const participacaoRows = Array.isArray(body.participacao) ? body.participacao : [body.participacao];
      expect(participacaoRows).toHaveLength(2);
      const ids = participacaoRows.map((p: { id: string }) => p.id);

      const [commissionRows, cashbox] = await Promise.all([
        prisma.transacao.findMany({
          where: { userId: sellerId, tipo: 'comissao', referencia: { in: ids.map((id: string) => `COMISSAO:POS:${id}`) } },
          orderBy: { referencia: 'asc' },
        }),
        prisma.vendedorCashbox.findUniqueOrThrow({ where: { userId: sellerId } }),
      ]);
      const cashboxRows = await prisma.vendedorCashboxTransaction.findMany({
        where: { cashboxId: cashbox.id, referencia: { in: ids } },
      });
      expect(commissionRows).toHaveLength(2);
      expect(commissionRows.map((row) => row.valorCents).sort((a, b) => a - b)).toEqual([25, 25]);
      expect(commissionRows.every((row) => row.estado === 'pendente')).toBe(true);
      for (const row of commissionRows) {
        expect(row.dadosAdicionais).toMatchObject({
          origem: 'pos',
          baseComissaoCents: 250,
          percentual: 10,
        });
      }
      expect(cashboxRows).toHaveLength(2);
      expect(cashboxRows.reduce((sum, row) => sum + row.valorCents, 0)).toBe(500);
      expect((await prisma.user.findUniqueOrThrow({
        where: { id: sellerId },
        select: { comissaoTotalCents: true },
      })).comissaoTotalCents).toBe(75);

      const replay = await sellerContext.post('/api/participacoes', {
        headers: { ...bearerHeaders(), 'Idempotency-Key': key, 'X-POS-Operator-Id': sellerId },
        data: payload,
      });
      expect(replay.status()).toBe(201);
      expect(await prisma.transacao.count({
        where: { userId: sellerId, tipo: 'comissao', referencia: { in: ids.map((id: string) => `COMISSAO:POS:${id}`) } },
      })).toBe(2);
      expect(await prisma.vendedorCashboxTransaction.count({
        where: { cashboxId: cashbox.id, referencia: { in: ids } },
      })).toBe(2);
    });

    test.afterAll(async () => {
      const deliveryIds = [entregaSaldoId].filter(Boolean);
      if (entregaTransacaoIds.length > 0) {
        await prisma.transacao.deleteMany({ where: { id: { in: entregaTransacaoIds } } });
      }
      if (deliveryIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { resourceId: { in: deliveryIds } } });
        await prisma.entregaSaldo.deleteMany({ where: { id: { in: deliveryIds } } });
      }
      if (entregaAdminId && adminSaldoAntes !== null) {
        await prisma.user.update({
          where: { id: entregaAdminId },
          data: { saldoCents: adminSaldoAntes },
        });
      }
    });
  });
  test('V11 — vendedor consulta exclusivamente a sua caixa e movimentos (isolamento same-tenant)', async () => {
    const gestorRole = await prisma.role.findUniqueOrThrow({ where: { name: 'GESTOR' } });
    const password = 'V11-Cashbox-Audit-123!';
    const emailA = `v11-a-${suffix}@audit.test`;
    const emailB = `v11-b-${suffix}@audit.test`;
    let userAId = '';
    let userBId = '';
    let contextA: APIRequestContext | undefined;
    let contextB: APIRequestContext | undefined;

    try {
      const userA = await prisma.user.create({
        data: {
          email: emailA, password: await bcrypt.hash(password, 10),
          nome: 'Vendedor A — V11', role: 'vendedor', aldeiaId,
          emailVerificado: true, onboardingCompleted: true,
          saldoCents: 0, comissaoTotalCents: 0, comissaoAtiva: true,
        },
        select: { id: true },
      });
      userAId = userA.id;
      const userB = await prisma.user.create({
        data: {
          email: emailB, password: await bcrypt.hash(password, 10),
          nome: 'Vendedor B — V11', role: 'vendedor', aldeiaId,
          emailVerificado: true, onboardingCompleted: true,
          saldoCents: 0, comissaoTotalCents: 0, comissaoAtiva: true,
        },
        select: { id: true },
      });
      userBId = userB.id;

      await prisma.userGlobalRole.createMany({ data: [
        { userId: userAId, roleId: gestorRole.id },
        { userId: userBId, roleId: gestorRole.id },
      ] });
      await prisma.userAldeiaRole.createMany({ data: [
        { userId: userAId, aldeiaId, roleId: gestorRole.id },
        { userId: userBId, aldeiaId, roleId: gestorRole.id },
      ] });

      const cashboxA = await prisma.vendedorCashbox.create({
        data: { userId: userAId, saldoCents: 2500 },
        select: { id: true, saldoCents: true },
      });
      const cashboxB = await prisma.vendedorCashbox.create({
        data: { userId: userBId, saldoCents: 8000 },
        select: { id: true, saldoCents: true },
      });

      await prisma.vendedorCashboxTransaction.createMany({ data: [
        { cashboxId: cashboxA.id, tipo: 'RECEBIDO_DO_JOGADOR', valorCents: 111,
          descricao: `V11 A1 ${suffix}`, referencia: `v11-a1-${suffix}`, criadoPorId: userAId },
        { cashboxId: cashboxA.id, tipo: 'PAGO_AO_JOGADOR', valorCents: 222,
          descricao: `V11 A2 ${suffix}`, referencia: `v11-a2-${suffix}`, criadoPorId: userAId },
        { cashboxId: cashboxB.id, tipo: 'RECEBIDO_DO_JOGADOR', valorCents: 333,
          descricao: `V11 B1 ${suffix}`, referencia: `v11-b1-${suffix}`, criadoPorId: userBId },
        { cashboxId: cashboxB.id, tipo: 'PAGO_AO_JOGADOR', valorCents: 444,
          descricao: `V11 B2 ${suffix}`, referencia: `v11-b2-${suffix}`, criadoPorId: userBId },
      ] });

      // Snapshot directamente da BD antes da chamada HTTP.
      const [persistedA, persistedB] = await Promise.all([
        prisma.vendedorCashbox.findUniqueOrThrow({
          where: { id: cashboxA.id },
          select: { id: true, userId: true, saldoCents: true,
            transacoes: { orderBy: { id: 'asc' }, select: { id: true, cashboxId: true, valorCents: true } } },
        }),
        prisma.vendedorCashbox.findUniqueOrThrow({
          where: { id: cashboxB.id },
          select: { id: true, userId: true, saldoCents: true,
            transacoes: { orderBy: { id: 'asc' }, select: { id: true, cashboxId: true, valorCents: true } } },
        }),
      ]);
      expect(persistedA.userId).toBe(userAId);
      expect(persistedB.userId).toBe(userBId);
      expect(persistedA.saldoCents).toBe(2500);
      expect(persistedB.saldoCents).toBe(8000);
      expect(persistedA.transacoes).toHaveLength(2);
      expect(persistedB.transacoes).toHaveLength(2);
      expect(persistedA.transacoes.every((item) => item.cashboxId === cashboxA.id)).toBe(true);
      expect(persistedB.transacoes.every((item) => item.cashboxId === cashboxB.id)).toBe(true);

      contextA = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
      contextB = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
      const authA = await loginAs(contextA, emailA, password);
      const authB = await loginAs(contextB, emailB, password);
      expect(authA.user?.id).toBe(userAId);
      expect(authA.user?.role).toBe('vendedor');
      expect(authB.user?.id).toBe(userBId);
      expect(authB.user?.role).toBe('vendedor');

      // limit=1 obriga a percorrer as duas páginas e validar o total global.
      const pageOneResponse = await contextA.get('/api/vendedor/cashbox?page=1&limit=1');
      const pageOneBody = await pageOneResponse.json();
      expect(pageOneResponse.status()).toBe(200);
      expect(pageOneBody.success).toBe(true);
      expect(pageOneBody.data.saldo).toBe(25);
      expect(pageOneBody.data.transacoes.pagination.total).toBe(2);
      expect(pageOneBody.data.transacoes.pagination.totalPages).toBe(2);
      expect(pageOneBody.data.transacoes.data).toHaveLength(1);

      const pageTwoResponse = await contextA.get('/api/vendedor/cashbox?page=2&limit=1');
      const pageTwoBody = await pageTwoResponse.json();
      expect(pageTwoResponse.status()).toBe(200);
      expect(pageTwoBody.success).toBe(true);
      expect(pageTwoBody.data.saldo).toBe(25);
      expect(pageTwoBody.data.transacoes.pagination.total).toBe(2);
      expect(pageTwoBody.data.transacoes.pagination.totalPages).toBe(2);
      expect(pageTwoBody.data.transacoes.data).toHaveLength(1);

      const returned = [...pageOneBody.data.transacoes.data, ...pageTwoBody.data.transacoes.data];
      const expectedAIds = persistedA.transacoes.map((item) => item.id).sort();
      const returnedIds = returned.map((item: { id: string }) => item.id).sort();
      const persistedBIds = persistedB.transacoes.map((item) => item.id);
      const responseText = JSON.stringify([pageOneBody, pageTwoBody]);
      expect(returnedIds).toEqual(expectedAIds);
      expect(returned.every((item: { cashboxId: string }) => item.cashboxId === cashboxA.id)).toBe(true);
      expect(persistedBIds.every((id) => !responseText.includes(id))).toBe(true);
      expect(responseText).not.toContain(cashboxB.id);
      expect(responseText).not.toContain(userBId);
      expect(returned.some((item: { id: string }) => persistedBIds.includes(item.id))).toBe(false);

      // Snapshot depois do request: saldo e movimentos de B não sofreram alterações.
      const persistedBAfter = await prisma.vendedorCashbox.findUniqueOrThrow({
        where: { id: cashboxB.id },
        select: { id: true, userId: true, saldoCents: true,
          transacoes: { orderBy: { id: 'asc' }, select: { id: true, cashboxId: true, valorCents: true } } },
      });
      expect(persistedBAfter.saldoCents).toBe(persistedB.saldoCents);
      expect(persistedBAfter.userId).toBe(userBId);
      expect(persistedBAfter.transacoes).toEqual(persistedB.transacoes);
    } finally {
      await contextA?.dispose();
      await contextB?.dispose();
      const fixtureIds = [userAId, userBId].filter(Boolean);
      if (fixtureIds.length > 0) await cleanupTenantFixtures(prisma, fixtureIds, []);
    }
  });

});


test.describe('FASE 3 — BLOCO 3: V12 venda cruzada proibida', () => {
  test('V12 — vendedor A não vende jogo da aldeia B nem consegue falsificar o âmbito/operador', async () => {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'GESTOR' } });
    const password = 'V12-Cross-Tenant-Audit-123!';
    const emailA = `v12-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@audit.test`;
    const emailB = `v12-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@audit.test`;
    let userAId = '';
    let userBId = '';
    let eventBId = '';
    let gameBId = '';
    let contextA: APIRequestContext | undefined;

    try {
      const [userA, userB] = await Promise.all([
        prisma.user.create({
          data: {
            email: emailA, password: await bcrypt.hash(password, 10),
            nome: 'Vendedor A — V12', role: 'vendedor', aldeiaId: 'aldeia-vale-azenha',
            emailVerificado: true, onboardingCompleted: true,
            saldoCents: 0, comissaoTotalCents: 0, comissaoAtiva: true,
          },
          select: { id: true },
        }),
        prisma.user.create({
          data: {
            email: emailB, password: await bcrypt.hash(password, 10),
            nome: 'Vendedor B — V12', role: 'vendedor', aldeiaId: 'aldeia-monte-alto',
            emailVerificado: true, onboardingCompleted: true,
            saldoCents: 0, comissaoTotalCents: 0, comissaoAtiva: true,
          },
          select: { id: true },
        }),
      ]);
      userAId = userA.id;
      userBId = userB.id;

      await prisma.userGlobalRole.createMany({ data: [
        { userId: userAId, roleId: role.id },
        { userId: userBId, roleId: role.id },
      ] });
      await prisma.userAldeiaRole.createMany({ data: [
        { userId: userAId, aldeiaId: 'aldeia-vale-azenha', roleId: role.id },
        { userId: userBId, aldeiaId: 'aldeia-monte-alto', roleId: role.id },
      ] });

      const [cashboxA, cashboxB] = await Promise.all([
        prisma.vendedorCashbox.create({ data: { userId: userAId, saldoCents: 0 }, select: { id: true } }),
        prisma.vendedorCashbox.create({ data: { userId: userBId, saldoCents: 0 }, select: { id: true } }),
      ]);

      const eventB = await prisma.evento.create({
        data: {
          nome: `Evento V12 B ${Date.now()}`,
          slug: `evento-v12-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          dataInicio: new Date(Date.now() - 60_000),
          dataFim: new Date(Date.now() + 86_400_000),
          estado: 'ativo',
          publico: true,
          aldeiaId: 'aldeia-monte-alto',
        },
        select: { id: true },
      });
      eventBId = eventB.id;

      const gameB = await prisma.jogo.create({
        data: {
          nome: `Rifa V12 B ${Date.now()}`,
          tipo: 'rifa',
          configuracao: JSON.stringify({
            numeroInicial: 1, numeroFinal: 10, numeroBlocos: 1,
            dataSorteio: '2027-12-20', horaSorteio: '20:00', localSorteio: 'Monte Alto',
          }),
          precoCents: 250,
          stockInicial: 10,
          stockAtual: 10,
          estado: 'aberto',
          dataAbertura: new Date(),
          eventoId: eventBId,
          aldeiaId: 'aldeia-monte-alto',
          modoSorteio: 'externo',
        },
        select: { id: true },
      });
      gameBId = gameB.id;

      contextA = await playwrightRequest.newContext({
        baseURL,
        extraHTTPHeaders: { origin: baseURL },
      });
      const authA = await loginAs(contextA, emailA, password);
      expect(authA.user?.id).toBe(userAId);
      expect(authA.user?.role).toBe('vendedor');

      const snapshot = async () => {
        const [userAState, userBState, cashboxAState, cashboxBState, gameState, eventState,
          participations, cashboxMovesA, cashboxMovesB, ledgerA, operations] = await Promise.all([
          prisma.user.findUniqueOrThrow({ where: { id: userAId }, select: { saldoCents: true, comissaoTotalCents: true } }),
          prisma.user.findUniqueOrThrow({ where: { id: userBId }, select: { saldoCents: true, comissaoTotalCents: true } }),
          prisma.vendedorCashbox.findUniqueOrThrow({ where: { id: cashboxA.id }, select: { saldoCents: true } }),
          prisma.vendedorCashbox.findUniqueOrThrow({ where: { id: cashboxB.id }, select: { saldoCents: true } }),
          prisma.jogo.findUniqueOrThrow({ where: { id: gameBId }, select: { stockAtual: true, totalParticipacoes: true, totalAngariado: true } }),
          prisma.evento.findUniqueOrThrow({ where: { id: eventBId }, select: { totalParticipacoes: true, totalAngariado: true } }),
          prisma.participacao.findMany({ where: { jogoId: gameBId }, select: { id: true, jogoId: true, vendedorId: true, valorPagoCents: true, estadoPagamento: true }, orderBy: { id: 'asc' } }),
          prisma.vendedorCashboxTransaction.findMany({ where: { cashboxId: cashboxA.id }, select: { id: true, tipo: true, valorCents: true, referencia: true }, orderBy: { id: 'asc' } }),
          prisma.vendedorCashboxTransaction.findMany({ where: { cashboxId: cashboxB.id }, select: { id: true, tipo: true, valorCents: true, referencia: true }, orderBy: { id: 'asc' } }),
          prisma.transacao.findMany({ where: { userId: userAId }, select: { id: true, tipo: true, valorCents: true, referencia: true }, orderBy: { id: 'asc' } }),
          prisma.posOperation.findMany({ where: { scope: `user:${userAId}` }, select: { id: true, key: true, requestHash: true }, orderBy: { id: 'asc' } }),
        ]);
        return { userAState, userBState, cashboxAState, cashboxBState, gameState, eventState,
          participations, cashboxMovesA, cashboxMovesB, ledgerA, operations };
      };

      const before = await snapshot();
      const crossTenantResponse = await contextA.post('/api/participacoes', {
        headers: {
          'Idempotency-Key': `v12-cross-tenant-${Date.now()}`,
          'X-POS-Operator-Id': userAId,
        },
        data: {
          jogoId: gameBId,
          quantidade: 1,
          metodoPagamento: 'dinheiro',
          dadosParticipacao: { numeros: [1] },
          numerosSelecionados: [1],
          // Campos não confiáveis: não podem substituir a identidade/tenant da sessão.
          aldeiaId: 'aldeia-vale-azenha',
          vendedorId: userBId,
          operatorId: userBId,
        },
      });
      expect(crossTenantResponse.status()).toBe(403);
      expect((await crossTenantResponse.json()).error).toBe('Não autorizado');

      const forgedOperatorResponse = await contextA.post('/api/participacoes', {
        headers: {
          'Idempotency-Key': `v12-forged-operator-${Date.now()}`,
          'X-POS-Operator-Id': userBId,
        },
        data: {
          jogoId: gameBId,
          quantidade: 1,
          metodoPagamento: 'dinheiro',
          dadosParticipacao: { numeros: [2] },
          numerosSelecionados: [2],
          aldeiaId: 'aldeia-vale-azenha',
          vendedorId: userBId,
          operatorId: userBId,
        },
      });
      expect(forgedOperatorResponse.status()).toBe(403);
      expect((await forgedOperatorResponse.json()).error).toContain('operador');

      const after = await snapshot();
      expect(after).toEqual(before);
      expect(after.participations).toHaveLength(0);
      expect(after.cashboxMovesA).toHaveLength(0);
      expect(after.cashboxMovesB).toHaveLength(0);
      expect(after.ledgerA).toHaveLength(0);
      expect(after.operations).toHaveLength(0);
    } finally {
      await contextA?.dispose();
      if (gameBId) {
        await prisma.$transaction(async (tx) => {
          await tx.gameAnalytics.deleteMany({ where: { gameId: gameBId } });
          await tx.numeroVendido.deleteMany({ where: { jogoId: gameBId } });
          await tx.participacao.deleteMany({ where: { jogoId: gameBId } });
          await tx.sorteio.deleteMany({ where: { jogoId: gameBId } });
          await tx.jogo.deleteMany({ where: { id: gameBId } });
          if (eventBId) await tx.evento.deleteMany({ where: { id: eventBId } });
        });
      }
      const fixtureIds = [userAId, userBId].filter(Boolean);
      if (fixtureIds.length > 0) await cleanupTenantFixtures(prisma, fixtureIds, []);
    }
  });
});
