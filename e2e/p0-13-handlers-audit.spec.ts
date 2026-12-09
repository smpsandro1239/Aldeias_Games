import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `p0-13-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'P0-13-Audit-Password-!2026';
const mfaSecret = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({ secret: mfaSecret, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

let aldeiaA: { id: string };
let aldeiaB: { id: string };
let adminA: { id: string; email: string };
let adminB: { id: string; email: string };
let userA: { id: string; email: string };
let userB: { id: string; email: string };
let pendingChangeB: { id: string };
let adminAContext: APIRequestContext;

async function loginAdminA(): Promise<APIRequestContext> {
  const login = await playwrightRequest.newContext({ baseURL });
  const response = await login.post('/api/auth/login', { data: { email: adminA.email, password } });
  if (!response.ok()) throw new Error(`Login Admin A falhou (${response.status()}): ${await response.text()}`);
  const body = await response.json();
  if (body.requiresMfa) {
    const remaining = 30_000 - (Date.now() % 30_000);
    await new Promise(resolve => setTimeout(resolve, remaining + 500));
    const verify = await login.post('/api/auth/mfa/challenge/verify', { data: { code: await totp.generate() } });
    if (!verify.ok()) throw new Error(`MFA Admin A falhou (${verify.status()}): ${await verify.text()}`);
  }
  const state = await login.storageState();
  const cookie = state.cookies.find(c => c.name === '__Host-auth-token' || c.name === 'auth-token');
  if (!cookie?.value) throw new Error('Login Admin A não emitiu cookie de sessão.');
  const context = await playwrightRequest.newContext({
    baseURL, extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}`, origin: baseURL },
  });
  const sessionResponse = await context.get('/api/auth/session');
  const session = await sessionResponse.json();
  await login.dispose();
  if (!sessionResponse.ok() || session.user?.role !== 'aldeia_admin' || session.user?.aldeiaId !== aldeiaA.id) {
    await context.dispose();
    throw new Error(`Sessão Admin A inesperada: ${JSON.stringify(session)}`);
  }
  return context;
}

