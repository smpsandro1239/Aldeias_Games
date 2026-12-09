import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `b1-b4-admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'B1-B4-Admin-E2E-only-!2026';
const E2E_MFA_SECRET = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({ secret: E2E_MFA_SECRET, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

let aldeiaId = '';
let adminId = '';
let adminEmail = '';
let eventoId = '';
let adminContext: APIRequestContext | undefined;
let memberId = '';

async function waitForFreshTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000);
  await new Promise((resolve) => setTimeout(resolve, remaining + 500));
}

async function loginAdmin(): Promise<{ context: APIRequestContext; mfaVerified: boolean }> {
  const loginContext = await playwrightRequest.newContext({ baseURL });
  const response = await loginContext.post('/api/auth/login', { data: { email: adminEmail, password } });
  if (!response.ok()) throw new Error(`Login Admin falhou (${response.status()}): ${await response.text()}`);
  const body = await response.json();
  let mfaVerified = false;
  if (body.requiresMfa) {
    if (!String(response.headers()['set-cookie'] ?? '').includes('mfa-challenge=')) {
      throw new Error('Login Admin não emitiu o cookie mfa-challenge.');
    }
    await waitForFreshTotpWindow();
    const verify = await loginContext.post('/api/auth/mfa/challenge/verify', {
      data: { code: await totp.generate() },
    });
    if (!verify.ok()) throw new Error(`MFA Admin falhou (${verify.status()}): ${await verify.text()}`);
    mfaVerified = true;
  }
  const state = await loginContext.storageState();
  const cookie = state.cookies.find((item) => item.name === '__Host-auth-token' || item.name === 'auth-token');
  if (!cookie?.value) throw new Error('Login Admin não emitiu cookie de sessão.');
  const context = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}`, origin: baseURL },
  });
  const sessionResponse = await context.get('/api/auth/session');
  const session = await sessionResponse.json();
  await loginContext.dispose();
  if (!sessionResponse.ok() || session.user?.role !== 'aldeia_admin' || session.user?.aldeiaId !== aldeiaId) {
    await context.dispose();
    throw new Error(`Sessão Admin inesperada: ${JSON.stringify(session)}`);
  }
  return { context, mfaVerified };
}

async function createGame(tipo: 'poio_da_vaca' | 'rifa' | 'raspadinha' | 'euromilhoes'): Promise<string> {
  if (!adminContext || !eventoId) throw new Error('Contexto Admin ou evento indisponível.');
  const common = {
    nome: `B3 ${tipo} ${suffix}`,
    tipo,
    descricao: `Jogo de auditoria administrativa B3 — ${tipo}.`,
    preco: 2,
    stockInicial: tipo === 'poio_da_vaca' ? 100 : 10,
    limitePorUsuario: 0,
    eventoId,
    estado: 'aberto',
    modoSorteio: 'app',
    configuracao: { cashbackPercent: 0 },
  };
  const payload = tipo === 'poio_da_vaca'
    ? { ...common, custoQuadrado: 2, valorCompraVaca: 100, valorPremioVaca: 100, dimensoesCampo: JSON.stringify({ x: 10, y: 10 }), premios: [{ nome: 'Prémio Poio B3', valorDinheiroAlternativeCents: 10000, percentagem: 100, ordem: 0 }] }
    : tipo === 'rifa'
      ? { ...common, stockInicial: 10, configuracao: { ...common.configuracao, numeroInicial: 1, numeroFinal: 10, dataSorteio: new Date(Date.now() + 86400000).toISOString().slice(0, 10), horaSorteio: '20:00', localSorteio: 'Auditoria B3' }, premios: [{ nome: 'Prémio Rifa B3', valorDinheiroAlternativeCents: 10000, percentagem: 100, ordem: 0 }] }
      : tipo === 'raspadinha'
        ? { ...common, stockInicial: 10, configuracao: { ...common.configuracao, premios: [{ nome: 'Prémio Raspadinha B3', percentagem: 10 }] }, premios: [{ nome: 'Prémio Raspadinha B3', valorDinheiroAlternativeCents: 100, percentagem: 10, ordem: 0 }] }
        : { ...common, stockInicial: 10, configuracao: { ...common.configuracao, recorrentePremioValor: 100 } };
  const response = await adminContext.post('/api/jogos', { data: payload });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success).toBe(true);
  expect(body.data.tipo).toBe(tipo);
  expect(body.data.eventoId).toBe(eventoId);
  expect(body.data.precoCents).toBe(200);
  if (tipo === 'poio_da_vaca' || tipo === 'rifa') {
    expect(body.data.hashSorteio).toMatch(/^[a-f0-9]{64}$/i);
  } else {
    expect(body.data.hashSorteio ?? null).toBeNull();
  }
  return body.data.id as string;
}

