import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import { SignJWT } from 'jose';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `spec2-b3-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const fixture: {
  aldeiaA?: string; aldeiaB?: string;
  adminA?: { id: string; email: string; role: string };
  adminB?: { id: string; email: string; role: string };
  playerA?: { id: string; email: string; role: string };
  pedidoA?: string; pedidoB?: string;
} = {};
let adminAContext: APIRequestContext;
let adminBContext: APIRequestContext;

async function contextFor(user: { id: string; email: string; role: string }, aldeiaId: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET não configurado para E2E.');
  const token = await new SignJWT({
    userId: user.id, email: user.email, role: user.role, aldeiaId, mfaVerified: true,
  }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m')
    .sign(new TextEncoder().encode(secret));
  return playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}`, origin: baseURL },
  });
}

function extractItems(body: any): any[] {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.pedidos)) return body.pedidos;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.data?.pedidos)) return body.data.pedidos;
  throw new Error(`Resposta GET carregamento sem lista reconhecível: ${JSON.stringify(body)}`);
}

test.describe('SPEC 2 — Bloco 3: GAP-tests', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const [aldeiaA, aldeiaB] = await Promise.all([
      prisma.aldeia.create({ data: { nome: `B3 Aldeia A ${suffix}`, slug: `b3-a-${suffix}` }, select: { id: true } }),
      prisma.aldeia.create({ data: { nome: `B3 Aldeia B ${suffix}`, slug: `b3-b-${suffix}` }, select: { id: true } }),
    ]);
    fixture.aldeiaA = aldeiaA.id;
    fixture.aldeiaB = aldeiaB.id;

    const permission = await prisma.permission.upsert({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — SPEC 2 B3' },
      update: {},
    });
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — SPEC 2 B3' },
      update: {},
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      create: { roleId: role.id, permissionId: permission.id },
      update: {},
    });

    const [adminA, adminB, playerA] = await Promise.all([
      prisma.user.create({ data: { email: `b3-admin-a-${suffix}@audit.test`, password: 'e2e-only', nome: 'B3 Admin A', role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0 }, select: { id: true, email: true, role: true } }),
      prisma.user.create({ data: { email: `b3-admin-b-${suffix}@audit.test`, password: 'e2e-only', nome: 'B3 Admin B', role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0 }, select: { id: true, email: true, role: true } }),
      prisma.user.create({ data: { email: `b3-player-a-${suffix}@audit.test`, password: 'e2e-only', nome: 'B3 Player A', role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0 }, select: { id: true, email: true, role: true } }),
    ]);
    fixture.adminA = adminA;
    fixture.adminB = adminB;
    fixture.playerA = playerA;

    await prisma.userAldeiaRole.createMany({
      data: [
        { userId: adminA.id, aldeiaId: aldeiaA.id, roleId: role.id },
        { userId: adminB.id, aldeiaId: aldeiaB.id, roleId: role.id },
      ],
    });

    const [pedidoA, pedidoB] = await Promise.all([
      prisma.pedidoCarregamento.create({
        data: { userId: playerA.id, aldeiaId: aldeiaA.id, valorCents: 1000, estado: 'pendente', metodoPagamento: 'dinheiro', pagamentoConfirmado: false, requerAutorizacao: false, autorizado: false },
        select: { id: true },
      }),
      prisma.pedidoCarregamento.create({
        data: { userId: playerA.id, aldeiaId: aldeiaB.id, valorCents: 2000, estado: 'pendente', metodoPagamento: 'dinheiro', pagamentoConfirmado: false, requerAutorizacao: false, autorizado: false },
        select: { id: true },
      }),
    ]);
    fixture.pedidoA = pedidoA.id;
    fixture.pedidoB = pedidoB.id;

    [adminAContext, adminBContext] = await Promise.all([
      contextFor(adminA, aldeiaA.id),
      contextFor(adminB, aldeiaB.id),
    ]);
  });

  test.afterAll(async () => {
    await Promise.all([adminAContext?.dispose(), adminBContext?.dispose()]);
    const userIds = [fixture.adminA?.id, fixture.adminB?.id, fixture.playerA?.id].filter(Boolean) as string[];
    const aldeiaIds = [fixture.aldeiaA, fixture.aldeiaB].filter(Boolean) as string[];
    if (fixture.pedidoA || fixture.pedidoB) {
      await prisma.pedidoCarregamento.deleteMany({ where: { id: { in: [fixture.pedidoA, fixture.pedidoB].filter(Boolean) as string[] } } });
    }
    await cleanupTenantFixtures(prisma, userIds, aldeiaIds);
    await prisma.$disconnect();
  });

  test('B5.4 — PATCH confirma pedido e persiste mesmo com falha de notificação', async () => {
    test.skip(true, 'TODO: a API E2E corre num processo Next.js separado; um spy no Prisma do runner não intercepta a instância do servidor. Requer failpoint de teste suportado pelo servidor ou teste de integração in-process.');
  });

  test('B5.5 — PUT /api/carregamento/[id] devolve valorCents', async () => {
    const response = await adminAContext.put(`/api/carregamento/${fixture.pedidoA}`, {
      data: { acao: 'confirmar' },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.valorCents).toBe(1000);
  });

  test('B5.7 — Admin A e Admin B só recebem pedidos da própria aldeia', async () => {
    const [responseA, responseB] = await Promise.all([
      adminAContext.get('/api/carregamento'),
      adminBContext.get('/api/carregamento'),
    ]);
    const [bodyA, bodyB] = await Promise.all([responseA.json(), responseB.json()]);
    expect(responseA.status(), JSON.stringify(bodyA)).toBe(200);
    expect(responseB.status(), JSON.stringify(bodyB)).toBe(200);
    const itemsA = extractItems(bodyA);
    const itemsB = extractItems(bodyB);
    expect(itemsA.map((item) => item.id)).toContain(fixture.pedidoA);
    expect(itemsA.map((item) => item.id)).not.toContain(fixture.pedidoB);
    expect(itemsB.map((item) => item.id)).toContain(fixture.pedidoB);
    expect(itemsB.map((item) => item.id)).not.toContain(fixture.pedidoA);
  });

  test('B6.5 — duas chamadas concorrentes de fecho Euromilhões têm um único efeito', async () => {
    test.skip(true, 'TODO após primeiro resultado: fixture mínima de GrelhaEuromilhoes e contrato do endpoint de fecho ainda não foram codificados.');
  });

  test('B6.7 — jogo recorrente criado persiste clientSeedCommit', async () => {
    test.skip(true, 'TODO após primeiro resultado: fixture de recorrência e payload de criação ainda não foram codificados; não substituir por asserção estática.');
  });

  test('B7.1 — convert-prize mantém crédito e ledger perante falha de AuditLog', async () => {
    test.skip(true, 'TODO: mock no Prisma do runner não intercepta o processo Next.js; requer teste in-process/failpoint.');
  });

  test('B7.3 — claim-premio mantém crédito perante falha de notificação', async () => {
    test.skip(true, 'TODO: mock no Prisma do runner não intercepta o processo Next.js; requer teste in-process/failpoint.');
  });
});
