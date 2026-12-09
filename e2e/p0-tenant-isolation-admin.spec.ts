import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import { SignJWT } from 'jose';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `p0-tenant-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const fixtures: { aldeiaA?: string; aldeiaB?: string; adminA?: string; adminAWithGlobal?: string; adminB?: string; superAdmin?: string; memberA?: string } = {};
let adminA: APIRequestContext;
let adminAWithGlobal: APIRequestContext;
let adminB: APIRequestContext;
let superAdmin: APIRequestContext;
let memberA: APIRequestContext;

async function issueToken(userId: string, email: string, role: string, aldeiaId?: string | null) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET não configurado para E2E.');
  return new SignJWT({ userId, email, role, aldeiaId: aldeiaId ?? undefined, mfaVerified: role !== 'user' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(secret));
}

async function contextFor(userId: string, email: string, role: string, aldeiaId?: string | null) {
  const token = await issueToken(userId, email, role, aldeiaId);
  return playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}` },
  });
}

test.describe('P0 — isolamento multi-tenant Admin', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const [aldeiaA, aldeiaB] = await Promise.all([
      prisma.aldeia.create({ data: { nome: `P0 Aldeia A ${suffix}`, slug: `p0-a-${suffix}` } }),
      prisma.aldeia.create({ data: { nome: `P0 Aldeia B ${suffix}`, slug: `p0-b-${suffix}` } }),
    ]);
    fixtures.aldeiaA = aldeiaA.id;
    fixtures.aldeiaB = aldeiaB.id;

    const permission = await prisma.permission.upsert({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — regressão P0' },
      update: {},
    });
    const [adminRole, superRole, memberRole] = await Promise.all([
      prisma.role.upsert({ where: { name: RoleName.ALDEIA_ADMIN }, create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia P0' }, update: {} }),
      prisma.role.upsert({ where: { name: RoleName.SUPER_ADMIN }, create: { name: RoleName.SUPER_ADMIN, description: 'Super admin P0' }, update: {} }),
      prisma.role.upsert({ where: { name: RoleName.MEMBRO }, create: { name: RoleName.MEMBRO, description: 'Membro P0' }, update: {} }),
    ]);
    for (const role of [adminRole, superRole]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }

    const [userA, userB, superUser, member] = await Promise.all([
      prisma.user.create({ data: { email: `p0-admin-a-${suffix}@audit.test`, password: 'e2e-only', nome: 'P0 Admin A', role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0 } }),
      prisma.user.create({ data: { email: `p0-admin-b-${suffix}@audit.test`, password: 'e2e-only', nome: 'P0 Admin B', role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0 } }),
      prisma.user.create({ data: { email: `p0-super-${suffix}@audit.test`, password: 'e2e-only', nome: 'P0 Super Admin', role: 'super_admin', emailVerificado: true, saldoCents: 0 } }),
      prisma.user.create({ data: { email: `p0-member-a-${suffix}@audit.test`, password: 'e2e-only', nome: 'P0 Membro A', role: 'user', aldeiaId: null, emailVerificado: true, saldoCents: 0 } }),
    ]);
    fixtures.adminA = userA.id;
    fixtures.adminB = userB.id;
    const globalAdminA = await prisma.user.create({
      data: { email: `p0-admin-a-global-${suffix}@audit.test`, password: 'e2e-only', nome: 'P0 Admin A Global', role: 'user', emailVerificado: true, saldoCents: 0 },
    });
    fixtures.adminAWithGlobal = globalAdminA.id;
    fixtures.superAdmin = superUser.id;
    fixtures.memberA = member.id;

    await prisma.userGlobalRole.createMany({
      data: [
        { userId: superUser.id, roleId: superRole.id },
        { userId: globalAdminA.id, roleId: adminRole.id },
      ],
    });
    await prisma.userAldeiaRole.createMany({
      data: [
        { userId: userA.id, aldeiaId: aldeiaA.id, roleId: adminRole.id },
        { userId: userB.id, aldeiaId: aldeiaB.id, roleId: adminRole.id },
      ],
    });
    await prisma.userAldeiaRole.create({
      data: { userId: member.id, aldeiaId: aldeiaA.id, roleId: memberRole.id },
    });
    await prisma.twoFactorAuth.createMany({
      data: [userA, userB, superUser, globalAdminA].map((user) => ({
        userId: user.id,
        secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        enabled: true,
        lastUsedToken: null,
      })),
    });

    // Recurso real em B: o GET cross-tenant não testa apenas uma aldeia vazia.
    await prisma.pendingAldeiaChange.create({
      data: {
        aldeiaId: aldeiaB.id,
        requestedById: userB.id,
        campo: 'iban',
        valorAntes: null,
        valorDepois: 'PT50000000000000000000000',
      },
    });

    [adminA, adminB, superAdmin, memberA, adminAWithGlobal] = await Promise.all([
      contextFor(userA.id, userA.email, userA.role, aldeiaA.id),
      contextFor(userB.id, userB.email, userB.role, aldeiaB.id),
      contextFor(superUser.id, superUser.email, superUser.role),
      contextFor(member.id, member.email, member.role, aldeiaA.id),
      contextFor(globalAdminA.id, globalAdminA.email, globalAdminA.role),
    ]);
  });

  test.afterAll(async () => {
    await Promise.all([adminA?.dispose(), adminAWithGlobal?.dispose(), adminB?.dispose(), superAdmin?.dispose(), memberA?.dispose()]);
    const userIds = [fixtures.adminA, fixtures.adminAWithGlobal, fixtures.adminB, fixtures.superAdmin, fixtures.memberA].filter(Boolean) as string[];
    const aldeiaIds = [fixtures.aldeiaA, fixtures.aldeiaB].filter(Boolean) as string[];

    // Cleanup atómico: primeiro remover dependências, depois users e aldeias.
    // PendingAldeiaChange referencia requestedById/decidedById (User) e aldeiaId.
    await prisma.$transaction(async (tx) => {
      if (userIds.length) {
        await tx.pendingAldeiaChange.deleteMany({
          where: {
            OR: [
              { aldeiaId: { in: aldeiaIds } },
              { requestedById: { in: userIds } },
              { decidedById: { in: userIds } },
            ],
          },
        });
        await tx.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
        await tx.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
        await tx.userAldeiaRole.deleteMany({ where: { userId: { in: userIds } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      } else if (aldeiaIds.length) {
        await tx.pendingAldeiaChange.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
      }

      if (aldeiaIds.length) {
        await tx.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
      }
    });
    await prisma.$disconnect();
  });

  test('Dashboard: Admin A → aldeia A → 200', async () => {
    const response = await adminA.get(`/api/aldeia/${fixtures.aldeiaA}/dashboard`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Dashboard: Admin A → aldeia B → 403 (P0 #6)', async () => {
    const response = await adminA.get(`/api/aldeia/${fixtures.aldeiaB}/dashboard`);
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Dashboard: Admin B → aldeia A → 403 (P0 #6)', async () => {
    const response = await adminB.get(`/api/aldeia/${fixtures.aldeiaA}/dashboard`);
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Dashboard: Super Admin → aldeia A → 200', async () => {
    const response = await superAdmin.get(`/api/aldeia/${fixtures.aldeiaA}/dashboard`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Dashboard: Membro A → aldeia A → 200', async () => {
    const response = await memberA.get(`/api/aldeia/${fixtures.aldeiaA}/dashboard`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Dashboard: Membro A → aldeia B → 403', async () => {
    const response = await memberA.get(`/api/aldeia/${fixtures.aldeiaB}/dashboard`);
    expect(response.status(), await response.text()).toBe(403);
  });

  test('Aldeias PATCH: Admin A → aldeia A → 200', async () => {
    const response = await adminA.patch(`/api/aldeias/${fixtures.aldeiaA}`, { data: { descricao: 'P0 update same tenant' } });
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Aldeias PATCH: Admin A → aldeia B → 403 sem alterar o recurso (P0 #8)', async () => {
    const before = await prisma.aldeia.findUniqueOrThrow({
      where: { id: fixtures.aldeiaB! }, select: { descricao: true, updatedAt: true },
    });
    const response = await adminA.patch(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'cross tenant attempt' } });
    expect(response.status(), await response.text()).toBe(403);
    const after = await prisma.aldeia.findUniqueOrThrow({
      where: { id: fixtures.aldeiaB! }, select: { descricao: true, updatedAt: true },
    });
    expect(after).toEqual(before);
  });
  test('Aldeias PATCH: Admin A com UserGlobalRole → aldeia B → 403 (P0 #8)', async () => {
    const response = await adminAWithGlobal.patch(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'global role cross tenant attempt' } });
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Aldeias PATCH: Super Admin → aldeia B → 200', async () => {
    const response = await superAdmin.patch(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'super admin update' } });
    expect(response.status(), await response.text()).toBe(200);
  });

  test('Aldeias PUT: Admin A → aldeia A → 200', async () => {
    const response = await adminA.put(`/api/aldeias/${fixtures.aldeiaA}`, { data: { descricao: 'P0 PUT update same tenant' } });
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Aldeias PUT: Admin A → aldeia B → 403 (P0 #8)', async () => {
    const response = await adminA.put(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'PUT cross tenant attempt' } });
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Aldeias PUT: Admin A com UserGlobalRole → aldeia B → 403 (P0 #8)', async () => {
    const response = await adminAWithGlobal.put(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'PUT global role cross tenant attempt' } });
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Aldeias PUT: Super Admin → aldeia B → 200', async () => {
    const response = await superAdmin.put(`/api/aldeias/${fixtures.aldeiaB}`, { data: { descricao: 'P0 super admin PUT update' } });
    expect(response.status(), await response.text()).toBe(200);
  });

  test('Pending changes: Admin A → aldeia A → 200', async () => {
    const response = await adminA.get(`/api/aldeias/${fixtures.aldeiaA}/pending-changes`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Pending changes: Admin A → aldeia B → 403 (P0 #7)', async () => {
    const response = await adminA.get(`/api/aldeias/${fixtures.aldeiaB}/pending-changes`);
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Pending changes: Admin B → aldeia B → 200', async () => {
    const response = await adminB.get(`/api/aldeias/${fixtures.aldeiaB}/pending-changes`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Pending changes: Admin B → aldeia A → 403 (P0 #7)', async () => {
    const response = await adminB.get(`/api/aldeias/${fixtures.aldeiaA}/pending-changes`);
    expect(response.status(), await response.text()).toBe(403);
  });
  test('Pending changes: Super Admin → aldeia A → 200', async () => {
    const response = await superAdmin.get(`/api/aldeias/${fixtures.aldeiaA}/pending-changes`);
    expect(response.status(), await response.text()).toBe(200);
  });
  test('Pending changes: Membro A → aldeia A → 403', async () => {
    const response = await memberA.get(`/api/aldeias/${fixtures.aldeiaA}/pending-changes`);
    expect(response.status(), await response.text()).toBe(403);
  });
  test('P0 #11 — POST /api/carregamento: Admin A não cria pedido em aldeia B e não persiste efeitos', async () => {
    const before = await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.adminA!, aldeiaId: fixtures.aldeiaB! },
    });
    const response = await adminA.post('/api/carregamento', {
      data: { aldeiaId: fixtures.aldeiaB, valor: 10 },
    });
    expect(response.status(), await response.text()).toBe(403);
    const after = await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.adminA!, aldeiaId: fixtures.aldeiaB! },
    });
    expect(after).toBe(before);
  });

  test('B5.6 — Admin A cria pedido de carregamento na própria aldeia (sanity)', async () => {
    const before = await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.adminA!, aldeiaId: fixtures.aldeiaA! },
    });
    const response = await adminA.post('/api/carregamento', {
      data: { aldeiaId: fixtures.aldeiaA, valor: 10 },
    });
    const responseBody = await response.json();
    // O handler actual usa NextResponse.json sem status explícito: contrato HTTP actual é 200, não 201.
    expect(response.status(), JSON.stringify(responseBody)).toBe(200);
    expect(responseBody.success).toBe(true);
    const pedido = await prisma.pedidoCarregamento.findUnique({
      where: { id: responseBody.data.pedidoId },
      select: { id: true, userId: true, aldeiaId: true, valorCents: true, estado: true },
    });
    expect(pedido).toEqual({
      id: responseBody.data.pedidoId,
      userId: fixtures.adminA,
      aldeiaId: fixtures.aldeiaA,
      valorCents: 1000,
      estado: 'pendente',
    });
    expect(await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.adminA!, aldeiaId: fixtures.aldeiaA! },
    })).toBe(before + 1);
    await prisma.pedidoCarregamento.delete({ where: { id: pedido!.id } });
  });

  test('P0 #11 — POST /api/carregamento: Membro A não cria pedido em aldeia B', async () => {
    const before = await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.memberA!, aldeiaId: fixtures.aldeiaB! },
    });
    const response = await memberA.post('/api/carregamento', {
      data: { aldeiaId: fixtures.aldeiaB, valor: 10 },
    });
    expect(response.status(), await response.text()).toBe(403);
    const after = await prisma.pedidoCarregamento.count({
      where: { userId: fixtures.memberA!, aldeiaId: fixtures.aldeiaB! },
    });
    expect(after).toBe(before);
  });
});
