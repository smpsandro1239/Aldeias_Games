import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { loginAs } from './helpers/auth';

const prisma = new PrismaClient();
const aldeiaA = 'aldeia-vale-azenha';
const aldeiaB = 'aldeia-monte-alto';
const suffix = `tenant-isolation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const password = 'Tenant-Isolation-123!';
let adminId = '';
let subjectAId = '';
let subjectBId = '';
let requestA: APIRequestContext | undefined;
const createdLogIds: string[] = [];
const createdAccessIds: string[] = [];
const createdTransactionIds: string[] = [];
const createdAuditIds: string[] = [];
const createdVaultTransactionIds: string[] = [];

test.describe('Super Admin endpoints — isolamento multi-tenant', () => {
  test('Admin A não recebe transações, logs nem cofre da Aldeia B', async () => {
    const gestor = await prisma.role.findUniqueOrThrow({ where: { name: 'GESTOR' } });
    const [admin, subjectA, subjectB] = await Promise.all([
      prisma.user.create({ data: {
        nome: 'Admin isolamento A', email: `admin-a-${suffix}@audit.test`,
        password: await bcrypt.hash(password, 10), role: 'aldeia_admin', aldeiaId: aldeiaA,
        emailVerificado: true, onboardingCompleted: true, saldoCents: 0,
      }, select: { id: true } }),
      prisma.user.create({ data: {
        nome: 'Utilizador A', email: `subject-a-${suffix}@audit.test`,
        password: await bcrypt.hash(password, 10), role: 'user', aldeiaId: aldeiaA,
        emailVerificado: true, saldoCents: 0,
      }, select: { id: true } }),
      prisma.user.create({ data: {
        nome: 'Utilizador B', email: `subject-b-${suffix}@audit.test`,
        password: await bcrypt.hash(password, 10), role: 'user', aldeiaId: aldeiaB,
        emailVerificado: true, saldoCents: 0,
      }, select: { id: true } }),
    ]);
    adminId = admin.id; subjectAId = subjectA.id; subjectBId = subjectB.id;

    await prisma.userGlobalRole.create({ data: { userId: adminId, roleId: gestor.id } });
    await prisma.userAldeiaRole.create({ data: { userId: adminId, aldeiaId: aldeiaA, roleId: gestor.id } });
    // Este cenário exercita endpoints administrativos tenant-scoped.
    // Conceder explicitamente as permissões exigidas, sem elevar o utilizador a super_admin.
    for (const key of ['MANAGE_ALDEIA', 'MANAGE_USERS'] as const) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { key } });
      await prisma.userPermission.create({
        data: { userId: adminId, permissionId: permission.id, aldeiaId: aldeiaA, allow: true },
      });
    }

    for (const [subject, tenant] of [[subjectA, aldeiaA], [subjectB, aldeiaB]] as const) {
      const audit = await prisma.auditLog.create({ data: {
        userId: subject.id, aldeiaId: tenant, action: 'tenant-isolation.probe',
        resource: 'tenant-isolation', resourceId: suffix,
      }, select: { id: true } });
      createdAuditIds.push(audit.id);
      const access = await prisma.logAcesso.create({ data: {
        userId: subject.id, email: `probe-${tenant}@audit.test`, sucesso: true,
        ip: '127.0.0.1', userAgent: 'playwright-tenant-isolation',
      }, select: { id: true } });
      createdAccessIds.push(access.id);
      const transaction = await prisma.transacao.create({ data: {
        userId: subject.id, valorCents: 123, tipo: 'carregamento_saldo',
        descricao: `tenant-isolation-${suffix}`,
      }, select: { id: true } });
      createdTransactionIds.push(transaction.id);
    }

    const vaultB = await prisma.vault.findUnique({ where: { aldeiaId: aldeiaB } });
    if (vaultB) {
      const movement = await prisma.vaultTransaction.create({ data: {
        vaultId: vaultB.id, tipo: 'deposito', valorCents: 456,
        descricao: `tenant-isolation-${suffix}`, estado: 'confirmado',
        criadoPorId: subjectBId,
      }, select: { id: true } });
      createdVaultTransactionIds.push(movement.id);
    }

    requestA = await playwrightRequest.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000' });
    await loginAs(requestA, `admin-a-${suffix}@audit.test`, password);

    const [logsResponse, transactionsResponse, vaultResponse] = await Promise.all([
      requestA.get('/api/admin/audit-logs?tipo=todos&limit=100'),
      requestA.get('/api/admin/transacoes?limit=100'),
      requestA.get('/api/superadmin/cofre'),
    ]);
    expect(logsResponse.status()).toBe(200);
    expect(transactionsResponse.status()).toBe(200);
    expect(vaultResponse.status()).toBe(200);

    const [logs, transactions, vault] = await Promise.all([
      logsResponse.json(), transactionsResponse.json(), vaultResponse.json(),
    ]);
    const logsText = JSON.stringify(logs);
    const transactionsText = JSON.stringify(transactions);
    const vaultText = JSON.stringify(vault);
    expect(logsText).toContain(createdAuditIds[0]);
    expect(logsText).not.toContain(createdAuditIds[1]);
    expect(logsText).toContain(createdAccessIds[0]);
    expect(logsText).not.toContain(createdAccessIds[1]);
    expect(transactionsText).toContain(createdTransactionIds[0]);
    expect(transactionsText).not.toContain(createdTransactionIds[1]);
    expect(vaultText).toContain(aldeiaA);
    expect(vaultText).not.toContain(aldeiaB);
    if (createdVaultTransactionIds[0]) expect(vaultText).not.toContain(createdVaultTransactionIds[0]);
  });

  test.afterAll(async () => {
    await requestA?.dispose();
    await prisma.$transaction(async (tx) => {
      const ids = [adminId, subjectAId, subjectBId].filter(Boolean);
      if (createdVaultTransactionIds.length) {
        await tx.vaultTransaction.deleteMany({ where: { id: { in: createdVaultTransactionIds } } });
      }
      if (createdTransactionIds.length) {
        await tx.transacao.deleteMany({ where: { id: { in: createdTransactionIds } } });
      }
      if (createdAuditIds.length) {
        await tx.auditLog.deleteMany({ where: { id: { in: createdAuditIds } } });
      }
      if (ids.length) {
        await tx.logAcesso.deleteMany({ where: { userId: { in: ids } } });
        await tx.refreshToken.deleteMany({ where: { userId: { in: ids } } });
        await tx.twoFactorAuth.deleteMany({ where: { userId: { in: ids } } });
        await tx.userPermission.deleteMany({ where: { userId: { in: ids } } });
        await tx.userGlobalRole.deleteMany({ where: { userId: { in: ids } } });
        await tx.userAldeiaRole.deleteMany({ where: { userId: { in: ids } } });
        await tx.user.deleteMany({ where: { id: { in: ids } } });
      }
    });
    await prisma.$disconnect();
  });
});