test.describe('SPEC 1 — Fase 2 Admin (B1-B4)', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const aldeia = await prisma.aldeia.create({
      data: { nome: `B1-B4 Aldeia ${suffix}`, slug: `b1-b4-aldeia-${suffix}` },
    });
    aldeiaId = aldeia.id;

    const [managePermission, createGamePermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — SPEC 1 B1-B4' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — SPEC 1 B1-B4' },
        update: {},
      }),
    ]);
    await prisma.role.upsert({
      where: { name: RoleName.MEMBRO },
      create: { name: RoleName.MEMBRO, description: 'Membro — SPEC 1 B1-B4' },
      update: {},
    });
    const adminRole = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — SPEC 1 B1-B4' },
      update: {},
    });
    for (const permission of [managePermission, createGamePermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminRole.id, permissionId: permission.id } },
        create: { roleId: adminRole.id, permissionId: permission.id },
        update: {},
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
      data: {
        email: `b1-b4-admin-${suffix}@audit.test`,
        password: passwordHash,
        nome: 'SPEC 1 Admin',
        role: 'aldeia_admin',
        aldeiaId,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });
    adminId = admin.id;
    adminEmail = admin.email;
    await prisma.aldeia.update({ where: { id: aldeiaId }, data: { admins: { connect: { id: adminId } } } });
    await prisma.userGlobalRole.create({ data: { userId: adminId, roleId: adminRole.id } });
    await prisma.userAldeiaRole.create({ data: { userId: adminId, aldeiaId, roleId: adminRole.id } });
    await prisma.twoFactorAuth.create({
      data: { userId: adminId, secret: E2E_MFA_SECRET, enabled: true, lastUsedToken: null },
    });
    const member = await prisma.user.create({
      data: {
        email: `b1-b4-member-${suffix}@audit.test`,
        password: await bcrypt.hash('B1-B4-Member-E2E-only-!2026', 10),
        nome: 'SPEC 1 Membro',
        role: 'user',
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true },
    });
    memberId = member.id;
  });

  test.afterAll(async () => {
    await adminContext?.dispose();
    if (adminId) {
      await prisma.twoFactorAuth.deleteMany({ where: { userId: adminId } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: adminId } });
      await prisma.userAldeiaRole.deleteMany({ where: { userId: adminId } });
    }
    if (aldeiaId) {
      const jogos = await prisma.jogo.findMany({ where: { aldeiaId }, select: { id: true } });
      const jogoIds = jogos.map((jogo) => jogo.id);
      if (jogoIds.length > 0) {
        // SQLite não atribui nomes às constraints FK: a dependência confirmada
        // é sorteios.jogoId -> jogos.id (Prisma: Sorteio.jogo). Os sorteios
        // são criados pelo pre-commit de Poio/Rifa durante POST /api/jogos.
        // Remover primeiro os vencedores dependentes, depois o sorteio.
        await prisma.vencedorSorteio.deleteMany({
          where: { sorteio: { jogoId: { in: jogoIds } } },
        });
        await prisma.sorteio.deleteMany({ where: { jogoId: { in: jogoIds } } });
        await prisma.premio.deleteMany({ where: { jogoId: { in: jogoIds } } });
        await prisma.grelhaEuromilhoes.deleteMany({ where: { jogoId: { in: jogoIds } } });
        await prisma.jogo.deleteMany({ where: { id: { in: jogoIds } } });
      }
      await prisma.evento.deleteMany({ where: { aldeiaId } });
    }
    const ids = [adminId, memberId].filter(Boolean);
    if (ids.length) {
      // A autenticação MFA grava logs_acesso e B4.1 grava audit_logs.
      // Ambas as relações para users não têm onDelete: Cascade no schema.
      // Contar e limpar apenas os registos pertencentes aos utilizadores desta fixture.
      // O MFA cria também refresh_tokens.userId -> users.id.
      // Recolher os tokens da fixture para remover apenas os seus rate limits MFA associados.
      const refreshTokens = await prisma.refreshToken.findMany({
        where: { userId: { in: ids } },
        select: { id: true, token: true },
      });
      const [loginHistoryCount, auditLogCount] = await Promise.all([
        prisma.logAcesso.count({ where: { userId: { in: ids } } }),
        prisma.auditLog.count({ where: { userId: { in: ids } } }),
      ]);
      console.info(
        `[SPEC 1 teardown] logs_acesso=${loginHistoryCount}; audit_logs=${auditLogCount}; refresh_tokens=${refreshTokens.length}; userIds=${ids.length}`,
      );
      await prisma.logAcesso.deleteMany({ where: { userId: { in: ids } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
      if (refreshTokens.length > 0) {
        await prisma.rateLimit.deleteMany({
          where: { key: { in: refreshTokens.map((token) => `mfa-refresh:${token.token}`) } },
        });
        await prisma.refreshToken.deleteMany({
          where: { id: { in: refreshTokens.map((token) => token.id) } },
        });
      }
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    if (aldeiaId) await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    await prisma.$disconnect();
  });

  test('B1.1 — Login Admin com MFA obrigatório', async () => {
    const result = await loginAdmin();
    adminContext = result.context;
    expect(result.mfaVerified).toBe(true);
  });

  test('B1.2 — Dashboard Admin da própria aldeia responde 200 (sanity check)', async () => {
    if (!adminContext) throw new Error('Login B1 não foi concluído.');
    const response = await adminContext.get(`/api/aldeia/${aldeiaId}/dashboard`);
    expect(response.status(), await response.text()).toBe(200);
  });

  test('B2 — Admin cria evento na sua aldeia', async () => {
    if (!adminContext) throw new Error('Login B1 não foi concluído.');
    const response = await adminContext.post('/api/eventos', {
      data: {
        nome: `SPEC 1 Evento ${suffix}`,
        descricao: 'Evento criado pela auditoria administrativa B2.',
        dataInicio: new Date(Date.now() - 60_000).toISOString(),
        dataFim: new Date(Date.now() + 7 * 86400000).toISOString(),
        aldeiaId,
        estado: 'ativo',
        publico: false,
      },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.aldeiaId).toBe(aldeiaId);
    eventoId = body.data.id;
    const persisted = await prisma.evento.findUniqueOrThrow({ where: { id: eventoId } });
    expect(persisted.nome).toContain('SPEC 1 Evento');
    expect(persisted.aldeiaId).toBe(aldeiaId);
  });

  for (const tipo of ['poio_da_vaca', 'rifa', 'raspadinha', 'euromilhoes'] as const) {
    test(`B3 — Admin cria jogo ${tipo}`, async () => {
      const jogoId = await createGame(tipo);
      const persisted = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
      expect(persisted.tipo).toBe(tipo);
      expect(persisted.eventoId).toBe(eventoId);
      expect(persisted.aldeiaId).toBe(aldeiaId);
      expect(persisted.precoCents).toBe(200);
    });
  }

  test('B4.1 — Admin adiciona membro existente à aldeia', async () => {
    if (!adminContext) throw new Error('Login B1 não foi concluído.');
    const member = await prisma.user.findUniqueOrThrow({ where: { id: memberId } });
    const response = await adminContext.post(`/api/aldeias/${aldeiaId}/membros`, {
      data: { email: member.email, role: 'MEMBRO' },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(201);
    expect(body.userId).toBe(memberId);
    expect(body.aldeiaId).toBe(aldeiaId);
    const membership = await prisma.userAldeiaRole.findFirstOrThrow({
      where: { userId: memberId, aldeiaId },
      include: { role: true },
    });
    expect(membership.role.name).toBe('MEMBRO');
  });

  test('B4.2 — Adicionar novamente o mesmo membro devolve 409', async () => {
    if (!adminContext) throw new Error('Login B1 não foi concluído.');
    const member = await prisma.user.findUniqueOrThrow({ where: { id: memberId } });
    const response = await adminContext.post(`/api/aldeias/${aldeiaId}/membros`, {
      data: { email: member.email, role: 'MEMBRO' },
    });
    expect(response.status(), await response.text()).toBe(409);
  });
});
