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
        comissaoAtiva: true,
      },
      select: { id: true },
    });
    sellerId = seller.id;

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

    if (sellerId) {
      await cleanupTenantFixtures(prisma, [sellerId], []);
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

  test('V5 — GAP-CONFIRMADO: venda POS não cria comissão automática', async () => {
    const seller = await prisma.user.findUniqueOrThrow({
      where: { id: sellerId },
      select: { comissaoTotalCents: true },
    });
    const commissionTransactions = await prisma.transacao.count({
      where: { userId: sellerId, tipo: 'comissao' },
    });
    console.log('V5 GAP-CONFIRMADO', JSON.stringify({
      sellerId,
      comissaoTotalCents: seller.comissaoTotalCents,
      transacoesComissao: commissionTransactions,
      evidence: 'A venda POS V4 persistiu participação e RECEBIDO_DO_JOGADOR; não criou Transacao tipo comissao nem incrementou comissaoTotalCents.',
    }));
    expect(seller.comissaoTotalCents).toBe(0);
    expect(commissionTransactions).toBe(0);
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
});
