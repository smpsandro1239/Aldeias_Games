import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName, TipoMovimento } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `a2a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'A2a-E2E-only-password-!2026';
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
let adminAContext: APIRequestContext;
let adminBContext: APIRequestContext;
let playerContext: APIRequestContext;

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
  const loginResponse = await loginContext.post('/api/auth/login', {
    data: { email, password },
  });
  if (!loginResponse.ok()) {
    throw new Error(`Login E2E falhou (${loginResponse.status()}): ${await loginResponse.text()}`);
  }

  const loginData = await loginResponse.json();
  if (loginData.requiresMfa) {
    const setCookie = loginResponse.headers()['set-cookie'] ?? '';
    if (!setCookie.includes('mfa-challenge=')) {
      throw new Error('Login administrativo não devolveu o cookie mfa-challenge.');
    }
    await waitForFreshTotpWindow();
    const verifyResponse = await loginContext.post('/api/auth/mfa/challenge/verify', {
      data: { code: await totp.generate() },
    });
    if (!verifyResponse.ok()) {
      throw new Error(`MFA E2E falhou (${verifyResponse.status()}): ${await verifyResponse.text()}`);
    }
  }

  const state = await loginContext.storageState();
  const authCookie = state.cookies.find((cookie) =>
    cookie.name === '__Host-auth-token' || cookie.name === 'auth-token'
  );
  if (!authCookie?.value) {
    throw new Error('O login não emitiu o cookie HttpOnly de sessão.');
  }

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
      status: sessionResponse.status(),
      role: session.user?.role,
      aldeiaId: session.user?.aldeiaId,
      expectedRole,
      expectedAldeiaId,
    })}`);
  }
  return context;
}