test.describe('P0 audit — 13 handlers cross-tenant por HTTP e efeitos persistidos', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({ data: { nome: `P0 Audit A ${suffix}`, slug: `p0-a-${suffix}`, ativo: true, verificado: true } });
    aldeiaB = await prisma.aldeia.create({ data: { nome: `P0 Audit B ${suffix}`, slug: `p0-b-${suffix}`, ativo: true, verificado: true } });

    const [managePermission, adminRole, moderatorRole, memberRole] = await Promise.all([
      prisma.permission.upsert({ where: { key: PermissionKey.MANAGE_ALDEIA }, create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — P0 audit' }, update: {} }),
      prisma.role.upsert({ where: { name: RoleName.ALDEIA_ADMIN }, create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — P0 audit' }, update: {} }),
      prisma.role.upsert({ where: { name: RoleName.MODERADOR }, create: { name: RoleName.MODERADOR, description: 'Moderador — P0 audit' }, update: {} }),
      prisma.role.upsert({ where: { name: RoleName.MEMBRO }, create: { name: RoleName.MEMBRO, description: 'Membro — P0 audit' }, update: {} }),
    ]);
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminRole.id, permissionId: managePermission.id } },
      create: { roleId: adminRole.id, permissionId: managePermission.id }, update: {},
    });

    const hash = await bcrypt.hash(password, 10);
    [adminA, adminB, userA, userB] = await Promise.all([
      prisma.user.create({ data: { email: `admin-a-${suffix}@audit.test`, password: hash, nome: 'Admin A', role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true }, select: { id: true, email: true } }),
      prisma.user.create({ data: { email: `admin-b-${suffix}@audit.test`, password: hash, nome: 'Admin B', role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true }, select: { id: true, email: true } }),
      prisma.user.create({ data: { email: `user-a-${suffix}@audit.test`, password: hash, nome: 'User A', role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true }, select: { id: true, email: true } }),
      prisma.user.create({ data: { email: `user-b-${suffix}@audit.test`, password: hash, nome: 'User B', role: 'user', aldeiaId: aldeiaB.id, emailVerificado: true }, select: { id: true, email: true } }),
    ]);
    await Promise.all([
      prisma.aldeia.update({ where: { id: aldeiaA.id }, data: { admins: { connect: { id: adminA.id } } } }),
      prisma.aldeia.update({ where: { id: aldeiaB.id }, data: { admins: { connect: { id: adminB.id } } } }),
      prisma.userGlobalRole.createMany({ data: [{ userId: adminA.id, roleId: adminRole.id }, { userId: adminB.id, roleId: adminRole.id }] }),
      prisma.userAldeiaRole.createMany({ data: [
        { userId: adminA.id, aldeiaId: aldeiaA.id, roleId: adminRole.id },
        { userId: adminB.id, aldeiaId: aldeiaB.id, roleId: adminRole.id },
        { userId: userA.id, aldeiaId: aldeiaA.id, roleId: memberRole.id },
        { userId: userB.id, aldeiaId: aldeiaB.id, roleId: memberRole.id },
      ] }),
      prisma.twoFactorAuth.createMany({ data: [adminA, adminB].map(u => ({ userId: u.id, secret: mfaSecret, enabled: true, lastUsedToken: null })) }),
    ]);

    await prisma.evento.create({
      data: {
        nome: `Evento B ${suffix}`, slug: `evento-b-${suffix}`,
        dataInicio: new Date(Date.now() - 60_000), dataFim: new Date(Date.now() + 86_400_000),
        estado: 'ativo', publico: false, aldeiaId: aldeiaB.id,
      },
    });
    pendingChangeB = await prisma.pendingAldeiaChange.create({
      data: { aldeiaId: aldeiaB.id, requestedById: userB.id, campo: 'iban', valorAntes: null, valorDepois: 'PT50000000000000000000000' },
      select: { id: true },
    });
    adminAContext = await loginAdminA();
  });

  test('01 — POST role em membro da aldeia B não altera membership', async () => {
    const before = await prisma.userAldeiaRole.findFirstOrThrow({ where: { userId: userB.id, aldeiaId: aldeiaB.id } });
    const response = await adminAContext.post(`/api/aldeias/${aldeiaB.id}/membros/${userB.id}/role`, { data: { role: 'MODERADOR' } });
    const after = await prisma.userAldeiaRole.findFirstOrThrow({ where: { userId: userB.id, aldeiaId: aldeiaB.id } });
    expect(response.status()).toBe(403);
    expect(after.roleId).toBe(before.roleId);
  });

  test('02 — GET membro B não expõe dados', async () => {
    const response = await adminAContext.get(`/api/aldeias/${aldeiaB.id}/membros/${userB.id}`);
    expect(response.status()).toBe(403);
    expect(await response.text()).not.toContain(userB.email);
  });

  test('03 — PATCH membro B não altera o nome', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true } });
    const response = await adminAContext.patch(`/api/aldeias/${aldeiaB.id}/membros/${userB.id}`, { data: { nome: 'Nome alterado indevidamente' } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true } });
    expect(response.status()).toBe(403);
    expect(after.nome).toBe(before.nome);
  });

  test('04 — DELETE membership B não remove membership', async () => {
    const before = await prisma.userAldeiaRole.count({ where: { userId: userB.id, aldeiaId: aldeiaB.id } });
    const response = await adminAContext.delete(`/api/aldeias/${aldeiaB.id}/membros/${userB.id}`);
    const after = await prisma.userAldeiaRole.count({ where: { userId: userB.id, aldeiaId: aldeiaB.id } });
    expect(response.status()).toBe(403);
    expect(after).toBe(before);
  });

  test('05 — POST registar em B não cria utilizador', async () => {
    const email = `new-member-${suffix}@audit.test`;
    const before = await prisma.user.count({ where: { email } });
    const response = await adminAContext.post(`/api/aldeias/${aldeiaB.id}/membros/registar`, { data: { email, nome: 'Novo membro', password: 'Strong-Pass-123!', role: 'MEMBRO' } });
    const after = await prisma.user.count({ where: { email } });
    expect(response.status()).toBe(403);
    expect(after).toBe(before);
  });

  test('06 — POST adicionar membro em B não cria membership', async () => {
    const before = await prisma.userAldeiaRole.count({ where: { userId: userA.id, aldeiaId: aldeiaB.id } });
    const response = await adminAContext.post(`/api/aldeias/${aldeiaB.id}/membros`, { data: { email: userA.email, role: 'MEMBRO' } });
    const after = await prisma.userAldeiaRole.count({ where: { userId: userA.id, aldeiaId: aldeiaB.id } });
    expect(response.status()).toBe(403);
    expect(after).toBe(before);
  });

  test('07 — GET search em B não expõe utilizadores', async () => {
    const response = await adminAContext.get(`/api/aldeias/${aldeiaB.id}/membros/search?q=user`);
    expect(response.status()).toBe(403);
    expect(await response.text()).not.toContain(userB.email);
  });

  test('08 — POST aprovar pending change B não altera estado', async () => {
    const before = await prisma.pendingAldeiaChange.findUniqueOrThrow({ where: { id: pendingChangeB.id }, select: { estado: true } });
    const response = await adminAContext.post(`/api/aldeias/${aldeiaB.id}/pending-changes/${pendingChangeB.id}`, { data: { acao: 'aprovar' } });
    const after = await prisma.pendingAldeiaChange.findUniqueOrThrow({ where: { id: pendingChangeB.id }, select: { estado: true } });
    expect(response.status()).toBe(403);
    expect(after.estado).toBe(before.estado);
  });

  test('09 — POST criar pending change B não cria pedido', async () => {
    const before = await prisma.pendingAldeiaChange.count({ where: { aldeiaId: aldeiaB.id } });
    const response = await adminAContext.post(`/api/aldeias/${aldeiaB.id}/pending-changes`, { data: { campo: 'iban', valorDepois: 'PT50000000000000000000001' } });
    const after = await prisma.pendingAldeiaChange.count({ where: { aldeiaId: aldeiaB.id } });
    expect(response.status()).toBe(403);
    expect(after).toBe(before);
  });

  test('10 — POST evento com aldeiaId B não cria evento em B', async () => {
    const before = await prisma.evento.count({ where: { aldeiaId: aldeiaB.id, nome: 'P0 HTTP cross tenant event' } });
    const response = await adminAContext.post('/api/eventos', { data: {
      nome: 'P0 HTTP cross tenant event', dataInicio: new Date(Date.now() + 60_000).toISOString(),
      dataFim: new Date(Date.now() + 86_400_000).toISOString(), aldeiaId: aldeiaB.id, publico: false, estado: 'rascunho',
    } });
    const after = await prisma.evento.count({ where: { aldeiaId: aldeiaB.id, nome: 'P0 HTTP cross tenant event' } });
    expect(response.status()).toBe(403);
    expect(after).toBe(before);
  });

  test('11 — PUT user B não altera dados do utilizador B', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true, aldeiaId: true, role: true } });
    const response = await adminAContext.put(`/api/users/${userB.id}`, { data: { nome: 'Nome cross-tenant' } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true, aldeiaId: true, role: true } });
    expect(response.status()).toBe(403);
    expect(after).toEqual(before);
  });

  test('12 — PATCH perfil opera apenas sobre o utilizador autenticado (session-only)', async () => {
    const beforeB = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true, aldeiaId: true } });
    const response = await adminAContext.patch('/api/users/perfil', { data: { nome: 'Admin A perfil auditado' } });
    expect(response.status()).toBe(200);
    const body = await response.json();
    const afterB = await prisma.user.findUniqueOrThrow({ where: { id: userB.id }, select: { nome: true, aldeiaId: true } });
    const afterA = await prisma.user.findUniqueOrThrow({ where: { id: adminA.id }, select: { nome: true, aldeiaId: true } });
    expect(body.data.id).toBe(adminA.id);
    expect(afterA.nome).toBe('Admin A perfil auditado');
    expect(afterB).toEqual(beforeB);
  });

  test('13 — POST user com aldeiaId B força o tenant da sessão A', async () => {
    const email = `created-user-${suffix}@audit.test`;
    const response = await adminAContext.post('/api/users', { data: {
      nome: 'Utilizador criado no tenant A', email, password: 'Strong-Pass-123!', role: 'user', aldeiaId: aldeiaB.id,
    } });
    expect(response.status()).toBe(201);
    const created = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, aldeiaId: true } });
    expect(created.aldeiaId).toBe(aldeiaA.id);
    expect(await prisma.userAldeiaRole.count({ where: { userId: created.id, aldeiaId: aldeiaB.id } })).toBe(0);
  });

  test.afterAll(async () => {
    await adminAContext?.dispose();
    await prisma.$disconnect();
  });
});
