import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import { SignJWT } from 'jose';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `rbac-matrix-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const allPermissions: PermissionKey[] = [
  'MANAGE_ALDEIA', 'VIEW_ALDEIA',
  'CREATE_EVENTO', 'EDIT_EVENTO', 'DELETE_EVENTO', 'VIEW_EVENTO',
  'CREATE_JOGO', 'EDIT_JOGO', 'DELETE_JOGO', 'VIEW_JOGO',
  'MANAGE_PREMIOS', 'VIEW_PREMIOS',
  'MANAGE_VENDEDORES', 'VIEW_VENDEDORES',
  'EXECUTE_VENDA', 'VIEW_VENDAS',
  'VIEW_ANALYTICS_GLOBAL', 'VIEW_ANALYTICS_LOCAL',
  'MANAGE_USERS', 'MANAGE_PLANOS',
];

const roleGrants: Record<RoleName, PermissionKey[]> = {
  SUPER_ADMIN: allPermissions,
  ALDEIA_ADMIN: [
    'VIEW_ALDEIA', 'MANAGE_ALDEIA',
    'CREATE_EVENTO', 'EDIT_EVENTO', 'DELETE_EVENTO', 'VIEW_EVENTO',
    'CREATE_JOGO', 'EDIT_JOGO', 'DELETE_JOGO', 'VIEW_JOGO',
    'MANAGE_PREMIOS', 'VIEW_PREMIOS',
    'MANAGE_VENDEDORES', 'VIEW_VENDEDORES',
    'EXECUTE_VENDA', 'VIEW_VENDAS', 'VIEW_ANALYTICS_LOCAL',
  ],
  GESTOR: [
    'VIEW_ALDEIA', 'VIEW_EVENTO', 'VIEW_JOGO', 'VIEW_PREMIOS',
    'VIEW_VENDEDORES', 'EXECUTE_VENDA', 'VIEW_VENDAS',
  ],
  COLABORADOR: [
    'VIEW_ALDEIA', 'VIEW_EVENTO', 'VIEW_JOGO', 'VIEW_PREMIOS', 'EXECUTE_VENDA',
  ],
  MODERADOR: [],
  VIEWER: ['VIEW_ALDEIA', 'VIEW_EVENTO', 'VIEW_JOGO', 'VIEW_PREMIOS', 'VIEW_VENDEDORES'],
  MEMBRO: ['VIEW_ALDEIA', 'VIEW_EVENTO', 'VIEW_JOGO', 'VIEW_PREMIOS', 'VIEW_VENDEDORES'],
};

const endpoints = [
  {
    name: 'GET /api/rbac/roles (MANAGE_USERS)',
    path: '/api/rbac/roles',
    allowed: (grants: PermissionKey[]) => grants.includes('MANAGE_USERS'),
  },
  {
    name: 'GET /api/admin/transacoes (MANAGE_USERS)',
    path: '/api/admin/transacoes',
    allowed: (grants: PermissionKey[]) => grants.includes('MANAGE_USERS'),
  },
  {
    name: 'GET /api/vendedor/cashbox (EXECUTE_VENDA OR MANAGE_ALDEIA)',
    path: '/api/vendedor/cashbox',
    allowed: (grants: PermissionKey[]) =>
      grants.includes('EXECUTE_VENDA') || grants.includes('MANAGE_ALDEIA'),
  },
  {
    name: 'GET /api/vendedores (VIEW_VENDEDORES)',
    path: (aldeiaId: string) => `/api/vendedores?aldeiaId=${encodeURIComponent(aldeiaId)}`,
    allowed: (grants: PermissionKey[]) => grants.includes('VIEW_VENDEDORES'),
  },
] as const;

const roleNames = Object.keys(roleGrants) as RoleName[];
const contexts = new Map<RoleName, APIRequestContext>();
const userIds: string[] = [];
const createdRoleIds: string[] = [];
let aldeiaId: string | undefined;

test.describe('RBAC matrix — 7 roles × 4 protected endpoints', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET não está configurado para a matriz RBAC E2E.');
    }

    const aldeia = await prisma.aldeia.create({
      data: { nome: `RBAC Audit ${suffix}`, slug: `rbac-audit-${suffix}` },
    });
    aldeiaId = aldeia.id;

    const permissions: Record<string, { id: string }> = {};
    for (const key of allPermissions) {
      permissions[key] = await prisma.permission.upsert({
        where: { key },
        update: {},
        create: { key, description: key },
        select: { id: true },
      });
    }

    const roles: Record<string, { id: string }> = {};
    for (const name of roleNames) {
      const existing = await prisma.role.findUnique({ where: { name }, select: { id: true } });
      const role = await prisma.role.upsert({
        where: { name },
        update: {},
        create: { name, description: `RBAC audit fixture: ${name}` },
        select: { id: true },
      });
      roles[name] = role;
      if (!existing) createdRoleIds.push(role.id);

      for (const permission of roleGrants[name]) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: {
              roleId: role.id,
              permissionId: permissions[permission].id,
            },
          },
          update: {},
          create: {
            roleId: role.id,
            permissionId: permissions[permission].id,
          },
        });
      }
    }

    for (const name of roleNames) {
      const user = await prisma.user.create({
        data: {
          email: `${name.toLowerCase()}-${suffix}@example.test`,
          password: 'e2e-not-used',
          nome: `RBAC ${name}`,
          role: 'user',
          aldeiaId,
          emailVerificado: true,
        },
        select: { id: true, email: true },
      });
      userIds.push(user.id);

      await prisma.userGlobalRole.create({
        data: { userId: user.id, roleId: roles[name].id },
      });

      const token = await new SignJWT({
        userId: user.id,
        email: user.email,
        role: 'user',
        aldeiaId,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(new TextEncoder().encode(secret));

      contexts.set(name, await playwrightRequest.newContext({
        baseURL,
        extraHTTPHeaders: { authorization: `Bearer ${token}` },
      }));
    }
  });

  test.afterAll(async () => {
    await Promise.all([...contexts.values()].map((context) => context.dispose()));

    if (userIds.length) {
      const cashboxes = await prisma.vendedorCashbox.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      });
      if (cashboxes.length) {
        await prisma.vendedorCashboxTransaction.deleteMany({
          where: { cashboxId: { in: cashboxes.map((cashbox) => cashbox.id) } },
        });
      }
      await prisma.vendedorCashbox.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    if (aldeiaId) {
      await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    }

    if (createdRoleIds.length) {
      await prisma.rolePermission.deleteMany({ where: { roleId: { in: createdRoleIds } } });
      await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
    }

    await prisma.$disconnect();
  });

  for (const role of roleNames) {
    for (const endpoint of endpoints) {
      const expectedStatus = endpoint.allowed(roleGrants[role]) ? 200 : 403;
      test(`${role} → ${endpoint.name} → ${expectedStatus}`, async () => {
        const context = contexts.get(role);
        if (!context || !aldeiaId) throw new Error(`Fixture RBAC incompleta para ${role}`);

        const path = typeof endpoint.path === 'function' ? endpoint.path(aldeiaId) : endpoint.path;
        const response = await context.get(path);
        expect(response.status(), await response.text()).toBe(expectedStatus);
      });
    }
  }
});