test.describe('A2a — Crédito administrativo', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({
      data: { nome: `A2a Audit A ${suffix}`, slug: `a2a-a-${suffix}` },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `A2a Audit B ${suffix}`, slug: `a2a-b-${suffix}` },
    });

    const permission = await prisma.permission.upsert({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — A2a E2E' },
      update: {},
    });
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Administrador de aldeia — A2a E2E' },
      update: {},
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      create: { roleId: role.id, permissionId: permission.id },
      update: {},
    });

    const passwordHash = await bcrypt.hash(password, 10);
    [adminA, adminB, jogadorJ] = await Promise.all([
      prisma.user.create({
        data: {
          email: `a2a-admin-a-${suffix}@audit.test`,
          password: passwordHash,
          nome: 'A2a Admin A',
          role: 'aldeia_admin',
          aldeia: { connect: { id: aldeiaA.id } },
          emailVerificado: true,
          saldoCents: 0,
        },
      }),
      prisma.user.create({
        data: {
          email: `a2a-admin-b-${suffix}@audit.test`,
          password: passwordHash,
          nome: 'A2a Admin B',
          role: 'aldeia_admin',
          aldeia: { connect: { id: aldeiaB.id } },
          emailVerificado: true,
          saldoCents: 0,
        },
      }),
      prisma.user.create({
        data: {
          email: `a2a-jogador-${suffix}@audit.test`,
          password: passwordHash,
          nome: 'A2a Jogador J',
          role: 'user',
          aldeia: { connect: { id: aldeiaA.id } },
          emailVerificado: true,
          saldoCents: 0,
        },
      }),
    ]);

    // O guard requirePermission() resolve permissões sem aldeiaId explícito.
    // Tal como a matriz RBAC E2E, a fixture atribui o role globalmente; a
    // autorização multi-tenant do endpoint continua a ser validada pelo
    // aldeiaId persistido no utilizador e pelo filtro scoped da operação.
    await prisma.userGlobalRole.createMany({
      data: [
        { userId: adminA.id, roleId: role.id },
        { userId: adminB.id, roleId: role.id },
      ],
    });
    await prisma.twoFactorAuth.createMany({
      data: [adminA, adminB].map((user) => ({
        userId: user.id,
        secret: E2E_MFA_SECRET,
        enabled: true,
        lastUsedToken: null,
      })),
    });

    [adminAContext, adminBContext, playerContext] = await Promise.all([
      loginFixture(adminA.email, 'aldeia_admin', aldeiaA.id),
      loginFixture(adminB.email, 'aldeia_admin', aldeiaB.id),
      loginFixture(jogadorJ.email, 'user', aldeiaA.id),
    ]);
  });

  test('A2a.0 — saldo inicial do jogador é zero', async () => {
    const jogador = await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } });
    expect(jogador.saldoCents).toBe(0);
  });

  test('A2a.1 — Admin A credita 5000 cêntimos a J', async () => {
    const response = await adminAContext.post('/api/wallet/adjust', {
      data: {
        userId: jogadorJ.id,
        valorCents: 5000,
        tipo: 'credito',
        descricao: 'audit-test',
      },
    });
    const body = await response.json();
    console.info('[A2a.1] resposta crédito', { status: response.status(), body });
    expect(response.status()).toBe(200);
    expect(body).toMatchObject({
      success: true,
      data: { saldoAntes: 0, saldoDepois: 50, novoSaldo: 50 },
    });
  });

  test('A2a.2 — GET /api/me como J confirma saldo de 50 EUR', async () => {
    const response = await playerContext.get('/api/me');
    expect(response.status()).toBe(200);
    const body = await response.json();
    console.info('[A2a.2] GET /api/me', {
      status: response.status(),
      saldo: body.data?.user?.saldo,
    });
    // /api/me expõe o saldo convertido para euros; a unidade persistida em cêntimos
    // é verificada directamente no teste SQL seguinte.
    expect(body.data?.user?.saldo).toBe(50);
  });

  test('A2a.3 — ledger SUM(valorCents) é exactamente 5000', async () => {
    const aggregate = await prisma.transacao.aggregate({
      where: { userId: jogadorJ.id },
      _sum: { valorCents: true },
    });
    console.info('[A2a.3] SQL-equivalente ledger SUM', aggregate._sum.valorCents);
    expect(aggregate._sum.valorCents).toBe(5000);
  });

  test('A2a.4 — transacção NORMAL de 5000 cêntimos', async () => {
    const entries = await prisma.transacao.findMany({
      where: { userId: jogadorJ.id },
      orderBy: { createdAt: 'asc' },
    });
    console.info('[A2a.4] ledger entries', entries.map((entry) => ({
      valorCents: entry.valorCents,
      tipo: entry.tipo,
      tipoMovimento: entry.tipoMovimento,
    })));
    expect(entries).toHaveLength(1);
    expect(entries[0].valorCents).toBe(5000);
    expect(entries[0].tipoMovimento).toBe(TipoMovimento.NORMAL);
  });

  test('A2a.5 — Admin B recebe 403 ao tentar creditar J (P0 multi-tenant)', async () => {
    const response = await adminBContext.post('/api/wallet/adjust', {
      data: {
        userId: jogadorJ.id,
        valorCents: 1000,
        tipo: 'credito',
        descricao: 'cross-tenant-audit',
      },
    });
    const body = await response.text();
    console.info('[A2a.5] Admin B cross-tenant', { status: response.status(), body });
    expect(response.status()).toBe(403);

    const jogador = await prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id } });
    const aggregate = await prisma.transacao.aggregate({
      where: { userId: jogadorJ.id },
      _sum: { valorCents: true },
    });
    expect(jogador.saldoCents).toBe(5000);
    expect(aggregate._sum.valorCents).toBe(5000);
  });

  test.afterAll(async () => {
    await Promise.all([
      adminAContext?.dispose(),
      adminBContext?.dispose(),
      playerContext?.dispose(),
    ]);
    if (jogadorJ?.id) {
      await prisma.transacao.deleteMany({ where: { userId: jogadorJ.id } });
      await prisma.notificacao.deleteMany({ where: { userId: jogadorJ.id } });
    }
    const userIds = [adminA?.id, adminB?.id, jogadorJ?.id].filter(Boolean) as string[];
    if (userIds.length) {
      await prisma.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    const aldeiaIds = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (aldeiaIds.length) {
      await prisma.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
    }
    await prisma.$disconnect();
  });
});
