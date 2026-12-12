import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName, TipoJogo } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `mt-part-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const gameTypes: TipoJogo[] = ['poio_da_vaca', 'rifa', 'raspadinha', 'euromilhoes'];

function dadosParticipacaoValidados(tipo: TipoJogo): Record<string, unknown> {
  if (tipo === 'poio_da_vaca') return { coordenadas: [{ letra: 'A', numero: 1 }] };
  if (tipo === 'rifa' || tipo === 'euromilhoes') return { numeros: [1] };
  return {};
}

const fixtures: {
  aldeiaA?: string;
  aldeiaB?: string;
  adminA?: string;
  adminB?: string;
  sellerA?: string;
  superAdmin?: string;
  playerA?: string;
  jogosA: Partial<Record<TipoJogo, string>>;
  jogosB: Partial<Record<TipoJogo, string>>;
  eventoIds: string[];
  participacaoIds: string[];
} = { jogosA: {}, jogosB: {}, eventoIds: [], participacaoIds: [] };

let adminA: APIRequestContext;
let adminB: APIRequestContext;
let sellerA: APIRequestContext;
let superAdmin: APIRequestContext;
let playerA: APIRequestContext;

const E2E_MFA_SECRET = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({
  secret: E2E_MFA_SECRET,
  crypto: new NobleCryptoPlugin(),
  base32: new ScureBase32Plugin(),
});

async function waitForFreshTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000);
  await new Promise((resolve) => setTimeout(resolve, remaining + 500));
}

async function loginFixture(
  email: string,
  password: string,
  expectedRole: string,
  expectedAldeiaId: string | null,
): Promise<APIRequestContext> {
  const loginContext = await playwrightRequest.newContext({ baseURL });
  const loginResponse = await loginContext.post('/api/auth/login', {
    data: { email, password },
  });
  const loginHeaders = loginResponse.headers();
  const loginSetCookie = loginHeaders['set-cookie'] ?? '';
  console.log('[multi-tenant auth] login', JSON.stringify({
    email,
    status: loginResponse.status(),
    responseHeaders: Object.keys(loginHeaders),
    setCookieNames: loginSetCookie.split(/, (?=[^;]+=)/).map((part) => part.split('=')[0]),
  }));

  if (!loginResponse.ok()) {
    throw new Error(`Login E2E falhou (${loginResponse.status()}): ${await loginResponse.text()}`);
  }

  const loginData = await loginResponse.json();
  if (loginData.requiresMfa) {
    if (!loginSetCookie.includes('mfa-challenge=')) {
      throw new Error('Login administrativo não devolveu o cookie mfa-challenge.');
    }
    await waitForFreshTotpWindow();
    const code = await totp.generate();
    const verifyResponse = await loginContext.post('/api/auth/mfa/challenge/verify', {
      data: { code },
    });
    const verifyHeaders = verifyResponse.headers();
    const verifySetCookie = verifyHeaders['set-cookie'] ?? '';
    console.log('[multi-tenant auth] MFA', JSON.stringify({
      status: verifyResponse.status(),
      responseHeaders: Object.keys(verifyHeaders),
      setCookieNames: verifySetCookie.split(/, (?=[^;]+=)/).map((part) => part.split('=')[0]),
    }));
    if (!verifyResponse.ok()) {
      throw new Error(`MFA E2E falhou (${verifyResponse.status()}): ${await verifyResponse.text()}`);
    }
  }

  const state = await loginContext.storageState();
  const authCookie = state.cookies.find((cookie) =>
    cookie.name === '__Host-auth-token' || cookie.name === 'auth-token'
  );
  if (!authCookie?.value) {
    throw new Error('O fluxo de login não emitiu o cookie HttpOnly de sessão.');
  }

  // Reenviar explicitamente o cookie de sessão capturado, em vez de fabricar JWT.
  const authenticatedContext = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: `${authCookie.name}=${authCookie.value}`, origin: baseURL },
  });
  const sessionResponse = await authenticatedContext.get('/api/auth/session');
  const sessionData = await sessionResponse.json();
  console.log('[multi-tenant auth] session', JSON.stringify({
    status: sessionResponse.status(),
    role: sessionData.user?.role ?? null,
    aldeiaId: sessionData.user?.aldeiaId ?? null,
  }));
  await loginContext.dispose();

  if (!sessionResponse.ok()) {
    await authenticatedContext.dispose();
    throw new Error(`Sessão E2E inválida (${sessionResponse.status()}): ${JSON.stringify(sessionData)}`);
  }
  if (sessionData.user?.role !== expectedRole || (sessionData.user?.aldeiaId ?? null) !== expectedAldeiaId) {
    await authenticatedContext.dispose();
    throw new Error(
      `Identidade E2E inesperada: role=${String(sessionData.user?.role)}, aldeiaId=${String(sessionData.user?.aldeiaId)}; esperado role=${expectedRole}, aldeiaId=${String(expectedAldeiaId)}`,
    );
  }
  return authenticatedContext;
}

async function createParticipation(
  tenant: 'A' | 'B',
  tipo: TipoJogo,
  label: string,
  options: { revealed?: boolean } = {},
): Promise<{ id: string; hash: string }> {
  const jogoId = (tenant === 'A' ? fixtures.jogosA : fixtures.jogosB)[tipo];
  const userId = tenant === 'A' ? fixtures.adminA : fixtures.adminB;
  if (!jogoId || !userId) throw new Error(`Fixture em falta: aldeia ${tenant}, jogo ${tipo}`);

  const seed = `seed-${suffix}-${label}`;
  const timestamp = new Date().toISOString();
  const uniqueSalt = `salt-${suffix}-${label}`;
  const numeros = [1, 2, 3];
  const hash = crypto
    .createHash('sha256')
    .update(`${seed}:${JSON.stringify(numeros)}:${uniqueSalt}:${timestamp}`)
    .digest('hex');

  const participacao = await prisma.participacao.create({
    data: {
      dadosParticipacao: JSON.stringify({ numeros }),
      valorPagoCents: 200,
      metodoPagamento: 'saldo',
      estadoPagamento: 'pendente',
      ganhador: true,
      premioEntregue: false,
      ...(options.revealed ? { revelado: true, dataRevelacao: new Date() } : {}),
      hashParticipacao: hash,
      dadosVerificacao: JSON.stringify({ seed, timestamp, uniqueSalt, numeros }),
      jogoId,
      userId,
      nomeCliente: `Cliente ${label}`,
      telefoneCliente: '910000000',
      emailCliente: `cliente-${label}@example.test`,
    },
  });
  fixtures.participacaoIds.push(participacao.id);
  return { id: participacao.id, hash };
}

test.describe('Isolamento multi-tenant — participações (4 tipos de jogo)', () => {
  test.beforeAll(async () => {
    const [aldeiaA, aldeiaB] = await Promise.all([
      prisma.aldeia.create({ data: { nome: `MT Participações A ${suffix}`, slug: `mt-part-a-${suffix}` } }),
      prisma.aldeia.create({ data: { nome: `MT Participações B ${suffix}`, slug: `mt-part-b-${suffix}` } }),
    ]);
    fixtures.aldeiaA = aldeiaA.id;
    fixtures.aldeiaB = aldeiaB.id;

    const [managePermission, sellPermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — E2E multi-tenant' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.EXECUTE_VENDA },
        create: { key: PermissionKey.EXECUTE_VENDA, description: 'Executar venda — E2E multi-tenant' },
        update: {},
      }),
    ]);
    const [adminRole, sellerRole, superRole] = await Promise.all([
      prisma.role.upsert({
        where: { name: RoleName.ALDEIA_ADMIN },
        create: { name: RoleName.ALDEIA_ADMIN, description: 'Administrador de aldeia E2E' },
        update: {},
      }),
      prisma.role.upsert({
        where: { name: RoleName.COLABORADOR },
        create: { name: RoleName.COLABORADOR, description: 'Vendedor E2E' },
        update: {},
      }),
      prisma.role.upsert({
        where: { name: RoleName.SUPER_ADMIN },
        create: { name: RoleName.SUPER_ADMIN, description: 'Super Admin E2E' },
        update: {},
      }),
    ]);
    await Promise.all([
      prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminRole.id, permissionId: managePermission.id } },
        create: { roleId: adminRole.id, permissionId: managePermission.id },
        update: {},
      }),
      prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: sellerRole.id, permissionId: sellPermission.id } },
        create: { roleId: sellerRole.id, permissionId: sellPermission.id },
        update: {},
      }),
      prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: superRole.id, permissionId: managePermission.id } },
        create: { roleId: superRole.id, permissionId: managePermission.id },
        update: {},
      }),
    ]);

    const passwordHash = await bcrypt.hash('E2E-only-password-!2026', 10);
    const [userA, userB, seller, root, playerUserA] = await Promise.all([
      prisma.user.create({
        data: { email: `mt-part-admin-a-${suffix}@example.test`, password: passwordHash, nome: 'Admin A', role: 'aldeia_admin', aldeia: { connect: { id: aldeiaA.id } }, saldoCents: 10000, emailVerificado: true },
      }),
      prisma.user.create({
        data: { email: `mt-part-admin-b-${suffix}@example.test`, password: passwordHash, nome: 'Admin B', role: 'aldeia_admin', aldeia: { connect: { id: aldeiaB.id } }, emailVerificado: true },
      }),
      prisma.user.create({
        data: { email: `mt-part-seller-a-${suffix}@example.test`, password: passwordHash, nome: 'Vendedor A', role: 'vendedor', aldeia: { connect: { id: aldeiaA.id } }, emailVerificado: true },
      }),
      prisma.user.create({
        data: { email: `mt-part-super-${suffix}@example.test`, password: passwordHash, nome: 'Super Admin', role: 'super_admin', emailVerificado: true },
      }),
      prisma.user.create({
        data: { email: `mt-part-player-a-${suffix}@example.test`, password: passwordHash, nome: 'Jogador A', role: 'user', aldeia: { connect: { id: aldeiaA.id } }, saldoCents: 5000, emailVerificado: true },
      }),
    ]);
    fixtures.adminA = userA.id;
    fixtures.adminB = userB.id;
    fixtures.sellerA = seller.id;
    fixtures.superAdmin = root.id;
    fixtures.playerA = playerUserA.id;

    await prisma.userAldeiaRole.createMany({
      data: [
        { userId: userA.id, aldeiaId: aldeiaA.id, roleId: adminRole.id },
        { userId: userB.id, aldeiaId: aldeiaB.id, roleId: adminRole.id },
        { userId: seller.id, aldeiaId: aldeiaA.id, roleId: sellerRole.id },
      ],
    });

    await prisma.userGlobalRole.create({
      data: { userId: root.id, roleId: (await prisma.role.findUniqueOrThrow({ where: { name: RoleName.SUPER_ADMIN } })).id },
    });
    await prisma.twoFactorAuth.createMany({
      data: [userA, userB, root].map((user) => ({
        userId: user.id,
        secret: E2E_MFA_SECRET,
        enabled: true,
        lastUsedToken: null,
      })),
    });

  for (const tipo of gameTypes) {
      for (const [tenant, aldeia] of [['A', aldeiaA], ['B', aldeiaB]] as const) {
        const evento = await prisma.evento.create({
          data: {
            nome: `Evento ${tenant} ${tipo} ${suffix}`,
            slug: `evento-${tenant.toLowerCase()}-${tipo}-${suffix}`,
            dataInicio: new Date(Date.now() - 60_000),
            dataFim: new Date(Date.now() + 86_400_000),
            estado: 'ativo',
            aldeiaId: aldeia.id,
          },
        });
        fixtures.eventoIds.push(evento.id);
        const jogo = await prisma.jogo.create({
          data: {
            nome: `Jogo ${tenant} ${tipo} ${suffix}`,
            tipo,
            configuracao: JSON.stringify({ premioValor: 100 }),
            precoCents: 200,
            stockInicial: 100,
            stockAtual: 100,
            estado: 'aberto',
            eventoId: evento.id,
            aldeiaId: aldeia.id,
          },
        });
        (tenant === 'A' ? fixtures.jogosA : fixtures.jogosB)[tipo] = jogo.id;
      }
    }

    const password = 'E2E-only-password-!2026';
    [adminA, adminB, sellerA, superAdmin, playerA] = await Promise.all([
      loginFixture(userA.email, password, 'aldeia_admin', aldeiaA.id),
      loginFixture(userB.email, password, 'aldeia_admin', aldeiaB.id),
      loginFixture(seller.email, password, 'vendedor', aldeiaA.id),
      loginFixture(root.email, password, 'super_admin', null),
      loginFixture(playerUserA.email, password, 'user', aldeiaA.id),
    ]);
  });

  test.afterAll(async () => {
    await Promise.all([adminA?.dispose(), adminB?.dispose(), sellerA?.dispose(), superAdmin?.dispose(), playerA?.dispose()]);
    const jogoIds = [...Object.values(fixtures.jogosA), ...Object.values(fixtures.jogosB)].filter(Boolean) as string[];
    if (jogoIds.length) {
      await prisma.participacao.deleteMany({ where: { jogoId: { in: jogoIds } } });
      await prisma.jogo.deleteMany({ where: { id: { in: jogoIds } } });
    }
    if (fixtures.eventoIds.length) {
      await prisma.evento.deleteMany({ where: { id: { in: fixtures.eventoIds } } });
    }
    const userIds = [fixtures.adminA, fixtures.adminB, fixtures.sellerA, fixtures.superAdmin, fixtures.playerA].filter(Boolean) as string[];
    if (userIds.length) {
      await prisma.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userAldeiaRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({
        where: { action: 'USER_ALD_EIA_MIGRATION', resourceId: fixtures.playerA },
      });
      // O PUT de entrega cria um registo de auditoria ligado ao utilizador.
      // Remover apenas os registos dos utilizadores descartáveis desta fixture.
      await prisma.alteracaoParticipacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.aldeia.deleteMany({ where: { id: { in: [fixtures.aldeiaA, fixtures.aldeiaB].filter(Boolean) as string[] } } });
    await prisma.$disconnect();
  });

  test('Jogador A não consegue enumerar eventos da aldeia B através de aldeiaId (só recebe A)', async () => {
    const response = await playerA.get(`/api/eventos?aldeiaId=${fixtures.aldeiaB}`);
    expect(response.status(), await response.text()).toBe(200);
    const payload = await response.json();
    const eventos = Array.isArray(payload.data) ? payload.data : payload.items;
    expect(Array.isArray(eventos)).toBe(true);
    expect(eventos.length).toBeGreaterThan(0);
    expect(eventos.every((evento: { aldeiaId?: string }) => evento.aldeiaId === fixtures.aldeiaA)).toBe(true);
  });

  for (const tipo of gameTypes) {
    test(`[${tipo}] 1. Admin A não consulta participação da aldeia B (403)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-get-admin`);
      const response = await adminA.get(`/api/participacoes/${participacao.id}`);
      console.info("[multi-tenant] GET participação cross-tenant", {
        status: response.status(),
        body: await response.text(),
      });
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 2. Admin A não altera pagamento da aldeia B (403)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-put-payment`);
      const response = await adminA.put(`/api/participacoes/${participacao.id}`, {
        data: { estadoPagamento: 'concluido' },
      });
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 3. Admin A não altera revelação da aldeia B (403)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-put-reveal`);
      const response = await adminA.put(`/api/participacoes/${participacao.id}`, {
        data: { revelado: true },
      });
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 4. Admin A não elimina participação da aldeia B (403)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-delete`);
      const response = await adminA.delete(`/api/participacoes/${participacao.id}`);
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 5. Vendedor A não consulta participação da aldeia B (403)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-get-seller`);
      const response = await sellerA.get(`/api/participacoes/${participacao.id}`);
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 6. Vendedor A não confirma hash da aldeia B (resposta genérica)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-verify`);
      const response = await sellerA.post('/api/participacoes/verificar', {
        data: { hash: participacao.hash },
      });
      expect(response.status()).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        valido: false,
        mensagem: 'Hash não encontrado no sistema',
      });
    });

    test(`[${tipo}] 7. Admin A consulta participação da própria aldeia (200)`, async () => {
      const participacao = await createParticipation('A', tipo, `${tipo}-own-get`);
      const response = await adminA.get(`/api/participacoes/${participacao.id}`);
      expect(response.status()).toBe(200);
    });

    test(`[${tipo}] 8. Admin A regista entrega de prémio na própria aldeia (200)`, async () => {
      const participacao = await createParticipation(
        'A',
        tipo,
        `${tipo}-own-prize-delivery`,
        { revealed: tipo === 'raspadinha' },
      );
      const response = await adminA.put(`/api/participacoes/${participacao.id}`, {
        data: {
          premioEntregue: true,
          metodoEntrega: 'presencial',
          observacoes: 'Entrega validada no cenário E2E',
        },
      });
      expect(response.status()).toBe(200);
    });

    test(`[${tipo}] 10. Admin A não altera estado financeiro pelo PUT genérico (400)`, async () => {
      const participacao = await createParticipation('A', tipo, `${tipo}-reject-payment-mutation`);
      const response = await adminA.put(`/api/participacoes/${participacao.id}`, {
        data: { estadoPagamento: 'concluido' },
      });
      expect(response.status()).toBe(400);
    });

    test(`[${tipo}] 11. Admin A não altera revelação pelo PUT genérico (400)`, async () => {
      const participacao = await createParticipation('A', tipo, `${tipo}-reject-reveal-mutation`);
      const response = await adminA.put(`/api/participacoes/${participacao.id}`, {
        data: { revelado: true },
      });
      expect(response.status()).toBe(400);
    });

    test(`[${tipo}] 12. Admin A não elimina fisicamente participação da própria aldeia (409)`, async () => {
      const participacao = await createParticipation('A', tipo, `${tipo}-own-delete-blocked`);
      const response = await adminA.delete(`/api/participacoes/${participacao.id}`);
      expect(response.status()).toBe(409);
    });

    test(`[${tipo}] 13. Admin A não cria participação num jogo da aldeia B (403)`, async () => {
      const jogoId = fixtures.jogosB[tipo];
      const response = await adminA.post('/api/participacoes', {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        data: {
          jogoId,
          dadosParticipacao: dadosParticipacaoValidados(tipo),
          quantidade: 1,
          metodoPagamento: 'saldo',
          dadosCliente: { nome: 'Cliente teste', email: `cliente-admin-${tipo}@example.test` },
        },
      });
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 14. Vendedor A não vende num jogo da aldeia B (403)`, async () => {
      const jogoId = fixtures.jogosB[tipo];
      const response = await sellerA.post('/api/participacoes', {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        data: {
          jogoId,
          dadosParticipacao: dadosParticipacaoValidados(tipo),
          quantidade: 1,
          metodoPagamento: 'dinheiro',
          dadosCliente: { nome: 'Cliente teste', email: `cliente-vendedor-${tipo}@example.test` },
        },
      });
      expect(response.status()).toBe(403);
    });

    test(`[${tipo}] 9. Super admin consulta participação da aldeia B (200)`, async () => {
      const participacao = await createParticipation('B', tipo, `${tipo}-super-get`);
      const response = await superAdmin.get(`/api/participacoes/${participacao.id}`);
      expect(response.status()).toBe(200);
    });

    test(`[${tipo}] 15. Jogador A não compra participação num jogo da aldeia B (403)`, async () => {
      const response = await playerA.post('/api/participacoes', {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        data: {
          jogoId: fixtures.jogosB[tipo],
          dadosParticipacao: dadosParticipacaoValidados(tipo),
          quantidade: 1,
          metodoPagamento: 'saldo',
          dadosCliente: { nome: 'Jogador A', email: `player-a-${tipo}@example.test` },
        },
      });
      expect(response.status(), await response.text()).toBe(403);
    });
  }
  test('Admin de aldeia não pode mover jogador para outra aldeia (403)', async () => {
    const permission = await prisma.permission.findUniqueOrThrow({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      select: { id: true },
    });
    const temporaryGlobalGrant = await prisma.userPermission.create({
      data: { userId: fixtures.adminA!, permissionId: permission.id, aldeiaId: null, allow: true },
    });
    try {
      const response = await adminA.put(`/api/users/${fixtures.playerA}`, {
        data: { aldeiaId: fixtures.aldeiaB, motivo: 'Tentativa de migração por admin local' },
      });
      expect(response.status(), await response.text()).toBe(403);
      const unchanged = await prisma.user.findUniqueOrThrow({
        where: { id: fixtures.playerA! }, select: { aldeiaId: true },
      });
      expect(unchanged.aldeiaId).toBe(fixtures.aldeiaA);
    } finally {
      await prisma.userPermission.delete({ where: { id: temporaryGlobalGrant.id } });
    }
  });

  test('Super Admin não move jogador com saldo positivo (400)', async () => {
    const response = await superAdmin.put(`/api/users/${fixtures.playerA}`, {
      data: { aldeiaId: fixtures.aldeiaB, motivo: 'Teste de saldo positivo' },
    });
    expect(response.status(), await response.text()).toBe(400);
    const unchanged = await prisma.user.findUniqueOrThrow({
      where: { id: fixtures.playerA! }, select: { aldeiaId: true, saldoCents: true },
    });
    expect(unchanged).toEqual({ aldeiaId: fixtures.aldeiaA, saldoCents: 5000 });
  });

  test('Super Admin não move jogador com participação pendente (400)', async () => {
    await prisma.user.update({ where: { id: fixtures.playerA! }, data: { saldoCents: 0 } });
    const pending = await prisma.participacao.create({
      data: {
        dadosParticipacao: JSON.stringify({ coordenadas: [{ letra: 'A', numero: 1 }] }),
        valorPagoCents: 200,
        metodoPagamento: 'saldo',
        estadoPagamento: 'pendente',
        ganhador: false,
        premioEntregue: false,
        hashParticipacao: crypto.randomUUID(),
        dadosVerificacao: JSON.stringify({ source: 'tenant-migration-test' }),
        jogoId: fixtures.jogosA.poio_da_vaca!,
        userId: fixtures.playerA!,
        nomeCliente: 'Jogador A',
        telefoneCliente: '910000000',
        emailCliente: `player-a-move-${suffix}@example.test`,
      },
    });
    const response = await superAdmin.put(`/api/users/${fixtures.playerA}`, {
      data: { aldeiaId: fixtures.aldeiaB, motivo: 'Teste de participação pendente' },
    });
    expect(response.status(), await response.text()).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: fixtures.playerA! } })).aldeiaId).toBe(fixtures.aldeiaA);
    await prisma.participacao.delete({ where: { id: pending.id } });
  });

  test('Super Admin move jogador sem saldo nem pendências e cria AuditLog atómico (200)', async () => {
    const response = await superAdmin.put(`/api/users/${fixtures.playerA}`, {
      data: { aldeiaId: fixtures.aldeiaB, motivo: 'Mudança autorizada pelo teste E2E' },
    });
    expect(response.status(), await response.text()).toBe(200);
    const moved = await prisma.user.findUniqueOrThrow({
      where: { id: fixtures.playerA! }, select: { aldeiaId: true, saldoCents: true },
    });
    expect(moved).toEqual({ aldeiaId: fixtures.aldeiaB, saldoCents: 0 });

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'USER_ALD_EIA_MIGRATION', resourceId: fixtures.playerA },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).not.toBeNull();
    expect(audit?.userId).toBe(fixtures.superAdmin);
    expect(audit?.metadata).toMatchObject({
      aldeiaOrigem: fixtures.aldeiaA,
      aldeiaDestino: fixtures.aldeiaB,
      motivo: 'Mudança autorizada pelo teste E2E',
      adminId: fixtures.superAdmin,
    });
    const membership = await prisma.userAldeiaRole.findMany({
      where: { userId: fixtures.playerA },
      include: { role: { select: { name: true } } },
    });
    expect(membership).toHaveLength(1);
    expect(membership[0].aldeiaId).toBe(fixtures.aldeiaB);
    expect(membership[0].role.name).toBe(RoleName.MEMBRO);
  });

});
