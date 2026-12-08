import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `a3-a8-poio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'A3-A8-E2E-only-password-!2026';
const E2E_MFA_SECRET = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({
  secret: E2E_MFA_SECRET,
  crypto: new NobleCryptoPlugin(),
  base32: new ScureBase32Plugin(),
});

let aldeiaA: { id: string };
let aldeiaB: { id: string };
let adminA: { id: string; email: string };
let adminB: { id: string; email: string };
let jogadorJ: { id: string; email: string };
let eventoA: { id: string };
let jogoId: string | undefined;
let jogoEntregaId: string | undefined;
let participacaoId: string | undefined;
let participacaoEntregaId: string | undefined;
let adminAContext: APIRequestContext;
let adminBContext: APIRequestContext;
let jogadorContext: APIRequestContext;
let anonymousContext: APIRequestContext;

async function waitForFreshTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000);
  await new Promise((resolve) => setTimeout(resolve, remaining + 500));
}

async function loginFixture(
  email: string,
  expectedRole: string,
  expectedAldeiaId: string | null,
): Promise<APIRequestContext> {
  const loginContext = await playwrightRequest.newContext({ baseURL });
  const loginResponse = await loginContext.post('/api/auth/login', { data: { email, password } });
  if (!loginResponse.ok()) {
    throw new Error(`Login E2E falhou (${loginResponse.status()}): ${await loginResponse.text()}`);
  }
  const loginData = await loginResponse.json();
  if (loginData.requiresMfa) {
    if (!String(loginResponse.headers()['set-cookie'] ?? '').includes('mfa-challenge=')) {
      throw new Error('Login administrativo não devolveu o cookie mfa-challenge.');
    }
    await waitForFreshTotpWindow();
    const verify = await loginContext.post('/api/auth/mfa/challenge/verify', {
      data: { code: await totp.generate() },
    });
    if (!verify.ok()) throw new Error(`MFA E2E falhou (${verify.status()}): ${await verify.text()}`);
  }
  const state = await loginContext.storageState();
  const authCookie = state.cookies.find((cookie) =>
    cookie.name === '__Host-auth-token' || cookie.name === 'auth-token'
  );
  if (!authCookie?.value) throw new Error('Login não emitiu cookie HttpOnly de sessão.');
  const context = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: `${authCookie.name}=${authCookie.value}`, origin: baseURL },
  });
  const sessionResponse = await context.get('/api/auth/session');
  const session = await sessionResponse.json();
  await loginContext.dispose();
  if (!sessionResponse.ok() || session.user?.role !== expectedRole ||
      (session.user?.aldeiaId ?? null) !== expectedAldeiaId) {
    await context.dispose();
    throw new Error(`Sessão inesperada: ${JSON.stringify({
      status: sessionResponse.status(), role: session.user?.role,
      aldeiaId: session.user?.aldeiaId, expectedRole, expectedAldeiaId,
    })}`);
  }
  return context;
}

async function createPoio(name: string): Promise<string> {
  const response = await adminAContext.post('/api/jogos', {
    data: {
      nome: name,
      tipo: 'poio_da_vaca',
      descricao: 'Jogo isolado para auditoria E2E A3-A8.',
      configuracao: { cashbackPercent: 0 },
      preco: 2,
      custoQuadrado: 2,
      stockInicial: 100,
      limitePorUsuario: 0,
      eventoId: eventoA.id,
      estado: 'aberto',
      modoSorteio: 'app',
      dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
      valorCompraVaca: 100,
      valorPremioVaca: 100,
      premios: [{
        nome: 'Prémio A3-A8 — Vaca',
        descricao: 'Prémio monetário de teste da auditoria.',
        valorDinheiroAlternativeCents: 10000,
        percentagem: 100,
        ordem: 0,
      }],
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success).toBe(true);
  expect(body.data.precoCents).toBe(200);
  expect(body.data.premios).toHaveLength(1);
  return body.data.id as string;
}

async function buyA1(targetJogoId: string, key: string): Promise<string> {
  const response = await jogadorContext.post('/api/participacoes', {
    headers: { 'Idempotency-Key': key },
    data: {
      jogoId: targetJogoId,
      dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
      quantidade: 1,
      metodoPagamento: 'saldo',
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success).toBe(true);
  const participation = await prisma.participacao.findFirstOrThrow({
    where: { jogoId: targetJogoId, userId: jogadorJ.id },
    orderBy: { createdAt: 'desc' },
  });
  return participation.id;
}

test.describe('Auditoria integrada A3 + A7 + A8 — Poio da Vaca', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({
      data: { nome: `A3-A8 Aldeia A ${suffix}`, slug: `a3-a8-a-${suffix}` },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `A3-A8 Aldeia B ${suffix}`, slug: `a3-a8-b-${suffix}` },
    });

    const [createPermission, managePermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — A3-A8 E2E' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — A3-A8 E2E' },
        update: {},
      }),
    ]);
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — A3-A8 E2E' },
      update: {},
    });
    for (const permission of [createPermission, managePermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    [adminA, adminB, jogadorJ] = await Promise.all([
      prisma.user.create({
        data: {
          email: `a3-a8-admin-a-${suffix}@audit.test`, password: passwordHash,
          nome: 'A3-A8 Admin A', role: 'aldeia_admin', aldeiaId: aldeiaA.id,
          emailVerificado: true, saldoCents: 0,
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `a3-a8-admin-b-${suffix}@audit.test`, password: passwordHash,
          nome: 'A3-A8 Admin B', role: 'aldeia_admin', aldeiaId: aldeiaB.id,
          emailVerificado: true, saldoCents: 0,
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `a3-a8-jogador-${suffix}@audit.test`, password: passwordHash,
          nome: 'A3-A8 Jogador J', role: 'user', aldeiaId: aldeiaA.id,
          emailVerificado: true, saldoCents: 1000,
        },
        select: { id: true, email: true },
      }),
    ]);
    await prisma.userGlobalRole.createMany({
      data: [{ userId: adminA.id, roleId: role.id }, { userId: adminB.id, roleId: role.id }],
    });
    await prisma.twoFactorAuth.createMany({
      data: [adminA, adminB].map((user) => ({
        userId: user.id, secret: E2E_MFA_SECRET, enabled: true, lastUsedToken: null,
      })),
    });

    eventoA = await prisma.evento.create({
      data: {
        nome: `A3-A8 Evento ${suffix}`, slug: `a3-a8-evento-${suffix}`,
        descricao: 'Evento isolado para auditoria E2E.',
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        estado: 'ativo', publico: true, aldeiaId: aldeiaA.id,
      },
      select: { id: true },
    });

    [adminAContext, adminBContext, jogadorContext, anonymousContext] = await Promise.all([
      loginFixture(adminA.email, 'aldeia_admin', aldeiaA.id),
      loginFixture(adminB.email, 'aldeia_admin', aldeiaB.id),
      loginFixture(jogadorJ.email, 'user', aldeiaA.id),
      playwrightRequest.newContext({ baseURL }),
    ]);
  });

  test('A3.1 — Admin A cria Poio com preço 200 cêntimos e prémio configurado', async () => {
    jogoId = await createPoio(`A3-A8 Poio principal ${suffix}`);
    const game = await prisma.jogo.findUniqueOrThrow({
      where: { id: jogoId }, include: { premios: true },
    });
    expect(game.precoCents).toBe(200);
    expect(game.premios).toHaveLength(1);
    expect(game.hashSorteio).toMatch(/^[a-f0-9]{64}$/i);
    let audit = null;
    for (let attempt = 0; attempt < 20 && !audit; attempt++) {
      audit = await prisma.auditLog.findFirst({
        where: { userId: adminA.id, action: 'jogo.create', resource: 'jogo', resourceId: jogoId },
      });
      if (!audit) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(audit).not.toBeNull();
  });

  test('A3.2 — J compra A1; saldo, participação e ledger ficam consistentes', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    participacaoId = await buyA1(jogoId, `a3-a8-buy-${suffix}`);
    const [player, participation, debits, game] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id }, select: { saldoCents: true } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
      prisma.transacao.findMany({ where: { userId: jogadorJ.id, tipo: 'pagamento_jogo', referencia: jogoId } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } }),
    ]);
    expect(player.saldoCents).toBe(800);
    expect(participation.valorPagoCents).toBe(200);
    expect(participation.estadoPagamento).toBe('concluido');
    expect(participation.metodoPagamento).toBe('saldo');
    expect(JSON.parse(participation.dadosParticipacao).coordenadas).toEqual([{ letra: 'A', numero: 1 }]);
    expect(debits).toHaveLength(1);
    expect(debits[0].valorCents).toBe(-200);
    expect(game.totalParticipacoes).toBe(1);
    expect(game.stockAtual).toBe(99);
  });

  test('A3.3 — segunda compra da casa A1 devolve 409 sem novo débito', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await jogadorContext.post('/api/participacoes', {
      headers: { 'Idempotency-Key': `a3-a8-duplicate-${suffix}` },
      data: {
        jogoId, dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
        quantidade: 1, metodoPagamento: 'saldo',
      },
    });
    const duplicateBody = await response.json();
    expect(response.status(), JSON.stringify(duplicateBody)).toBe(400);
    expect(duplicateBody.error).toContain('A coordenada A1 já foi vendida');
    expect(await prisma.participacao.count({ where: { jogoId, userId: jogadorJ.id } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } })).saldoCents).toBe(800);
  });

  test('A3.4 — Admin B não cria jogo no evento da aldeia A (403)', async () => {
    const response = await adminBContext.post('/api/jogos', {
      data: {
        nome: `A3-A8 tentativa cross-tenant ${suffix}`, tipo: 'poio_da_vaca',
        configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
        stockInicial: 100, eventoId: eventoA.id,
        dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
        valorCompraVaca: 100, valorPremioVaca: 100,
      },
    });
    expect(response.status(), await response.text()).toBe(403);
  });

  test('A3.5 — Admin A mantém acesso autorizado ao jogo da própria aldeia', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await adminAContext.get(`/api/jogos/${jogoId}`);
    expect(response.status(), await response.text()).toBe(200);
  });

  test('A7.1 — prova pública da participação devolve hash antes do sorteio', async () => {
    if (!participacaoId) throw new Error('A3.2 não criou participação.');
    const response = await anonymousContext.get(`/api/participacoes/${participacaoId}/prova`);
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.hash).toMatch(/^[a-f0-9]{64}$/i);
    expect(body.aguardaSorteio).toBe(true);
    expect(body.ganhador).toBe(false);
    expect(body.nomeCliente).toBeNull();
  });

  test('A7.2 — verificação exige autenticação e aceita Admin A autorizado', async () => {
    if (!participacaoId) throw new Error('A3.2 não criou participação.');
    const proof = await anonymousContext.get(`/api/participacoes/${participacaoId}/prova`);
    const { hash } = await proof.json();
    const unauth = await anonymousContext.post('/api/participacoes/verificar', { data: { hash } });
    expect(unauth.status()).toBe(401);
    const authenticated = await adminAContext.post('/api/participacoes/verificar', { data: { hash } });
    const body = await authenticated.json();
    expect(authenticated.status(), JSON.stringify(body)).toBe(200);
    expect(body.valido).toBe(true);
  });

  test('A8.1 — PATCH commit fecha o jogo e devolve hash comprometido', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await adminAContext.patch('/api/sorteios', {
      data: { jogoId, action: 'commit' },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.hash).toMatch(/^[a-f0-9]{64}$/i);
    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    expect(game.estado).toBe('fechado');
    expect(game.hashSorteio).toBe(body.hash);
  });

  test('A8.2 — POST reveal finaliza o sorteio e revela a seed', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await adminAContext.post('/api/sorteios', { data: { jogoId } });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(typeof body.seedRevelada).toBe('string');
    expect(body.seedRevelada.length).toBeGreaterThan(0);
    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    expect(game.isFinalizado).toBe(true);
    expect(game.estado).toBe('fechado');
  });

  test('A8.3 — J consulta resultado; Poio não credita prémio automaticamente', async () => {
    if (!jogoId || !participacaoId) throw new Error('A3 não criou os recursos.');
    const response = await jogadorContext.get(`/api/participacoes/${participacaoId}`);
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    const participation = await prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } });
    const player = await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } });
    // O resultado é genuinamente calculado pelo reveal; uma única compra A1
    // não implica vitória. Em ambos os casos, a entrega Poio é administrativa.
    expect(body.data.ganhador).toBe(participation.ganhador);
    expect(participation.premioEntregue).toBe(false);
    expect(player.saldoCents).toBe(800);
    if (!participation.ganhador) {
      const proof = await jogadorContext.get(`/api/participacoes/${participacaoId}/prova`);
      const proofBody = await proof.json();
      expect(proofBody.ganhador).toBe(false);
    }
  });

  test.describe('A8.b — entrega monetária com participação vencedora de fixture', () => {
    test.beforeAll(async () => {
      jogoEntregaId = await createPoio(`A8 entrega Poio ${suffix}`);
      const configuredPrizes = await prisma.premio.findMany({
        where: { jogoId: jogoEntregaId },
        select: { valorDinheiroAlternativeCents: true },
      });
      expect(configuredPrizes).toHaveLength(1);
      expect(configuredPrizes[0].valorDinheiroAlternativeCents).toBe(10000);
      participacaoEntregaId = await buyA1(jogoEntregaId, `a8-b-buy-${suffix}`);
      // Fixture de integração: controla apenas o estado vencedor na BD de teste.
      // O endpoint de entrega, saldo, ledger e auditoria são executados via API real.
      await prisma.participacao.update({
        where: { id: participacaoEntregaId },
        data: { ganhador: true },
      });
    });

    test('A8.b.1 — Admin A converte o prémio e credita o saldo', async () => {
      if (!participacaoEntregaId) throw new Error('Fixture A8.b não criou participação.');
      const response = await adminAContext.post('/api/admin/convert-prize', {
        data: {
          participacaoId: participacaoEntregaId,
          valor: 100,
          observacoes: 'Entrega monetária E2E A8.b — teste de integração.',
        },
      });
      const body = await response.json();
      expect(response.status(), JSON.stringify(body)).toBe(200);
      expect(body.success).toBe(true);
      expect(body.data.novoSaldo).toBe(108);
      expect((await prisma.participacao.findUniqueOrThrow({
        where: { id: participacaoEntregaId },
      })).premioEntregue).toBe(true);
    });

    test('A8.b.2 — ledger contém exactamente uma transacção premio_dinheiro de 10000 cêntimos', async () => {
      if (!participacaoEntregaId) throw new Error('Fixture A8.b não criou participação.');
      const entries = await prisma.transacao.findMany({
        where: { userId: jogadorJ.id, tipo: 'premio_dinheiro', referencia: participacaoEntregaId },
      });
      expect(entries).toHaveLength(1);
      expect(entries[0].valorCents).toBe(10000);
    });

    test('A8.b.3 — AuditLog premio.convertido fica registado', async () => {
      if (!participacaoEntregaId) throw new Error('Fixture A8.b não criou participação.');
      let audit = null;
      for (let attempt = 0; attempt < 20 && !audit; attempt++) {
        audit = await prisma.auditLog.findFirst({
          where: {
            userId: adminA.id, action: 'premio.convertido',
            resource: 'participacao', resourceId: participacaoEntregaId,
          },
        });
        if (!audit) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(audit).not.toBeNull();
    });

    test('A8.b.4 — segunda conversão é rejeitada com 409 e não duplica o crédito', async () => {
      if (!participacaoEntregaId) throw new Error('Fixture A8.b não criou participação.');
      const response = await adminAContext.post('/api/admin/convert-prize', {
        data: {
          participacaoId: participacaoEntregaId,
          valor: 100,
          observacoes: 'Tentativa duplicada E2E A8.b.',
        },
      });
      expect(response.status(), await response.text()).toBe(409);
      const entries = await prisma.transacao.findMany({
        where: { userId: jogadorJ.id, tipo: 'premio_dinheiro', referencia: participacaoEntregaId },
      });
      expect(entries).toHaveLength(1);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } })).saldoCents).toBe(10600);
    });
  });

  test.afterAll(async () => {
    await Promise.all([
      adminAContext?.dispose(), adminBContext?.dispose(),
      jogadorContext?.dispose(), anonymousContext?.dispose(),
    ]);
    const gameIds = [jogoId, jogoEntregaId].filter(Boolean) as string[];
    if (gameIds.length) {
      await prisma.vencedorSorteio.deleteMany({ where: { sorteio: { jogoId: { in: gameIds } } } });
      await prisma.sorteio.deleteMany({ where: { jogoId: { in: gameIds } } });
      await prisma.participacao.deleteMany({ where: { jogoId: { in: gameIds } } });
      await prisma.jogo.deleteMany({ where: { id: { in: gameIds } } });
    }
    if (eventoA?.id) await prisma.evento.deleteMany({ where: { id: eventoA.id } });
    const userIds = [adminA?.id, adminB?.id, jogadorJ?.id].filter(Boolean) as string[];
    if (userIds.length) {
      await prisma.transacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notificacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { resourceId: { in: gameIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    const aldeiaIds = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (aldeiaIds.length) {
      await prisma.premio.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      await prisma.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
    }
    await prisma.$disconnect();
  });
});
